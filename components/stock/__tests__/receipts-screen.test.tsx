import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { forbidden } from "@/lib/api/products/mock-kit";
import { mockStockApi, resetStockMock } from "@/lib/api/stock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { GoodsReceiptsScreen } from "../receipts-screen";

const url = vi.hoisted(() => ({ qs: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/purchasing/receipts", useSearchParams: () => new URLSearchParams(url.qs) }));

const row = (over: Record<string, unknown> = {}) => ({
  id: "g-1", ref: "GRN-2026-0001", status: "posted", purchase_order_id: "po-1", purchase_order_ref: "PO-2026-0007", supplier_id: "s-1", supplier_name: "Gujarat Agro Mills", received_on: "2026-12-08",
  destination: "warehouse", location_id: "w-1", location_label: "Bay 3", container_id: null, container_number: null, delivery_reference: null, reversal_reason: null, reversed_at: null, reversed_by: null, notes: null,
  version: 1, created_at: "2026-12-08T04:00:00Z", updated_at: "2026-12-08T04:00:00Z", ...over,
});

afterEach(() => {
  url.qs = "";
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

function serve(rows: unknown[] | Error) {
  setApiMode("mock");
  resetStockMock();
  vi.spyOn(mockStockApi, "locationNames").mockResolvedValue(new Map([["w-1", "Mundra warehouse"]]));
  const spy = vi.spyOn(mockStockApi, "receipts");
  if (rows instanceof Error) spy.mockRejectedValue(rows);
  else spy.mockResolvedValue({ items: rows as never, next_cursor: null });
  return spy;
}

describe("GRN-01 list on the real API", () => {
  it("ac1_rows_and_states", async () => {
    serve([row(), row({ id: "g-2", ref: "GRN-2026-0002", supplier_id: null, supplier_name: null, location_id: null, location_label: null, destination: "container", container_number: "MSKU1234567", status: "reversed", reversal_reason: "Wrong PO" })]);
    renderWithProviders(<GoodsReceiptsScreen />);
    const first = (await screen.findAllByText("GRN-2026-0001"))[0].closest<HTMLElement>("[role=row], tr, li")!;
    expect(within(first).getByText("PO-2026-0007")).toBeTruthy();
    expect(within(first).getByText("Gujarat Agro Mills")).toBeTruthy();
    await waitFor(() => expect(within(first).getByText("Mundra warehouse · Bay 3")).toBeTruthy());
    expect(within(first).getByText("Posted")).toBeTruthy();
    const second = screen.getAllByText("GRN-2026-0002")[0].closest<HTMLElement>("[role=row], tr, li")!;
    expect(within(second).getByText("MSKU1234567")).toBeTruthy();
    expect(within(second).getByText("Wrong PO")).toBeTruthy();
    expect(within(second).getByText("—")).toBeTruthy();
    // Lines are not on list rows, so there is no Lots column.
    expect(screen.queryByText("Lots")).toBeNull();
  });

  it("ac1_empty_and_error_states", async () => {
    serve([]);
    renderWithProviders(<GoodsReceiptsScreen />);
    expect(await screen.findByText("No goods received yet")).toBeTruthy();
    cleanup();
    serve(new Error("boom"));
    renderWithProviders(<GoodsReceiptsScreen />);
    expect(await screen.findByRole("button", { name: /Try again|Retry/ })).toBeTruthy();
  });

  it("mock mode lists the fixtures with their warehouses", async () => {
    setApiMode("mock");
    resetStockMock();
    renderWithProviders(<GoodsReceiptsScreen />);
    const r = (await screen.findAllByText("GRN-26-0011"))[0].closest<HTMLElement>("[role=row], tr, li")!;
    await waitFor(() => expect(within(r).getByText("Kochi spice store")).toBeTruthy());
  });

  it("ac1_filters_reach_the_query", async () => {
    url.qs = "f=status%3Ain%3Areversed&q=GRN-26";
    const spy = serve([]);
    renderWithProviders(<GoodsReceiptsScreen />);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][0]).toMatchObject({ status: ["reversed"], q: "GRN-26" });
    expect(spy.mock.calls[0][0]).not.toHaveProperty("location_id");
  });

  it("ac1_a_long_search_is_trimmed_and_capped_at_100", async () => {
    url.qs = `q=${encodeURIComponent(`  ${"x".repeat(130)}  `)}`;
    const spy = serve([]);
    renderWithProviders(<GoodsReceiptsScreen />);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][0]?.q).toBe("x".repeat(100));
  });

  it("ac1_no_access_state_on_403", async () => {
    serve(forbidden("Your role can't read receipts.", "forbidden"));
    renderWithProviders(<GoodsReceiptsScreen />);
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
  });

  it("ac1_a_row_without_a_purchase_order_ref_shows_a_dash_and_the_card_shows_place_and_reason", async () => {
    serve([row({ purchase_order_ref: null, status: "reversed", reversal_reason: "Wrong PO" })]);
    renderWithProviders(<GoodsReceiptsScreen />);
    const cell = (await screen.findAllByText("GRN-2026-0001"))[0].closest<HTMLElement>("[role=row], tr, li")!;
    expect(within(cell).getAllByText("—").length).toBeGreaterThan(0);
    // The phone card lists the place and the reason as one line.
    await waitFor(() => expect(screen.getAllByText(/Mundra warehouse · Bay 3 · Wrong PO|Wrong PO/).length).toBeGreaterThan(0));
  });
});
