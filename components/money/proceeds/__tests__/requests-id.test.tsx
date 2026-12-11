import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { proceedsMock } from "@/lib/api/proceeds/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { RequestsScreen } from "../requests-screen";

// #353 the Countdown lands on /payments/realisation/requests?id=<id>: that request is the one shown.

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ usePathname: () => "/payments/realisation/requests", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => search }));
vi.mock("../../shared", async (orig) => ({ ...(await orig<typeof import("../../shared")>()), useFittedColumns: <T,>(columns: T[]) => columns }));

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetAllMoneyMocks();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
});

describe("requests screen ?id=", () => {
  it("shows only the opened request, with a way back to all", async () => {
    const all = (await proceedsMock.requests()).items;
    const rec = (await proceedsMock.realisations({ status: ["open"], limit: 5 })).items.find((r) => !all.some((q) => q.realisation_ids.includes(r.id)))!;
    const made = await proceedsMock.createRequest({ kind: "extension", invoice_ids: [rec.invoice_id], realisation_ids: [rec.id], reason: "More time.", requested_date: "2031-12-30" });
    search = new URLSearchParams(`id=${made.id}`);
    renderWithProviders(<RequestsScreen />);
    expect(await screen.findByText("Showing the request you opened.")).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText(made.ref).length).toBeGreaterThan(0));
    for (const other of all) expect(screen.queryByText(other.ref)).toBeNull();
    expect(screen.getByRole("link", { name: "Show all" }).getAttribute("href")).toBe("/payments/realisation/requests");
  });
});
