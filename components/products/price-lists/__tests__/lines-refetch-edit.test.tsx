import "@/components/ui/__tests__/helpers";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockPriceListsApi, resetPriceListsMock } from "@/lib/api/price-lists";
import { resetProductsMock } from "@/lib/api/products/mock";
import { usePriceList } from "@/lib/api/price-lists/hooks";
import { setCurrentDemo } from "@/lib/auth/demo";
import { LinesGrid } from "../lines-grid";

vi.mock("next/navigation", () => ({ usePathname: () => "/x", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  resetProductsMock();
  resetPriceListsMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

/** The editor page's way: the grid takes the list the detail query holds. */
function Harness({ id }: { id: string }) {
  const list = usePriceList(id);
  return list.data ? <LinesGrid detail={list.data} readOnly={false} /> : null;
}

/** Types into the cell right of the product column of the first row. */
async function typeInCell(value: string, moveRight = true) {
  const grid = await screen.findByRole("grid");
  grid.focus();
  if (moveRight) fireEvent.keyDown(grid, { key: "ArrowRight" });
  fireEvent.keyDown(grid, { key: "1" });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: "Enter" });
}

describe("price list lines: a cell edited while the post-save refetch is in flight", () => {
  it("stays as typed and stays unsaved", async () => {
    const first = (await mockPriceListsApi.list({} as never)).items[0]!;
    renderWithProviders(<Harness id={first.id} />);
    await typeInCell("7.5");
    const saveBtn = await screen.findByRole("button", { name: "Save lines" });
    await waitFor(() => expect((saveBtn as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 });

    const real = mockPriceListsApi.get.bind(mockPriceListsApi);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const get = vi.spyOn(mockPriceListsApi, "get").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    fireEvent.click(saveBtn);
    await waitFor(() => expect(get).toHaveBeenCalled());
    // Discard would put the pre-save rows back over the saved ones: it waits for the save.
    expect((screen.getByRole("button", { name: "Discard" }) as HTMLButtonElement).disabled).toBe(true);
    await typeInCell("8.25", false);
    await act(async () => release());
    await screen.findByText(/saved/);
    await act(async () => {});
    expect(screen.getAllByRole("gridcell").some((c) => c.textContent?.includes("8.25"))).toBe(true);
    expect((screen.getByRole("button", { name: "Discard" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a plain save with no edit meanwhile leaves nothing unsaved", async () => {
    const first = (await mockPriceListsApi.list({} as never)).items[0]!;
    renderWithProviders(<Harness id={first.id} />);
    await typeInCell("7.5");
    const saveBtn = await screen.findByRole("button", { name: "Save lines" });
    await waitFor(() => expect((saveBtn as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 });
    fireEvent.click(saveBtn);
    await waitFor(() => expect((screen.getByRole("button", { name: "Discard" }) as HTMLButtonElement).disabled).toBe(true));
    expect((screen.getByRole("button", { name: "Save lines" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
