/** Proceeds mock adapter over the shared money mock database, plus typed-operation handlers for mock mode. */
import { defineMockOp } from "@/lib/api/core/ops";
import { fileText, mocked, switchable, unprocessable } from "@/lib/api/payments/adapter";
import * as m from "@/lib/api/payments/mock";
import { onApprovalChanged } from "@/lib/api/approvals/mock/state";
import { BANK_CHASE_INVOICE_ID } from "@/lib/api/approvals/mock/fixtures"; // #367
import type { ProceedsApi } from "./api";
import { CAUTION_BILL_N, CAUTION_DAYS, CAUTION_RULE, cautionDate } from "./caution";
// --- #353 countdown (imports)
import { mockError, mockPage } from "@/lib/api/core/mock";
import { dayKey } from "@/lib/dates";
import { addDays } from "@/lib/api/payments/dates";
import * as D from "@/lib/api/payments/decimal";
import { PARTY_IDS } from "@/lib/api/parties/mock/fixtures";
import type { ExportProceedsDetail, ExportProceedsPage, ExportProceedsQuery, ExportProceedsRow, ProceedsBand, RealisationRequest, RealisationRequestCreate } from "./api";
// --- end #353
// --- bank view (#488) (imports)
import type { ProceedsBankConfirmation, ProceedsBankConfirmationWrite } from "./api";
import type { Schema } from "@/lib/api/core/typed";
type AlertItem = Schema<"AlertItem">;
// --- end bank view
import { proceedsHttp } from "./http";

export const proceedsMock: ProceedsApi = {
  realisations: (q) => mocked(() => m.listRealisations(q)),
  recordStage: (id, body, version) => mocked(() => m.recordStage(id, body, version)),
  remittances: (q) => mocked(() => m.listIrms(q)),
  remittance: (id) => mocked(() => m.getIrm(id)),
  createRemittance: (body) => mocked(() => m.createIrm(body)),
  allocateRemittance: (id, body, version) => mocked(() => m.allocateIrm(id, body, version)),
  undoRemittanceAllocation: (id, allocationId, version, reason) => mocked(() => m.undoIrmAllocation(id, allocationId, reason, version)),
  certificates: (q) => mocked(() => m.listCertificates(q)),
  importCertificates: async (file) => {
    const text = await fileText(file);
    return mocked(() => m.importCertificates(text));
  },
  requests: (q) => mocked(() => m.listRequests(q)),
  createRequest: (body) => mocked(() => createRequestFromDraft(body)), // #353
  updateRequest: (id, body, version) => mocked(() => m.updateRequest(id, body, version)),
  draftRequestLetter: (id) => mocked(() => m.draftRequestLetter(id)),
  sendRequest: async (id, body, version) => {
    await requireBank(body.bank_party_id);
    return mocked(() => m.sendRequest(id, body, version));
  },
  // --- #353 countdown
  exportProceeds: (q) => mocked(() => listExportProceeds(q)),
  exportProceedsDetail: (id) => mocked(() => getExportProceeds(id)),
  // --- end #353
  // --- bank view (#488)
  bankConfirmation: (id) => mocked(() => getBankConfirmation(id)),
  putBankConfirmation: (id, body, version) => mocked(() => putBankConfirmation(id, body, version)),
  // --- end bank view
};

/** 422 `bank_party_role`: the party chosen must have the bank role (read through the parties adapter, loaded on demand). */
async function requireBank(partyId: string): Promise<void> {
  const { partiesApi } = await import("@/lib/api/parties");
  const party = await partiesApi.get(partyId).catch(() => null);
  if (!party || !party.roles.includes("bank")) throw unprocessable("bank_party_role", undefined, "bank_party_id");
}

export const proceedsApi: ProceedsApi = switchable({ mock: proceedsMock, http: proceedsHttp });

let registered = false;

export function registerProceedsMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_realisations", ({ query }) => mocked(() => m.listRealisations(query)));
  defineMockOp("record_realisation_stage", ({ path, body, ifMatch }) => mocked(() => m.recordStage(path!.realisation_id, body!, ifMatch)));
  defineMockOp("list_irms", ({ query }) => mocked(() => m.listIrms(query)));
  defineMockOp("get_irm", ({ path }) => mocked(() => m.getIrm(path!.irm_id)));
  defineMockOp("create_irm", ({ body }) => mocked(() => m.createIrm(body!)));
  defineMockOp("allocate_irm", ({ path, body, ifMatch }) => mocked(() => m.allocateIrm(path!.irm_id, body!, ifMatch)));
  defineMockOp("undo_irm_allocation", ({ path, query, ifMatch }) => mocked(() => m.undoIrmAllocation(path!.irm_id, path!.allocation_id, query?.reason, ifMatch)));
  defineMockOp("list_ebrcs", ({ query }) => mocked(() => m.listCertificates(query)));
  defineMockOp("list_realisation_requests", ({ query }) => mocked(() => m.listRequests(query)));
  defineMockOp("create_realisation_request", ({ body }) => mocked(() => createRequestFromDraft(body!))); // #353
  defineMockOp("get_realisation_request", ({ path }) => mocked(() => m.getRequest(path!.realisation_request_id)));
  defineMockOp("update_realisation_request", ({ path, body, ifMatch }) => mocked(() => m.updateRequest(path!.realisation_request_id, body!, ifMatch)));
  defineMockOp("draft_realisation_request_letter", ({ path }) => mocked(() => m.draftRequestLetter(path!.realisation_request_id)));
  defineMockOp("send_realisation_request", async ({ path, body, ifMatch }) => {
    await requireBank(body!.bank_party_id);
    return mocked(() => m.sendRequest(path!.realisation_request_id, body!, ifMatch));
  });
  // --- #353 countdown
  defineMockOp("list_export_proceeds", ({ query }) => mocked(() => listExportProceeds(query)));
  defineMockOp("get_export_proceeds", ({ path }) => mocked(() => getExportProceeds(path!.declaration_id)));
  // --- end #353
  // --- bank view (#488)
  defineMockOp("get_proceeds_bank_confirmation", ({ path }) => mocked(() => getBankConfirmation(path!.declaration_id)));
  defineMockOp("put_proceeds_bank_confirmation", ({ path, body, ifMatch }) => mocked(() => putBankConfirmation(path!.declaration_id, body!, ifMatch)));
  // --- end bank view
  // Approvals decides the letter's approval: approved sends the email (the request becomes `sent`).
  onApprovalChanged((a, change) => {
    if (change === "approved" || change === "rejected") m.settleRequestApproval(a.id, change);
  });
  defineMockOp("import_ebrcs", async ({ form }) => {
    const file = form?.get("file");
    const text = file instanceof Blob ? await fileText(file) : String(file ?? "");
    return mocked(() => m.importCertificates(text));
  });
}

// --- #353 countdown
// Synthetic open shipping bills in the backend's shapes (`export_proceeds_rules.py`): self-contained rows with fixed ids,
// every date relative to the workspace day (never UTC), amounts with 4 decimals, bands with no bills left out of the totals.
// Drafts follow the backend's `drafts_for`: only overdue / due-soon / caution rows, one extension and one write-off per
// currency, a kind already live on the row is skipped, a write-off names no records, an extension names the open records
// (none while nothing was received) and asks for the due date + 90 days.

const CD_STEP_LABELS: Record<string, string> = { shipping_bill: "Shipping bill", invoice: "Invoice", payment_received: "Payment received", bank_advice: "IRM / FIRA / bank advice received", ebrc_filed: "e-BRC filed", ebrc_issued: "e-BRC issued" };
const CD_STEPS = Object.keys(CD_STEP_LABELS);
export const DRAFT_EXTENSION_DAYS = 90;
const NEAR_DAYS = 30;
const cdId = (kind: number, n: number) => `00000000-0000-4000-8${String(kind).padStart(3, "0")}-${String(n).padStart(12, "0")}`;
// #367: the bill waiting for its bank advice (seed 4, first line) stands in for the money mock's invoice that has a bank chase.
const cdInvoiceId = (n: number) => (n === 40 ? BANK_CHASE_INVOICE_ID : cdId(64, n));

type StepState = "done" | "partial" | "missing" | "not_yet";
type Amt = { currency: string; invoiced: string; received: string; outstanding: string; awaiting_proof: string };

const cdSteps = (states: StepState[]) => CD_STEPS.map((step, i) => ({ step, label: CD_STEP_LABELS[step], status: states[i] ?? ("not_yet" as StepState) }));

function cdBand(days: number | null): ProceedsBand {
  if (days === null) return "no_due_date";
  if (days < 0) return "overdue"; // the IN pack has no confirmed caution-list threshold, so no `caution` band
  return days <= NEAR_DAYS ? "due_soon" : "ok";
}

const amt = (currency: string, invoiced: string, received: string, awaiting = "0.0000"): Amt => ({ currency, invoiced, received, outstanding: D.round(D.sub(invoiced, received), 4), awaiting_proof: awaiting });

interface CdSeed {
  n: number;
  bill: string;
  billOffset: number;
  customer: string;
  name: string;
  bank: string;
  due: number | null;
  basis: ExportProceedsRow["due_date_basis"];
  /** One invoice per currency. */
  amounts: Amt[];
  steps: StepState[];
  missing: string | null;
  next: ExportProceedsRow["next_action"];
  nextStage: string | null;
  /** Rows whose drafts can really be created in mock mode borrow one of the money mock's open realisation records (by index). */
  rec?: number;
}

const CD_SEEDS: CdSeed[] = [
  { n: 1, bill: "4410275", billOffset: -300, customer: "rhein-chemie", name: "Rhein Chemie Handels GmbH", bank: "6390005000009", due: -276, basis: "invoice_date", amounts: [amt("USD", "18355.0000", "0.0000")], steps: ["done", "done", "missing"], missing: "payment_received", next: "request_extension", nextStage: null, rec: 0 },
  { n: 2, bill: "4410390", billOffset: -120, customer: "al-noor", name: "Al Noor Foodstuff Trading LLC", bank: "6390007000011", due: -45, basis: "extension", amounts: [amt("USD", "9400.0000", "0.0000")], steps: ["done", "done", "missing"], missing: "payment_received", next: "request_extension", nextStage: null, rec: 2 },
  { n: 3, bill: "4410560", billOffset: -80, customer: "veldhuis", name: "Veldhuis Pharma B.V.", bank: "6390005000009", due: 9, basis: "realisation_record", amounts: [amt("USD", "20000.0000", "12000.0000"), amt("EUR", "6500.0000", "0.0000")], steps: ["done", "done", "partial"], missing: "payment_received", next: "collect_payment", nextStage: null, rec: 1 },
  { n: 4, bill: "4410981", billOffset: -50, customer: "rhein-chemie", name: "Rhein Chemie Handels GmbH", bank: "6390005000009", due: 221, basis: "invoice_date", amounts: [amt("USD", "12000.0000", "12000.0000", "12000.0000")], steps: ["done", "done", "done", "missing"], missing: "bank_advice", next: "get_bank_advice", nextStage: "bank_advice" },
  { n: 5, bill: "4411002", billOffset: -3, customer: "al-noor", name: "Al Noor Foodstuff Trading LLC", bank: "6390007000011", due: null, basis: null, amounts: [], steps: ["done", "missing"], missing: "invoice", next: "add_invoice", nextStage: null },
];

/** The money mock's open realisation records, in a fixed order: the backing for the drafts that can be created. */
function cdRecords() {
  return [...m.realisationRecs()].filter((r) => r.status === "open").sort((a, b) => a.id.localeCompare(b.id));
}

/** Synthetic invoice id of a row's currency line → the money-mock record it stands in for (mock mode only). */
function cdBacking(invoiceId: string) {
  const sd = CD_SEEDS.find((x) => x.amounts.some((_, i) => cdInvoiceId(x.n * 10 + i) === invoiceId));
  const recs = cdRecords();
  return sd?.rec === undefined || !recs.length ? null : recs[sd.rec % recs.length];
}

/** Create a request from a (possibly invoice-only) draft. Synthetic invoices are mapped onto the money mock's records. */
function createRequestFromDraft(body: RealisationRequestCreate): RealisationRequest {
  const ids = body.invoice_ids ?? [];
  const backing = ids.map(cdBacking);
  if (!ids.length || backing.some((r) => !r)) return m.createRequest(body);
  const rec = backing[0]!;
  // The money mock checks the date against its own record's deadline; keep the person's edit unless that would be refused.
  const asked = body.requested_date && body.requested_date > rec.deadline! ? body.requested_date : addDays(rec.deadline!, DRAFT_EXTENSION_DAYS);
  return m.createRequest({ ...body, invoice_ids: [...new Set(backing.map((r) => r!.invoice_id))], realisation_ids: [], requested_date: body.kind === "extension" ? asked : body.requested_date });
}

let cdSeededId: string | null = null;

/** Requests (draft or sent) live on a row, found through the invoices it stands in for. */
function cdLiveRequests(sd: CdSeed) {
  const all = m.listRequests().items;
  const own = new Set(sd.amounts.map((_, i) => cdBacking(cdInvoiceId(sd.n * 10 + i))?.invoice_id).filter(Boolean));
  const live = () => all.filter((q) => (q.status === "draft" || q.status === "sent") && q.invoice_ids.some((i) => own.has(i)));
  // The row meant to show a live extension gets one when the money mock has none on its record (once per mock database).
  if (sd.n === 2 && !live().length && (!cdSeededId || !all.some((q) => q.id === cdSeededId))) {
    const rec = cdBacking(cdInvoiceId(sd.n * 10));
    if (rec) {
      const made = m.asSystem(() => m.createRequest({ kind: "extension", invoice_ids: [rec.invoice_id], reason: "The buyer's bank is still reconciling the payment.", requested_date: addDays(rec.deadline!, DRAFT_EXTENSION_DAYS) }));
      cdSeededId = made.id;
      all.unshift(made);
    }
  }
  return live();
}

function cdRows(today: string): ExportProceedsRow[] {
  return CD_SEEDS.map((sd): ExportProceedsRow => {
    const days = sd.due;
    const due = days === null ? null : addDays(today, days);
    const band = cdBand(days);
    const open_requests: ExportProceedsRow["open_requests"] = cdLiveRequests(sd).map((q) => ({ id: q.id, ref: q.ref, kind: q.kind, status: q.status, extended_deadline: q.extended_deadline }));
    const request_drafts: ExportProceedsRow["request_drafts"] = [];
    if (band === "overdue" || band === "due_soon") {
      sd.amounts.forEach((a, i) => {
        if (D.isZero(a.outstanding)) return;
        const body = { invoice_ids: [cdInvoiceId(sd.n * 10 + i)] };
        const received = !D.isZero(a.received);
        if (!open_requests.some((q) => q.kind === "extension"))
          request_drafts.push({ kind: "extension", currency: a.currency, body: { ...body, kind: "extension", realisation_ids: received ? [cdId(65, sd.n * 10 + i)] : [], reason: `The proceeds of shipping bill ${sd.bill} are still awaited. We ask for more time to realise ${a.currency} ${a.outstanding}.`, requested_date: addDays(due!, DRAFT_EXTENSION_DAYS) } });
        if (!open_requests.some((q) => q.kind === "write_off"))
          request_drafts.push({ kind: "write_off", currency: a.currency, body: { ...body, kind: "write_off", realisation_ids: [], reason: `The proceeds of shipping bill ${sd.bill} cannot be realised. We ask to write off ${a.currency} ${a.outstanding}.`, amount: a.outstanding } });
      });
    }
    return {
      declaration_id: cdId(61, sd.n),
      shipping_bill_number: sd.bill,
      shipping_bill_date: addDays(today, sd.billOffset),
      port_code: "INMUN1",
      differs_from_records: false,
      shipment_id: cdId(62, sd.n),
      customer_id: PARTY_IDS[sd.customer],
      customer_name: sd.name,
      bank_code: sd.bank,
      shared_shipment: false,
      open: true,
      amounts: sd.amounts,
      due_date: due,
      due_date_basis: sd.basis,
      days_left: days,
      band,
      steps: cdSteps(sd.steps),
      missing_step: sd.missing,
      next_action: sd.next === "request_extension" && open_requests.some((q) => q.kind === "extension") && !request_drafts.length ? "none" : sd.next,
      next_stage: sd.nextStage,
      open_requests,
      request_drafts,
    };
  }).sort((a, b) => (a.days_left ?? Number.POSITIVE_INFINITY) - (b.days_left ?? Number.POSITIVE_INFINITY));
}

export function listExportProceeds(q: ExportProceedsQuery = {}): ExportProceedsPage {
  m.requireRead();
  const today = dayKey(Date.now());
  const base = bankRows(today).filter((r) => q.differs == null || r.differs_from_records === q.differs).filter((r) => (!q.customer_id || r.customer_id === q.customer_id) && (!q.bank_code || r.bank_code === q.bank_code) && (!q.shipment_id || r.shipment_id === q.shipment_id)); // bank view (#488): bankRows, differs
  const bands = q.band ?? [];
  const items = bands.length ? base.filter((r) => bands.includes(r.band)) : base;
  const totals = (["caution", "overdue", "due_soon", "ok", "no_due_date"] as const)
    .map((band) => {
      const inBand = base.filter((r) => r.band === band);
      const byCurrency = new Map<string, string>();
      for (const r of inBand) for (const a of r.amounts) byCurrency.set(a.currency, D.add(byCurrency.get(a.currency) ?? "0", a.outstanding));
      return { band, count: inBand.length, outstanding: [...byCurrency].filter(([, v]) => !D.isZero(v)).map(([currency, amount]) => ({ currency, amount: D.round(amount, 4) })) };
    })
    .filter((t) => t.count > 0);
  const page = mockPage(items, { cursor: q.cursor, limit: q.limit ?? 50 });
  return {
    ...page,
    as_of: today,
    tracked: true,
    truncated: false,
    totals,
    // The IN pack has no confirmed threshold yet: null and unverified, so overdue bills show as overdue.
    caution_rule: { label: "Caution-listing after unrealised export proceeds", after_days_overdue: null, verified: false, accessed_on: "2026-12-01", sources: ["https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=11264"], verify: null },
    step_labels: CD_STEP_LABELS,
  };
}

export function getExportProceeds(declarationId: string): ExportProceedsDetail {
  m.requireRead();
  const today = dayKey(Date.now());
  const row = bankRows(today).find((r) => r.declaration_id === declarationId) ?? (declarationId === CLOSED_ID ? withBank(closedRow(today)) : undefined); // bank view (#488)
  if (!row) throw mockError(404, "Shipping bill was not found", { code: "shipping_bill_not_found" }, "Not found");
  if (row.declaration_id === CLOSED_ID) return { ...row, invoices: [], realisations: [], remittance_allocations: [], requests: [] }; // bank view
  const sd = CD_SEEDS.find((x) => cdId(61, x.n) === declarationId)!;
  const invoices = row.amounts.map((a, i) => ({ id: cdInvoiceId(sd.n * 10 + i), ref: `INV-${sd.bill.slice(-4)}${row.amounts.length > 1 ? `-${i + 1}` : ""}`, currency: a.currency, issue_date: row.shipping_bill_date ?? today, due_date: row.due_date, due_date_basis: row.due_date_basis, status: D.isZero(a.received) ? "issued" : "partly_paid", total_amount: a.invoiced, outstanding_amount: a.outstanding }));
  const received = row.amounts.map((a, i) => ({ a, i })).filter(({ a }) => !D.isZero(a.received));
  return {
    ...row,
    invoices,
    realisations: received.map(({ a, i }) => ({ id: cdId(65, sd.n * 10 + i), invoice_id: cdInvoiceId(sd.n * 10 + i), amount: a.received, currency: a.currency, current_stage: row.next_action === "get_bank_advice" ? "payment_received" : "payment_received", deadline: row.due_date, payment_id: null, certificate_id: null, realised_on: addDays(today, -20), status: "open" })),
    remittance_allocations: row.next_action === "get_bank_advice" ? received.map(({ a, i }) => ({ remittance_id: cdId(66, sd.n * 10 + i), reference: "IRM0026118871", remittance_date: addDays(today, -20), amount: a.received, currency: a.currency, invoice_id: cdInvoiceId(sd.n * 10 + i) })) : [],
    requests: row.open_requests,
  };
}
// --- end #353

// --- bank view (#488)
// The bank's view per shipping bill, in the backend's order (`proceeds_bank_confirmation_service.put`): the bill must be one the
// detail route shows (404 `shipping_bill_not_found`), a date after the workspace day is refused (422 `bank_confirmation_date`),
// then, when one is recorded, If-Match is required (428) and must match (412); the same answer again writes nothing.
// One extra bill is closed in our books: it joins the list only while the bank is recorded as showing it open.
const CLOSED_ID = cdId(61, 6);
const bankStore = new Map<string, ProceedsBankConfirmation>();

/** Tests: forget every recorded bank view. */
export function resetBankConfirmations(): void {
  bankStore.clear();
}

function closedRow(today: string): ExportProceedsRow {
  const a = amt("USD", "5000.0000", "5000.0000");
  return {
    declaration_id: CLOSED_ID,
    shipping_bill_number: "4409800",
    shipping_bill_date: addDays(today, -140),
    port_code: "INMUN1",
    differs_from_records: false,
    bank_confirmation: null,
    shipment_id: cdId(62, 6),
    customer_id: PARTY_IDS["rhein-chemie"],
    customer_name: "Rhein Chemie Handels GmbH",
    bank_code: "6390005000009",
    shared_shipment: false,
    open: false,
    amounts: [a],
    due_date: null,
    due_date_basis: null,
    days_left: null,
    band: "ok",
    steps: cdSteps(["done", "done", "done", "done", "done", "done"]),
    missing_step: null,
    next_action: "none",
    next_stage: null,
    open_requests: [],
    request_drafts: [],
  };
}

/** The countdown rows with the recorded bank view; a closed bill the bank still shows open is listed. */
function bankRows(today: string): ExportProceedsRow[] {
  const rows = [...cdRows(today)];
  if (bankStore.get(CLOSED_ID)?.bank_status === "open") rows.push(closedRow(today));
  return rows.map(withBank);
}

/** A row with its recorded answer and whether the bank's answer differs from our records (`open`). */
function withBank(r: ExportProceedsRow): ExportProceedsRow {
  const c = bankStore.get(r.declaration_id) ?? null;
  return { ...r, bank_confirmation: c ? { ...c } : null, differs_from_records: !!c && (c.bank_status === "open") !== r.open };
}

function requireBill(id: string): void {
  const today = dayKey(Date.now());
  if (id !== CLOSED_ID && !cdRows(today).some((r) => r.declaration_id === id)) throw mockError(404, "Shipping bill was not found", { code: "shipping_bill_not_found" }, "Not found");
}

function getBankConfirmation(id: string): ProceedsBankConfirmation {
  m.requireRead();
  requireBill(id);
  const c = bankStore.get(id);
  if (!c) throw mockError(404, "No bank view is recorded for this shipping bill", { code: "bank_confirmation_not_found" }, "Not found");
  return { ...c };
}

function putBankConfirmation(id: string, body: ProceedsBankConfirmationWrite, ifMatch?: number | string | null): ProceedsBankConfirmation {
  m.requireWrite();
  // The body is validated before the bill is looked up: the note is at most 500 characters (422 at `body.note`).
  if ((body.note?.length ?? 0) > 500) {
    const tooLong = mockError(422, "String should have at most 500 characters", { code: "string_too_long" }, "Unprocessable");
    tooLong.problem.errors = [{ loc: ["body", "note"], msg: "String should have at most 500 characters", type: "string_too_long" }];
    throw tooLong;
  }
  requireBill(id);
  const today = dayKey(Date.now());
  if (body.confirmed_on > today) throw mockError(422, "The date you checked with the bank can't be after today.", { code: "bank_confirmation_date", today }, "Unprocessable");
  const note = body.note ?? null;
  const current = bankStore.get(id);
  if (!current) {
    const made: ProceedsBankConfirmation = { declaration_id: id, bank_status: body.bank_status, confirmed_on: body.confirmed_on, note, version: 1, updated_at: new Date().toISOString(), updated_by: cdId(67, 1) };
    bankStore.set(id, made);
    return { ...made };
  }
  m.checkVersion(current.version, ifMatch, true);
  if (current.bank_status === body.bank_status && current.confirmed_on === body.confirmed_on && current.note === note) return { ...current };
  const next: ProceedsBankConfirmation = { ...current, bank_status: body.bank_status, confirmed_on: body.confirmed_on, note, version: current.version + 1, updated_at: new Date().toISOString(), updated_by: cdId(67, 1) };
  bankStore.set(id, next);
  return { ...next };
}
/**
 * The `proceeds_caution_risk` alerts the feed carries (BE #885, `alerts/sources/proceeds_caution.py`): the text comes from the API;
 * the link opens the countdown with the bill's drawer. Built from the countdown seeds (bill, customer, every owed currency), so the
 * feed and the countdown cannot drift. The warning is the shared caution bill (limit within 30 days); the critical one has passed its limit.
 */
export function cautionRiskAlerts(now = Date.now()): AlertItem[] {
  const today = dayKey(now);
  const mk = (n: number, severity: AlertItem["severity"], days: number): AlertItem => {
    const sd = CD_SEEDS.find((x) => x.n === n)!;
    const owed = sd.amounts.filter((a) => !D.isZero(a.outstanding));
    const money = (a: Amt) => `${a.currency} ${Number(a.outstanding).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const id = cdId(61, n);
    const href = `/payments/realisation/countdown?declaration_id=${id}`;
    const limit = addDays(today, days);
    return {
      key: `proceeds_caution_risk:customs_declaration:${id}`,
      kind: "proceeds_caution_risk",
      kind_label: "Unrealised proceeds near the regulator's limit",
      severity,
      severity_label: severity === "critical" ? "Act now" : "Needs attention", // ALERT_SEVERITY_LABELS
      title: `Proceeds of shipping bill ${sd.bill}: ${CAUTION_RULE} from ${cautionDate(limit)}`,
      message: `${sd.name} · ${owed.map(money).join(" and ")} not yet realised`,
      due_on: limit,
      days_left: days,
      amount: { amount: owed[0].outstanding, currency: owed[0].currency }, // the first currency owed
      assignee_user_id: null,
      assignee_name: null,
      snoozed_until: null,
      subject: { type: "customs_declaration", id, ref: sd.bill, href },
      // open always; snooze and assign for finance:write (the alerts mock trims them for people without it)
      actions: [
        { code: "open", label: "Open", href },
        { code: "snooze", label: "Snooze", href: null },
        { code: "assign", label: "Assign", href: null },
      ],
    };
  };
  return [mk(1, "critical", -5), mk(CAUTION_BILL_N, "warning", CAUTION_DAYS)];
}
// --- end bank view
