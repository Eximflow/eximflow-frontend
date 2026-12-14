import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { conflict, fieldError } from "@/lib/api/products/mock-kit";
import { mockPurchasingApi, resetPurchasingMock } from "@/lib/api/purchasing";
import { poId } from "@/lib/api/purchasing/fixtures";
import { mockStockApi, resetStockMock } from "@/lib/api/stock";
import { whId } from "@/lib/api/stock/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ReceiptDialog } from "../receipt-dialog";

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

async function openAndPickWarehouse(onClose = vi.fn()) {
  const user = userEvent.setup();
  renderWithProviders(<ReceiptDialog purchaseOrderId={poId(2)} onClose={onClose} />);
  await user.click(await screen.findByRole("combobox", { name: /Warehouse/ }));
  await user.click(await screen.findByRole("option", { name: /Kochi spice store/ }));
  return { user, onClose };
}

describe("GRN-01 Receive goods dialog", () => {
  it("settles on a disabled empty picker after loading an empty order list", async () => {
    vi.spyOn(mockPurchasingApi, "list").mockResolvedValue({ items: [], next_cursor: null });
    renderWithProviders(<ReceiptDialog onClose={vi.fn()} />);
    await screen.findByText("No orders are waiting for goods.");
    expect(screen.queryByText(/Loading/)).toBeNull();
    expect(screen.getByRole("combobox", { name: /Purchase order/ })).toBeDisabled();
  });

  it("sends a warehouse, the bin and a lot, never a lot number; says lots are numbered on posting", async () => {
    const spy = vi.spyOn(mockStockApi, "createReceipt");
    const { user, onClose } = await openAndPickWarehouse();
    expect(screen.queryByLabelText(/Lot no/)).toBeNull();
    expect(screen.getByText(/Lot numbers are assigned when you post/)).toBeTruthy();
    await user.type(screen.getByLabelText(/Bin or area/), "Bay 4");
    await user.type(screen.getByLabelText(/Batch no/), "KSG/26/131");
    await user.click(screen.getByRole("button", { name: /Post receipt/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const body = spy.mock.calls[0][0];
    expect(body).toMatchObject({ purchase_order_id: poId(2), destination: "warehouse", location_id: whId(2), location_label: "Bay 4" });
    expect(body.lines[0].lot).toEqual({ batch_number: "KSG/26/131", manufactured_on: null, expires_on: null });
    expect(JSON.stringify(body)).not.toContain("lot_no");
  });

  it("ac3_field_errors_on_lines", async () => {
    const create = vi.spyOn(mockStockApi, "createReceipt").mockRejectedValueOnce(fieldError(["lines", 0, "accepted_qty"], "Accepted plus rejected must equal received."));
    const { user, onClose } = await openAndPickWarehouse();
    const accepted = screen.getByLabelText(/^Accepted/) as HTMLInputElement;
    const entered = accepted.value;
    await user.click(screen.getByRole("button", { name: /Post receipt/ }));
    expect(await screen.findByText(/Accepted plus rejected must equal received/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/^Accepted/) as HTMLInputElement).value).toBe(entered);
    // A business error names its line (details.line, 1-based): the backend's sentence shows under that line, values kept.
    create.mockRejectedValueOnce(conflict("over_receipt", "Line 1: 16900 kg would be accepted against 16000 ordered (allowance 5%).", { line: 1, received: "16900", ordered: "16000", unit: "kg" }));
    await user.click(screen.getByRole("button", { name: /Post receipt/ }));
    expect(await screen.findByText(/Line 1: 16900 kg would be accepted/)).toBeTruthy();
    expect(screen.queryByText(/Accepted plus rejected must equal received/)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/^Accepted/) as HTMLInputElement).value).toBe(entered);
    // An error about the whole receipt shows in the dialog's callout.
    create.mockRejectedValueOnce(conflict("po_not_receivable", "Not receivable.", { status: "closed" }));
    await user.click(screen.getByRole("button", { name: /Post receipt/ }));
    expect(await screen.findByText(/Goods can be received only against an issued, open purchase order\./)).toBeTruthy();
    expect(screen.queryByText(/Line 1: 16900 kg/)).toBeNull();
  });

  it("ac3_line_number_counts_posted_lines_not_unticked_ones", async () => {
    vi.spyOn(mockStockApi, "createReceipt").mockRejectedValueOnce(conflict("over_receipt", "Line 1: too much on the white poplin.", { line: 1, received: "9000", ordered: "8000", unit: "MTR" }));
    const user = userEvent.setup();
    renderWithProviders(<ReceiptDialog purchaseOrderId={poId(3)} onClose={vi.fn()} />);
    await user.click(await screen.findByRole("combobox", { name: /Warehouse/ }));
    await user.click(await screen.findByRole("option", { name: /Kochi spice store/ }));
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(2);
    await user.click(boxes[0]);
    await user.click(screen.getByRole("button", { name: /Post receipt/ }));
    const sentence = await screen.findByText(/Line 1: too much on the white poplin/);
    expect(sentence.closest("li")).toBe(boxes[1].closest("li"));
  });

  it("s2_problems_no_input_shows_go_to_the_callout", async () => {
    vi.spyOn(mockStockApi, "createReceipt").mockRejectedValueOnce(fieldError([], "Choose one place for the goods.", "value_error"));
    const { user } = await openAndPickWarehouse();
    await user.click(screen.getByRole("button", { name: /Post receipt/ }));
    expect(await screen.findByText(/Choose one place for the goods/)).toBeTruthy();
    vi.spyOn(mockStockApi, "createReceipt").mockRejectedValueOnce(fieldError(["lines", 0, "lot"], "Manufactured date must not be after the expiry date.", "value_error"));
    await user.click(screen.getByRole("button", { name: /Post receipt/ }));
    expect(await screen.findByText(/Manufactured date must not be after the expiry date/)).toBeTruthy();
  });

  it("s1_unreadable_receipts_stop_the_form_with_a_retry", async () => {
    vi.spyOn(mockStockApi, "receipt").mockRejectedValue(new Error("boom"));
    renderWithProviders(<ReceiptDialog purchaseOrderId={poId(7)} onClose={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Post receipt/ })).toBeNull();
  });
});
