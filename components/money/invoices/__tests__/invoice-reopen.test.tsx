import "@/components/ui/__tests__/helpers";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { NewInvoiceDrawer } from "../invoice-create";

const create = vi.hoisted(() => vi.fn(async () => ({ id: "saved", ref: null })));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/payments/invoices" }));
vi.mock("@/lib/api/payments", async (load) => ({
  ...(await load<typeof import("@/lib/api/payments")>()),
  useSalesOrdersToInvoice: () => ({ data: ["so1", "so2"].map((id) => ({ id, ref: id, total: "29800", currency: "USD" })) }),
  useShipmentRefs: () => ({ data: [{ id: "sh1", ref: "EXP-0001" }, { id: "sh4", ref: "EXP-0004" }] }),
  useCustomers: () => ({ data: [] }),
}));
vi.mock("@/lib/api/invoices", async (load) => ({ ...(await load<typeof import("@/lib/api/invoices")>()), useCreateInvoice: () => ({ mutateAsync: create }) }));

afterEach(() => {
  create.mockClear();
  setApiMode(null);
  setCurrentDemo(null);
});

it.each(["so1", "so2"])("starts a fresh invoice on immediate reopen for order %s after saving a draft", async (order) => {
  setApiMode("mock");
  setCurrentDemo("demo_finance");
  const close = vi.fn();
  const drawer = (open: boolean, order = "so1") => <NewInvoiceDrawer open={open} onClose={close} salesOrderId={order} />;
  const view = renderWithProviders(drawer(true));
  const field = (name: RegExp) => screen.getByRole("textbox", { name });
  const amount = /^Amount/;
  const terms = /^Payment terms/;
  const reference = /Buyer's reference/;
  fireEvent.change(screen.getByRole("combobox", { name: /^Shipment/ }), { target: { value: "sh1" } });
  fireEvent.change(field(amount), { target: { value: "14900" } });
  fireEvent.change(field(terms), { target: { value: "0" } });
  fireEvent.change(field(reference), { target: { value: "QA-HAM-001-A" } });
  fireEvent.click(screen.getByRole("button", { name: "Create invoice" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ sales_order_id: "so1", shipment_id: "sh1", amount: "14900", payment_terms_days: 0, buyer_reference: "QA-HAM-001-A", draft: true }));
  view.rerender(drawer(false));
  view.rerender(drawer(true, order));
  expect(screen.getByRole("combobox", { name: /^Shipment/ })).toHaveValue("");
  expect(field(reference)).toHaveValue("");
  expect(field(amount)).toHaveValue("");
  expect(field(terms)).toHaveValue("");
  fireEvent.change(screen.getByRole("combobox", { name: /^Shipment/ }), { target: { value: "sh4" } });
  fireEvent.click(screen.getByRole("button", { name: "Create invoice" }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ sales_order_id: order, shipment_id: "sh4", amount: null, payment_terms_days: null, buyer_reference: null, draft: true }));
});
