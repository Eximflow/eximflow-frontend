import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import type { Onboarding } from "@/lib/api/onboarding";
import { onboarding } from "./fixtures";

const h = vi.hoisted(() => ({ push: vi.fn(), api: { get: vi.fn(), complete: vi.fn(), skip: vi.fn(), dismiss: vi.fn(), restore: vi.fn() } }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/" }));
vi.mock("@/lib/api/onboarding/index", async (orig) => ({ ...(await orig<typeof import("@/lib/api/onboarding/index")>()), onboardingApi: () => h.api }));

const { GettingStartedPanel } = await import("../getting-started-panel");

const companyDone = { company: { state: "done", mark: "completed", data_ready: true } } as const;
let current: Onboarding;
beforeEach(() => {
  for (const f of Object.values(h.api)) f.mockReset();
  h.api.get.mockImplementation(async () => current);
});
afterEach(cleanup);

describe("GettingStartedPanel (ONB-08)", () => {
  it("AC7 shows, dismisses and hides the checklist", async () => {
    current = onboarding(companyDone);
    h.api.dismiss.mockImplementation(async () => (current = onboarding(companyDone, { dismissed: true })));
    renderWithProviders(<GettingStartedPanel />);
    const panel = (await screen.findByRole("heading", { name: "Getting started" })).closest("section") as HTMLElement;
    expect(within(panel).getByText("1 of 4 done")).toBeInTheDocument();
    expect(within(panel).getAllByRole("link")).toHaveLength(4);
    expect(within(panel).getByRole("link", { name: "Open your first shipment" })).toHaveAttribute("href", "/shipments?new=1&return=/");
    expect(within(panel).getByText("Generate your first document")).toHaveClass("line-through");
    expect(within(panel).getByRole("link", { name: "Send your first quotation" })).toHaveAttribute("href", "/sales/quotations?new=1");
    expect(within(panel).getByText("Send your first quotation")).not.toHaveClass("line-through");
    expect(within(panel).getByRole("button", { name: "Finish setting up" })).toBeInTheDocument();

    fireEvent.click(within(panel).getByRole("button", { name: "Hide the checklist" }));
    await waitFor(() => expect(h.api.dismiss).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Getting started" })).toBeNull());
  });

  it("AC7 renders nothing when dismissed, finished, or before the company is done", async () => {
    for (const data of [onboarding(companyDone, { dismissed: true }), onboarding(companyDone, { done: 4 }), onboarding()]) {
      current = data;
      const { unmount } = renderWithProviders(<GettingStartedPanel />);
      await waitFor(() => expect(h.api.get).toHaveBeenCalled());
      h.api.get.mockClear();
      expect(screen.queryByRole("heading", { name: "Getting started" })).toBeNull();
      unmount();
    }
  });
});
