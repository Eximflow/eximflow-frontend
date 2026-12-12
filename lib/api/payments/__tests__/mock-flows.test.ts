/**
 * The money mock adapters end to end (mock mode, 0 ms latency): the seed is consistent, and every flow enforces the
 * backend's rules with its codes — 409 state, 422 input, 412 stale version, 428 missing If-Match, 403 role.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isApiError } from "@/lib/api/core/errors";
import { callOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import { subscribeMockStream } from "@/lib/api/stream/mock";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import * as D from "../decimal";
import { addDays } from "../dates";
import { resetAllMoneyMocks, db, today } from "../mock";
import { paymentsApi } from "../index";
import { invoicesApi } from "@/lib/api/invoices";
import { receiptsApi } from "@/lib/api/receipts";
import { proceedsApi } from "@/lib/api/proceeds";
import { incentivesApi } from "@/lib/api/incentives";
import { partiesApi } from "@/lib/api/parties";
import { SALES_ORDERS, SHIPMENTS } from "../mock/directory";

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    if (isApiError(err)) return `${err.status} ${err.code ?? err.kind}`;
    throw err;
  }
  return "ok";
}

const byRef = (ref: string) => db().invoices.find((i) => i.ref === ref)!;

beforeEach(() => {
  resetAllMoneyMocks();
  setCurrentDemo(null);
});
afterEach(() => setCurrentDemo(null));

describe("seed", () => {
  it("is consistent: balances, statuses, allocations and realisations agree", async () => {
    const page = await invoicesApi.list({ limit: 200 });
    for (const inv of page.items) {
      if (inv.status === "draft" || inv.status === "cancelled") continue;
      const detail = await invoicesApi.get(inv.id);
      const settled = D.sum(detail.allocations.map((a) => D.add(a.invoice_amount, a.bank_charges)));
      expect(D.eq(settled, inv.settled_amount!), inv.ref ?? "").toBe(true);
      expect(D.eq(inv.outstanding_amount!, D.sub(inv.adjusted_total!, inv.settled_amount!))).toBe(true);
    }
    const s = await paymentsApi.summary();
    expect(s.amounts_visible).toBe(true);
    expect(s.unallocated_payments.map((u) => [u.currency, u.amount])).toEqual([
      ["EUR", "5000.00"],
      ["USD", "18900.00"],
    ]);
    expect(s.reminders_waiting).toBe(1);
    // 3 export invoices of the demo, plus 6 paid commission invoices (#539) whose realisations are still open.
    expect(s.realisation_open).toBe(9);
    expect(s.incentives_blocked).toBe(3);
    expect(s.overdue.some((o) => o.currency === "JPY" && o.amount === "4860000")).toBe(true);
  });

  it("spans many currencies and countries", async () => {
    const page = await invoicesApi.list({ limit: 200 });
    expect(new Set(page.items.map((i) => i.currency))).toEqual(new Set(["EUR", "USD", "GBP", "JPY", "AED"]));
    expect(page.items.find((i) => i.currency === "JPY")?.total_amount).toBe("4860000");
  });

  it("serves the same data through the typed operations (useOp in mock mode)", async () => {
    const viaOp = await callOp("payments_summary");
    expect(viaOp.reminders_waiting).toBe(1);
    const inv = await callOp("get_invoice", { path: { invoice_id: byRef("INV-2026-0141").id } });
    expect(inv.status).toBe("paid");
  });
});

describe("invoices", () => {
  it("drafts, edits, finalises and locks", async () => {
    const order = SALES_ORDERS[1]; // Demo Noor, USD 36,250, fully invoiced
    expect(await code(invoicesApi.create({ sales_order_id: order.id, amount: "1.00", kind: "commercial", draft: false }))).toBe("422 over_invoiced");
    const so = SALES_ORDERS[5]; // Great Lakes, 73,500: 64,000 + 9,500 cancelled → 9,500 left
    const draft = await invoicesApi.create({ sales_order_id: so.id, kind: "commercial", draft: true, issue_date: today() });
    expect(draft).toMatchObject({ status: "draft", ref: null, total_amount: "9500.00", due_date: addDays(today(), 30) });
    expect(await code(invoicesApi.update(draft.id, { due_date: addDays(today(), -1) }, draft.version))).toBe("422 due_before_issue");
    expect(await code(invoicesApi.update(draft.id, { notes: "x" }, draft.version + 5))).toBe("412 precondition_failed");
    const edited = await invoicesApi.update(draft.id, { amount: "9000.00", payment_terms_days: 45 }, draft.version);
    expect(edited).toMatchObject({ total_amount: "9000.00", due_date: addDays(today(), 45), version: draft.version + 1 });
    const issued = await invoicesApi.finalize(edited.id, null, edited.version);
    expect(issued).toMatchObject({ status: "open", ref: "INV-2026-0153" });
    expect(await code(invoicesApi.update(issued.id, { notes: "x" }, issued.version))).toBe("409 invoice_locked");
    expect(await code(invoicesApi.finalize(issued.id, null, issued.version))).toBe("409 invoice_not_draft");
  });

  it("issues at once unless asked for a draft, and checks the shipment belongs to the order", async () => {
    const so = SALES_ORDERS[5];
    expect(await code(invoicesApi.create({ sales_order_id: so.id, shipment_id: SHIPMENTS[0].id, kind: "commercial", draft: false }))).toBe("422 shipment_other_customer");
    const inv = await invoicesApi.create({ sales_order_id: so.id, amount: "100.00", kind: "commercial", draft: false });
    expect(inv.status).toBe("open");
  });

  it("cancels only when nothing points at it", async () => {
    const paid = byRef("INV-2026-0141");
    expect(await code(invoicesApi.cancel(paid.id, "Wrong", paid.version))).toBe("409 invoice_has_allocations");
    const noted = byRef("INV-2026-0149");
    expect(await code(invoicesApi.cancel(noted.id, "Wrong", noted.version))).toBe("409 invoice_has_notes");
    const free = byRef("INV-2026-0147");
    expect(await code(invoicesApi.cancel(free.id, " ", free.version))).toBe("422 cancel_reason_required");
    expect((await invoicesApi.cancel(free.id, "Order cancelled", free.version)).status).toBe("cancelled");
  });

  it("needs If-Match on writes to versioned records", async () => {
    const free = byRef("INV-2026-0147");
    expect(await code(callOp("transition_invoice", { path: { invoice_id: free.id }, body: { to: "cancelled", reason: "x" } }))).toBe("428 precondition_required");
  });

  it("credit notes move the balance; over-credit is refused; cancelling reverses", async () => {
    const inv = byRef("INV-2026-0142"); // 36,250 + 350 debit, 20,000 settled → 16,600 outstanding
    expect(await code(invoicesApi.createNote(inv.id, { kind: "credit", amount: "16600.01", reason: "Claim" }))).toBe("409 credit_exceeds_outstanding");
    const note = await invoicesApi.createNote(inv.id, { kind: "credit", amount: "600.00", tax_amount: "0", reason: "Late delivery discount" });
    expect(note).toMatchObject({ ref: "CN-2026-0002", kind_label: "Credit note", amount: "600.00" });
    let d = await invoicesApi.get(inv.id);
    expect(d).toMatchObject({ outstanding_amount: "16000.00", adjusted_total: "36000.00", status: "partially_paid" });
    const changed = await invoicesApi.updateNote(inv.id, note.id, { amount: "1000.00" }, note.version);
    expect(changed.version).toBe(2);
    d = await invoicesApi.get(inv.id);
    expect(d.outstanding_amount).toBe("15600.00");
    await invoicesApi.updateNote(inv.id, note.id, { status: "cancelled", cancel_reason: "Raised in error" }, changed.version);
    d = await invoicesApi.get(inv.id);
    expect(d.outstanding_amount).toBe("16600.00");
    expect(await code(invoicesApi.updateNote(inv.id, note.id, { amount: "1" }, 3))).toBe("409 note_cancelled");
    const draft = db().invoices.find((i) => i.status === "draft")!;
    expect(await code(invoicesApi.createNote(draft.id, { kind: "credit", amount: "1", reason: "x" }))).toBe("409 invoice_is_draft");
  });

  it("a credit note can settle an invoice on its own", async () => {
    const inv = byRef("INV-2026-0147");
    await invoicesApi.createNote(inv.id, { kind: "credit", amount: "21340.00", reason: "Goods returned" });
    expect((await invoicesApi.get(inv.id)).status).toBe("credited");
  });

  it("boards by bucket and by customer with totals per currency and patterns", async () => {
    const byBucket = await invoicesApi.board({ group_by: "bucket", show_empty: true });
    expect(byBucket.groups.map((g) => g.key)).toEqual(["current", "1_30", "31_60", "61_90", "90_plus"]);
    const late = byBucket.groups.find((g) => g.key === "90_plus")!;
    expect(late.items.map((i) => i.ref)).toEqual(["INV-2026-0144"]);
    expect(late.totals).toEqual([{ currency: "USD", count: 1, amount: "18900.00" }]);
    const byCustomer = await invoicesApi.board({ group_by: "customer" });
    const sabor = byCustomer.groups.find((g) => g.label === "Sabor do Demo Campo Alimentos Ltda")!;
    expect(sabor.payment_pattern?.label).toBe("Usually pays 12 days late");
  });

  it("filters the list by status, bucket, customer and search", async () => {
    expect((await invoicesApi.list({ status: ["draft"] })).items).toHaveLength(1);
    expect((await invoicesApi.list({ bucket: "61_90" })).items.map((i) => i.currency)).toEqual(["JPY"]);
    expect((await invoicesApi.list({ q: "chemie" })).items.map((i) => i.ref).sort()).toEqual(["INV-2026-0141", "INV-2026-0149", "INV-26-0115", "INV-26-0118"]); // the two open commission invoices (#539) are Demo Chemie's too
    const page = await invoicesApi.list({ limit: 5 });
    expect(page.items).toHaveLength(5);
    expect(page.next_cursor).toBe("5");
  });
});

describe("reminders", () => {
  it("lists due and overdue invoices with the next tone", async () => {
    const r = await invoicesApi.reminders({ due_within_days: 7 });
    const i143 = r.items.find((x) => x.invoice.ref === "INV-2026-0143")!;
    expect(i143).toMatchObject({ state: "overdue", next_tone: "firm", can_draft: true, reminders_count: 1 });
    const i151 = r.items.find((x) => x.invoice.ref === "INV-2026-0151")!;
    expect(i151).toMatchObject({ state: "due", next_tone: "courtesy" });
    const waiting = r.items.find((x) => x.invoice.ref === "INV-2026-0142")!;
    expect(waiting.can_draft).toBe(false);
  });

  it("drafts into Approvals; approval resolves it; too soon is refused", async () => {
    const events: string[] = [];
    const off = subscribeMockStream((e) => events.push(e.type));
    const inv = byRef("INV-2026-0143");
    const out = await invoicesApi.draftReminder(inv.id);
    expect(out.reminder).toMatchObject({ tone: "firm", approval_status: "pending" });
    expect(out.route).toContain(out.approval_id);
    expect(events).toContain("approval.created");
    expect(await code(invoicesApi.draftReminder(inv.id))).toBe("409 reminder_not_due");
    emitMockStreamEvent({ type: "approval.approved", subject_type: "approval", subject_id: out.approval_id, payload: { approval_id: out.approval_id } });
    expect((await invoicesApi.get(inv.id)).reminders.find((r) => r.approval_id === out.approval_id)?.approval_status).toBe("approved");
    off();
  });

  it("needs a contact, and an open invoice", async () => {
    expect(await code(invoicesApi.draftReminder(byRef("INV-2026-0148").id))).toBe("422 no_reminder_contact");
    expect(await code(invoicesApi.draftReminder(byRef("INV-2026-0141").id))).toBe("409 invoice_settled");
  });
});

describe("receipts and allocation", () => {
  it("records, suggests, allocates with bank charges, and starts realisation", async () => {
    const pay = await receiptsApi.record({ source: "manual", amount: "16550.00", currency: "USD", value_date: today(), payer_party_id: byRef("INV-2026-0142").customer_id, bank_reference: "FT26336AN1188", remitter_text: "DEMO NOOR INV-2026-0142 BALANCE" });
    expect(pay).toMatchObject({ status: "unallocated", unallocated_amount: "16550.00", status_label: "Not matched yet" });
    const s = await receiptsApi.suggestions(pay.id);
    expect(s.suggestions[0]).toMatchObject({ kind: "bank_charges", allocatable: true });
    expect(s.suggestions[0].lines[0]).toMatchObject({ invoice_ref: "INV-2026-0142", bank_charges: "50.00" });
    const before = (await proceedsApi.realisations({ limit: 200 })).items.length;
    const res = await receiptsApi.allocate(pay.id, { lines: s.suggestions[0].lines.map((l) => ({ invoice_id: l.invoice_id, amount: l.amount, bank_charges: l.bank_charges })) }, pay.version);
    expect(res.payment).toMatchObject({ status: "allocated", unallocated_amount: "0.00" });
    expect(res.invoices[0]).toMatchObject({ status: "paid", outstanding_amount: "0.00" });
    expect(res.realisation_ids).toHaveLength(1);
    expect((await proceedsApi.realisations({ limit: 200 })).items.length).toBe(before + 1);
    expect(await code(receiptsApi.allocate(pay.id, { lines: [{ invoice_id: byRef("INV-2026-0143").id, amount: "1", bank_charges: "0" }] }))).toBe("409 nothing_left");
  });

  it("refuses duplicates and inconsistent conversions", async () => {
    expect(await code(receiptsApi.record({ source: "manual", amount: "48600.00", currency: "EUR", value_date: addDays(today(), -28), bank_reference: "SWIFT 2611RCH4471" }))).toBe("409 duplicate_payment");
    expect(await code(receiptsApi.record({ source: "manual", amount: "100.00", currency: "USD", value_date: today(), converted_amount: "9000.00", converted_currency: "INR", fx_rate: "84", fx_rate_date: today() }))).toBe("422 fx_inconsistent");
  });

  it("matches across currencies at the recorded rate", async () => {
    const eur = db().payments.find((p) => p.currency === "EUR" && p.status === "unallocated")!;
    const gbp = byRef("INV-2026-0147");
    const res = await receiptsApi.allocate(eur.id, { lines: [{ invoice_id: gbp.id, amount: "5000.00", bank_charges: "0" }] });
    expect(res.payment.allocations[0]).toMatchObject({ invoice_amount: "4210.00", invoice_currency: "GBP", fx_rate: "0.842" });
    expect(res.invoices[0]).toMatchObject({ status: "partially_paid", outstanding_amount: "17130.00" });
  });

  it("undoes an allocation and cancels the realisation it started; refused once a later stage exists", async () => {
    const p3 = db().payments.find((p) => p.amount === "63955.00")!;
    const alloc = db().allocations.find((a) => a.payment_id === p3.id)!;
    expect(await code(receiptsApi.undoAllocation(p3.id, alloc.id, p3.version + 1, "Wrong invoice"))).toBe("412 precondition_failed");
    const back = await receiptsApi.undoAllocation(p3.id, alloc.id, p3.version, "Wrong invoice");
    expect(back).toMatchObject({ status: "unallocated", allocations: [], reversed_allocations: [{ reversal_reason: "Wrong invoice" }] });
    expect((await invoicesApi.get(alloc.invoice_id)).status).toBe("open");
    expect(db().realisations.find((r) => r.allocation_id === alloc.id)?.status).toBe("cancelled");
    expect(await code(receiptsApi.undoAllocation(p3.id, alloc.id, back.version))).toBe("409 allocation_reversed");
    const p1 = db().payments.find((p) => p.amount === "48600.00")!;
    const a1 = db().allocations.find((a) => a.payment_id === p1.id)!;
    expect(await code(receiptsApi.undoAllocation(p1.id, a1.id, p1.version))).toBe("409 realisation_in_progress");
  });

  it("imports a statement: creates receipts, counts duplicates and debits", async () => {
    const csv = ["date,description,reference,debit,credit,currency", `${today()},MEKONG TEXTILES,VCB-77,,"27,780.00",USD`, `${today()},FEE,F1,12.00,,USD`, `${addDays(today(), -28)},RHEIN,SWIFT 2611RCH4471,,48600.00,EUR`].join("\n");
    const r = await receiptsApi.importStatement(new Blob([csv], { type: "text/csv" }));
    expect(r).toMatchObject({ format: "csv", skipped_debits: 1, skipped_duplicates: 1 });
    expect(r.created.map((p) => [p.amount, p.source])).toEqual([["27780.00", "statement_line"]]);
  });

  it("auto-applies under the tenant's threshold only", async () => {
    const s = await paymentsApi.settings();
    await paymentsApi.updateSettings({ ...s, auto_apply_currency: "USD", auto_apply_max_amount: "50000", auto_apply_min_confidence: "0.5" }, s.version);
    const pay = await receiptsApi.record({ source: "manual", amount: "14200.00", currency: "USD", value_date: today(), payer_party_id: byRef("INV-2026-0151").customer_id, remitter_text: "SABOR DO CAMPO INV-2026-0151" });
    expect(pay.allocations[0]).toMatchObject({ method: "auto" });
    expect(await code(paymentsApi.updateSettings({ ...s, auto_apply_currency: "USD", auto_apply_max_amount: null }))).toBe("422 settings_threshold_currency");
  });

  it("reads a bank advice into a suggested payment (AI twin)", async () => {
    const s = await receiptsApi.suggestFromMessage("msg-1");
    expect(s.is_payment_advice).toBe(true);
    expect(s.evidence.every((e) => e.found)).toBe(true);
    expect(s.payment?.source).toBe("advice_email");
  });
});

describe("ageing", () => {
  it("reports per currency with base equivalents and LC-secured parts", async () => {
    const r = await paymentsApi.ageing({ group_by: "buyer" });
    expect(r.base_currency).toBe("INR");
    expect(r.missing_rates).toEqual([]);
    const usd = r.totals.find((t) => t.currency === "USD")!;
    expect(usd.secured).toBe("27780.00");
    expect(r.groups.find((g) => g.label === "Hokuto Trading KK")?.currencies[0].buckets.find((b) => b.bucket === "61_90")?.amount).toBe("4860000");
    expect(r.base?.total).not.toBeNull();
  });

  it("treats currency as an invoice-currency filter and keeps the workspace base", async () => {
    const all = await paymentsApi.ageing();
    expect(all.base_currency).toBe("INR");
    expect(all.totals.map((t) => t.currency).sort()).toContain("USD");
    const usd = await paymentsApi.ageing({ currency: "USD" });
    expect(usd.base_currency).toBe("INR");
    expect(usd.totals.map((t) => t.currency)).toEqual(["USD"]);
    expect(usd.missing_rates).toEqual([]);
    expect(usd.base?.total).not.toBeNull();
    const none = await paymentsApi.ageing({ currency: "CHF" });
    expect(none.totals).toEqual([]);
  });
});

describe("roles", () => {
  it("trade roles see status without amounts and can't write", async () => {
    setCurrentDemo("demo_ops");
    const page = await invoicesApi.list({ limit: 3 });
    expect(page.items[0]).toMatchObject({ amounts_visible: false, total_amount: null, outstanding_amount: null });
    const s = await paymentsApi.summary();
    expect(s.overdue[0].amount).toBeNull();
    expect(s.unallocated_payments).toEqual([]);
    expect(await code(receiptsApi.list())).toBe("403 forbidden");
    expect(await code(invoicesApi.createNote(byRef("INV-2026-0147").id, { kind: "credit", amount: "1", reason: "x" }))).toBe("403 forbidden");
  });

  it("finance can do everything here; viewers can read status only", async () => {
    setCurrentDemo("demo_finance");
    expect((await receiptsApi.list()).items.length).toBeGreaterThan(0);
    setCurrentDemo("demo_viewer");
    expect((await invoicesApi.list()).items[0].amounts_visible).toBe(false);
    expect(await code(paymentsApi.settings())).toBe("403 forbidden");
  });
});

describe("realisation, remittances and certificates", () => {
  it("records stages in order and completes", async () => {
    const r = db().realisations.find((x) => x.invoice_ref === "INV-2026-0141")!;
    expect(await code(proceedsApi.recordStage(r.id, { stage: "ebrc_issued", reference: "X" }))).toBe("409 stage_out_of_order");
    expect(await code(proceedsApi.recordStage(r.id, { stage: "payment_received" }))).toBe("409 stage_automatic");
    const filed = await proceedsApi.recordStage(r.id, { stage: "ebrc_filed", reference: "F-1" }, r.version);
    expect(filed.current_stage).toBe("ebrc_filed");
    const done = await proceedsApi.recordStage(r.id, { stage: "ebrc_issued", reference: "EBRC26HDFC000999" });
    expect(done).toMatchObject({ status: "complete", next_stage: null });
    expect(await code(proceedsApi.recordStage(r.id, { stage: "ebrc_issued" }))).toBe("409 realisation_complete");
  });

  it("drafts the filing data when the bank advice is recorded", async () => {
    const r = db().realisations.find((x) => x.invoice_ref === "INV-2026-0146")!;
    const next = await proceedsApi.recordStage(r.id, { stage: "bank_advice", reference: "IRM0026133104" });
    expect(next.filing_draft).toMatchObject({ invoice_number: "INV-2026-0146", fira_number: "IRM0026133104", buyer_country: "US" });
  });

  it("records, maps and unmaps inward remittances", async () => {
    expect(await code(proceedsApi.createRemittance({ reference: "IRM0026118871", amount: "1", currency: "EUR", remittance_date: today() }))).toBe("409 duplicate_remittance");
    expect(await code(proceedsApi.createRemittance({ reference: "IRM1", amount: "1", currency: "EUR", remittance_date: today(), purpose_code: "X" }))).toBe("422 remittance_purpose_format");
    const irm = db().remittances.find((x) => x.reference === "IRM0026133104")!;
    const read = await proceedsApi.remittance(irm.id);
    expect(read).toMatchObject({ status: "unallocated", available_amount: "63955.00", reference_label: "IRM number", certificate_eligible: true });
    const i146 = byRef("INV-2026-0146");
    expect(await code(proceedsApi.allocateRemittance(irm.id, { lines: [{ invoice_id: i146.id, amount: "64000.01" }] }, read.version))).toBe("422 remittance_exceeds_available");
    expect(await code(proceedsApi.allocateRemittance(irm.id, { lines: [{ invoice_id: i146.id, amount: "63955.00" }] }, undefined as unknown as number))).toBe("428 precondition_required");
    expect(await code(proceedsApi.allocateRemittance(irm.id, { lines: [{ invoice_id: i146.id, amount: "63955.00" }] }, read.version + 5))).toMatch(/^412/);
    const mapped = await proceedsApi.allocateRemittance(irm.id, { lines: [{ invoice_id: i146.id, amount: "63955.00" }] }, read.version);
    expect(mapped).toMatchObject({ status: "allocated", available_amount: "0.00" });
    expect(mapped.allocations[0]).toMatchObject({ declaration_ref: "7338706", port_code: "INMAA1" });
    expect(await code(invoicesApi.cancel(i146.id, "x", i146.version))).toBe("409 invoice_has_allocations");
    expect(await code(proceedsApi.undoRemittanceAllocation(irm.id, mapped.allocations[0].id, undefined as unknown as number))).toBe("428 precondition_required");
    expect(await code(proceedsApi.undoRemittanceAllocation(irm.id, mapped.allocations[0].id, mapped.version - 1))).toMatch(/^412/);
    const undone = await proceedsApi.undoRemittanceAllocation(irm.id, mapped.allocations[0].id, mapped.version, "Mapped to the wrong bill");
    expect(undone.status).toBe("unallocated");
    expect(await code(proceedsApi.undoRemittanceAllocation(irm.id, mapped.allocations[0].id, undone.version))).toBe("409 remittance_allocation_reversed");
    const list = await proceedsApi.remittances({ status: ["partially_allocated"] });
    expect(list.items.map((x) => x.reference)).toEqual(["IRM0026129977"]);
  });

  it("imports certificates and completes matched realisations", async () => {
    const r = db().realisations.find((x) => x.invoice_ref === "INV-2026-0142")!;
    const csv = [
      "eBRC Number,eBRC Date,Shipping Bill Number,Invoice Number,Realised Currency,Realised Value,Realisation Date,Status",
      `EBRC26NEW0001,${today()},${r.declaration_ref},INV-2026-0142,USD,20000.00,${r.realised_on},Active`,
      `EBRC26NEW0002,${today()},9999999,,USD,10.00,${today()},Active`,
      `EBRC26HDFC000412,${today()},x,,GBP,1.00,${today()},Active`,
    ].join("\n");
    const res = await proceedsApi.importCertificates(new Blob([csv]));
    expect(res).toMatchObject({ matched: 1, unmatched: 1, duplicates: 1, name: "e-BRC" });
    expect(db().realisations.find((x) => x.id === r.id)?.status).toBe("complete");
    const list = await proceedsApi.certificates({ match_status: ["unmatched"] });
    expect(list.items.map((c) => c.number).sort()).toEqual(["EBRC26ICIC000977", "EBRC26NEW0002"]);
  });
});

describe("incentives", () => {
  it("follows blockers; a declaration fix makes it claimable; received needs the amount", async () => {
    const igst = db().incentives.find((c) => c.programme_code === "IGST_REFUND")!;
    expect(igst.blockers.map((b) => b.code)).toEqual(["value_mismatch", "egm_pending"]);
    expect(await code(incentivesApi.update(igst.id, { status: "claimed" }, igst.version))).toBe("409 claim_blocked");
    const fixed = await incentivesApi.update(igst.id, { declaration_data: { invoice_value: "52400.00", invoice_currency: "USD", egm_filed: true } }, igst.version);
    expect(fixed).toMatchObject({ status: "eligible", blockers: [] });
    const claimed = await incentivesApi.update(igst.id, { status: "claimed", claimed_amount: "62880.00" }, fixed.version);
    expect(claimed.status).toBe("claimed");
    expect(await code(incentivesApi.update(igst.id, { status: "received" }, claimed.version))).toBe("422 credit_amount_required");
    expect(await code(incentivesApi.update(igst.id, { status: "eligible" }, claimed.version))).toBe("409 status_computed");
    const received = await incentivesApi.update(igst.id, { status: "received", received_amount: "62880.00" }, claimed.version);
    expect(received.status_label).toBe("Received");
  });

  it("drafts an amendment for the broker when the declaration needs one", async () => {
    const dbk = db().incentives.find((c) => c.programme_code === "DBK" && c.status === "blocked")!;
    expect(dbk.amendment_approval_id).not.toBeNull();
  });

  it("refuses unknown programmes and duplicate claims", async () => {
    expect(await code(incentivesApi.create({ programme_code: "MEIS", shipment_id: SHIPMENTS[1].id }))).toBe("422 programme_unknown");
    expect(await code(incentivesApi.create({ programme_code: "RODTEP", shipment_id: SHIPMENTS[0].id }))).toBe("409 duplicate_claim");
    const c = await incentivesApi.create({ programme_code: "RODTEP", shipment_id: SHIPMENTS[1].id, currency: "INR", expected_amount: "65250.00" });
    expect(c).toMatchObject({ status: "eligible", declaration_ref: "7338702" });
    expect((await incentivesApi.list({ programme: "RODTEP" })).items.length).toBe(5);
  });
});

describe("P1 resources (MOCK endpoints)", () => {
  it("forward contracts: utilise, roll over, cancel", async () => {
    const list = await paymentsApi.forwards();
    const f1 = list.items.find((f) => f.ref === "FWD-2026-001")!;
    expect(f1).toMatchObject({ status: "partly_utilised", balance_amount: "60000.00", gain_loss: "25600.00" });
    expect(list.items.find((f) => f.ref === "FWD-2026-003")?.status).toBe("expired");
    expect(await code(paymentsApi.utiliseForward(f1.id, { amount: "60000.01", spot_rate: "84" }, f1.version))).toBe("422 forward_exceeds_balance");
    const used = await paymentsApi.utiliseForward(f1.id, { amount: "60000.00", spot_rate: "84.15" }, f1.version);
    expect(used).toMatchObject({ status: "utilised", balance_amount: "0.00", gain_loss: "55600.00" });
    const f2 = list.items.find((f) => f.ref === "FWD-2026-002")!;
    const rolled = await paymentsApi.rolloverForward(f2.id, { to_maturity: addDays(f2.maturity_date, 30), to_rate: "90.40" }, f2.version);
    expect(rolled).toMatchObject({ status: "rolled_over", rate: "90.4" });
    expect(rolled.rollovers).toHaveLength(1);
    const cancelled = await paymentsApi.cancelForward(f2.id, { reason: "Buyer prepaid", spot_rate: "90.00" }, rolled.version);
    expect(cancelled).toMatchObject({ status: "cancelled", gain_loss: "20000.00" });
    const booked = await paymentsApi.bookForward({ bank_name: "HDFC Bank", base: "USD", quote: "INR", amount: "10000", rate: "84.5", maturity_date: addDays(today(), 90) });
    expect(booked.ref).toBe("FWD-2026-005");
  });

  it("vendor bills: totals, allocations equal to the total, duplicates, archive with dependents", async () => {
    const vendor = (await paymentsApi.vendorBills()).items[0].vendor_id;
    const ship = SHIPMENTS[2].id;
    expect(await code(paymentsApi.createVendorBill({ vendor_id: vendor, bill_no: "N1", bill_date: today(), currency: "USD", lines: [{ category: "freight", description: "Ocean", amount: "1000" }], allocations: [{ shipment_id: ship, amount: "999" }] }))).toBe(
      "422 vendor_bill_allocation_total",
    );
    const b = await paymentsApi.createVendorBill({ vendor_id: vendor, bill_no: "N1", bill_date: today(), currency: "USD", lines: [{ category: "freight", description: "Ocean", amount: "1000", tax_amount: "0" }], allocations: [{ shipment_id: ship, amount: "1000" }] });
    expect(b).toMatchObject({ total: "1000.00", status: "unpaid", allocated_amount: "1000.00" });
    expect(await code(paymentsApi.createVendorBill({ vendor_id: vendor, bill_no: "n1", bill_date: today(), currency: "USD", lines: [{ category: "freight", description: "x", amount: "1" }] }))).toBe("409 vendor_bill_duplicate");
    const paid = await paymentsApi.updateVendorBill(b.id, { paid_amount: "400" }, b.version);
    expect(paid).toMatchObject({ status: "partly_paid", outstanding_amount: "600.00" });
    const closed = (await paymentsApi.vendorBills()).items.find((x) => x.bill_no === "HDFC-TS-77812")!;
    const err = await paymentsApi.archiveVendorBill(closed.id, closed.version).catch((e: unknown) => e);
    expect(isApiError(err) && err.dependents[0]?.refs).toEqual([SHIPMENTS[10].ref]);
    await paymentsApi.archiveVendorBill(b.id, paid.version);
    expect((await paymentsApi.vendorBills()).items.some((x) => x.id === b.id)).toBe(false);
  });

  it("shipment margin: costed vs actual in base currency", async () => {
    const m = await paymentsApi.shipmentMargin(SHIPMENTS[0].id);
    expect(m.currency).toBe("INR");
    expect(m.lines.find((l) => l.key === "freight")?.actual).toBe("235550.00");
    expect(m.actual_margin).not.toBeNull();
    setCurrentDemo("demo_ops");
    expect(await code(paymentsApi.shipmentMargin(SHIPMENTS[0].id))).toBe("403 forbidden");
  });

  it("realisation requests go out through an approval; an approved extension moves the deadline", async () => {
    const r = db().realisations.find((x) => x.invoice_ref === "INV-2026-0142")!;
    const asked = addDays(r.deadline!, 90);
    const req = await proceedsApi.createRequest({ kind: "extension", invoice_ids: [r.invoice_id], realisation_ids: [r.id], reason: "Buyer's bank is reconciling", requested_date: asked });
    expect(req).toMatchObject({ status: "draft", kind_label: "Extension of time" });
    // As on the real API (#98): nothing is proposed until the letter is drafted and sent for approval.
    expect(req.approval_id).toBeNull();
    const drafted = await proceedsApi.draftRequestLetter(req.id);
    expect(drafted.letter_document_id).not.toBeNull();
    const bank = await partiesApi.create({ legal_name: "Demo Harbour Commercial Bank Ltd", roles: ["bank"], country: "IN" }, { idempotencyKey: "rrq-bank" });
    const proposed = await proceedsApi.sendRequest(req.id, { bank_party_id: bank.id, contact_ids: ["c-1"] }, drafted.version);
    expect(proposed.approval_id).not.toBeNull();
    expect(proposed.status).toBe("draft");
    const sent = await proceedsApi.updateRequest(req.id, { status: "sent" }, proposed.version);
    const approved = await proceedsApi.updateRequest(req.id, { status: "approved", bank_reference: "HDFC/EXT/2611" }, sent.version);
    expect(approved.status).toBe("approved");
    expect(db().realisations.find((x) => x.id === r.id)?.deadline).toBe(asked);
    expect(await code(proceedsApi.updateRequest(req.id, { status: "withdrawn" }, approved.version))).toBe("409 request_closed");
  });

  it("scrips, licences and the compliance calendar", async () => {
    const scrips = await incentivesApi.scrips();
    const active = scrips.items.find((s) => s.status === "partly_used")!;
    const used = await incentivesApi.utiliseScrip(active.id, { amount: "1000.00", reference: "BE 4600001" }, active.version);
    expect(used.balance_amount).toBe("13850.00");
    const expired = scrips.items.find((s) => s.status === "expired")!;
    expect(await code(incentivesApi.utiliseScrip(expired.id, { amount: "1", reference: "BE" }, expired.version))).toBe("409 scrip_expired");
    const lic = (await incentivesApi.licences()).items[0];
    const linked = await incentivesApi.linkLicence(lic.id, { kind: "export", document_ref: "SB 7338703", document_date: today(), line_no: 1, value: "4400000.00" }, lic.version);
    expect(linked.eo_fulfilled_value).toBe("14275000.00");
    const cal = await incentivesApi.calendar({ from: addDays(today(), -30), to: addDays(today(), 400) });
    expect(new Set(cal.items.map((i) => i.kind))).toEqual(new Set(["registration_renewal", "realisation_deadline", "claim_deadline", "scrip_expiry", "licence_expiry", "eo_due"]));
  });
});
