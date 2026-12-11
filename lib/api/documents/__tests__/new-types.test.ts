import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me/mock";
import { setMockHome } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi as api, resetDocumentsMock, type BuiltinTemplate } from "@/lib/api/documents";
import { packRefusal } from "../mock/pack";
import { SHIPMENTS } from "../mock/world";
import { COMPOSE_TYPES, PACK_DOC_TYPES, PACK_REFUSALS, composeSubject, fixHref, offeredTypes, purposeFor, typePurposes } from "@/lib/api/documents/logic";

const IN_ONLY = ["EVD", "CB_AUTH", "AD_LETTER"];
const EVERYWHERE = ["CUSTOMS_INV", "SLI", "NON_HAZ", "NWPD"];
const types = (list: readonly { type: string }[]) => list.map((c) => c.type);

beforeEach(() => {
  setApiMode("mock");
  resetDocumentsMock();
  resetMockGates();
  setMockHome({ country: "IN" });
  setCurrentDemo(null);
});
afterEach(() => {
  setMockHome({ country: "IN" });
  setCurrentDemo(null);
  setApiMode(null);
  vi.unstubAllGlobals();
});

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected the call to fail");
}

describe("the seven new shipment documents", () => {
  it("ac1_offered_types_by_country: the country decides which pack documents are offered", async () => {
    const builtins = await api.builtinTemplates();
    const existing = COMPOSE_TYPES.filter((c) => !PACK_DOC_TYPES.includes(c.type));
    // COMPOSE_TYPES lists the seven after DGD, from a shipment
    expect(types(COMPOSE_TYPES).slice(types(COMPOSE_TYPES).indexOf("DGD") + 1, types(COMPOSE_TYPES).indexOf("DGD") + 8)).toEqual(["CUSTOMS_INV", "SLI", "NON_HAZ", "NWPD", "EVD", "CB_AUTH", "AD_LETTER"]);
    expect(PACK_DOC_TYPES.every((t) => composeSubject(t) === "shipment")).toBe(true);
    // the mock built-ins say which countries each is for
    expect(builtins.filter((b) => IN_ONLY.includes(b.document_type_code)).every((b) => b.countries?.join() === "IN")).toBe(true);
    expect(builtins.filter((b) => EVERYWHERE.includes(b.document_type_code)).every((b) => b.countries == null)).toBe(true);

    expect(types(offeredTypes(COMPOSE_TYPES, builtins, "IN"))).toEqual(types(COMPOSE_TYPES));
    const de = types(offeredTypes(COMPOSE_TYPES, builtins, "DE"));
    expect(de).toEqual(expect.arrayContaining(EVERYWHERE));
    expect(de.filter((t) => IN_ONLY.includes(t))).toEqual([]);
    expect(de).toHaveLength(existing.length + 4);
    // lower-case country codes still match
    expect(types(offeredTypes(COMPOSE_TYPES, builtins, "in"))).toContain("AD_LETTER");
  });

  it("ac1_offered_types_by_country: loading, failed, unknown country and older backends show no more than the existing types", async () => {
    const builtins = await api.builtinTemplates();
    const existing = types(COMPOSE_TYPES.filter((c) => !PACK_DOC_TYPES.includes(c.type)));
    expect(types(offeredTypes(COMPOSE_TYPES, undefined, "IN"))).toEqual(existing);
    expect(types(offeredTypes(COMPOSE_TYPES, null, "IN"))).toEqual(existing);
    // home country unknown: the types for every country, not the country-bound ones
    const unknown = types(offeredTypes(COMPOSE_TYPES, builtins, undefined));
    expect(unknown).toEqual(expect.arrayContaining(EVERYWHERE));
    expect(unknown.filter((t) => IN_ONLY.includes(t))).toEqual([]);
    // a type with no built-in (backend older than the frontend) is hidden
    const older: BuiltinTemplate[] = builtins.filter((b) => b.document_type_code !== "SLI");
    expect(types(offeredTypes(COMPOSE_TYPES, older, "IN"))).not.toContain("SLI");
    expect(types(offeredTypes(COMPOSE_TYPES, older, "IN"))).toContain("NWPD");
  });

  it("ac2_purpose_only_for_ad_letter: only the AD bank letter takes a purpose, and the API's list wins", () => {
    expect(typePurposes("AD_LETTER")).toEqual(["bill_submission", "irm_realisation", "edpms_closure"]);
    expect(typePurposes("AD_LETTER", { purposes: ["bill_submission", "edpms_closure"] })).toEqual(["bill_submission", "edpms_closure"]);
    expect(typePurposes("AD_LETTER", { purposes: [] })).toHaveLength(3);
    expect(typePurposes("AD_LETTER", { purposes: "nope" })).toHaveLength(3);
    for (const t of ["CI", "EVD", "SLI", "CB_AUTH"]) expect(typePurposes(t, { purposes: ["x"] })).toEqual([]);
    expect(purposeFor("AD_LETTER", "irm_realisation")).toBe("irm_realisation");
    expect(purposeFor("AD_LETTER", "")).toBeUndefined();
    expect(purposeFor("EVD", "irm_realisation")).toBeUndefined();
    expect(purposeFor("CI", "bill_submission")).toBeUndefined();
  });

  it("links each refusal to the screen that fixes it", () => {
    expect(fixHref("parties", "s 1")).toBe("/shipments/s%201/parties");
    expect(fixHref("cargo", "s1")).toBe("/shipments/s1/cargo");
    expect(fixHref("customs", "s1")).toBe("/shipments/s1/customs");
    expect(fixHref("irm", "s1")).toBe("/payments/realisation/irm");
    expect(fixHref("dg", "s1")).toBe("/shipments/s1/dg-declaration");
    // where each refusal is fixed
    expect(PACK_REFUSALS).toMatchObject({ packing_material_required: "parties", dangerous_goods_present: "dg", no_remittance_allocated: "irm", shipping_bill_required: "customs", forwarder_required: "parties", customs_broker_required: "parties" });
  });

  it("ac5_http_and_mock_agree: the http adapter sends purpose only when the request carries it", async () => {
    setApiMode("http");
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        bodies.push({ path: new URL(url).pathname, body: JSON.parse(init.body as string) });
        return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    const ship = ids.shipment("EXP-0409");
    await api.generate({ type: "AD_LETTER", shipment_id: ship, purpose: "irm_realisation", ai_assist: false }, { idempotencyKey: "k1" });
    await api.generate({ type: "NWPD", shipment_id: ship, ai_assist: false }, { idempotencyKey: "k2" });
    await api.preview({ type: "AD_LETTER", shipment_id: ship, purpose: "bill_submission", ai_assist: false });
    expect(bodies).toEqual([
      { path: "/api/v1/documents/generate", body: { type: "AD_LETTER", shipment_id: ship, purpose: "irm_realisation", ai_assist: false } },
      { path: "/api/v1/documents/generate", body: { type: "NWPD", shipment_id: ship, ai_assist: false } },
      { path: "/api/v1/documents/generate/preview", body: { type: "AD_LETTER", shipment_id: ship, purpose: "bill_submission", ai_assist: false } },
    ]);
  });

  it("ac5_http_and_mock_agree: the mock drafts each new type from a synthetic shipment and prints the purpose", async () => {
    const ship = ids.shipment("EXP-0409");
    const typeNames = new Map((await api.documentTypes()).map((t) => [t.code, t.name]));
    for (const type of EVERYWHERE.concat(["EVD", "CB_AUTH"])) {
      const gen = await api.generate({ type: type as never, shipment_id: ship, ai_assist: false });
      expect(gen).toMatchObject({ document_type_code: type, shipment_id: ship });
      expect(typeNames.get(type)).toBeTruthy();
      expect(typeNames.get(type)).not.toBe(type);
    }
    const letter = await api.generate({ type: "AD_LETTER", shipment_id: ship, purpose: "irm_realisation", ai_assist: false });
    expect(letter.document_type_code).toBe("AD_LETTER");
    expect(await api.preview({ type: "AD_LETTER", shipment_id: ship, purpose: "edpms_closure", ai_assist: false })).toContain("Letter to the AD bank");
  });

  it("ac5_http_and_mock_agree: the mock refuses a purpose the way the API does", async () => {
    const ship = ids.shipment("EXP-0409");
    const missing = await fails(api.generate({ type: "AD_LETTER", shipment_id: ship, ai_assist: false }));
    expect(missing).toMatchObject({ status: 422, code: "purpose_required" });
    expect(missing.problem.details?.purposes).toEqual(["bill_submission", "irm_realisation", "edpms_closure"]);
    const unknown = await fails(api.generate({ type: "AD_LETTER", shipment_id: ship, purpose: "other", ai_assist: false }));
    expect(unknown).toMatchObject({ status: 422, code: "purpose_unknown" });
    const unsupported = await fails(api.generate({ type: "CI", shipment_id: ship, purpose: "bill_submission", ai_assist: false }));
    expect(unsupported).toMatchObject({ status: 422, code: "purpose_not_supported" });
    expect((await fails(api.preview({ type: "AD_LETTER", shipment_id: ship, ai_assist: false }))).code).toBe("purpose_required");
  });

  it("ac3_error_sentences_and_links: the mock answers each refusal from a synthetic shipment", async () => {
    const draft = (type: string, ref: string, purpose?: string) => api.generate({ type: type as never, shipment_id: ids.shipment(ref), ...(purpose ? { purpose } : {}), ai_assist: false });
    expect((await fails(draft("SLI", "EXP-0430"))).code).toBe("forwarder_required");
    expect((await fails(draft("NWPD", "EXP-0430"))).code).toBe("packing_material_required");
    expect((await fails(draft("NON_HAZ", "EXP-0421"))).code).toBe("dangerous_goods_present");
    expect((await fails(draft("CB_AUTH", "EXP-0418"))).code).toBe("customs_broker_required");
    expect((await fails(draft("AD_LETTER", "EXP-0418", "bill_submission"))).code).toBe("shipping_bill_required");
    expect((await fails(draft("AD_LETTER", "EXP-0418", "edpms_closure"))).code).toBe("shipping_bill_required");
    expect((await fails(draft("AD_LETTER", "EXP-0430", "irm_realisation"))).code).toBe("no_remittance_allocated");
  });

  it("ac3_error_sentences_and_links: the mock's refusals come from the shipment's own data", async () => {
    const spec = (ref: string) => SHIPMENTS.find((s) => s.ref === ref)!;
    // the demo shipments that lack nothing are drafted
    for (const [type, ref] of [["SLI", "EXP-0409"], ["NWPD", "EXP-0421"], ["NON_HAZ", "EXP-0430"], ["CB_AUTH", "EXP-0409"], ["CUSTOMS_INV", "EXP-0430"]] as const) {
      expect(packRefusal(spec(ref), type), `${type} ${ref}`).toBeNull();
    }
    expect(spec("EXP-0430")).toMatchObject({ carrier: null, packing_material: null });
    expect(spec("EXP-0421").lines.some((l) => l.dg)).toBe(true);
    expect(packRefusal(spec("EXP-0409"), "AD_LETTER", "bill_submission")).toBeNull();
    expect(packRefusal(spec("EXP-0409"), "AD_LETTER", "irm_realisation")).toBeNull();
    // a synthetic shipment that lacks each thing
    const base = spec("EXP-0409");
    expect(packRefusal({ ...base, carrier: null, forwarder: null }, "SLI")).toBe("forwarder_required");
    expect(packRefusal({ ...base, carrier: null, forwarder: "Kuehne" }, "SLI")).toBeNull();
    expect(packRefusal({ ...base, lines: [{ ...base.lines[0], amount: "" }] }, "CUSTOMS_INV")).toBe("unvalued_lines");
    expect(packRefusal({ ...base, packing_material: "bulk" }, "NWPD")).toBe("packing_material_required");
    expect(packRefusal({ ...base, customs_broker: null }, "CB_AUTH")).toBe("customs_broker_required");
    expect(packRefusal({ ...base, shipping_bill: null }, "AD_LETTER", "edpms_closure")).toBe("shipping_bill_required");
    expect(packRefusal({ ...base, remittance_allocated: false }, "AD_LETTER", "irm_realisation")).toBe("no_remittance_allocated");
  });

  it("a company outside India is refused the India-only documents, before anything about the purpose", async () => {
    setMockHome({ country: "DE" });
    const ship = ids.shipment("EXP-0409");
    const e = await fails(api.generate({ type: "EVD", shipment_id: ship, purpose: "bill_submission", ai_assist: false }));
    expect(e.code).toBe("doc_type_not_offered");
    for (const type of IN_ONLY) {
      const e = await fails(api.generate({ type: type as never, shipment_id: ship, ...(type === "AD_LETTER" ? { purpose: "bill_submission" } : {}), ai_assist: false }));
      expect(e).toMatchObject({ status: 422, code: "doc_type_not_offered" });
    }
    expect((await api.generate({ type: "SLI", shipment_id: ship, ai_assist: false })).document_type_code).toBe("SLI");
    const builtins = await api.builtinTemplates();
    expect(builtins.some((b) => b.document_type_code === "EVD")).toBe(true);
  });
});
