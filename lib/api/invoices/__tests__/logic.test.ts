import { describe, expect, it } from "vitest";
import {
  adjustedOf,
  balanceOf,
  balanceValid,
  cancelProblem,
  composeReminder,
  datesAfter,
  draftProblem,
  invoiceActions,
  invoiceRow,
  invoiceTone,
  issuedStatus,
  noteDelta,
  notePreview,
  noteProblem,
  noteUpdateProblem,
  outstandingOf,
  paymentPattern,
  planReminder,
  primaryAction,
  reminderProblem,
  toneForDays,
  type Balance,
} from "../logic";
import type { Invoice } from "../api";

const T = "2026-12-02";
const b = (o: Partial<Balance> = {}): Balance => ({ total: "1000", debited: "0", credited: "0", settled: "0", ...o });

const inv = (o: Partial<Invoice> = {}): Invoice => ({
  id: "i1",
  ref: "INV-2026-0141",
  kind: "commercial",
  status: "open",
  status_label: "Open",
  trade_direction: "export",
  sales_order_id: null,
  shipment_id: null,
  customer_id: "c1",
  customer_name: "Demo Chemie Handel GmbH",
  pi_number: null,
  buyer_reference: null,
  currency: "USD",
  issue_date: "2026-11-01",
  due_date: "2026-12-01",
  payment_terms_days: 30,
  days_overdue: 1,
  bucket: "1_30",
  bucket_label: "1-30 days late",
  amounts_visible: true,
  total_amount: "1000.00",
  settled_amount: "0.00",
  outstanding_amount: "1000.00",
  settled_on: null,
  created_at: "",
  version: 3,
  credited_amount: "0.00",
  debited_amount: "0.00",
  adjusted_total: "1000.00",
  finalized_at: null,
  cancel_reason: null,
  ...o,
});

describe("balance and status", () => {
  it("adjusts by notes and settles by money", () => {
    const x = b({ debited: "50", credited: "200", settled: "300" });
    expect(adjustedOf(x)).toBe("850");
    expect(outstandingOf(x)).toBe("550");
    expect(issuedStatus(x)).toBe("partially_paid");
    expect(issuedStatus(b())).toBe("open");
    expect(issuedStatus(b({ settled: "1000" }))).toBe("paid");
    expect(issuedStatus(b({ credited: "1000" }))).toBe("credited");
    expect(issuedStatus(b({ credited: "400", settled: "600" }))).toBe("paid");
  });

  it("is invalid when outstanding goes negative", () => {
    expect(balanceValid(b({ credited: "1000.01" }))).toBe(false);
    expect(balanceValid(b({ total: "0" }))).toBe(false);
    expect(balanceValid(b({ settled: "1000" }))).toBe(true);
  });

  it("reads null when amounts are hidden", () => {
    expect(balanceOf(inv({ total_amount: null }))).toBeNull();
    expect(balanceOf(inv())).toEqual({ total: "1000.00", debited: "0.00", credited: "0.00", settled: "0.00" });
  });
});

describe("actions", () => {
  it("drafts can be edited and finalised, not paid or noted", () => {
    const a = invoiceActions(inv({ status: "draft" }));
    expect(a.edit.allowed && a.finalize.allowed).toBe(true);
    expect(a.record_payment.reason?.key).toBe("invoice_is_draft");
    expect(a.credit_note.reason?.key).toBe("invoice_is_draft");
    expect(primaryAction(inv({ status: "draft" }))).toBe("finalize");
  });

  it("issued invoices are locked; corrections are notes", () => {
    const a = invoiceActions(inv());
    expect(a.edit.reason?.key).toBe("invoice_locked");
    expect(a.finalize.reason?.key).toBe("invoice_not_draft");
    expect(a.credit_note.allowed).toBe(true);
    expect(primaryAction(inv())).toBe("record_payment");
  });

  it("cancelling is refused while money, notes or remittances point at it", () => {
    expect(invoiceActions(inv({ settled_amount: "10.00" })).cancel.reason?.key).toBe("invoice_has_allocations");
    expect(invoiceActions(inv(), { allocations: 0, notes: 1, remittances: 0 }).cancel.reason?.key).toBe("invoice_has_notes");
    expect(invoiceActions(inv(), { allocations: 0, notes: 0, remittances: 2 }).cancel.reason?.key).toBe("invoice_has_remittances");
    expect(invoiceActions(inv({ status: "cancelled" })).cancel.reason?.key).toBe("invoice_cancelled");
    expect(cancelProblem(inv(), " ", { allocations: 0, notes: 0, remittances: 0 })?.key).toBe("cancel_reason_required");
    expect(cancelProblem(inv(), "Duplicate", { allocations: 0, notes: 0, remittances: 0 })).toBeNull();
  });

  it("settled invoices offer nothing to collect", () => {
    expect(invoiceActions(inv({ status: "paid" })).record_payment.reason?.key).toBe("invoice_settled");
    expect(primaryAction(inv({ status: "paid" }))).toBeNull();
  });

  it("tones status", () => {
    expect(invoiceTone(inv({ days_overdue: 40 }))).toBe("block");
    expect(invoiceTone(inv({ days_overdue: 3 }))).toBe("warn");
    expect(invoiceTone(inv({ status: "paid" }))).toBe("ok");
    expect(invoiceTone(inv({ status: "cancelled" }))).toBe("muted");
    expect(invoiceRow(inv({ amounts_visible: false })).hidden).toBe(true);
  });
});

describe("draft edits", () => {
  const d = inv({ status: "draft", issue_date: "2026-12-01", due_date: "2026-12-31", payment_terms_days: 30 });
  it("moves the due date with terms unless one is given", () => {
    expect(datesAfter(d, { issue_date: "2026-12-10" })).toEqual({ issue: "2026-12-10", due: "2027-01-09", terms: 30 });
    expect(datesAfter(d, { payment_terms_days: 45 }).due).toBe("2027-01-15");
    expect(datesAfter(d, { due_date: "2027-02-01" })).toEqual({ issue: "2026-12-01", due: "2027-02-01", terms: null });
  });

  it("checks like the server", () => {
    expect(draftProblem(d, { due_date: "2026-11-01" })?.key).toBe("due_before_issue");
    expect(draftProblem(d, { amount: "10.001" })?.key).toBe("amount_precision");
    expect(draftProblem(d, { amount: "0" })?.key).toBe("amount_not_positive");
    expect(draftProblem(inv(), { notes: "x" })?.key).toBe("invoice_locked");
    expect(draftProblem(d, { amount: "500.50" })).toBeNull();
  });
});

describe("credit and debit notes", () => {
  const open = { status: "partially_paid" as const, currency: "USD", balance: b({ settled: "600" }) };
  it("refuses a credit beyond what is still owed", () => {
    const p = noteProblem(open, { kind: "credit", amount: "400.01", reason: "Short shipment" });
    expect(p?.key).toBe("credit_exceeds_outstanding");
    expect(p?.params?.outstanding).toBe("USD 400.00");
    expect(noteProblem(open, { kind: "credit", amount: "400", reason: "Short shipment" })).toBeNull();
  });

  it("checks tax, precision, state and reason", () => {
    expect(noteProblem(open, { kind: "debit", amount: "10", tax_amount: "11", reason: "x" })?.key).toBe("note_tax_exceeds_amount");
    expect(noteProblem(open, { kind: "debit", amount: "10.001", reason: "x" })?.key).toBe("amount_precision");
    expect(noteProblem({ ...open, status: "draft" }, { kind: "debit", amount: "10", reason: "x" })?.key).toBe("invoice_is_draft");
    expect(noteProblem(open, { kind: "debit", amount: "10", reason: " " })?.key).toBe("request_reason_required");
  });

  it("an update moves the invoice by the difference; cancelling reverses it", () => {
    const note = { kind: "debit" as const, amount: "300.00", tax_amount: null, status: "issued" as const };
    expect(noteDelta(note, { amount: "250" })).toBe("-50");
    expect(noteDelta(note, { status: "cancelled" })).toBe("-300");
    // debit 300 included: adjusted 1300, settled 1200 → cancelling the debit would leave less than received
    const withDebit = { currency: "USD", balance: b({ debited: "300", settled: "1200" }) };
    expect(noteUpdateProblem(withDebit, note, { status: "cancelled" })?.key).toBe("note_reduces_below_settled");
    expect(noteUpdateProblem(withDebit, { ...note, status: "cancelled" }, { amount: "1" })?.key).toBe("note_cancelled");
  });

  it("previews the balance after a note", () => {
    expect(notePreview(b({ settled: "200" }), "credit", "100", "USD")).toEqual({ adjusted: "900.00", outstanding: "700.00" });
    expect(notePreview(b(), "credit", "abc", "USD")).toBeNull();
  });
});

describe("reminder ladder", () => {
  it("picks the tone from days overdue", () => {
    expect(toneForDays(-4)).toBeNull();
    expect(toneForDays(-3)).toBe("courtesy");
    expect(toneForDays(0)).toBe("courtesy");
    expect(toneForDays(1)).toBe("friendly");
    expect(toneForDays(15)).toBe("firm");
    expect(toneForDays(45)).toBe("final");
  });

  it("escalates at least one step, keeps the gap, sends courtesy once", () => {
    expect(planReminder(10, [], T)).toBe("friendly");
    expect(planReminder(10, [{ tone: "friendly", drafted_on: "2026-11-30" }], T)).toBeNull();
    expect(planReminder(10, [{ tone: "friendly", drafted_on: "2026-11-20" }], T)).toBe("firm");
    expect(planReminder(-1, [{ tone: "courtesy", drafted_on: "2026-11-30" }], T)).toBeNull();
    expect(planReminder(2, [{ tone: "courtesy", drafted_on: "2026-12-01" }], T)).toBe("friendly");
    expect(planReminder(60, [{ tone: "final", drafted_on: "2026-11-01" }], T)).toBe("final");
  });

  it("explains why a reminder can't be drafted", () => {
    expect(reminderProblem(inv({ due_date: "2026-12-30" }), [], T)?.key).toBe("reminder_not_due");
    expect(reminderProblem(inv({ status: "paid" }), [], T)?.key).toBe("invoice_settled");
    expect(reminderProblem(inv(), [], T)).toBeNull();
  });

  it("composes the deterministic draft without bank details", () => {
    const d = composeReminder("firm", { company: "Demo Exports", customer: "Demo Noor Trading LLC", contact: "Omar Haddad", invoiceRef: "INV-2026-0142", currency: "USD", outstanding: "16600", dueDate: "2026-11-12", daysOverdue: 20 });
    expect(d.subject).toBe("Overdue: invoice INV-2026-0142 (USD 16,600.00), 20 days past due");
    expect(d.body).toContain("Dear Omar Haddad");
    expect(d.body).not.toMatch(/IBAN|SWIFT|account/i);
  });
});

describe("payment pattern", () => {
  it("needs a few paid invoices, then reads average lateness", () => {
    expect(paymentPattern([{ due_date: "2026-01-01", settled_on: "2026-01-03" }]).kind).toBe("not_enough_history");
    const late = paymentPattern([
      { due_date: "2026-01-01", settled_on: "2026-01-05" },
      { due_date: "2026-02-01", settled_on: "2026-02-05" },
      { due_date: "2026-03-01", settled_on: "2026-03-05" },
    ]);
    expect(late).toMatchObject({ kind: "late", label: "Usually pays 4 days late", average_days_late: "4.0", on_time_share: "0.00" });
    const onTime = paymentPattern([
      { due_date: "2026-01-01", settled_on: "2026-01-01" },
      { due_date: "2026-02-01", settled_on: "2026-01-31" },
      { due_date: "2026-03-01", settled_on: "2026-03-01" },
    ]);
    expect(onTime.kind).toBe("on_time");
  });
});
