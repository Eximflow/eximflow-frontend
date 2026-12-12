import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { preconditionFailed } from "@/lib/api/products/mock-kit";
import { mockPurchasingApi, resetPurchasingMock } from "@/lib/api/purchasing";
import { poId } from "@/lib/api/purchasing/fixtures";
import { mockStockApi, resetStockMock } from "@/lib/api/stock";
import { grnId } from "@/lib/api/stock/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { useGoodsReceipts } from "@/lib/api/stock/hooks";
import { usePurchaseOrder } from "@/lib/api/purchasing/hooks";
import { ReceiptsTab } from "../order-record";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/purchasing", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetPurchasingMock();
  resetStockMock();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

async function renderTab(id: string) {
  const po = await mockPurchasingApi.get(id);
  const receipts = (await mockStockApi.receipts({ purchase_order_id: id })).items;
  renderWithProviders(<ReceiptsTab po={po} receipts={receipts} loading={false} canReceive onReceive={vi.fn()} />);
  return { po, receipts };
}

describe("PO-02 Receipts tab", () => {
  it("ac5_lot_chips_and_progress_from_details", async () => {
    // PO-26-0037: one receipt (GRN-26-0011) of 2,000 kg cardamom, 1,980 accepted, into lot CRD-2611-A.
    const { receipts } = await renderTab(poId(7));
    expect(receipts[0]).not.toHaveProperty("lines");
    const chip = await screen.findByRole("link", { name: "CRD-2611-A" });
    expect(chip.getAttribute("href")).toMatch(/^\/stock\/lots\//);
    expect(await screen.findByText(/1 line/)).toBeTruthy();
    expect(screen.getByText("Kochi spice store", { exact: false })).toBeTruthy();
    // Progress is summed from the receipt's detail: 1,980 accepted on the cardamom line.
    const row = (await screen.findAllByText(/Green cardamom/))[0].closest("tr")!;
    await waitFor(() => expect(within(row).getAllByText(/1980/).length).toBeGreaterThan(0));
  });

  it("ac4_reverse_needs_reason", async () => {
    const spy = vi.spyOn(mockStockApi, "reverseReceipt");
    await renderTab(poId(3));
    fireEvent.click(await screen.findByRole("button", { name: "Reverse" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Reverse receipt" }));
    expect(await within(dialog).findByText("Give a reason for this change.")).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Booked to the wrong warehouse" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reverse receipt" }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith(grnId(2), "Booked to the wrong warehouse", 1));
  });

  it("ac4_a_412_shows_the_changed_by_someone_else_state", async () => {
    vi.spyOn(mockStockApi, "reverseReceipt").mockRejectedValue(preconditionFailed("precondition_failed", "stale"));
    await renderTab(poId(3));
    fireEvent.click(await screen.findByRole("button", { name: "Reverse" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Wrong PO" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reverse receipt" }));
    expect(await within(dialog).findByText(/Someone else changed this/)).toBeTruthy();
  });

  it("shows who reversed and when once a receipt is reversed", async () => {
    const r = await mockStockApi.receipt(grnId(2));
    await mockStockApi.reverseReceipt(r.id, "Wrong warehouse", r.version);
    await renderTab(poId(3));
    expect(await screen.findByText(/^Reversed .+ · Wrong warehouse$/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reverse" })).toBeNull();
  });

  it("ac4_412_refetches_and_the_second_confirm_sends_the_new_version", async () => {
    function Live({ id }: { id: string }) {
      const po = usePurchaseOrder(id);
      const list = useGoodsReceipts({ purchase_order_id: id });
      return po.data ? <ReceiptsTab po={po.data} receipts={list.items} loading={list.query.isLoading} canReceive onReceive={vi.fn()} /> : null;
    }
    const reverse = vi.spyOn(mockStockApi, "reverseReceipt");
    const list = vi.spyOn(mockStockApi, "receipts");
    renderWithProviders(<Live id={poId(3)} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reverse" }));
    // Someone else changes the receipt after this page loaded: the row still says version 1.
    const r = await mockStockApi.receipt(grnId(2));
    await mockStockApi.updateReceipt(r.id, { notes: "Edited elsewhere" }, r.version);
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Wrong PO" } });
    const before = list.mock.calls.length;
    fireEvent.click(within(dialog).getByRole("button", { name: "Reverse receipt" }));
    expect(await within(dialog).findByText(/Someone else changed this/)).toBeTruthy();
    expect(reverse).toHaveBeenLastCalledWith(grnId(2), "Wrong PO", 1);
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
    fireEvent.click(within(dialog).getByRole("button", { name: "Reverse receipt" }));
    await waitFor(() => expect(reverse).toHaveBeenLastCalledWith(grnId(2), "Wrong PO", 2));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("s1_a_failed_detail_shows_an_error_and_retry_instead_of_progress", async () => {
    const detail = vi.spyOn(mockStockApi, "receipt").mockRejectedValueOnce(new Error("boom"));
    await renderTab(poId(7));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText(/Green cardamom/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "CRD-2611-A" })).toBeTruthy();
    expect(detail).toHaveBeenCalledTimes(2);
  });
});
