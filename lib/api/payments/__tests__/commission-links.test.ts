/** The invoices and credit note the commissions fixtures link to exist in the payments mock, with sound money (#539). */
import { beforeEach, describe, expect, it } from "vitest";
import { setCurrentDemo } from "@/lib/auth/demo";
import { commissionAccrualFixtures } from "@/lib/api/commissions/fixtures";
import { invoicesApi } from "@/lib/api/invoices";
import { resetAllMoneyMocks } from "../mock";
import { paymentsApi } from "../index";

beforeEach(() => {
  resetAllMoneyMocks();
  setCurrentDemo(null);
});

const reversal = () => commissionAccrualFixtures().find((r) => r.reversed_by_note_id)!;

describe("commissions fixtures resolve in the payments mock", () => {
  it("every invoice_id of the commission accruals opens an invoice with the same number", async () => {
    for (const row of commissionAccrualFixtures()) {
      const invoice = await invoicesApi.get(row.invoice_id);
      expect(invoice.id).toBe(row.invoice_id);
      expect(invoice.ref).toBe(row.invoice_number);
    }
  });

  it("the invoice behind the reversal carries credit note CN-26-0004 for the reversing row's basis amount", async () => {
    const row = reversal();
    const invoice = await invoicesApi.get(row.invoice_id);
    const notes = await invoicesApi.notes(row.invoice_id, { limit: 200 });
    const note = notes.items.find((n) => n.id === row.reversed_by_note_id)!;
    expect(note.ref).toBe("CN-26-0004");
    expect(note.kind).toBe("credit");
    expect(note.invoice_id).toBe(row.invoice_id);
    expect(note.amount).toBe("1600.00");
    expect(Number(note.amount)).toBe(-Number(row.basis_amount));
    expect(invoice.credited_amount).toBe(note.amount);
    expect(note.note_date >= invoice.issue_date).toBe(true);
  });

  it("invoices run on 30-day terms from their issue date and have no buyer reference of ours", async () => {
    for (const row of commissionAccrualFixtures()) {
      const invoice = await invoicesApi.get(row.invoice_id);
      const days = (Date.parse(invoice.due_date) - Date.parse(invoice.issue_date)) / 86_400_000;
      expect(days).toBe(30);
      expect(invoice.payment_terms_days).toBe(30);
      expect(invoice.buyer_reference).toBeNull();
    }
  });

  it("payment_allocated rows are paid, invoice_finalised rows stay open", async () => {
    for (const row of commissionAccrualFixtures()) {
      if (row.source_event === "credit_note") continue;
      const invoice = await invoicesApi.get(row.invoice_id);
      expect(invoice.status).toBe(row.source_event === "payment_allocated" ? "paid" : "open");
    }
  });

  it("receivables grow only by the two open invoices: EUR 8,400 not yet due (ageing totals pinned)", async () => {
    const ageing = await paymentsApi.ageing({});
    const eur = ageing.totals.find((t) => t.currency === "EUR")!;
    expect(eur.count).toBe(3);
    expect(eur.total).toBe("19200.00");
    expect(eur.buckets.find((b) => b.bucket === "current")).toMatchObject({ amount: "8400.00", count: 2 });
    const usd = ageing.totals.find((t) => t.currency === "USD")!;
    expect(usd.count).toBe(5);
    expect(usd.total).toBe("129880.00");
    expect(ageing.totals.find((t) => t.currency === "GBP")!.total).toBe("21340.00");
    // The summary agrees: the paid commission invoices add nothing to money in motion, only the two open EUR ones do.
    const summary = await paymentsApi.summary();
    expect(summary.money_in_motion.find((m) => m.currency === "EUR")!.amount).toBe("19200.00");
    expect(summary.money_in_motion.find((m) => m.currency === "USD")!.amount).toBe("129880.00");
  });
});
