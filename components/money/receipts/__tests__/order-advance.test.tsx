import "@/components/ui/__tests__/helpers";
import { render, screen } from "@testing-library/react";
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
