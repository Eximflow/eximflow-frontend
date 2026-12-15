import "@/components/ui/__tests__/helpers";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockProductsApi } from "@/lib/api/products";
import { mockPurchasingApi, resetPurchasingMock } from "@/lib/api/purchasing";
import { usePurchaseOrder } from "@/lib/api/purchasing/hooks";
import { poId } from "@/lib/api/purchasing/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { PoLines } from "../po-lines";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/purchase-orders", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  resetPurchasingMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

/** The record page's way: the lines editor takes the order the detail query holds. */
function Harness({ id }: { id: string }) {
  const po = usePurchaseOrder(id);
  return po.data ? <PoLines po={po.data} readOnly={false} costsVisible /> : null;
}

const COL = 1; // the first cell the grid opens for typing

async function typeQuantity(value: string) {
  const grid = await screen.findByRole("grid");
  grid.focus();
  for (let i = 0; i < COL; i++) fireEvent.keyDown(grid, { key: "ArrowRight" });
  fireEvent.keyDown(grid, { key: "x" });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: "Enter" });
}

describe("PO lines: a cell edited while the post-save refetch is in flight", () => {
  it("stays as typed and stays unsaved", async () => {
    renderWithProviders(<Harness id={poId(1)} />);
    await typeQuantity("11");
    const saveBtn = await screen.findByRole("button", { name: "Save lines" });
    await waitFor(() => expect((saveBtn as HTMLButtonElement).disabled).toBe(false));

    const real = mockPurchasingApi.get.bind(mockPurchasingApi);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const get = vi.spyOn(mockPurchasingApi, "get").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    fireEvent.click(saveBtn);
    await waitFor(() => expect(get).toHaveBeenCalled());
    // Discard would put the pre-save rows back over the saved ones: it waits for the save.
    expect((screen.getByRole("button", { name: "Discard" }) as HTMLButtonElement).disabled).toBe(true);
    await typeQuantity("22");
    await act(async () => release());
    await screen.findByText("Lines saved");
    await act(async () => {});
    expect(screen.getAllByRole("gridcell").some((c) => c.textContent === "22.000")).toBe(true);
    // Still unsaved work: Discard is live.
    expect((screen.getByRole("button", { name: "Discard" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a plain save with no edit meanwhile leaves nothing unsaved", async () => {
    renderWithProviders(<Harness id={poId(1)} />);
    await typeQuantity("11");
    const saveBtn = await screen.findByRole("button", { name: "Save lines" });
    await waitFor(() => expect((saveBtn as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 });
    fireEvent.click(saveBtn);
    await waitFor(() => expect((screen.getByRole("button", { name: "Discard" }) as HTMLButtonElement).disabled).toBe(true));
    expect((screen.getByRole("button", { name: "Save lines" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

it("shows a pending product label instead of its stored ID until SKU lookup finishes", async () => {
  const po = await mockPurchasingApi.get(poId(1));
  const productId = po.lines[0].product_id!;
  const catalogue = await mockProductsApi.list({ limit: 200 });
  const product = catalogue.items.find((item) => item.id === productId)!;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  vi.spyOn(mockProductsApi, "list").mockImplementation(async () => { await pending; return catalogue; });
  const view = renderWithProviders(<PoLines po={po} readOnly costsVisible />);
  expect(view.container).not.toHaveTextContent(productId);
  expect(view.container).toHaveTextContent("Loading…");
  release();
  await waitFor(() => expect(view.container).toHaveTextContent(product.sku));
});
