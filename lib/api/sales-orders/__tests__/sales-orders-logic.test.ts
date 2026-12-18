import { beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock, salesDb, salesOrderDetail } from "@/lib/api/sales/mock/db";
import type { Fulfilment } from "@/lib/api/sales/types";
import { salesOrdersApi } from "../mock";
import {
  amendBody,
  amendLinesFrom,
  attachPoBody,
  creditCheck,
  creditHeld,
  defaultPicks,
  bankDetailsText,
  withBankDetails,
  fulfilmentSummary,
  orderPaymentsSummary,
  pickValue,
  poSplitPreview,
  proformaChanges,
  proformaForm,
  proformaReadiness,
  proformaView,
  salesOrderActions,
  shipmentReadiness,
  validateAmend,
  validateCancel,
  validatePicks,
  validateProforma,
} from "../logic";

const so = (n: number) => salesOrderDetail(salesDb().salesOrders.get(sid("so", n)));
const ctx = { canWrite: true, canRestore: true, aiEnabled: true };
let f2: Fulfilment;
let f8: Fulfilment;

beforeEach(async () => {
  setApiMode("mock");
  resetSalesMock();
  f2 = await salesOrdersApi.fulfilment(sid("so", 2));
  f8 = await salesOrdersApi.fulfilment(sid("so", 8));
});

describe("actions", () => {
  it("follows the status of the order", () => {
    const draft = salesOrderActions(so(5), ctx);
    expect(draft.issuePi.allowed && draft.editPrices.allowed && draft.archive.allowed).toBe(true);
    expect(draft.cancelLines.reason).toBe("Edit the draft's lines instead.");
    expect(draft.createShipment.reason).toBe("Only a confirmed or partly shipped sales order can be shipped.");

    const pi = salesOrderActions(so(4), ctx);
    expect(pi.editPrices.reason).toBe("Prices change through an amendment once the PI is issued.");
    expect(pi.issuePi.reason).toMatch(/already issued/);
    expect(pi.confirm.allowed && pi.amend.allowed).toBe(true);

    const confirmed = salesOrderActions(so(1), ctx);
    expect(confirmed.createShipment.allowed && confirmed.createPurchaseOrders.allowed).toBe(true);
    expect(confirmed.archive.reason).toMatch(/came from an accepted quotation/);

    const partial = salesOrderActions(so(2), ctx);
    expect(partial.cancelOrder.reason).toBe("A partially shipped sales order can't be cancelled. Short-close its lines instead.");
    expect(salesOrderActions(so(6), ctx).amend.reason).toBe("Only an open sales order can be amended.");
    expect(salesOrderActions(so(5), { ...ctx, canWrite: false }).issuePi.reason).toBe("Your role can view sales orders but not change them.");
  });

  it("explains PI and shipment readiness", () => {
    expect(proformaReadiness(so(5)).ready).toBe(true);
    expect(proformaReadiness({ ...so(5), incoterm_place: null }).problems[0].code).toBe("incoterm_place_required");
    expect(shipmentReadiness({ ...so(1), payment_method: null }).problems[0].code).toBe("payment_method_missing");
  });
});

describe("fulfilment and shipments", () => {
  it("sums shipped and balance by value", () => {
    const s = fulfilmentSummary(f2, so(2));
    const unit = so(2).lines[0].unit_price!;
    expect(s.shippedValue).toEqual({ amount: (40000 * Number(unit)).toFixed(2), currency: "USD" });
    expect(s.balanceValue?.amount).toBe((35000 * Number(unit)).toFixed(2));
    expect(s.shippedShare).toBeCloseTo(40 / 75, 3);
    expect(s).toMatchObject({ linesOpen: 1, linesDone: 0, fullyShipped: false, tone: "info" });
  });

  it("defaults picks to the unallocated balance and validates them", () => {
    const picks = defaultPicks(so(8), f8);
    expect(picks.map((p) => p.quantity)).toEqual(["3000", "2500"]);
    expect(validatePicks(picks, [so(8)], new Map([[sid("so", 8), f8]]))).toEqual({});
    const over = [{ ...picks[0], quantity: "3001" }];
    expect(validatePicks(over, [so(8)], new Map([[sid("so", 8), f8]]))).toEqual({ "0.quantity": "Only 3000 pcs of line 1 is left to ship." });
    const mixed = [picks[0], { sales_order_id: sid("so", 1), line_id: so(1).lines[0].id, quantity: "1" }];
    expect(validatePicks(mixed, [so(8), so(1)], new Map())._).toBe("A shipment combines orders of one buyer only.");
    expect(pickValue({ unit_price: "2.98", discount_pct: "2.5" }, "1000", "USD")).toBe("2905.50");
  });
});

describe("cancel, amend and PO split", () => {
  it("does not offer a short-close for a converted remainder below order precision", () => {
    const line = { ...so(8).lines[0], quantity: "1000", cancelled_qty: "995.4640" };
    const fl = { ...f8.lines[0], allocated: "4.5359", unallocated: "0.0000" };
    expect(validateCancel(line, fl, "short_close", "", "Cut").body).toBeNull();
    expect(validateCancel(line, fl, "cancel", "0.0001", "Cut").body).toBeNull();
  });

  it("validates cancel and short-close against the open balance", () => {
    const line = so(8).lines[0];
    const fl = f8.lines[0];
    expect(validateCancel(line, fl, "cancel", "3500", "Cut").errors.qty).toBe("Only 3000 pcs of line 1 is open to cancel.");
    expect(validateCancel(line, fl, "short_close", "", "Cut").body).toEqual({ reason: "Cut", qty: null });
    expect(validateCancel(line, fl, "cancel", "200", " ").errors.reason).toBe("Give a reason.");
  });

  it("sends only what changed and checks the quantity floors", () => {
    const order = so(2);
    expect(amendBody(order, { header: { notes: order.notes } }, "r")).toBeNull();
    const lines = amendLinesFrom(order);
    lines[0].quantity = "50000";
    const body = amendBody(order, { header: { latest_ship_date: "2027-01-15" }, lines }, "Revised PO");
    expect(Object.keys(body!.changes).sort()).toEqual(["latest_ship_date", "lines"]);
    expect(validateAmend(order, f2, body)).toEqual({ "lines.0.quantity": "Line 1 can't go below 60000 pcs (shipped, allocated or cancelled)." });
    lines[0].quantity = "80000";
    expect(validateAmend(order, f2, amendBody(order, { header: {}, lines }, "Revised PO"))).toEqual({});
    expect(validateAmend(order, f2, amendBody(order, { header: {}, lines: [] }, "drop"))).toEqual({ "removed.1": "Line 1 is on a shipment or purchase order and can't be removed." });
  });

  it("excludes cancelled quantities without changing the order or repeating a purchased line", () => {
    const order = so(8);
    const lines = order.lines.map((l) => ({ ...l, quantity: "8.25", cancelled_qty: "8.25" }));
    expect(poSplitPreview({ ...order, lines }, new Set())).toMatchObject({ ready: false, groups: [] });
    lines[0].cancelled_qty = "2.50";
    expect(poSplitPreview({ ...order, lines }, new Set()).groups[0].lines.map((l) => l.quantity)).toEqual(["5.75"]);
    expect(lines[0].quantity).toBe("8.25");
    expect(poSplitPreview({ ...order, lines }, new Set([lines[0].id])).ready).toBe(false);
    expect(poSplitPreview(order, new Set(), []).ready).toBe(false);
  });

  it("previews the supplier split like the server", () => {
    const preview = poSplitPreview(so(8), new Set());
    expect(preview.ready).toBe(true);
    expect(preview.groups).toHaveLength(1);
    expect(preview.groups[0].total?.currency).toBe("AUD");
    const done = poSplitPreview(so(1), new Set(so(1).lines.map((l) => l.id)));
    expect(done).toMatchObject({ ready: false, problem: "No lines are ready for purchase orders. Give each line a supplier and a cost." });
    expect(done.skipped[0].reason).toBe("already_ordered");
    expect(poSplitPreview(so(5), new Set()).problem).toBe("Confirm the sales order before ordering from suppliers.");
  });
});

describe("proforma, buyer PO and credit", () => {
  it("builds the PI view and decides how the editor saves", () => {
    const v = proformaView(so(4));
    expect(v).toMatchObject({ number: "PI-26-0078", state: "final", advancePct: "30", needsBeneficiary: false, saveRoute: "amend", paymentMethod: "Advance payment" });
    expect(v.advance!.amount).toBe(so(4).advance_amount);
    expect(proformaView(so(5))).toMatchObject({ state: "not_issued", saveRoute: "update" });
    expect(proformaView(so(6)).saveRoute).toBe("locked");
  });

  it("removes API padding from a converted order's advance without rounding significant digits", () => {
    const order = { ...so(5), advance_pct: "30.0000", advance_amount: "8940.0000" };
    const form = proformaForm(order);
    expect(form).toMatchObject({ advance_mode: "pct", advance_pct: "30", advance_amount: "" });
    expect(proformaChanges(form)).toMatchObject({ advance_pct: "30", advance_amount: null });
    expect(proformaForm({ ...order, advance_pct: "30.2500" }).advance_pct).toBe("30.25");
    expect(proformaForm({ ...order, advance_pct: "30.2510" }).advance_pct).toBe("30.251");
    expect(proformaForm({ ...order, advance_pct: null }).advance_amount).toBe("8940");
  });

  it("validates the PI form (LC needs beneficiary details) and maps it to changes", () => {
    const f = { ...proformaForm(so(1)), notes: "" };
    expect(validateProforma(f, so(1))).toEqual({ notes: "Add the beneficiary details the LC must carry." });
    const g = { ...proformaForm(so(5)), advance_mode: "amount" as const, advance_amount: "10.555" };
    expect(validateProforma(g, so(5)).advance_amount).toBe("USD amounts can't have that many decimal places.");
    expect(proformaChanges({ ...proformaForm(so(5)), advance_mode: "pct", advance_pct: "40.0" })).toMatchObject({ advance_pct: "40", advance_amount: null, payment_method: "mixed" });
  });

  it("validates the attached buyer PO", () => {
    expect(attachPoBody("", "").errors).toEqual({ customer_po_number: "Enter the buyer's PO number." });
    expect(attachPoBody(" GL-1 ", "2026-12-01").body).toEqual({ customer_po_number: "GL-1", customer_po_date: "2026-12-01" });
  });

  it("checks this order against the buyer's limit (backend exposure)", async () => {
    const x = await salesOrdersApi.creditExposure(sid("c", 2));
    const big = { ...so(1), id: "new", total_amount: "100000.00" };
    const c = creditCheck(x, big);
    expect(c.after.amount).toBe((Number(x.total) + 100000).toFixed(2));
    expect(c.overLimit).toBe(Number(x.total) + 100000 > 180000);
    // The backend echoes the order it already counted: it isn't added twice.
    const counted = creditCheck({ ...x, order_id: so(1).id }, so(1));
    expect(counted.after).toEqual(counted.exposure);
    expect(counted.tone).toBe("ok");
    // An order in another currency than the base isn't added.
    expect(creditCheck(x, { ...big, currency: "JPY" }).after).toEqual(creditCheck(x, { ...big, total_amount: "0.00" }).after);
  });

  it("shows an active EUR limit without FX and compares the order alone without mixing currencies", async () => {
    const x = await salesOrdersApi.creditExposure(sid("c", 2));
    const limit = { ...x.limits[0], amount: "100000.0000", currency: "EUR", base_amount: null };
    const exposure = { ...x, base_currency: "INR", binding_limit_id: null, limits: [limit], total: "250000" };
    const order = { id: "new", currency: "EUR", total_amount: "123700" };
    const c = creditCheck(exposure, order);
    expect(c.limit).toEqual({ amount: "100000.00", currency: "EUR" });
    expect(c.after).toEqual({ amount: "250000.00", currency: "INR" });
    expect(c).toMatchObject({ overLimit: true, utilisation: null, available: null, tone: "block" });
    expect(creditCheck(exposure, { ...order, total_amount: "100000" })).toMatchObject({ overLimit: false, tone: "warn" });
    expect(creditCheck(exposure, { ...order, currency: "USD" }).overLimit).toBe(false);
    expect(creditCheck({ ...exposure, limits: [] }, order).limit).toBeNull();
  });

  it("a pending credit hold means the order wasn't confirmed", () => {
    expect(creditHeld({ credit_hold: { status: "pending" } })).toBe(true);
    expect(creditHeld({ credit_hold: { status: "approved" } })).toBe(false);
    expect(creditHeld({ credit_hold: null })).toBe(false);
    expect(creditHeld({ status: "confirmed", credit_hold: { status: "pending" } })).toBe(false);
  });
});

describe("orderPaymentsSummary (SO-02f)", () => {
  const inv = (kind: string, status: string, total: string, settled: string, outstanding: string, days = 0) => ({ kind, status, total_amount: total, settled_amount: settled, outstanding_amount: outstanding, days_overdue: days });
  it("adds invoiced, received, outstanding and overdue in the order's minor unit; drafts and cancelled don't count", () => {
    const s = orderPaymentsSummary(
      { total_amount: "100000.00", currency: "USD", advance_amount: "30000.00" },
      { invoices: [inv("proforma", "paid", "30000.00", "30000.00", "0.00"), inv("commercial", "open", "40000.00", "0.00", "40000.00", 12), inv("commercial", "partially_paid", "20000.00", "5000.00", "15000.00"), inv("commercial", "cancelled", "9999.00", "0", "9999.00"), inv("commercial", "draft", "1.00", "0", "1.00")] },
    );
    expect(s).toEqual({ invoiced: "60000.00", toInvoice: "40000.00", received: "35000.00", outstanding: "55000.00", overdue: "40000.00", advance: { amount: "30000.00", received: true } });
  });
  it("never shows a negative balance to invoice, and keeps JPY whole", () => {
    const s = orderPaymentsSummary({ total_amount: "1000", currency: "JPY", advance_amount: null }, { invoices: [inv("commercial", "open", "1200", "0", "1200")] });
    expect(s.toInvoice).toBe("0");
    expect(s.advance).toBeNull();
  });
});

describe("bank details on the proforma (PI-01)", () => {
  const labels = { heading: "Bank details", bank: "Bank", holder: "Account holder", account: "Account", iban: "IBAN", swift: "SWIFT/BIC", routing: (t: string) => `${t} code`, intermediary: "Intermediary bank" };
  const acct = { bank_name: "Konkan Commercial Bank Ltd", bank_address: "Mumbai, India", account_holder: "Meridian Exports Pvt Ltd", account_number: "001205009876", account_last4: "9876", masked: false, iban: null, swift_bic: "KNKBINBBXXX", routing_type: "IFSC", routing_code: "KNKB0000012", intermediary_bank: "Atlantic Clearing Bank, New York", intermediary_swift: "ATCBUS33XXX", currency: "USD" };
  it("prints one field per line, the IBAN in place of the account number when there is one", () => {
    expect(bankDetailsText(acct, labels).split("\n")).toEqual([
      "Bank details (USD)",
      "Bank: Konkan Commercial Bank Ltd, Mumbai, India",
      "Account holder: Meridian Exports Pvt Ltd",
      "Account: 001205009876",
      "SWIFT/BIC: KNKBINBBXXX",
      "IFSC code: KNKB0000012",
      "Intermediary bank: Atlantic Clearing Bank, New York (ATCBUS33XXX)",
    ]);
    expect(bankDetailsText({ ...acct, iban: "DE89370400440532013000", currency: "EUR" }, labels)).toContain("IBAN: DE89370400440532013000");
  });
  it("shows only the last four digits of a masked account", () => {
    expect(bankDetailsText({ ...acct, masked: true, account_number: null }, labels)).toContain("Account: •••• 9876");
  });
  it("replaces an earlier bank block instead of repeating it", () => {
    const once = withBankDetails("Beneficiary: Meridian Exports", bankDetailsText(acct, labels), "Bank details");
    const twice = withBankDetails(once, bankDetailsText({ ...acct, currency: "EUR" }, labels), "Bank details");
    expect(twice.startsWith("Beneficiary: Meridian Exports\n\nBank details (EUR)")).toBe(true);
    expect(twice.match(/Bank details \(/g)).toHaveLength(1);
  });
});
