import "@/components/ui/__tests__/helpers";
import { render, screen } from "@testing-library/react";
import type { Schema } from "@/lib/api/core/typed";
import { applicationPlan, applyAdvance, type Advance } from "@/lib/api/receipts/application";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import * as ops from "@/lib/api/core/ops";
import { holdAdvance, matchesAdvance } from "@/lib/api/receipts/advance";
import type { PaymentDetail } from "@/lib/api/receipts/api";
import type { SalesOrderRow } from "@/lib/api/sales/types";
import { OrderAdvance } from "../order-advance";

const payment = { id: "p", version: 7, payer_party_id: "b", currency: "USD", unallocated_amount: "8940.00", status: "unallocated" } as PaymentDetail;
const order = { id: "o", ref: "SO-1", customer_id: "b", customer_name: "Buyer", currency: "USD", advance_amount: "8940.000", status: "shipped" } as SalesOrderRow;
const fresh = { ...order, sales_order_id: order.id, amounts_visible: true, advance_requested: "8940", advances: [] };
const permissions = vi.hoisted(() => ({ denied: "" }));
vi.mock("@/lib/permissions", async (original) => ({
  ...await original<typeof import("@/lib/permissions")>(),
  usePermission: (key: string) => key !== permissions.denied,
}));
vi.mock("@/lib/api/sales-orders/hooks", () => ({
  useSalesOrders: () => ({ items: [order], query: {} }),
}));

afterEach(() => { permissions.denied = ""; vi.restoreAllMocks(); setApiMode(null); });

it.each(["finance:write", "trade:read", "finance:read"])("hides the action without %s", (permission) => {
  permissions.denied = permission;
  setApiMode("http");
  render(<Providers><OrderAdvance payment={payment} /></Providers>);
  expect(screen.queryByText("Hold as order advance")).toBeNull();
});

it("requires explicit confirmation and sends only the exact reserve and receipt ETag", async () => {
  setApiMode("http");
  const call = vi.spyOn(ops, "callOp").mockResolvedValueOnce(fresh as never).mockResolvedValueOnce({ ...payment, version: 8 } as never);
  const user = userEvent.setup();
  render(<Providers><OrderAdvance payment={payment} /></Providers>);
  await user.click(screen.getByText("Hold as order advance"));
  await user.click(screen.getByText(/SO-1/));
  expect(screen.getByText(/No invoice will be paid/)).toBeInTheDocument();
  expect(call).not.toHaveBeenCalled();
  await user.click(screen.getByText("Hold as order advance"));
  expect(call).toHaveBeenCalledWith("hold_payment_advance", {
    path: { payment_id: "p" }, body: { sales_order_id: "o", amount: "8940.00" }, ifMatch: 'W/"7"',
  });
});

it("excludes unnamed payers, malformed amounts, archived, draft, mismatched and overprecision orders", () => {
  expect(matchesAdvance({ ...payment, payer_party_id: null }, order)).toBe(false);
  expect(matchesAdvance({ ...payment, unallocated_amount: "1.001" }, { ...order, advance_amount: "1.001" })).toBe(false);
  for (const patch of [{ archived_at: "today" }, { status: "draft" }, { customer_id: "x" }, { currency: "EUR" }, { advance_amount: "bad" }, { advance_amount: "8940.01" }]) {
    expect(matchesAdvance(payment, { ...order, ...patch } as SalesOrderRow)).toBe(false);
  }
});

it.each([{ advances: [{ status: "held" }] }, { customer_id: "x" }, { amounts_visible: false }, { advance_requested: "8939" }])("blocks a changed or previously reserved order (%j)", async (patch) => {
  const call = vi.spyOn(ops, "callOp").mockResolvedValueOnce({ ...fresh, ...patch } as never);
  expect(await holdAdvance(payment, order)).toBeNull();
  expect(call).toHaveBeenCalledTimes(1);
});

const advance = {
  id: "a", version: 4, status: "held", payment_id: "p", sales_order_id: "o", customer_id: "b",
  amounts_visible: true, amount: "8940", applied_amount: "0", remaining_amount: "8940.00", currency: "USD",
} as Advance;
const invoice = {
  id: "i1", ref: "CI-1", sales_order_id: "o", customer_id: "b", currency: "USD", status: "open", kind: "commercial",
  total_amount: "14900", outstanding_amount: "14900", amounts_visible: true, version: 3,
} as Schema<"InvoiceRead">;
const money = {
  ...fresh, customer_name: "Buyer", advance_totals: [], invoiced: "29800", letters_of_credit: [], proformas: [], receivable: [], to_invoice: "0", order_total: "29800", advances: [advance],
  invoices: [invoice, { ...invoice, id: "i2", ref: "CI-2" }],
} as Schema<"OrderMoney">;
const held = { ...payment, unallocated_amount: "0", advances: [advance] };

it("reviews two same-order invoices, then posts one versioned application for both", async () => {
  setApiMode("http");
  const call = vi.spyOn(ops, "callOp").mockResolvedValueOnce(money as never).mockResolvedValueOnce(money as never)
    .mockResolvedValueOnce({ advance: { status_label: "Applied" } } as never);
  const user = userEvent.setup();
  render(<Providers><OrderAdvance payment={held} /></Providers>);
  await user.click(screen.getByText("Match to invoices"));
  expect(await screen.findByText("CI-1")).toBeInTheDocument();
  expect(screen.getByText("CI-2")).toBeInTheDocument();
  expect(screen.getAllByText(/4,470/)).toHaveLength(2);
  expect(call).toHaveBeenCalledTimes(1);
  await user.click(screen.getByText("Confirm match"));
  expect(await screen.findByText("Applied")).toBeInTheDocument();
  expect(call.mock.calls.filter(([op]) => op === "apply_advance")).toEqual([["apply_advance", {
    path: { advance_id: "a" }, ifMatch: 'W/"4"', body: { lines: [
      { invoice_id: "i1", amount: "4470.00", bank_charges: "0" },
      { invoice_id: "i2", amount: "4470.00", bank_charges: "0" },
    ] },
  }]]);
  expect(screen.queryByText("Confirm match")).toBeNull();
});

it("denies applying with read-only access or after a partial application", () => {
  setApiMode("http");
  permissions.denied = "finance:write";
  const view = render(<Providers><OrderAdvance payment={held} /></Providers>);
  expect(screen.queryByText("Match to invoices")).toBeNull();
  permissions.denied = "";
  view.rerender(<Providers><OrderAdvance payment={{ ...held, advances: [{ ...advance, applied_amount: "1" }] }} /></Providers>);
  expect(screen.queryByText("Match to invoices")).toBeNull();
});

it.each([{ kind: "proforma" }, { status: "draft" }, { status: "partially_paid" }, { currency: "EUR" }, { amounts_visible: false },
  { id: "i2" }, { sales_order_id: "other" }, { customer_id: "other" }, { outstanding_amount: "100" }])("rejects unsafe invoice %j", (patch) => {
  expect(applicationPlan(advance, { ...money, invoices: [{ ...invoice, ...patch } as typeof invoice, money.invoices[1]] })).toBeNull();
});

it("closes the odd cent once and rejects incomplete coverage or a stale advance", () => {
  const odd = { ...advance, amount: "8940.01", remaining_amount: "8940.01" };
  expect(applicationPlan(odd, { ...money, advances: [odd] })?.map((i) => i.amount)).toEqual(["4470.00", "4470.01"]);
  expect(applicationPlan(advance, { ...money, invoices: [invoice] })).toBeNull();
  expect(applicationPlan({ ...advance, version: 1 }, money)).toBeNull();
});

it("makes no write if an invoice version changes after review", async () => {
  const call = vi.spyOn(ops, "callOp").mockResolvedValueOnce({ ...money, invoices: [{ ...invoice, version: 5 }, money.invoices[1]] } as never);
  expect(await applyAdvance(advance, applicationPlan(advance, money)!)).toBeNull();
  expect(call).toHaveBeenCalledTimes(1);
});
