import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, ConflictError, etagFor } from "@/lib/api/core";
import { callOp } from "@/lib/api/core/ops";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi as api, resetDocumentsMock, settleMockExtractions } from "@/lib/api/documents";
import { documentEtag } from "@/lib/api/documents/logic";
import { listMockApprovals } from "@/lib/api/documents/mock/state";

beforeEach(() => {
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo(null);
});
afterEach(() => setCurrentDemo(null));

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected the call to fail");
}

const S = (ref: string) => ids.shipment(ref);
const D = (key: string) => ids.document(key);
const pdf = (name = "scan.pdf", size = 120_000, type = "application/pdf") => new File([new Uint8Array(size)], name, { type });

describe("catalogues", () => {
  it("serves document types and canonical fields", async () => {
    const types = await api.documentTypes();
    expect(types.find((t) => t.code === "CI")).toMatchObject({ we_generate: true, category: "commercial" });
    expect(types.find((t) => t.code === "BL_DRAFT")?.expected_fields).toContain("consignee.text");
    expect((await api.canonicalFields()).find((f) => f.key === "goods.hs_code")).toMatchObject({ is_high_stakes: true, field_group: "goods" });
  });
});

describe("documents list and detail (DOC-01, DOC-05)", () => {
  it("lists current versions newest first, from eight shipments in many countries", async () => {
    const page = await api.list({}, { limit: 200 });
    expect(page.items.length).toBeGreaterThan(40);
    expect(page.items.some((d) => d.id === D("0409-bl-draft-v1"))).toBe(false);
    const sorted = [...page.items].sort((a, b) => b.created_at.localeCompare(a.created_at));
    expect(page.items.map((d) => d.id)).toEqual(sorted.map((d) => d.id));
    const withOld = await api.list({ include_superseded: true }, { limit: 200 });
    expect(withOld.items.some((d) => d.id === D("0409-bl-draft-v1"))).toBe(true);
  });

  it("filters by shipment, type and status, and pages with a cursor", async () => {
    const mine = await api.list({ shipment_id: S("EXP-0409") }, { limit: 200 });
    expect(mine.items.every((d) => d.shipment_id === S("EXP-0409"))).toBe(true);
    expect((await api.list({ document_type_code: "BL" }, { limit: 200 })).items.every((d) => d.document_type_code === "BL")).toBe(true);
    expect((await api.list({ status: "discrepancy" }, { limit: 200 })).items.map((d) => d.document_type_code).sort()).toEqual(["CI", "INSP"]);
    const first = await api.list({}, { limit: 5 });
    expect(first.next_cursor).toBe("5");
    const second = await api.list({}, { limit: 5, cursor: first.next_cursor });
    expect(second.items[0].id).not.toBe(first.items[0].id);
  });

  it("gets a document with its pages and every version", async () => {
    const d = await api.get(D("0409-bl-draft"));
    expect(d.pages).toHaveLength(2);
    expect(d.pages[0].image_url).toMatch(/^data:image\/svg\+xml/);
    expect(d.versions.map((v) => [v.version, v.is_current])).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(d.current_version_id).toBe(D("0409-bl-draft"));
    expect((await fails(api.get("nope"))).kind).toBe("not_found");
  });
});

describe("upload (DOC-02)", () => {
  it("refuses other file types, files over 25 MB and a subject without its id", async () => {
    expect((await fails(api.upload({ file: pdf("a.zip", 10, "application/zip") }))).status).toBe(415);
    expect((await fails(api.upload({ file: pdf("big.pdf", 26 * 1024 * 1024) }))).kind).toBe("too_large");
    expect((await fails(api.upload({ file: pdf(), subject_type: "party", subject_id: null }))).kind).toBe("validation");
  });

  it("stores a received document, reads it with AI, and the fields appear", async () => {
    const doc = await api.upload({ file: pdf("BL_draft_EXP0430.pdf"), document_type_code: "BL_DRAFT", shipment_id: S("EXP-0430") });
    expect(doc).toMatchObject({ status: "draft", source: "received", version: 1, is_current: true });
    expect((await api.extraction(doc.id)).status).toBe("queued");
    settleMockExtractions();
    const run = await api.extraction(doc.id);
    expect(["needs_review", "succeeded"]).toContain(run.status);
    const fields = await api.fields(doc.id);
    expect(fields.summary.total).toBeGreaterThan(10);
    expect((await api.get(doc.id)).status).toBe("in_review");
  });

  it("a replacement becomes the next version of the same lineage", async () => {
    const v3 = await api.upload({ file: pdf(), replaces_document_id: D("0409-bl-draft") });
    expect(v3).toMatchObject({ version: 3, lineage_id: D("0409-bl-draft-v1"), document_type_code: "BL_DRAFT", supersedes_id: D("0409-bl-draft") });
    expect((await api.get(D("0409-bl-draft"))).is_current).toBe(false);
  });

  it("with AI reading off nothing is read: the person types the fields", async () => {
    setMockWorkspaceAi(false);
    const doc = await api.upload({ file: pdf(), document_type_code: "COA", shipment_id: S("EXP-0430") });
    expect((await api.extraction(doc.id)).status).toBe("skipped");
    const fields = await api.fields(doc.id);
    expect(fields.summary.total).toBe(0);
    expect(fields.missing.map((m) => m.key)).toContain("goods.description");
    const typed = await api.correctField(doc.id, "goods.description", null, { value: "Iron oxide red 130", reason: null });
    expect(typed).toMatchObject({ status: "corrected", value: "Iron oxide red 130", confidence: null, version: 1 });
    expect((await api.fields(doc.id)).missing.map((m) => m.key)).not.toContain("goods.description");
    expect((await fails(api.extract(doc.id))).kind).toBe("ai_disabled");
  });
});

describe("metadata, archive and review (DOC-02, DOC-05)", () => {
  it("needs If-Match (428), refuses a stale one (412), and bumps row_version", async () => {
    const d = await api.get(D("0409-bl-draft"));
    expect((await fails(api.update(d.id, { doc_number: "X" }, {}))).kind).toBe("precondition_required");
    const stale = await fails(api.update(d.id, { doc_number: "X" }, { ifMatch: etagFor(99) }));
    expect(stale).toBeInstanceOf(ConflictError);
    expect((stale as ConflictError).serverVersion).toBe(d.row_version);
    const saved = await api.update(d.id, { doc_number: "MAEU244870193-D2" }, { ifMatch: documentEtag(d) });
    expect(saved.row_version).toBe((d.row_version ?? 1) + 1);
  });

  it("refuses what a generated document's data decides, finalised documents and a second current document of a type", async () => {
    const ci = await api.get(D("0409-ci"));
    const gen = await fails(api.update(ci.id, { doc_number: "X" }, { ifMatch: documentEtag(ci) }));
    expect(gen.code).toBe("generated_document");
    const pl = await api.get(D("0409-pl"));
    expect((await fails(api.update(pl.id, { issuer_name: "X" }, { ifMatch: documentEtag(pl) }))).code).toBe("document_locked");
    const bl = await api.get(D("0409-bl-draft"));
    expect((await fails(api.update(bl.id, { document_type_code: "COA" }, { ifMatch: documentEtag(bl) }))).code).toBe("duplicate_document");
  });

  it("archives every version; refuses finalised documents and ones a waiting message attaches", async () => {
    expect((await fails(api.archive(D("0409-pl")))).code).toBe("document_locked");
    const dep = await fails(api.archive(D("0415-coo")));
    expect(dep.kind).toBe("has_dependents");
    expect(dep.dependents[0]).toMatchObject({ subject_type: "message", count: 1 });
    await api.archive(D("0409-bl-draft"));
    expect((await api.list({ shipment_id: S("EXP-0409"), document_type_code: "BL_DRAFT" })).items).toHaveLength(0);
    expect((await api.get(D("0409-bl-draft-v1"))).archived_at).not.toBeNull();
    const after = await api.get(D("0409-bl-draft"));
    expect((await fails(api.update(after.id, { doc_number: "Y" }, { ifMatch: documentEtag(after) }))).kind).toBe("archived");
  });

  it("sending back needs a reason; approving moves the shipment's checklist", async () => {
    expect((await fails(api.review(D("0425-awb"), { decision: "reject", reason: "" }))).kind).toBe("validation");
    const before = await api.requirements(S("EXP-0425"));
    expect(before.documents.find((d) => d.document_type_code === "AWB")?.status).toBe("in_review");
    await api.review(D("0425-awb"), { decision: "approve" });
    const after = await api.requirements(S("EXP-0425"));
    expect(after.documents.find((d) => d.document_type_code === "AWB")?.status).toBe("approved");
  });

  it("downloads through a short-lived URL", async () => {
    const url = await api.download(D("0402-bl"));
    expect(Date.parse(url.expires_at)).toBeGreaterThan(Date.now());
  });
});

describe("field review (DOC-05, DOC-13)", () => {
  it("summarises the BL draft's reading: four values to check, lowest the seal numbers", async () => {
    const f = await api.fields(D("0409-bl-draft"));
    expect(f.summary).toMatchObject({ total: 17, needs_review: 4, lowest_confidence: 0.62, lowest_confidence_field: "container.seals" });
    expect(f.groups.map((g) => g.group)).toEqual(["parties", "goods", "transport", "equipment"]);
  });

  it("confirm needs the field's version; correcting changes value and status", async () => {
    const f = (await api.fields(D("0409-bl-draft"))).groups.flatMap((g) => g.fields).find((x) => x.key === "goods.hs_code")!;
    expect((await fails(api.confirmField(D("0409-bl-draft"), f.key, null, {}))).kind).toBe("precondition_required");
    expect(await fails(api.confirmField(D("0409-bl-draft"), f.key, null, { ifMatch: etagFor(5) }))).toBeInstanceOf(ConflictError);
    const corrected = await api.correctField(D("0409-bl-draft"), f.key, null, { value: "3206.11", reason: "Per invoice" }, { ifMatch: etagFor(f.version) });
    expect(corrected).toMatchObject({ status: "corrected", value: "3206.11", version: 2 });
    const again = await api.confirmField(D("0409-bl-draft"), f.key, null, { ifMatch: etagFor(2) });
    expect(again.status).toBe("corrected");
    const seals = (await api.fields(D("0409-bl-draft"))).groups.flatMap((g) => g.fields).find((x) => x.key === "container.seals")!;
    expect((await api.confirmField(D("0409-bl-draft"), seals.key, null, { ifMatch: etagFor(seals.version) })).status).toBe("confirmed");
    expect((await fails(api.confirmField(D("0409-pl"), "x", null, { ifMatch: etagFor(1) }))).code).toBe("document_locked");
  });

  it("a running reading finishes; reading again keeps what a person confirmed", async () => {
    expect((await api.extraction(D("0418-bkg"))).status).toBe("running");
    settleMockExtractions();
    const f = (await api.fields(D("0418-bkg"))).groups.flatMap((g) => g.fields);
    expect(f.length).toBeGreaterThan(3);
    const vessel = f.find((x) => x.key === "transport.vessel")!;
    await api.correctField(D("0418-bkg"), vessel.key, null, { value: "SANTOS EXPRESS II", reason: null }, { ifMatch: etagFor(vessel.version) });
    const run = await api.extract(D("0418-bkg"));
    expect(run).toMatchObject({ status: "queued", trigger: "manual" });
    settleMockExtractions();
    const after = (await api.fields(D("0418-bkg"))).groups.flatMap((g) => g.fields).find((x) => x.key === "transport.vessel")!;
    expect(after).toMatchObject({ value: "SANTOS EXPRESS II", status: "corrected" });
  });

  it("generated documents aren't read by AI", async () => {
    expect((await fails(api.extract(D("0430-ci")))).code).toBe("not_generated");
  });

  it("thresholds: 0.50–0.99 by hand, settings:manage, calibration from labelled examples", async () => {
    expect((await fails(api.setThreshold("goods.hs_code", { threshold: 0.3 }))).kind).toBe("validation");
    const t = await api.setThreshold("goods.marks", { threshold: "0.9", note: "Marks are often handwritten" });
    expect(t).toMatchObject({ threshold: "0.90", method: "manual", version: 1 });
    const examples = [...Array.from({ length: 40 }, () => ({ score: 0.96, correct: true })), ...Array.from({ length: 5 }, () => ({ score: 0.5, correct: false }))];
    const res = await api.calibrateThresholds({ examples: { "transport.vessel": examples, "goods.quantity": examples.slice(0, 3) }, min_support: 30, target_precision: 0.98 });
    expect(res.applied.map((a) => [a.field_key, a.threshold])).toEqual([["transport.vessel", "0.9600"]]);
    expect(Object.keys(res.skipped)).toEqual(["goods.quantity"]);
    setCurrentDemo("demo_ops");
    expect((await fails(api.setThreshold("goods.marks", { threshold: 0.9 }))).kind).toBe("forbidden");
  });
});

describe("generating documents (DOC-03)", () => {
  it("needs exactly one record, of the kind the type is drafted from", async () => {
    expect((await fails(api.generate({ type: "CI" }))).code).toBe("subject_required");
    expect((await fails(api.generate({ type: "CI", shipment_id: S("EXP-0430"), sales_order_id: "x" }))).code).toBe("one_subject");
    expect((await fails(api.generate({ type: "PI", shipment_id: S("EXP-0430") }))).code).toBe("wrong_subject");
    expect((await fails(api.generate({ type: "CI", shipment_id: "nope" }))).kind).toBe("not_found");
  });

  it("a finalised document is revised, not drafted again", async () => {
    expect((await fails(api.generate({ type: "PL", shipment_id: S("EXP-0409") }))).code).toBe("document_locked");
  });

  it("drafts a new type with the next number, checks it and proposes it for finalising", async () => {
    const before = listMockApprovals().length;
    const gen = await api.generate({ type: "DGD", shipment_id: S("EXP-0409") });
    expect(gen).toMatchObject({ status: "proposed", document_version: 1, locale: "en", approval_status: "pending" });
    expect(gen.doc_number).toMatch(/^DGD\/\d{4}\/\d{4}$/);
    expect(listMockApprovals()).toHaveLength(before + 1);
    expect(listMockApprovals().at(-1)).toMatchObject({ action_type: "finalize_document", status: "pending" });
    expect((await api.get(gen.document_id)).status).toBe("in_review");
  });

  it("drafting an unfinalised type again makes a new version with the same number", async () => {
    const gen = await api.generate({ type: "CI", shipment_id: S("EXP-0430") });
    expect(gen).toMatchObject({ doc_number: "INV/0430/26", document_version: 2, locale: "es" });
    expect((await api.get(D("0430-ci"))).is_current).toBe(false);
    expect((await api.generated(ids.generatedOf(D("0430-ci"))!)).status).toBe("superseded");
  });

  it("prints in the buyer's language: a Brazilian buyer in Portuguese, the German buyer in English (their variant)", async () => {
    expect((await api.generate({ type: "CI", shipment_id: S("EXP-0418") })).locale).toBe("pt");
    expect((await api.generate({ type: "CI", shipment_id: S("EXP-0409") })).locale).toBe("en");
  });

  it("checks an explicit template's type and switch", async () => {
    expect((await fails(api.generate({ type: "CI", shipment_id: S("EXP-0430"), template_id: ids.template("pl-en") }))).kind).toBe("validation");
    expect((await fails(api.generate({ type: "COO", shipment_id: S("EXP-0415"), template_id: ids.template("coo-ar") }))).code).toBe("template_inactive");
  });

  it("AI assist suggests from the LC when Document drafting is on, and drafts from records only when off", async () => {
    const on = await api.generate({ type: "DRAFT", shipment_id: S("EXP-0409"), ai_assist: true });
    expect(on.ai_explanation).toMatch(/45A/);
    expect(on.ai_run_id).not.toBeNull();
    setMockWorkspaceAi(false);
    const off = await api.generate({ type: "DRAFT", shipment_id: S("EXP-0430"), ai_assist: true });
    expect(off).toMatchObject({ ai_run_id: null, ai_explanation: "AI suggestion unavailable; drafted from your records only." });
  });

  it("the same Idempotency-Key drafts once", async () => {
    const a = await api.generate({ type: "DGD", shipment_id: S("EXP-0430") }, { idempotencyKey: "k1" });
    const b = await api.generate({ type: "DGD", shipment_id: S("EXP-0430") }, { idempotencyKey: "k1" });
    expect(b.id).toBe(a.id);
  });

  it("a viewer can't draft", async () => {
    setCurrentDemo("demo_viewer");
    expect((await fails(api.generate({ type: "DGD", shipment_id: S("EXP-0430") }))).kind).toBe("forbidden");
  });

  it("previews HTML without storing anything", async () => {
    const count = (await api.list({}, { limit: 200 })).items.length;
    const html = await api.preview({ type: "CI", shipment_id: S("EXP-0418") });
    expect(html).toContain("Demo Paulista Química Ltda");
    expect(html).toContain("Comprador");
    expect(html).toContain("DRAFT");
    expect((await api.list({}, { limit: 200 })).items.length).toBe(count);
    expect(await api.generatedHtml(ids.generatedOf(D("0402-ci"))!)).not.toContain('class="draft"');
  });

  it("exports invoices and packing lists to Word or Excel only", async () => {
    expect((await api.exportGenerated(ids.generatedOf(D("0402-ci"))!, "xlsx")).type).toContain("spreadsheetml");
    expect((await fails(api.exportGenerated(ids.generatedOf(D("0409-si"))!, "docx"))).code).toBe("no_export");
  });
});

describe("the data editor, finalise and revise (DOC-04, DOC-06, DOC-07, DOC-08)", () => {
  it("shows master data, the person's change over it, and the finding it causes", async () => {
    const data = await api.data(D("0409-ci"));
    expect(data).toMatchObject({ status: "blocked", blocking_count: 1, locked: false, version: 1 });
    expect(data.overrides.map((o) => o.path)).toEqual(["master.consignee_lines"]);
    expect(data.findings[0]).toMatchObject({ rule_key: "consignee_matches_lc", severity: "blocking" });
    expect(data.locked_paths).toEqual(expect.arrayContaining(["master.bank", "master.totals", "master.lc"]));
    expect((await fails(api.data(D("0409-bl-draft")))).code).toBe("not_generated");
  });

  it("refuses denied, unknown and ill-typed paths, a missing or stale If-Match", async () => {
    const id = D("0409-ci");
    expect((await fails(api.updateData(id, { overrides: { "master.bank.iban": "X" } }, { ifMatch: etagFor(1) }))).code).toBe("override_path");
    expect((await fails(api.updateData(id, { overrides: { "master.nope": "X" } }, { ifMatch: etagFor(1) }))).code).toBe("override_unknown");
    expect((await fails(api.updateData(id, { overrides: { "master.consignee_lines": "one string" } }, { ifMatch: etagFor(1) }))).code).toBe("override_invalid");
    expect((await fails(api.updateData(id, { overrides: {} }, {}))).kind).toBe("precondition_required");
    expect(await fails(api.updateData(id, { overrides: {} }, { ifMatch: etagFor(4) }))).toBeInstanceOf(ConflictError);
  });

  it("finalising is refused while blocked; going back to master data clears the finding and it finalises", async () => {
    const id = D("0409-ci");
    expect((await fails(api.finalize(id))).code).toBe("blocking_discrepancy");
    const saved = await api.updateData(id, { overrides: {}, reason: "Back to the LC's consignee" }, { ifMatch: etagFor(1) });
    expect(saved).toMatchObject({ status: "proposed", blocking_count: 0, version: 2 });
    expect(saved.history[0]).toMatchObject({ path: "master.consignee_lines", reason: "Back to the LC's consignee" });
    expect((await api.get(id)).status).toBe("in_review");
    const res = await api.finalize(id);
    expect(res.document).toMatchObject({ status: "issued", locked_at: expect.any(String) });
    expect(res.generated_document?.status).toBe("issued");
    expect(res.closed_approval_ids).toHaveLength(1);
    expect((await api.finalize(id)).closed_approval_ids).toEqual([]);
    expect((await fails(api.updateData(id, { overrides: {} }, { ifMatch: etagFor(2) }))).code).toBe("document_locked");
  });

  it("finalising needs documents:finalize", async () => {
    setCurrentDemo("demo_viewer");
    expect((await fails(api.finalize(D("0430-pl")))).kind).toBe("forbidden");
    setCurrentDemo("demo_finance");
    expect((await api.finalize(D("0430-pl"))).document.locked_at).not.toBeNull();
  });

  it("a received document with an open blocking discrepancy can't be finalised", async () => {
    expect((await fails(api.finalize(D("0421-insp")))).code).toBe("blocking_discrepancy");
  });

  it("revises only finalised generated documents, with a reason; overrides carry over", async () => {
    expect((await fails(api.revise(D("0430-ci"), "Typo in marks"))).code).toBe("not_finalized");
    expect((await fails(api.revise(D("0402-bl"), "New copy"))).code).toBe("not_generated");
    expect((await fails(api.revise(D("0421-ci"), "x"))).kind).toBe("validation");
    const rev = await api.revise(D("0421-ci"), "Buyer asked to show the PVoC certificate number");
    expect(rev).toMatchObject({ previous_document_id: D("0421-ci"), dropped_overrides: [] });
    expect(rev.document).toMatchObject({ version: 3, is_current: true, locked_at: null, doc_number: "INV/0421/26", revision_reason: "Buyer asked to show the PVoC certificate number" });
    expect(rev.generated_document.status).toBe("proposed");
    const old = await api.get(D("0421-ci"));
    expect(old).toMatchObject({ is_current: false });
    expect(old.locked_at).not.toBeNull();
    const versions = await api.versions(rev.document.id);
    expect(versions.map((v) => [v.version, v.is_current, v.override_count])).toEqual([
      [1, false, 0],
      [2, false, 1],
      [3, true, 1],
    ]);
  });

  it("diffs versions by data for generated documents and by fields for received ones", async () => {
    const d = await api.diff(D("0421-ci"));
    expect(d).toMatchObject({ basis: "data", version: 2, against_version: 1 });
    expect(d.changes.find((c) => c.path === "master.customer_po_number")).toMatchObject({ old: "SAS/PO/2026/118", new: "SAS/PO/2026/118-A", label: "Customer po number" });
    const r = await api.diff(D("0409-bl-draft"));
    expect(r.basis).toBe("fields");
    expect(r.changes.find((c) => c.path === "transport.vessel")).toMatchObject({ old: "MAERSK EMDEN", new: "MAERSK ELBA" });
    expect((await fails(api.diff(D("0402-ci")))).code).toBe("no_earlier_version");
    expect((await fails(api.diff(D("0421-ci"), D("0402-ci")))).kind).toBe("validation");
  });
});

describe("the document check (DOC-09, DOC-13)", () => {
  it("starts with the BL draft's and the invoice's mismatches open on EXP-0409", async () => {
    const page = await api.discrepancies({ shipment_id: S("EXP-0409"), status: ["open"] });
    expect(page.items.map((d) => [d.rule_key, d.subject_source, d.severity])).toEqual([
      ["consignee_matches_lc", "BL_DRAFT", "blocking"],
      ["consignee_matches_lc", "CI", "blocking"],
      ["hs_code_matches", "BL_DRAFT", "blocking"],
      ["notify_matches_order", "BL_DRAFT", "warning"],
    ]);
    expect(page.items[0].sources.map((s) => s.role)).toEqual(["lc", "subject"]);
  });

  it("a run after fixing the invoice's data marks that discrepancy fixed", async () => {
    await api.updateData(D("0409-ci"), { overrides: {} }, { ifMatch: etagFor(1) });
    const run = await api.runShipmentCheck(S("EXP-0409"));
    expect(run.blocking_count).toBe(2);
    expect(run.fixed_discrepancy_ids).toHaveLength(1);
    const fixed = await api.discrepancy(run.fixed_discrepancy_ids![0]);
    expect(fixed).toMatchObject({ status: "fixed", subject_source: "CI" });
    expect((await api.checkRun(run.id)).id).toBe(run.id);
  });

  it("accepts or dismisses an open discrepancy once, with trade:write", async () => {
    const d = (await api.discrepancies({ shipment_id: S("EXP-0409"), severity: "warning" })).items[0];
    const accepted = await api.acceptDiscrepancy(d.id, "Notify party as the buyer asked by email");
    expect(accepted).toMatchObject({ status: "accepted", resolution_note: "Notify party as the buyer asked by email" });
    expect((await fails(api.dismissDiscrepancy(d.id))).code).toBe("discrepancy_not_open");
    setCurrentDemo("demo_finance");
    const other = (await api.discrepancies({ shipment_id: S("EXP-0409"), status: ["open"] })).items[0];
    expect((await fails(api.acceptDiscrepancy(other.id))).kind).toBe("forbidden");
  });

  it("a correction request waits in Approvals and never sends", async () => {
    const d = (await api.discrepancies({ shipment_id: S("EXP-0409"), status: ["open"] })).items[0];
    const out = await api.requestCorrection(d.id, { recipient_party_id: ids.party("rhein"), recipient_contact_ids: [], channel: "email" });
    expect(out).toMatchObject({ route: "require_approval", approval: { status: "pending", action_type: "send_message" } });
    expect((await api.discrepancy(d.id)).status).toBe("open");
  });

  it("the AI check needs Document check on; it explains name differences and drafts corrections for other people's documents", async () => {
    setMockWorkspaceAi(false);
    expect((await fails(api.aiCheckShipment(S("EXP-0409")))).kind).toBe("ai_disabled");
    setMockWorkspaceAi(true);
    const out = await api.aiCheckShipment(S("EXP-0409"));
    expect(out.ai_reviews.length).toBeGreaterThanOrEqual(2);
    expect(out.ai_reviews.every((r) => r.kind === "name_address")).toBe(true);
    const bl = out.corrections.filter((c) => c.source === "BL_DRAFT");
    expect(bl.length).toBeGreaterThan(0);
    expect(bl.every((c) => c.approval_id)).toBe(true);
    expect(out.corrections.find((c) => c.source === "CI")).toMatchObject({ approval_id: null, skipped: "own_document" });
  });

  it("AC2 builds the consistency view in the backend's shape", async () => {
    const m = await api.consistency(S("EXP-0409"));
    expect(m).toMatchObject({ shipment_ref: "EXP-0409", rules_source: "starter", as_of: new Date().toISOString().slice(0, 10) });
    expect(m.matrix_sha256.length).toBeGreaterThan(0);
    const sources = m.columns.map((c) => c.source);
    expect(sources.slice(0, 2)).toEqual(["MASTER", "BOOKING"]);
    expect(sources.indexOf("LC")).toBeGreaterThan(sources.indexOf("CI"));
    expect(sources.indexOf("EXPORT_DECL")).toBeGreaterThan(sources.indexOf("LC"));
    for (const core of ["CI", "PL", "EXPORT_DECL"]) expect(sources).toContain(core);
    expect(sources.includes("BL") || sources.includes("BL_DRAFT")).toBe(true);
    for (const c of m.columns.filter((x) => x.core && !x.document_id && x.kind !== "letter_of_credit")) expect(typeof c.present).toBe("boolean");
    expect(m.columns.some((c) => !c.present)).toBe(true);
    for (const r of m.rows) expect(r.cells.map((c) => c.source)).toEqual(sources);
    const consignee = m.rows.find((r) => r.field_key === "consignee.text")!;
    expect(consignee.status).toBe("mismatch");
    const bl = consignee.cells.find((c) => c.source === "BL_DRAFT")!;
    expect(bl.status).toBe("mismatch");
    const subject = bl.flags!.find((f) => f.role === "subject")!;
    expect(subject.discrepancy_id).toBeTruthy();
    const open = await api.discrepancies({ shipment_id: S("EXP-0409"), status: ["open"] });
    expect(open.items.map((d) => d.id)).toContain(subject.discrepancy_id);
    expect(consignee.cells.some((c) => c.flags!.some((f) => f.role === "reference"))).toBe(true);
    expect(m.summary.mismatched_fields).toBeGreaterThanOrEqual(2);
    expect(m.summary.open_discrepancies).toBeGreaterThan(0);
    expect((await fails(api.consistency("nope"))).status).toBe(422);
    expect((await fails(api.consistency("EXP-0409"))).status).toBe(422);
    expect((await fails(api.consistency("00000000-0000-4000-8000-000000000000"))).status).toBe(404);
  });
});

describe("required documents (DOC-12)", () => {
  it("derives the checklist from rules and documents, with people's edits", async () => {
    const r = await api.requirements(S("EXP-0415"));
    expect(r.documents.find((d) => d.document_type_code === "HALAL")).toMatchObject({ added_manually: true, status: "missing", overdue: true });
    expect(r.counts.overdue).toBe(1);
    expect((await api.requirements(S("EXP-0418"))).documents.find((d) => d.document_type_code === "COO")).toMatchObject({ status: "waived" });
    expect((await api.requirements(S("EXP-0421"))).outstanding_for_customs).toContain("INSP");
  });

  it("adds a document by hand once; the rules decide their own requirements' name", async () => {
    const r = await api.addRequirement(S("EXP-0409"), { document_type_code: "BC", needed_by_stage: "payment", name: "Beneficiary certificate (LC 46A.6)" });
    expect(r.documents.find((d) => d.document_type_code === "BC")).toMatchObject({ added_manually: true, name: "Beneficiary certificate (LC 46A.6)" });
    expect((await fails(api.addRequirement(S("EXP-0409"), { document_type_code: "BC", needed_by_stage: "payment" }))).code).toBe("already_required");
    expect((await fails(api.updateRequirement(S("EXP-0409"), "CI", { name: "Invoice" }))).code).toBe("rule_requirement");
    const due = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const u = await api.updateRequirement(S("EXP-0409"), "CI", { owner_user_id: "u-1", due_at: due, note: "After the LC amendment" });
    expect(u.documents.find((d) => d.document_type_code === "CI")).toMatchObject({ owner_user_id: "u-1", due_at: due });
  });

  it("waives with a reason (not approved ones) and un-waives", async () => {
    expect((await fails(api.waiveRequirement(S("EXP-0409"), "SI", "Done"))).code).toBe("already_approved");
    expect((await fails(api.waiveRequirement(S("EXP-0409"), "COO", ""))).kind).toBe("validation");
    const w = await api.waiveRequirement(S("EXP-0409"), "COO", "Germany doesn't need it under this LC");
    expect(w.documents.find((d) => d.document_type_code === "COO")?.status).toBe("waived");
    expect((await api.unwaiveRequirement(S("EXP-0409"), "COO")).documents.find((d) => d.document_type_code === "COO")?.status).toBe("missing");
    expect((await fails(api.unwaiveRequirement(S("EXP-0409"), "COO"))).code).toBe("not_waived");
  });
});

describe("templates (TPL-01, TPL-02)", () => {
  it("lists live templates per type, default first", async () => {
    const ci = (await api.templates("CI")).items;
    expect(ci.map((t) => t.name)).toEqual(["Demo invoice", "Factura comercial (Español)", "Fatura comercial (Português)", "Invoice with bank details"]);
    expect(ci.some((t) => t.variant === "legacy")).toBe(false);
    expect((await api.builtinTemplates()).filter((b) => b.document_type_code === "CI").map((b) => b.locale)).toEqual(["en", "es", "pt", "fr", "de", "ar", "zh"]);
  });

  it("one per type, variant and language; a new default replaces the old", async () => {
    const src = (await api.template(ids.template("ci-en"))).source;
    expect((await fails(api.createTemplate({ document_type_code: "CI", name: "Copy", source: src, locale: "en" }))).code).toBe("template_exists");
    const fr = await api.createTemplate({ document_type_code: "CI", name: "Facture", source: src, locale: "fr", is_default: true });
    expect(fr.is_default).toBe(true);
    const de = await api.createTemplate({ document_type_code: "CI", name: "Rechnung kurz", source: src, locale: "en", variant: "short", is_default: true });
    expect((await api.template(ids.template("ci-en"))).is_default).toBe(false);
    expect(de.is_default).toBe(true);
  });

  it("refuses a template that doesn't render or doesn't print what the records say", async () => {
    const broken = await fails(api.createTemplate({ document_type_code: "CI", name: "Broken", source: "<h1>{{ doc.number }}</h1>\n{% for l in lines %}", locale: "it" }));
    expect(broken.problem.details).toMatchObject({ kind: "unclosed", line: 2 });
    const short = await fails(api.createTemplate({ document_type_code: "CI", name: "Short", source: "{{ doc.number }}", locale: "it" }));
    expect(short.problem.details).toMatchObject({ kind: "agreement" });
  });

  it("saves with If-Match, archives and restores", async () => {
    const t = await api.template(ids.template("ci-bank"));
    expect((await fails(api.updateTemplate(t.id, { name: "X" }, {}))).kind).toBe("precondition_required");
    expect(await fails(api.updateTemplate(t.id, { name: "X" }, { ifMatch: etagFor(t.version + 1) }))).toBeInstanceOf(ConflictError);
    const saved = await api.updateTemplate(t.id, { name: "Invoice with bank block", description: null }, { ifMatch: etagFor(t.version) });
    expect(saved).toMatchObject({ name: "Invoice with bank block", version: t.version + 1 });
    await api.archiveTemplate(t.id, { ifMatch: etagFor(saved.version) });
    expect((await api.templates("CI")).items.some((x) => x.id === t.id)).toBe(false);
    expect((await api.restoreTemplate(ids.template("ci-legacy"))).archived_at).toBeNull();
    expect((await fails(api.restoreTemplate(ids.template("ci-legacy")))).kind).toBe("not_found");
  });

  it("previews against sample data; only settings:manage edits", async () => {
    const html = await api.previewTemplate({ document_type_code: "PL", source: (await api.template(ids.template("pl-en"))).source, letterhead_lines: ["Demo Exports"] });
    expect(html).toContain("Demo Exports");
    setCurrentDemo("demo_ops");
    expect((await fails(api.archiveTemplate(ids.template("pl-en"), { ifMatch: etagFor(2) }))).kind).toBe("forbidden");
  });

  it("uploads a logo (PNG or JPEG, small)", async () => {
    expect((await fails(api.uploadLogo(pdf("logo.pdf")))).status).toBe(415);
    const img = await api.uploadLogo(pdf("logo.png", 20_000, "image/png"));
    expect(img).toMatchObject({ kind: "logo", mime_type: "image/png" });
    expect((await api.brand()).logo).not.toBeNull();
  });
});

describe("buyer variants (TPL-03, MOCK)", () => {
  it("one per buyer and type, for a known party, versioned", async () => {
    expect((await api.variants("CI")).map((v) => v.party_name)).toEqual(["Demo Andes Industrial S.A.C.", "Demo Chemie Handel GmbH", "Demo Paulista Química Ltda"]);
    expect((await fails(api.createVariant("CI", { party_id: ids.party("paulista") }))).code).toBe("variant_exists");
    expect((await fails(api.createVariant("CI", { party_id: "nobody" }))).kind).toBe("validation");
    const v = await api.createVariant("PL", { party_id: ids.party("saigon") });
    expect(v).toMatchObject({ locale: "vi", options: { show_unit_prices: false } });
    expect(await fails(api.updateVariant("PL", v.id, { locale: "en" }, { ifMatch: etagFor(9) }))).toBeInstanceOf(ConflictError);
    const u = await api.updateVariant("PL", v.id, { locale: "en", options: { show_net_weight: false } }, { ifMatch: etagFor(1) });
    expect(u).toMatchObject({ locale: "en", version: 2, options: { show_net_weight: false, show_unit_prices: false } });
    await api.archiveVariant("PL", v.id, { ifMatch: etagFor(2) });
    expect(await api.variants("PL")).toEqual([]);
  });
});

describe("document sets and courier dispatch (DOC-10, DOC-11, MOCK)", () => {
  it("a set takes this shipment's current documents only", async () => {
    const bad = await fails(api.createDocumentSet({ name: "Mixed", shipment_id: S("EXP-0421"), purpose: "buyer", items: [{ document_id: D("0421-ci") }, { document_id: D("0402-ci") }] }));
    expect(bad.problem.details).toMatchObject({ code: "invalid_items", items: [{ document_id: D("0402-ci"), problem: "other_shipment" }] });
  });

  it("merges only when every document is final, then goes to Approvals to send", async () => {
    const draft = await api.documentSet(ids.set("0409-lc"));
    const refused = await fails(api.mergeDocumentSet(draft.id));
    expect(refused.code).toBe("documents_not_final");
    const set = await api.createDocumentSet({ name: "Originals to Savanna", shipment_id: S("EXP-0421"), purpose: "buyer", recipient_party_id: ids.party("savanna"), items: [{ document_id: D("0421-ci"), originals: 3, copies: 1 }, { document_id: D("0421-bl"), originals: 3 }, { document_id: D("0421-pl"), copies: 2 }] });
    expect(set.items.map((i) => [i.position, i.final])).toEqual([
      [1, true],
      [2, true],
      [3, true],
    ]);
    expect((await fails(api.sendDocumentSet(set.id, { recipient_party_id: ids.party("savanna"), recipient_contact_ids: [] }))).code).toBe("not_merged");
    const merged = await api.mergeDocumentSet(set.id);
    expect(merged).toMatchObject({ status: "merged", merged_document_id: expect.any(String) });
    expect((await api.get(merged.merged_document_id!)).page_count).toBe(4);
    const out = await api.sendDocumentSet(set.id, { recipient_party_id: ids.party("savanna"), recipient_contact_ids: ["c1"] });
    expect(out).toMatchObject({ route: "require_approval", approval: { action_type: "send_document", status: "pending" } });
    const after = await api.documentSet(set.id);
    expect(after.status).toBe("awaiting_approval");
    expect((await fails(api.updateDocumentSet(set.id, { name: "x" }, { ifMatch: etagFor(after.version) }))).code).toBe("set_sent");
  });

  it("reorders with If-Match and resets a merge", async () => {
    const s = await api.documentSet(ids.set("0409-lc"));
    const reordered = await api.updateDocumentSet(s.id, { items: [...s.items].reverse().map((i) => ({ document_id: i.document_id, originals: i.originals, copies: i.copies })) }, { ifMatch: etagFor(s.version) });
    expect(reordered.items[0].document_type_code).toBe("COA");
    expect(reordered.items.map((i) => i.position)).toEqual([1, 2, 3, 4]);
  });

  it("records a dispatch with a valid tracking number and moves it prepared → sent → delivered", async () => {
    const base = { shipment_id: S("EXP-0430"), courier: "dhl" as const, recipient_name: "Banco Andino del Perú", recipient_country: "PE", contents: [] };
    expect((await fails(api.createDispatch({ ...base, awb: "1234567890" }))).code).toMatch(/^awb_/);
    const n = 481203776;
    const d = await api.createDispatch({ ...base, awb: `${n}${n % 7}` });
    expect(d).toMatchObject({ status: "prepared", tracking_url: expect.stringContaining("dhl.com") });
    expect((await fails(api.updateDispatch(d.id, { status: "delivered" }, { ifMatch: etagFor(1) }))).code).toBe("illegal_move");
    const sent = await api.updateDispatch(d.id, { status: "sent" }, { ifMatch: etagFor(1) });
    expect(sent.sent_at).not.toBeNull();
    expect((await fails(api.updateDispatch(d.id, { awb: "4812037760" }, { ifMatch: etagFor(2) }))).code).toBe("dispatch_sent");
    expect((await fails(api.archiveDispatch(d.id, { ifMatch: etagFor(2) }))).code).toBe("in_transit");
    const delivered = await api.updateDispatch(d.id, { status: "delivered" }, { ifMatch: etagFor(2) });
    expect(delivered.status).toBe("delivered");
    await api.archiveDispatch(d.id, { ifMatch: etagFor(3) });
    expect((await api.dispatches(S("EXP-0430"))).items.some((x) => x.id === d.id)).toBe(false);
  });

  it("a set whose originals are with a courier can't be archived (409 has_dependents)", async () => {
    const set = await api.documentSet(ids.set("0430-buyer"));
    const n = 481203783;
    const d = await api.createDispatch({ shipment_id: S("EXP-0430"), document_set_id: set.id, courier: "dhl", awb: `${n}${n % 7}`, recipient_name: "Andes", recipient_country: "PE", contents: [] });
    await api.updateDispatch(d.id, { status: "sent" }, { ifMatch: etagFor(1) });
    const err = await fails(api.archiveDocumentSet(set.id, { ifMatch: etagFor(set.version) }));
    expect(err.kind).toBe("has_dependents");
    expect(err.dependents[0]).toMatchObject({ subject_type: "courier_dispatch", count: 1 });
  });
});

describe("generic typed operations", () => {
  it("serve the same demo through callOp (sales, purchasing and shipments use these)", async () => {
    const page = await callOp("list_documents", { query: { shipment_id: S("EXP-0402"), limit: 100 } });
    expect(page.items.length).toBeGreaterThan(5);
    const html = (await callOp("preview_document", { body: { type: "PI", ai_assist: false, sales_order_id: ids.shipment("EXP-0409") && (await api.generated(ids.generatedOf(D("0409-pi"))!)).sales_order_id } })) as unknown as string;
    expect(html).toContain("PI/2026/0141");
    const req = await callOp("shipment_requirements", { path: { shipment_id: S("EXP-0402") } });
    expect(req.counts.approved).toBe(req.documents.length);
  });
});

describe("template preview of Jinja the mock renderer cannot run", () => {
  it("returns placeholder HTML (no raw TemplateError); a tag the backend refuses is a 422 with its line", async () => {
    const html = await api.previewTemplate({ document_type_code: "SI", source: '{% extends "_base.html" %}{% block body %}{{ x | upper }}{% endblock %}', letterhead_lines: [] });
    expect(html).toContain("<html");
    const e = await fails(api.previewTemplate({ document_type_code: "SI", source: "a\n{% frobnicate %}", letterhead_lines: [] }));
    expect(e.status).toBe(422);
  });
});
