import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setTokenSource } from "@/lib/auth/token";
import { setCurrentDemo } from "@/lib/auth/demo";
import { shipmentsApi } from "@/lib/api/shipments/client";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { registrationsMock } from "@/lib/api/registrations";
import { criterionErrorOf, criterionOptions, defaultForm, groupForms, isRexRequired, needsCriteria, originCertificatesApi, resetOriginCertificatesMock, rexRegistrationHref, validateDraft, type OriginFormSpec } from "..";

const SID = shipmentId(1);
const form = (code: string, over: Partial<OriginFormSpec> = {}): OriginFormSpec => ({ code, name: code, kind: "preferential", agreement_code: code, issuing_body_kind: "export_inspection_council", verified: false, criteria: [], self_certified: false, ...over });
const NONPREF = form("IN-NONPREF", { kind: "non_preferential", agreement_code: null });
const KR = form("IN-KR-CEPA", { criteria: ["WO", "CTH", "RVC35"] });
const APTA = form("APTA", { criteria: ["A", "B", "C", "D"] });
const REX = form("REX-EU", { self_certified: true, criteria: ["P", "W"] });

beforeEach(() => {
  resetOriginCertificatesMock();
  resetSetupMocks();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("preferential certificate logic", () => {
  it("ac1_default_form_follows_pack_order: the first preferential form that is not a statement is preselected, the API's order stands", () => {
    expect(defaultForm([NONPREF, KR, APTA])?.code).toBe("IN-KR-CEPA");
    expect(defaultForm([NONPREF, APTA, KR])?.code).toBe("APTA");
    // a statement is never the default while a certificate form is preferential
    expect(defaultForm([NONPREF, REX, KR])?.code).toBe("IN-KR-CEPA");
    // nothing preferential: the first form
    expect(defaultForm([NONPREF])?.code).toBe("IN-NONPREF");
    expect(defaultForm([REX])?.code).toBe("REX-EU");
    expect(defaultForm([])).toBeNull();
    const g = groupForms([NONPREF, REX, KR, APTA]);
    expect(g.certificates.map((f) => f.code)).toEqual(["IN-NONPREF", "IN-KR-CEPA", "APTA"]);
    expect(g.statements.map((f) => f.code)).toEqual(["REX-EU"]);
  });

  it("criteria: a Select when the form lists them, free text when it lists none; a statement needs one on every line", () => {
    expect(criterionOptions(KR)).toEqual(["WO", "CTH", "RVC35"]);
    expect(criterionOptions(NONPREF)).toEqual([]);
    expect(criterionOptions(null)).toEqual([]);
    expect(needsCriteria(REX)).toBe(true);
    expect(needsCriteria(KR)).toBe(false);
    const base = { kind: "preferential" as const, formCode: "REX-EU", formName: "x", agreement: "EU-GSP" };
    const line = (c: string) => ({ shipment_line_id: "l", origin_country: "IN", origin_criterion: c });
    expect(validateDraft({ ...base, lines: [line("")], selfCertified: true })).toEqual(["criteria"]);
    expect(validateDraft({ ...base, lines: [line("P")], selfCertified: true })).toEqual([]);
    expect(validateDraft({ ...base, lines: [line("")] })).toEqual([]);
  });

  it("maps the new refusals to their line and the REX link", async () => {
    const { mockError } = await import("@/lib/api/core/mock");
    const unknown = mockError(422, "x", { code: "origin_criterion_unknown", line_no: 2, criterion: "ZZ", allowed: ["WO", "CTH"] });
    expect(criterionErrorOf(unknown)).toEqual({ code: "origin_criterion_unknown", lineNo: 2, allowed: ["WO", "CTH"] });
    expect(criterionErrorOf(mockError(422, "x", { code: "origin_criterion_required", line_no: 3 }))).toEqual({ code: "origin_criterion_required", lineNo: 3, allowed: [] });
    expect(criterionErrorOf(mockError(422, "x", { code: "form_unknown" }))).toBeNull();
    expect(isRexRequired(mockError(422, "x", { code: "rex_number_required", form_code: "REX-EU" }))).toBe(true);
    expect(rexRegistrationHref("e-1")).toBe("/settings/registrations?new=REX&entity=e-1");
    expect(rexRegistrationHref(null)).toBe("/settings/registrations?new=REX");
  });
});

describe("preferential certificates, http and mock", () => {
  async function firstLine() {
    const lines = await shipmentsApi.listLines(SID);
    return { id: lines[0].id, no: lines[0].line_no };
  }
  let lineId = "";
  const create = (formCode: string, criterion?: string) =>
    originCertificatesApi.create(SID, { kind: "preferential", form_code: formCode, form_name: formCode, agreement_code: "X", lines: [{ shipment_line_id: lineId, ...(criterion ? { origin_criterion: criterion } : {}) }] }, "k");

  it("ac8_http_and_mock_agree: forms carry criteria and self_certified, and the refusals read the same through both adapters", async () => {
    setApiMode("mock");
    const mockForms = await originCertificatesApi.forms(SID);
    expect(mockForms.length).toBeGreaterThan(2);
    for (const f of mockForms) {
      expect(Array.isArray(f.criteria)).toBe(true);
      expect(typeof f.self_certified).toBe("boolean");
    }
    expect(mockForms.some((f) => f.self_certified)).toBe(true);

    // mock: a code outside the form's list is refused with the line and the allowed codes; a different case is stored in the form's spelling
    const line = await firstLine();
    lineId = line.id;
    const refused = await create("IN-KR-CEPA", "ZZ").catch((e) => e);
    expect(criterionErrorOf(refused)).toEqual({ code: "origin_criterion_unknown", lineNo: line.no, allowed: ["WO", "CTH", "RVC35"] });
    const stored = await create("IN-KR-CEPA", "cth");
    expect(stored.lines[0].origin_criterion).toBe("CTH");
    // no criterion on a certificate form: left empty for the worksheet
    expect((await create("IN-KR-CEPA")).lines[0].origin_criterion).toBeNull();

    // mock: a statement needs a REX registration, then a criterion on every line
    const noRex = await create("REX-EU", "P").catch((e) => e);
    expect(isRexRequired(noRex)).toBe(true);
    await registrationsMock.create({ type_code: "REX", number: "INREX00000123", country: "IN", print_on_documents: true });
    const noCriterion = await create("REX-EU").catch((e) => e);
    expect(criterionErrorOf(noCriterion)).toMatchObject({ code: "origin_criterion_required", lineNo: line.no });
    expect((await create("REX-EU", "P")).form_code).toBe("REX-EU");

    // http: the same forms come back unchanged, and a problem body carrying the same details reads the same
    setApiMode("http");
    const release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    const stub = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": status >= 400 ? "application/problem+json" : "application/json" } })));
    stub(200, mockForms);
    expect(await originCertificatesApi.forms(SID)).toEqual(mockForms);
    stub(422, { ...(refused.problem as object) });
    const viaHttp = await create("IN-KR-CEPA", "ZZ").catch((e) => e);
    expect(criterionErrorOf(viaHttp)).toEqual(criterionErrorOf(refused));
    stub(422, { ...(noRex.problem as object) });
    expect(isRexRequired(await create("REX-EU", "P").catch((e) => e))).toBe(true);
    release();
  });
});
