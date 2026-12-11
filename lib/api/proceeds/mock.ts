/** Proceeds mock adapter over the shared money mock database, plus typed-operation handlers for mock mode. */
import { defineMockOp } from "@/lib/api/core/ops";
import { fileText, mocked, switchable, unprocessable } from "@/lib/api/payments/adapter";
import * as m from "@/lib/api/payments/mock";
import { onApprovalChanged } from "@/lib/api/approvals/mock/state";
import type { ProceedsApi } from "./api";
// --- #353 countdown (imports)
import { mockError, mockPage } from "@/lib/api/core/mock";
import { dayKey } from "@/lib/dates";
import { addDays } from "@/lib/api/payments/dates";
import * as D from "@/lib/api/payments/decimal";
import type { ExportProceedsDetail, ExportProceedsPage, ExportProceedsQuery, ExportProceedsRow, ProceedsBand } from "./api";
// --- end #353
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
  createRequest: (body) => mocked(() => m.createRequest(body)),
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
  defineMockOp("create_realisation_request", ({ body }) => mocked(() => m.createRequest(body!)));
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
// Synthetic open shipping bills for every band. The first rows lean on the money mock's realisation records so a
// drafted request can be created for real; every date is relative to the workspace day (never UTC).

const CD_STEP_LABELS: Record<string, string> = { invoice: "Invoice", payment_received: "Payment received", bank_advice: "IRM / FIRA / bank advice received", ebrc_filed: "e-BRC filed", ebrc_issued: "e-BRC issued" };
const CD_STEPS = Object.keys(CD_STEP_LABELS);
const cdId = (kind: number, n: number) => `00000000-0000-4000-8${String(kind).padStart(3, "0")}-${String(n).padStart(12, "0")}`;
const CD_DECL = 61;
const CD_SHIP = 62;

type StepState = "done" | "partial" | "missing" | "not_yet";

function cdSteps(states: StepState[]) {
  return CD_STEPS.map((step, i) => ({ step, label: CD_STEP_LABELS[step], status: states[i] ?? ("not_yet" as StepState) }));
}

function cdBand(days: number | null): ProceedsBand {
  if (days === null) return "no_due_date";
  if (days < -360) return "caution";
  if (days < 0) return "overdue";
  return days <= 30 ? "due_soon" : "ok";
}

interface CdSeed {
  n: number;
  bill: string;
  billOffset: number;
  customer: number;
  name: string;
  bank: string;
  due: number | null;
  basis: ExportProceedsRow["due_date_basis"];
  amounts: { currency: string; invoiced: string; received: string; outstanding: string; awaiting_proof: string }[];
  steps: StepState[];
  missing: string | null;
  next: ExportProceedsRow["next_action"];
  nextStage: string | null;
  /** Use a real money-mock realisation record for this row's drafts. */
  rec?: number;
}

const CD_SEEDS: CdSeed[] = [
  { n: 6, bill: "4408800", billOffset: -470, customer: 6, name: "Sabor do Campo Alimentos Ltda", bank: "6390005000009", due: -400, basis: "invoice_date", amounts: [{ currency: "USD", invoiced: "5000.00", received: "0.00", outstanding: "5000.00", awaiting_proof: "0.00" }], steps: ["done", "missing"], missing: "payment_received", next: "request_extension", nextStage: null },
  { n: 1, bill: "4410275", billOffset: -300, customer: 1, name: "Nordhafen Trading GmbH", bank: "6390005000009", due: -276, basis: "invoice_date", amounts: [{ currency: "USD", invoiced: "18355.00", received: "0.00", outstanding: "18355.00", awaiting_proof: "0.00" }], steps: ["done", "missing"], missing: "payment_received", next: "request_extension", nextStage: null, rec: 0 },
  { n: 5, bill: "4410390", billOffset: -120, customer: 2, name: "Al Noor Trading LLC", bank: "6390007000011", due: -45, basis: "extension", amounts: [{ currency: "USD", invoiced: "9400.00", received: "0.00", outstanding: "9400.00", awaiting_proof: "0.00" }], steps: ["done", "missing"], missing: "payment_received", next: "request_extension", nextStage: null, rec: 1 },
  { n: 4, bill: "4410560", billOffset: -80, customer: 3, name: "Thames Valley Foods Ltd", bank: "6390005000009", due: 9, basis: "realisation_record", amounts: [{ currency: "USD", invoiced: "20000.00", received: "12000.00", outstanding: "8000.00", awaiting_proof: "0.00" }, { currency: "EUR", invoiced: "6500.00", received: "0.00", outstanding: "6500.00", awaiting_proof: "0.00" }], steps: ["done", "partial"], missing: "payment_received", next: "collect_payment", nextStage: null },
  { n: 2, bill: "4410981", billOffset: -50, customer: 1, name: "Nordhafen Trading GmbH", bank: "6390005000009", due: 221, basis: "invoice_date", amounts: [{ currency: "USD", invoiced: "12000.00", received: "12000.00", outstanding: "0.00", awaiting_proof: "12000.00" }], steps: ["done", "done", "missing"], missing: "bank_advice", next: "get_bank_advice", nextStage: "bank_advice" },
  { n: 3, bill: "4411002", billOffset: -3, customer: 2, name: "Al Noor Trading LLC", bank: "6390007000011", due: null, basis: null, amounts: [], steps: ["missing"], missing: "invoice", next: "add_invoice", nextStage: null },
];

function cdRows(today: string): ExportProceedsRow[] {
  const recs = m.realisationRecs().filter((r) => r.status === "open");
  const requests = m.listRequests().items.filter((r) => r.status === "draft" || r.status === "sent");
  const free = recs.filter((r) => !requests.some((q) => q.realisation_ids.includes(r.id)));
  const held = recs.filter((r) => requests.some((q) => q.realisation_ids.includes(r.id)));
  return CD_SEEDS.map((sd): ExportProceedsRow => {
    // Row 0 uses a record with no live request; row 1 uses one that has a live request (when the seed has any).
    const rec = sd.rec === undefined ? undefined : sd.rec === 0 ? free[0] : (held[0] ?? free[1]);
    const days = sd.due === null ? null : sd.due;
    const due = sd.due === null ? null : addDays(today, sd.due);
    let open_requests: ExportProceedsRow["open_requests"] = rec ? requests.filter((q) => q.realisation_ids.includes(rec.id)).map((q) => ({ id: q.id, ref: q.ref, kind: q.kind, status: q.status, extended_deadline: q.extended_deadline })) : [];
    // The row meant to show a live extension keeps one even when the money mock has no sent request for its record.
    if (sd.rec === 1 && !open_requests.length) open_requests = [{ id: cdId(7, 1), ref: "RRQ-2026-000", kind: "extension", status: "sent", extended_deadline: null }];
    const overdue = days !== null && days < 0;
    const drafts: ExportProceedsRow["request_drafts"] = [];
    if (overdue && rec) {
      const latest = rec.deadline && due && rec.deadline > due ? rec.deadline : due!;
      const base = { invoice_ids: [rec.invoice_id], realisation_ids: [rec.id] };
      const outstanding = rec.amount ?? "0.00";
      drafts.push({ kind: "extension", currency: rec.currency, body: { ...base, kind: "extension", reason: `Buyer's payment for shipping bill ${sd.bill} is still awaited. We ask for more time to realise the proceeds.`, requested_date: addDays(latest, 365) } });
      drafts.push({ kind: "write_off", currency: rec.currency, body: { ...base, kind: "write_off", reason: `Shipping bill ${sd.bill} cannot be realised. We ask to write off the unrealised amount.`, amount: outstanding } });
    }
    const amounts = rec && sd.amounts[0] ? [{ ...sd.amounts[0], currency: rec.currency, invoiced: rec.amount ?? "0.00", outstanding: rec.amount ?? "0.00" }, ...sd.amounts.slice(1)] : sd.amounts;
    return {
      declaration_id: cdId(CD_DECL, sd.n),
      shipping_bill_number: sd.bill,
      shipping_bill_date: addDays(today, sd.billOffset),
      port_code: "INMUN1",
      shipment_id: cdId(CD_SHIP, sd.n),
      customer_id: cdId(1, sd.customer),
      customer_name: sd.name,
      bank_code: sd.bank,
      shared_shipment: false,
      open: true,
      amounts,
      due_date: due,
      due_date_basis: sd.basis,
      days_left: days,
      band: cdBand(days),
      steps: cdSteps(sd.steps),
      missing_step: sd.missing,
      next_action: open_requests.length && sd.next === "request_extension" ? "none" : sd.next,
      next_stage: sd.nextStage,
      open_requests,
      request_drafts: drafts,
    };
  }).sort((a, b) => (a.days_left ?? Number.POSITIVE_INFINITY) - (b.days_left ?? Number.POSITIVE_INFINITY));
}

export function listExportProceeds(q: ExportProceedsQuery = {}): ExportProceedsPage {
  m.requireRead();
  const today = dayKey(Date.now());
  const base = cdRows(today).filter((r) => (!q.customer_id || r.customer_id === q.customer_id) && (!q.bank_code || r.bank_code === q.bank_code) && (!q.shipment_id || r.shipment_id === q.shipment_id));
  const bands = q.band ?? [];
  const items = bands.length ? base.filter((r) => bands.includes(r.band)) : base;
  const totals = (["caution", "overdue", "due_soon", "ok", "no_due_date"] as const).map((band) => {
    const inBand = base.filter((r) => r.band === band);
    const byCurrency = new Map<string, string>();
    for (const r of inBand) for (const a of r.amounts) byCurrency.set(a.currency, D.add(byCurrency.get(a.currency) ?? "0", a.outstanding));
    return { band, count: inBand.length, outstanding: [...byCurrency].filter(([, v]) => !D.isZero(v)).map(([currency, amount]) => ({ currency, amount })) };
  });
  const page = mockPage(items, { cursor: q.cursor, limit: q.limit ?? 50 });
  return {
    ...page,
    as_of: today,
    tracked: true,
    truncated: false,
    totals,
    caution_rule: { label: "Caution-listing after unrealised export proceeds", after_days_overdue: 360, verified: true, accessed_on: "2026-12-01", sources: ["https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=11264"], verify: null },
    step_labels: CD_STEP_LABELS,
  };
}

export function getExportProceeds(declarationId: string): ExportProceedsDetail {
  m.requireRead();
  const today = dayKey(Date.now());
  const row = cdRows(today).find((r) => r.declaration_id === declarationId);
  if (!row) throw mockError(404, "Shipping bill was not found", { code: "shipping_bill_not_found" }, "Not found");
  const draftBody = row.request_drafts[0]?.body;
  const invoiceId = draftBody?.invoice_ids[0] ?? cdId(4, Number(declarationId.slice(-3)));
  const first = row.amounts[0];
  return {
    ...row,
    invoices: first
      ? [{ id: invoiceId, ref: `INV-${row.shipping_bill_number.slice(-4)}`, currency: first.currency, issue_date: row.shipping_bill_date ?? today, due_date: row.due_date, due_date_basis: row.due_date_basis, status: first.received === "0.00" ? "issued" : "partly_paid", total_amount: first.invoiced, outstanding_amount: first.outstanding }]
      : [],
    realisations: first && first.received !== "0.00" ? [{ id: draftBody?.realisation_ids?.[0] ?? cdId(5, Number(declarationId.slice(-3))), invoice_id: invoiceId, amount: first.received, currency: first.currency, current_stage: row.missing_step ?? "payment_received", deadline: row.due_date, payment_id: null, certificate_id: null, realised_on: addDays(today, -20), status: "open" }] : [],
    remittance_allocations: row.next_action === "get_bank_advice" && first ? [{ remittance_id: cdId(6, Number(declarationId.slice(-3))), reference: "IRM0026118871", remittance_date: addDays(today, -20), amount: first.received, currency: first.currency, invoice_id: invoiceId }] : [],
    requests: row.open_requests,
  };
}
// --- end #353
