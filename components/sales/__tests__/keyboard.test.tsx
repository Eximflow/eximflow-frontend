import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSalesMock, salesDb } from "@/lib/api/sales";
import { quotationsApi } from "@/lib/api/quotations";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { useShortcutListener } from "@/components/shell/shortcuts";
import { QuotationScreen } from "../quotations/quotation-screen";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/sales/quotations/x",
  notFound: () => {
    throw new Error("not found");
  },
}));

beforeEach(() => {
  resetSalesMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => setCurrentDemo(null));

function Screen({ id }: { id: string }) {
  useShortcutListener();
  return <QuotationScreen id={id} />;
}

describe("AC2 quotation builder without the mouse", () => {
  it("edits a cell from the grid, then Ctrl+S saves at once (no waiting for autosave) and the page keeps the browser's own Save dialog away", async () => {
    const draft = salesDb()
      .quotations.all()
      .find((q) => q.status === "draft" && q.lines.length > 0);
    expect(draft).toBeTruthy();
    const id = draft!.id;
    const before = (await quotationsApi.get(id)).version;
    renderWithProviders(<Screen id={id} />);
    const grid = await screen.findByRole("grid", { name: /lines/i });
    grid.focus();
    // Move to the quantity cell by keyboard and type a new value.
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent ?? "");
    // The first header is the row-number gutter, not a cell.
    const qty = headers.findIndex((h) => /quantity/i.test(h)) - 1;
    expect(qty).toBeGreaterThan(0);
    for (let i = 0; i < qty; i++) fireEvent.keyDown(grid, { key: "ArrowRight" });
    fireEvent.keyDown(grid, { key: "7" });
    const input = await screen.findByRole("textbox", { name: /quantity/i });
    fireEvent.change(input, { target: { value: "77" } });
    fireEvent.keyDown(input, { key: "Enter" });

    const stroke = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true });
    await act(async () => {
      window.dispatchEvent(stroke);
    });
    expect(stroke.defaultPrevented).toBe(true);
    // Autosave waits 1.2 s; the shortcut must not.
    await waitFor(async () => expect((await quotationsApi.get(id)).version).not.toBe(before), { timeout: 900 });
  });
});
