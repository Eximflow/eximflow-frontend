import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { callOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import { subscribeMockStream } from "@/lib/api/stream/mock";
import type { StreamEvent } from "@/lib/api/stream/types";
import { customsApi } from "../adapter";
import { PARTY, docId, sid, uid } from "../directory";
import { DECLARATION_IDS } from "../fixtures";
import { issuesFromError } from "../logic";
import { customsMock as api, resetCustomsDb } from "../mock";
import { todayIso } from "../mock-support";
import { gstinCheckChar } from "../packs";
import type { DeclarationCreate } from "../types";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error("expected the call to fail");
}

const TODAY = todayIso();

function newSb(o: Partial<DeclarationCreate> = {}): DeclarationCreate {
  return {
    shipment_id: sid("sh", 8),
    type_code: "SHIPPING_BILL",
    number: "4511204",
    declaration_date: TODAY,
    customs_office: "INNSA1",
    currency: "EUR",
    value: "189200.00",
    exchange_rate: "90.40",
    data: { sb_type: "drawback", igst_status: "lut", lut_arn: "AD270326001234X", gstin: `27AAACM4471K1Z${gstinCheckChar("27AAACM4471K1Z")}` },
    lines: [{ description: "Paracetamol API", tariff_code: "29242930", quantity: "12000", quantity_unit: "KGS", value: "189200.00", data: { scheme_code: "19", rodtep: true, drawback: true, drawback_serial_no: "2924B" } }],
    ...o,
  };
}

beforeEach(() => {
  resetCustomsDb();
  setCurrentDemo(null);
});
afterEach(() => {
  setCurrentDemo(null);
  setApiMode(null);
});

describe("declaration types (pack metadata)", () => {
  it("serves each pack's declarations with the customs currency", async () => {
    expect((await api.declarationTypes({})).map((t) => t.code)).toEqual(["SHIPPING_BILL", "BILL_OF_ENTRY"]);
    const us = await api.declarationTypes({ country: "US", direction: "export" });
    expect(us.map((t) => [t.code, t.system, t.base_currency])).toEqual([["EEI", "ACE", "USD"]]);
    const de = await api.declarationTypes({ country: "DE", direction: "export" });
    expect(de.map((t) => t.name)).toEqual(["Export declaration (MRN / EAD)", "Exit summary declaration"]);
    expect(de[0].base_currency).toBe("EUR");
    expect((await api.declarationTypes({ country: "PL" }))[0].base_currency).toBe("PLN");
    expect((await api.declarationTypes({ country: "ZZ" })).map((t) => t.code)).toEqual(["EXPORT_DECLARATION", "IMPORT_DECLARATION"]);
    setCurrentDemo("demo_owner", "org_demo_nordhafen");
    expect((await api.declarationTypes({}))[0].code).toBe("EXPORT_DECLARATION");
  });
});

describe("declarations: register and record", () => {
  it("lists newest first with filters", async () => {
    const all = await api.list({});
    expect(all.items).toHaveLength(11);
    expect((await api.list({ status: "filed" })).items.map((d) => d.number).sort()).toEqual(["26DE852100004417E3", "4502917"]);
    expect((await api.list({ type: "eei" })).items).toHaveLength(1);
    expect((await api.list({ country: "IN" })).items).toHaveLength(9);
    expect((await api.list({ shipment_id: sid("sh", 1) })).items[0].shipment_ref).toBe("EXP-0418");
  });

  it("reads facts, event names and warnings", async () => {
    const sb = await api.get(DECLARATION_IDS.sb0418);
    expect(sb.facts).toMatchObject({ leo_granted: true, egm_filed: true, rodtep_claimed: true });
    expect(sb.events!.map((e) => e.kind_name)).toEqual(["Let export order (LEO)", "Export general manifest (EGM) filed"]);
    expect((await api.get(DECLARATION_IDS.sb0421)).warnings![0].code).toBe("number_unusual");
  });
});

describe("declarations: create (CUS-04/06/07)", () => {
  it("files a valid shipping bill and tells the shipment", async () => {
    const events: StreamEvent[] = [];
    const off = subscribeMockStream((e) => events.push(e));
    const d = await api.create(newSb());
    off();
    expect(d).toMatchObject({ status: "filed", country: "IN", base_currency: "INR", base_value: "17103680.00", value_basis: "FOB", type_name: "Shipping bill", shipment_ref: "EXP-0415" });
    expect(events.map((e) => e.type)).toEqual(["customs_declaration.created", "shipment.updated"]);
  });

  it("keeps a draft until the number and date are known", async () => {
    const d = await api.create(newSb({ number: null, declaration_date: null }));
    expect(d.status).toBe("draft");
    expect((await fails(api.addEvent(d.id, { kind: "leo", date: TODAY }))).code).toBe("declaration_not_filed");
  });

  it("refuses with every issue at once", async () => {
    const err = await fails(api.create(newSb({ customs_office: null, data: { sb_type: "drawback", igst_status: "lut" }, lines: [{ description: "x", tariff_code: "29", data: { scheme_code: "03" } }] })));
    expect(err.code).toBe("declaration_invalid");
    expect(issuesFromError(err).map((i) => i.code)).toEqual(["office_required", "tariff_code"]);
  });

  it("checks the type, the direction, the shipment and the number", async () => {
    expect((await fails(api.create(newSb({ type_code: "EEI" })))).code).toBe("declaration_type_unknown");
    expect((await fails(api.create(newSb({ type_code: "BILL_OF_ENTRY" })))).code).toBe("declaration_direction");
    expect((await fails(api.create(newSb({ shipment_id: uid("nope") })))).code).toBe("shipment_not_found");
    expect((await fails(api.create(newSb({ shipment_id: sid("sh", 4) })))).code).toBe("shipment_closed");
    await api.create(newSb());
    expect((await fails(api.create(newSb()))).code).toBe("declaration_number_taken");
  });

  it("files a US EEI and an EU export declaration from their own packs", async () => {
    const eei = await api.create({ shipment_id: sid("sh", 13), type_code: "EEI", number: "X20261202000001", declaration_date: TODAY, currency: "USD", value: "1200.00", data: {}, lines: [] });
    expect(eei).toMatchObject({ country: "US", base_currency: "USD", exchange_rate: "1", base_value: "1200.00", status: "filed" });
    expect((await fails(api.create({ shipment_id: sid("sh", 14), type_code: "EXPORT_DECLARATION", currency: "USD", value: "100.00", data: {}, lines: [] }))).problem.details).toMatchObject({ issues: [{ field: "exchange_rate", code: "rate_required" }] });
    const mrn = await api.create({ shipment_id: sid("sh", 14), type_code: "EXPORT_DECLARATION", currency: "EUR", value: "100.00", data: {}, lines: [] });
    expect(mrn).toMatchObject({ country: "DE", base_currency: "EUR", base_value: "100.00" });
    expect(mrn.status).toBe("draft");
    expect((await fails(api.create({ shipment_id: sid("sh", 14), type_code: "EXPORT_DECLARATION", currency: "USD", value: "100.00", data: { mrn_office: "x" } }))).code).toBe("declaration_invalid");
  });
});

describe("declarations: edit, events, cancel", () => {
  it("edits with If-Match, merging data (null removes) and recomputing status", async () => {
    const d = await api.get(DECLARATION_IDS.sb0412);
    expect((await fails(api.update(d.id, { number: "4521109" }, d.version))).code).toBe("declaration_invalid");
    const filed = await api.update(d.id, { number: "4521109", declaration_date: TODAY, data: { lut_arn: null, igst_status: "bond" } }, d.version);
    expect(filed.status).toBe("filed");
    expect(filed.data).not.toHaveProperty("lut_arn");
    expect((await fails(api.update(d.id, { notes: "x" }, d.version))).kind).toBe("precondition_failed");
  });

  it("records LEO then EGM and moves the regulatory facts", async () => {
    const d = await api.get(DECLARATION_IDS.sb0409);
    expect((await fails(api.addEvent(d.id, { kind: "egm", date: TODAY, ref: "1" }))).code).toBe("not_cleared");
    expect((await fails(api.addEvent(d.id, { kind: "seal", date: TODAY }))).problem.details).toMatchObject({ code: "event_kind_unknown", allowed: ["leo", "egm", "amendment"] });
    expect((await fails(api.addEvent(d.id, { kind: "leo", date: "2000-01-01" }))).code).toBe("event_before_declaration");
    const cleared = await api.addEvent(d.id, { kind: "LEO", date: TODAY });
    expect(cleared).toMatchObject({ status: "cleared", cleared_on: TODAY, facts: { leo_granted: true } });
    expect((await fails(api.addEvent(d.id, { kind: "leo", date: TODAY }))).code).toBe("already_cleared");
    expect((await fails(api.addEvent(d.id, { kind: "egm", date: TODAY }))).code).toBe("event_ref_required");
    const exited = await api.addEvent(d.id, { kind: "egm", date: TODAY, ref: "2270015" });
    expect(exited).toMatchObject({ status: "completed", exit_ref: "2270015", facts: { egm_filed: true } });
    expect((await fails(api.update(d.id, { number: "4502918" }, exited.version))).code).toBe("declaration_cleared");
    expect((await api.update(d.id, { notes: "EGM confirmed by the line." }, exited.version)).notes).toBe("EGM confirmed by the line.");
  });

  it("cancels before clearance only", async () => {
    const filed = await api.get(DECLARATION_IDS.sb0409);
    const cancelled = await api.cancel(filed.id, "Filed against the wrong invoice.", filed.version);
    expect(cancelled).toMatchObject({ status: "cancelled", cancel_reason: "Filed against the wrong invoice." });
    expect((await fails(api.update(filed.id, { notes: "x" }, cancelled.version))).code).toBe("declaration_cancelled");
    const cleared = await api.get(DECLARATION_IDS.sb0421);
    expect((await fails(api.cancel(cleared.id, "x", cleared.version))).code).toBe("declaration_cleared");
  });
});

describe("broker job and checklist (CUS-02/03)", () => {
  it("answers an empty job at version 0 and creates it with If-Match W/\"0\"", async () => {
    const empty = await api.job(sid("sh", 11));
    expect(empty).toMatchObject({ exists: false, version: 0, declarations: [] });
    expect((await fails(api.saveJob(sid("sh", 11), { broker_id: PARTY["elbe-forwarding"] }, 1))).kind).toBe("precondition_failed");
    const job = await api.saveJob(sid("sh", 11), { broker_id: PARTY["elbe-forwarding"], broker_job_ref: "ELF-1", charges: [{ description: "Agency", currency: "EUR", amount: 65, tax_amount: "12.35" }], documents_sent: [] }, 0);
    expect(job).toMatchObject({ exists: true, version: 1, broker_name: "Demo Elbe Logistics & Forwarding GmbH", charge_totals: [{ currency: "EUR", amount: "65.00", tax_amount: "12.35" }] });
  });

  it("checks the broker and the documents", async () => {
    const job = await api.job(sid("sh", 1));
    expect((await fails(api.saveJob(sid("sh", 1), { broker_id: PARTY["harbour-bank"] }, job.version))).code).toBe("broker_role");
    expect((await fails(api.saveJob(sid("sh", 1), { broker_id: PARTY["old-cha"] }, job.version))).code).toBe("broker_not_found");
    expect((await fails(api.saveJob(sid("sh", 1), { documents_sent: [{ document_id: uid("x"), sent_on: TODAY, via: "email" }] }, job.version))).code).toBe("document_not_found");
    expect((await fails(api.saveJob(sid("sh", 4), {}, 0))).code).toBe("shipment_closed");
  });

  it("supersedes a pending version, decides only the latest, once", async () => {
    const job = await api.job(sid("sh", 7));
    expect(job.checklist_status).toBe("pending");
    const v2 = await api.addChecklist(sid("sh", 7), { file: new Blob(["pdf"]), fileName: "Checklist v2.pdf", note: "Corrected FOB" });
    expect(v2).toMatchObject({ version_no: 2, status: "pending", file_name: "Checklist v2.pdf" });
    expect((await api.job(sid("sh", 7))).checklists.map((c) => c.status)).toEqual(["superseded", "pending"]);
    expect((await fails(api.decideChecklist(sid("sh", 7), 1, { decision: "approve" }))).code).toBe("checklist_not_latest");
    const returned = await api.decideChecklist(sid("sh", 7), 2, { decision: "return", corrections: [{ field: "FOB value", expected: "45200.00", found: "47000.00" }], note: "Please fix" });
    expect(returned).toMatchObject({ status: "returned", corrections: [{ field: "FOB value", expected: "45200.00", found: "47000.00", note: null }] });
    expect((await fails(api.decideChecklist(sid("sh", 7), 2, { decision: "approve" }))).code).toBe("checklist_decided");
    expect((await fails(api.addChecklist(sid("sh", 7), { document_id: docId(7, "CUSTOMS_CHECKLIST") }))).code).toBe("checklist_duplicate");
    expect((await fails(api.addChecklist(sid("sh", 7), {}))).code).toBe("checklist_source");
  });

  it("a newer version makes the older one undecidable", async () => {
    await api.addChecklist(sid("sh", 8), { document_id: docId(8, "CI") });
    await api.addChecklist(sid("sh", 8), { document_id: docId(8, "COA") });
    expect((await fails(api.decideChecklist(sid("sh", 8), 1, { decision: "approve" }))).code).toBe("checklist_not_latest");
    expect((await api.job(sid("sh", 8))).checklists.map((c) => c.status)).toEqual(["superseded", "pending"]);
  });
});

describe("customs: permissions and the operation layer", () => {
  it("a viewer can read but not record", async () => {
    setCurrentDemo("demo_viewer");
    expect((await api.list({})).items.length).toBe(11);
    expect((await fails(api.create(newSb()))).kind).toBe("forbidden");
  });

  it("serves the typed operations, including the multipart checklist upload", async () => {
    setApiMode("mock");
    void customsApi;
    const form = new FormData();
    form.append("file", new File(["%PDF"], "Shah checklist v2.pdf"));
    form.append("note", "From the CHA portal");
    const c = await callOp("add_customs_checklist", { path: { shipment_id: sid("sh", 7) }, form });
    expect(c).toMatchObject({ version_no: 2, file_name: "Shah checklist v2.pdf", note: "From the CHA portal" });
    const d = await callOp("get_customs_declaration", { path: { customs_declaration_id: DECLARATION_IDS.eei0007 } });
    expect((await fails(callOp("transition_customs_declaration", { path: { customs_declaration_id: d.id }, body: { to: "cancelled", reason: "x" } }))).kind).toBe("precondition_required");
  });
});
