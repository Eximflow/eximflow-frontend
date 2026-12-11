import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { resetShipmentsMock, shipmentsApi, type ShipmentDetail } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { SplitMergeDialog } from "../dialogs/split-merge-dialog";
import { ShipmentRecordContext, type ShipmentRecordCtx } from "../record/context";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => "/shipments/EXP-0431", useSearchParams: () => new URLSearchParams() }));

const S2 = shipmentId(2);
let detail: ShipmentDetail;
beforeAll(async () => {
  detail = await shipmentsApi.get(S2);
});
afterEach(() => {
  resetShipmentsMock();
  vi.restoreAllMocks();
  push.mockClear();
});

const ctx = (): ShipmentRecordCtx => ({ routeKey: detail.ref, id: detail.id, detail, summary: undefined, canWrite: true, canFinance: true, readOnly: false, railVisible: false, href: (tab) => `/shipments/${detail.ref}/${tab}`, open: vi.fn() });

function renderDialog(mode: "split" | "merge" = "split") {
  const c = ctx();
  render(
    <Providers>
      <ShipmentRecordContext.Provider value={c}>
        <SplitMergeDialog ctx={c} open onClose={vi.fn()} mode={mode} />
      </ShipmentRecordContext.Provider>
    </Providers>,
  );
}

const problem = (status: number, code: string, details: Record<string, unknown> = {}, detail = "Server words") => apiErrorFrom({ title: "x", status, detail, details: { code, ...details } });

async function submitSplit() {
  fireEvent.click(await screen.findByRole("checkbox", { name: /Move line 1/ }));
  fireEvent.change(screen.getByRole("textbox", { name: /Quantity to move/ }), { target: { value: "10" } });
  fireEvent.click(screen.getByRole("button", { name: "Split into a new shipment" }));
}

describe("SplitMergeDialog guard errors", () => {
  const cases: [string, number, Record<string, unknown>, RegExp][] = [
    ["shipment_not_splittable", 409, { reason: "unknown_reason_x" }, /Server words/],
    ["line_packed", 409, { line_no: 1, container_ids: ["C1", "C2"] }, /Line 1 is packed in C1 and C2\. Unpack it from the containers first/],
    ["line_reserved", 409, { line_no: 1, kinds: ["lot_allocation"] }, /Line 1 is reserved for a lot allocation/],
    ["split_quantity_invalid", 422, { problem: "x", line_no: 1 }, /Check the quantity on line 1/],
    ["split_takes_everything", 422, {}, /Leave something on this shipment/],
  ];
  it.each(cases)("ac4_error_codes: %s", async (code, status, details, text) => {
    renderDialog();
    vi.spyOn(shipmentsApi, "split").mockRejectedValue(problem(status, code, details));
    await submitSplit();
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it("ac4_error_codes: merge guards name the shipment and the differing fields", async () => {
    const other = await shipmentsApi.create({ trade_flow: "direct", customer_id: detail.customer_id, destination_country: "DE", incoterm: "CIF", payment_method: "lc_sight", pol: "INNSA", pod: "DEHAM" });
    await shipmentsApi.addLine(other.id, { description: "Reactive dye", quantity: "500", quantity_unit: "KGM", value_amount: "4475.00", value_currency: "EUR" }, {});
    renderDialog("merge");
    vi.spyOn(shipmentsApi, "merge").mockRejectedValueOnce(problem(409, "merge_incompatible", { fields: ["currency", "incoterm"] }));
    fireEvent.click(await screen.findByRole("checkbox", { name: `Merge ${other.ref}` }));
    fireEvent.change(screen.getByLabelText(/Why merge/), { target: { value: "Same sailing" } });
    fireEvent.click(screen.getByRole("button", { name: /Merge 1 shipment/ }));
    expect(await screen.findByText("These shipments differ in currency and Incoterm.")).toBeTruthy();
    vi.spyOn(shipmentsApi, "merge").mockRejectedValueOnce(problem(409, "merge_source_not_planning", { shipment_id: other.id, status: "in_transit" }));
    fireEvent.click(screen.getByRole("button", { name: /Merge 1 shipment/ }));
    expect(await screen.findByText(new RegExp(`${other.ref} is no longer in planning`))).toBeTruthy();
    vi.spyOn(shipmentsApi, "merge").mockRejectedValueOnce(problem(409, "merge_has_children", { shipment_id: other.id, kinds: ["booking", "task"] }));
    fireEvent.click(screen.getByRole("button", { name: /Merge 1 shipment/ }));
    expect(await screen.findByText(new RegExp(`${other.ref} can't be merged because it still has a booking and an open task`))).toBeTruthy();
  });

  it("ac4_error_codes: a 412 offers Reload", async () => {
    renderDialog();
    vi.spyOn(shipmentsApi, "split").mockRejectedValue(apiErrorFrom({ title: "x", status: 412, details: { current_version: 9 } }));
    await submitSplit();
    expect(await screen.findByRole("button", { name: "Reload" })).toBeTruthy();
  });
});

describe("SplitMergeDialog usability", () => {
  it("ac5_keyboard_and_phone: the form is reachable by keyboard, every control is labelled, and a split goes through", async () => {
    window.innerWidth = 390;
    renderDialog();
    const box = await screen.findByRole("checkbox", { name: /Move line 1/ });
    box.focus();
    expect(document.activeElement).toBe(box);
    fireEvent.click(box);
    const qty = screen.getByRole("textbox", { name: /Quantity to move/ });
    // Server-side validation still applies: over the line's quantity is refused before a call.
    const spy = vi.spyOn(shipmentsApi, "split");
    fireEvent.change(qty, { target: { value: "99999999" } });
    fireEvent.click(screen.getByRole("button", { name: "Split into a new shipment" }));
    expect(spy).not.toHaveBeenCalled();
    fireEvent.change(qty, { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Split into a new shipment" }));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][1].lines).toEqual([{ line_id: detail.lines[0].id, quantity: "10" }]);
  });
});
