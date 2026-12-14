import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setCurrentDemo } from "@/lib/auth/demo";
import { paymentTermsApi } from "@/lib/api/payment-terms";
import { fixtureId, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { ListsScreen } from "../lists/lists-screen";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/settings/lists",
}));

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
});
afterEach(() => setCurrentDemo(null));

it("updates generated wording when credit days change and preserves custom wording", async () => {
  renderWithProviders(<ListsScreen />);
  const name = "Open account 60 days (EU distributors)";
  const open = async () => fireEvent.click((await screen.findAllByText(name))[0]);
  await open();
  const wording = await screen.findByLabelText("Wording on documents");
  fireEvent.change(screen.getByLabelText("Days"), { target: { value: "45" } });
  expect(wording).toHaveValue("");
  expect(wording).toHaveAttribute("placeholder", expect.stringContaining("45 days"));
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(screen.getAllByText(/100% open account 45 days/).length).toBeGreaterThan(0));
  expect(await paymentTermsApi().get(fixtureId(43, 5))).toMatchObject({ description: "100% open account 45 days from invoice date", credit_days: 45 });
  await open();
  fireEvent.change(await screen.findByLabelText("Wording on documents"), { target: { value: "Agreed separately" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await screen.findAllByText("Agreed separately");
  await open();
  fireEvent.change(await screen.findByLabelText("Days"), { target: { value: "30" } });
  expect(screen.getByLabelText("Wording on documents")).toHaveValue("Agreed separately");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(async () => expect(await paymentTermsApi().get(fixtureId(43, 5))).toMatchObject({
    description: "Agreed separately", credit_days: 30,
  }));
});
