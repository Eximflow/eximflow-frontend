/** The invoices and credit note the commissions fixtures link to exist in the payments mock (#539). */
import { beforeEach, describe, expect, it } from "vitest";
import { setCurrentDemo } from "@/lib/auth/demo";
import { commissionAccrualFixtures } from "@/lib/api/commissions/fixtures";
import { invoicesApi } from "@/lib/api/invoices";
import { resetAllMoneyMocks } from "../mock";

beforeEach(() => {
  resetAllMoneyMocks();
  setCurrentDemo(null);
});

describe("commissions fixtures resolve in the payments mock", () => {
  it("every invoice_id of the commission accruals opens an invoice with the same number", async () => {
    for (const row of commissionAccrualFixtures()) {
      const invoice = await invoicesApi.get(row.invoice_id);
      expect(invoice.id).toBe(row.invoice_id);
      expect(invoice.ref).toBe(row.invoice_number);
    }
  });

  it("the invoice behind the reversal carries credit note CN-26-0004 on its Notes tab", async () => {
    const reversal = commissionAccrualFixtures().find((r) => r.reversed_by_note_id)!;
    const notes = await invoicesApi.notes(reversal.invoice_id, { limit: 200 });
    const note = notes.items.find((n) => n.id === reversal.reversed_by_note_id)!;
    expect(note.ref).toBe("CN-26-0004");
    expect(note.kind).toBe("credit");
    expect(note.invoice_id).toBe(reversal.invoice_id);
  });
});
