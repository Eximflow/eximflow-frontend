import "@/components/ui/__tests__/helpers";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockProductsApi, resetProductsMock } from "@/lib/api/products";
import { pid } from "@/lib/api/products/fixtures";
import { useProduct } from "@/lib/api/products/hooks";
import { setCurrentDemo } from "@/lib/auth/demo";
import { PackingTab } from "../tabs/packing-tab";

vi.mock("next/navigation", () => ({ usePathname: () => "/x", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  resetProductsMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

function Harness({ id }: { id: string }) {
  const product = useProduct(id);
  return product.data ? <PackingTab product={product.data} readOnly={false} /> : null;
}

describe("product unit conversions: a factor edited while the post-save refetch is in flight", () => {
  it("keeps the editor open on the newer value", async () => {
    renderWithProviders(<Harness id={pid(3)} />);
    // The saved conversions list shows before the editor opens, so the rows start from them.
    await screen.findByText(/= 25\.?0* /);
    fireEvent.click(await screen.findByRole("button", { name: "Edit conversions" }));
    // pid(3) has the one conversion XCT = 25, not a fixed SI ratio.
    const factor = () => screen.getAllByRole("textbox", { name: /How many .* in one/ }).find((e) => !(e as HTMLInputElement).disabled) as HTMLInputElement;
    fireEvent.change(factor(), { target: { value: "30" } });

    const real = mockProductsApi.units.bind(mockProductsApi);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const units = vi.spyOn(mockProductsApi, "units").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    fireEvent.click(screen.getByRole("button", { name: "Save conversions" }));
    await waitFor(() => expect(units).toHaveBeenCalled());
    fireEvent.change(factor(), { target: { value: "35" } });
    await act(async () => release());
    await screen.findByText("Conversions saved");
    await act(async () => {});
    // The editor is still open with the newer value; it was not closed over it.
    expect(factor().value).toBe("35");
  });

  it("a plain save with no edit meanwhile closes the editor", async () => {
    renderWithProviders(<Harness id={pid(3)} />);
    await screen.findByText(/= 25\.?0* /);
    fireEvent.click(await screen.findByRole("button", { name: "Edit conversions" }));
    const factor = screen.getAllByRole("textbox", { name: /How many .* in one/ }).find((e) => !(e as HTMLInputElement).disabled) as HTMLInputElement;
    fireEvent.change(factor, { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save conversions" }));
    await screen.findByText("Conversions saved");
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit conversions" })).toBeTruthy());
  });
});
