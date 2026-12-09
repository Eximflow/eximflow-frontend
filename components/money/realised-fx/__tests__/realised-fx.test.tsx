import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import { realisedFxMock, registerRealisedFxMockOps } from "@/lib/api/fx-rates";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { RealisedFxCard } from "../overview-card";
import { RealisedFxSummary } from "../line-summary";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/payments",
}));

const wrap = (ui: React.ReactNode) => render(<Providers>{ui}</Providers>);
const lines = () => realisedFxMock({ lines: true, group_by: "invoice" }).lines!;

beforeEach(() => {
  resetSetupMocks();
  registerRealisedFxMockOps();
  setApiMode("mock");
  setCurrentDemo("demo_finance");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

describe("realised gain/loss on money screens (#169)", () => {
  it("ac3_overview_card", async () => {
    wrap(<RealisedFxCard />);
    const card = await screen.findByTestId("realised-fx-card");
    expect(card.textContent).toContain("Realised gain/loss this month");
    expect(await screen.findByText(/18,300\.00/)).toBeTruthy();
    expect(screen.getByText(/19,500\.00/)).toBeTruthy();
    expect(screen.getByText(/1,200\.00/)).toBeTruthy();
    expect(screen.getByText("1 receipt can't be valued yet")).toBeTruthy();
    const link = screen.getByRole("link", { name: /See the breakdown/ });
    expect(link.getAttribute("href")).toBe("/settings/fx-rates?tab=realised");
  });

  it("ac3_overview_card_hidden_without_finance_read", async () => {
    setCurrentDemo("demo_viewer");
    const calls = vi.fn();
    defineMockOp("payments_realised_fx", (init) => (calls(), realisedFxMock(init.query ?? {})));
    wrap(<RealisedFxCard />);
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByTestId("realised-fx-card")).toBeNull();
    expect(calls).not.toHaveBeenCalled();
  });

  it("ac4_invoice_and_receipt_lines", async () => {
    const [first] = lines();
    // INV-02: one line for this invoice, the server's gain
    const inv = wrap(<RealisedFxSummary by="invoice" id={first!.invoice_id} from="2020-01-01" />);
    const line = await screen.findByTestId("realised-fx-invoice");
    expect(line.textContent).toContain("Realised gain/loss on this invoice");
    expect(line.textContent).toMatch(/\+.*15,000\.00/);
    inv.unmount();

    // receipt drawer: the payment's line
    const rcpt = wrap(<RealisedFxSummary by="payment" id={first!.payment_id} from="2020-01-01" />);
    expect((await screen.findByTestId("realised-fx-payment")).textContent).toContain("Realised gain/loss on this payment");
    rcpt.unmount();

    // a receipt whose rate is missing: no gain, the missing rate and a link to add it
    const missing = lines().find((l) => l.missing)!;
    wrap(<RealisedFxSummary by="payment" id={missing.payment_id} from="2020-01-01" />);
    expect(await screen.findByText(/Rate missing for EUR on/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add rate" }).getAttribute("href")).toBe("/settings/fx-rates");
  });

  it("ac4_nothing_when_no_lines_or_no_access", async () => {
    const none = wrap(<RealisedFxSummary by="invoice" id="00000000-0000-4000-8000-00000000dead" from="2020-01-01" />);
    await new Promise((r) => setTimeout(r, 400));
    expect(none.container.textContent).toBe("");
    none.unmount();
    const invoiceId = lines()[0]!.invoice_id;
    setCurrentDemo("demo_viewer");
    const calls = vi.fn();
    defineMockOp("payments_realised_fx", (init) => (calls(), realisedFxMock(init.query ?? {})));
    const denied = wrap(<RealisedFxSummary by="invoice" id={invoiceId} from="2020-01-01" />);
    await waitFor(() => expect(denied.container.textContent).toBe(""));
    expect(calls).not.toHaveBeenCalled();
  });
});
