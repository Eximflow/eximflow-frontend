import "@/components/ui/__tests__/helpers";
import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { normalizeHs, validateHs } from "@/lib/api/products";
import { NewProductDialog } from "../new-product-dialog";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }), usePathname: () => "/products", useSearchParams: () => new URLSearchParams(),
}));

it("keeps a manually entered HS code on blur while rejecting non-numeric codes", async () => {
  renderWithProviders(<NewProductDialog open onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Enter HS code manually" }));
  const field = screen.getByRole("textbox", { name: /^HS code/ });
  fireEvent.change(field, { target: { value: "2916.31" } });
  fireEvent.blur(field);
  expect(field).toHaveValue("2916.31");
  expect(normalizeHs("2916.31")).toBe("291631");
  expect(validateHs("2916.31")).toBeNull();
  expect(validateHs("2916XX")).toBeTruthy();
});
