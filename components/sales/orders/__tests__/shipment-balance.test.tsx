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
