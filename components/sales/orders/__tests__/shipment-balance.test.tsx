import "@/components/ui/__tests__/helpers";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock, salesDb, salesOrderDetail } from "@/lib/api/sales/mock/db";
import { salesOrdersApi } from "@/lib/api/sales-orders";
import { ShipmentDialog } from "../shipment-dialog";

const mutateAsync = vi.hoisted(() => vi.fn(async () => ({ ref: "S1" })));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/sales/orders" }));
vi.mock("@/lib/api/sales-orders", async (load) => ({
  ...(await load<typeof import("@/lib/api/sales-orders")>()),
  useCreateShipmentFromOrder: () => ({ mutateAsync }),
  useCombinableOrders: () => ({ orders: [] }),
}));

afterEach(() => {
  setApiMode(null);
  mutateAsync.mockClear();
});

it.each([
  ["10000", "0", "10000"],
  ["0", "10000", "10000"],
  ["0", "0", "20000"],
] as const)("requests the atomic balance copy after %s allocated and %s cancelled", async (allocated, cancelled, unallocated) => {
  setApiMode("mock");
  resetSalesMock();
  const so = salesOrderDetail(salesDb().salesOrders.get(sid("so", 2)));
  const fulfilment = await salesOrdersApi.fulfilment(so.id);
  const line = so.lines[0];
  const order = { ...so, lines: [{ ...line, quantity: "20000", unit_price: "1.43" }] };
  const balance = { ...fulfilment, lines: [{ ...fulfilment.lines[0], line_id: line.id, ordered: "20000.0000", allocated, cancelled, unallocated }] };
  renderWithProviders(<ShipmentDialog open onClose={vi.fn()} so={order} fulfilment={balance} />);
  fireEvent.click(screen.getByRole("button", { name: "Create shipment" }));
  await waitFor(() => expect(mutateAsync).toHaveBeenCalledOnce());
  expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
    body: expect.objectContaining({ copy_lines: true }),
    picks: undefined,
  }));
});

it("fills a late balance without reopening and keeps a manually reduced pick on refetch", async () => {
  setApiMode("mock");
  resetSalesMock();
  const so = salesOrderDetail(salesDb().salesOrders.get(sid("so", 2)));
  const f = await salesOrdersApi.fulfilment(so.id);
  const dialog = (qty?: string) => (
    <ShipmentDialog open onClose={vi.fn()} so={so} fulfilment={qty ? { ...f, lines: [{ ...f.lines[0], unallocated: qty }] } : undefined} />
  );
  const view = renderWithProviders(dialog());
  const create = () => screen.getByRole("button", { name: "Create shipment" });
  expect(create()).toBeDisabled();
  view.rerender(dialog("10000.0000"));
  expect(create()).toBeEnabled();
  const input = screen.getByLabelText("Quantity to ship on line 1") as HTMLInputElement;
  expect(input.value.replaceAll(",", "")).toMatch(/^10000(\.0+)?$/);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "5000" } });
  fireEvent.blur(input);
  view.rerender(dialog("9000"));
  fireEvent.click(create());
  await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
    body: expect.objectContaining({ copy_lines: false }),
    picks: [{ sales_order_id: so.id, line_id: f.lines[0].line_id, quantity: "5000" }],
  })));
});

it("offers retry when the initial balance fails and never repopulates an intentionally empty pick", async () => {
  setApiMode("mock");
  resetSalesMock();
  const so = salesOrderDetail(salesDb().salesOrders.get(sid("so", 2)));
  const f = await salesOrdersApi.fulfilment(so.id);
  const retry = vi.fn();
  const view = renderWithProviders(<ShipmentDialog open onClose={vi.fn()} so={so} fulfilment={undefined} loadError={new Error("failed")} retry={retry} />);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
  view.rerender(<ShipmentDialog open onClose={vi.fn()} so={so} fulfilment={f} />);
  const input = screen.getByLabelText("Quantity to ship on line 1");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "" } });
  fireEvent.blur(input);
  view.rerender(<ShipmentDialog open onClose={vi.fn()} so={so} fulfilment={{ ...f }} />);
  expect(screen.getByRole("button", { name: "Create shipment" })).toBeDisabled();
  expect(mutateAsync).not.toHaveBeenCalled();
});
