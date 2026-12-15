import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { salesOrdersMock } from "@/lib/api/sales-orders/mock";
import { mockShipmentsApi } from "@/lib/api/shipments/mock/adapter";
import { resetSalesMock } from "@/lib/api/sales/mock/db";
import { mockStockApi, resetStockMock } from "@/lib/api/stock";
import { lotId, whId } from "@/lib/api/stock/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AllocateDialog } from "../allocate-dialog";
import { LotScreen } from "../lot-record";
import { OpeningStockDialog } from "../opening-stock-dialog";

let search = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/stock", useSearchParams: () => new URLSearchParams(search) }));
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(["trade:read", "trade:write"]), ready: true }) }));

beforeEach(() => {
  search = "";
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  setMockPermissions(null);
  resetProductsMock();
  resetStockMock();
  resetSalesMock();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

describe("STK-01 opening stock dialog", () => {
  it("sends the warehouse, an optional bin and a reason; never a lot number or a QC status", async () => {
    const spy = vi.spyOn(mockStockApi, "createLot");
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<OpeningStockDialog onClose={onClose} />);
    expect(screen.queryByLabelText(/Lot no/)).toBeNull();
    expect(screen.queryByRole("combobox", { name: /QC/ })).toBeNull();
    await user.click(await screen.findByRole("combobox", { name: /Product/ }));
    await user.click(await screen.findByRole("option", { name: /CHM-IPA-99/ }));
    await user.click(screen.getByRole("combobox", { name: /Warehouse/ }));
    await user.click(await screen.findByRole("option", { name: /Kochi spice store/ }));
    await user.type(screen.getByLabelText(/Bin or area/), "Bay 4");
    await user.type(screen.getByLabelText(/^Quantity/), "250");
    // The reason is required.
    await user.click(screen.getByRole("button", { name: "Add lot" }));
    expect(await screen.findByText("Say why you are adding this stock.")).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/^Reason/), "Counted in the yard");
    await user.click(screen.getByRole("button", { name: "Add lot" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const body = spy.mock.calls[0][0];
    expect(spy).toHaveBeenCalledTimes(1);
    const created = await spy.mock.results[0].value;
    expect(created.movements).toEqual([expect.objectContaining({ kind: "opening", quantity: "250", reason: "Counted in the yard" })]);
    expect((await mockStockApi.lot(created.id)).ref).toBe(created.ref);
    expect(body).toMatchObject({ destination: "warehouse", location_id: whId(2), location_label: "Bay 4", quantity: "250", reason: "Counted in the yard" });
    expect(JSON.stringify(body)).not.toMatch(/lot_no|qc_status|warehouse_id/);
  });
});

describe("STK-02 lot record: releasing a reservation", () => {
  it("requires a reason before placing a lot on hold and excludes it from suggestions", async () => {
    search = "tab=qc";
    const id = lotId(1);
    const user = userEvent.setup();
    renderWithProviders(<LotScreen id={id} />);
    await user.click(await screen.findByRole("combobox", { name: /Change status/ }));
    await user.click(await screen.findByRole("option", { name: "On hold" }));
    await user.click(await screen.findByRole("button", { name: "Change status" }));
    expect(await screen.findByText("Say why the lot is on hold.")).toBeTruthy();
    await user.type(screen.getByLabelText(/Reason for the hold/), "Awaiting retest");
    await user.click(screen.getByRole("button", { name: "Change status" }));
    await waitFor(async () => expect(await mockStockApi.lot(id)).toMatchObject({ status: "on_hold", hold_reason: "Awaiting retest", available_qty: "0" }));
    const lot = await mockStockApi.lot(id);
    const plan = await mockStockApi.suggestFefo({ product_id: lot.product_id, quantity: "99999" });
    expect(plan.lots.map((row) => row.lot_id)).not.toContain(id);
  });

  it("sends the reason and the lot's version", async () => {
    search = "tab=allocations";
    const spy = vi.spyOn(mockStockApi, "deallocate");
    const user = userEvent.setup();
    renderWithProviders(<LotScreen id={lotId(3)} />);
    await user.click(await screen.findByRole("button", { name: "Release" }));
    await user.type(await screen.findByLabelText(/^Reason/), "Buyer changed the order");
    await user.click(screen.getAllByRole("button", { name: "Release" }).at(-1)!);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    const [lot, allocation, reason, version] = spy.mock.calls[0];
    expect([lot, reason, version]).toEqual([lotId(3), "Buyer changed the order", 1]);
    expect(allocation).toBeTruthy();
  });
});

describe("STK-03 allocate dialog", () => {
  it("shows no sample orders and excludes cancelled shipment targets", async () => {
    vi.spyOn(salesOrdersMock, "list").mockResolvedValue({ items: [], next_cursor: null });
    const page = await mockShipmentsApi.list({ group_by: "none" }, { limit: 1 });
    vi.spyOn(mockShipmentsApi, "list").mockResolvedValue({
      ...page,
      items: [
        { ...page.items[0], id: "active", status: "open", ref: "EXP-0001" },
        { ...page.items[0], id: "cancelled", status: "cancelled", ref: "EXP-0002" },
      ],
    });
    const user = userEvent.setup();
    renderWithProviders(<AllocateDialog lotId={lotId(7)} onClose={vi.fn()} />);
    await user.click(await screen.findByRole("combobox", { name: /Sales order/ }));
    expect(await screen.findByText("No open orders.")).toBeTruthy();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("tab", { name: "Shipment" }));
    await user.click(screen.getByRole("combobox", { name: /Shipment/ }));
    await screen.findByRole("option", { name: /EXP-0001/ });
    expect(screen.queryByRole("option", { name: /EXP-0002/ })).toBeNull();
  });

  it("asks the backend for the lots, then reserves to the order line with the lot's unit and version", async () => {
    const suggest = vi.spyOn(mockStockApi, "suggestFefo");
    const allocate = vi.spyOn(mockStockApi, "allocate");
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<AllocateDialog lotId={lotId(7)} onClose={onClose} />);
    await user.click(await screen.findByRole("combobox", { name: /Sales order/ }));
    await user.click(await screen.findByRole("option", { name: /SO-26-0061/ }));
    await user.click(screen.getByRole("combobox", { name: /^Line/ }));
    await user.click(await screen.findByRole("option", { name: /Isopropyl alcohol/ }));
    await user.type(screen.getByLabelText(/Quantity needed/), "1000");
    await user.click(screen.getByRole("button", { name: "Suggest lots" }));
    await waitFor(() => expect(suggest).toHaveBeenCalledWith(expect.objectContaining({ quantity: "1000" })));
    await user.click(await screen.findByRole("button", { name: /Reserve from 1 lot/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(allocate).toHaveBeenCalledTimes(1);
    const [lot, body, version] = allocate.mock.calls[0];
    expect(lot).toBe(lotId(1));
    expect(body).toMatchObject({ quantity: "1000", unit: "KGM" });
    expect(body.sales_order_line_id).toBeTruthy();
    expect(body.shipment_line_id).toBeUndefined();
    expect(version).toBe(1);
  });

  it.each([["50.0000", false], ["50.1200", false], ["50.1234", true]] as const)(
    "checks significant fractional places in the suggested quantity %s",
    async (take, invalid) => {
      const plan = await mockStockApi.suggestFefo({ product_id: (await mockStockApi.lot(lotId(7))).product_id, quantity: "51" });
      vi.spyOn(mockStockApi, "suggestFefo").mockResolvedValueOnce({ ...plan, lots: [{ ...plan.lots[0], take }] });
      const user = userEvent.setup();
      renderWithProviders(<AllocateDialog lotId={lotId(7)} onClose={vi.fn()} />);
      await user.type(await screen.findByLabelText(/Quantity needed/), "51");
      await user.click(screen.getByRole("button", { name: "Suggest lots" }));
      await screen.findByRole("button", { name: /Reserve from 1 lot/ });
      expect(Boolean(screen.queryByText(/Use at most 3 decimals/i))).toBe(invalid);
    },
  );

  it("discards suggestions as soon as demand changes", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AllocateDialog lotId={lotId(7)} onClose={vi.fn()} />);
    const input = await screen.findByLabelText(/Quantity needed/);
    await user.type(input, "50");
    await user.click(screen.getByRole("button", { name: "Suggest lots" }));
    await screen.findByRole("button", { name: /Reserve from 1 lot/ });
    await user.clear(input);
    await user.type(input, "10");
    expect(screen.queryByRole("button", { name: /Reserve from/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Reserve" })).toBeDisabled();
  });

});
