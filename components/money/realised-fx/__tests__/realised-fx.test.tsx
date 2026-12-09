import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import { realisedFxMock, registerRealisedFxMockOps, type RealisedFxQuery } from "@/lib/api/fx-rates";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { formatMoney } from "@/lib/format";
import { RealisedFxCard } from "../overview-card";
import { RealisedFxSummary } from "../line-summary";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/payments",
}));

const ALL = "2000-01-01";
const wrap = (ui: React.ReactNode) => render(<Providers>{ui}</Providers>);
const lines = () => realisedFxMock({ lines: true, date_from: ALL }).lines!;
/** The demo's receipts can fall outside "this month": serve them for any range the card asks for, and record the queries. */
function serveAll(seen: RealisedFxQuery[] = []) {
  defineMockOp("payments_realised_fx", ({ query }) => (seen.push(query ?? {}), realisedFxMock({ ...query, date_from: ALL, date_to: query?.date_to })));
  return seen;
}

beforeEach(() => {
  resetSetupMocks();
  resetAllMoneyMocks();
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
    serveAll();
    const t = realisedFxMock({ date_from: ALL, group_by: "month" }).totals;
    wrap(<RealisedFxCard />);
    const card = await screen.findByTestId("realised-fx-card");
    expect(card.textContent).toContain("Realised gain/loss this month");
    await waitFor(() => expect(card.textContent).toContain(formatMoney({ amount: t.gains, currency: "INR" })));
    expect(card.textContent).toContain(formatMoney({ amount: t.net, currency: "INR" }));
    // losses read as in the ticket ("Losses ₹3,200"): no minus sign
    const loss = card.textContent!.split("Losses")[1]!;
    expect(loss.startsWith("−") || loss.startsWith("-")).toBe(false);
    expect(card.textContent).toContain(formatMoney({ amount: t.losses.replace("-", ""), currency: "INR" }));
    expect(screen.getByText("1 receipt can't be valued yet")).toBeTruthy();
    expect(screen.getByRole("link", { name: /See the breakdown/ }).getAttribute("href")).toBe("/settings/fx-rates?tab=realised");
    // phone width: one column until the sm breakpoint
    expect(card.querySelector("dl")!.className).toContain("grid-cols-1");
    expect(card.querySelector("dl")!.className).toContain("sm:grid-cols-3");
  });

  it("ac3_overview_card_hidden_without_finance_read", async () => {
    setCurrentDemo("demo_viewer");
    const seen = serveAll();
    wrap(<RealisedFxCard />);
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByTestId("realised-fx-card")).toBeNull();
    expect(seen).toHaveLength(0);
  });

  it("ac4_invoice_and_receipt_lines", async () => {
    const all = lines();
    const valued = all.find((l) => l.gain && all.filter((x) => x.invoice_id === l.invoice_id).length === 1 && all.filter((x) => x.payment_id === l.payment_id).length === 1)!;
    // INV-02: this customer's lines over a wide range; the invoice's own line shows the server's gain
    const seen: RealisedFxQuery[] = [];
    defineMockOp("payments_realised_fx", ({ query }) => (seen.push(query ?? {}), realisedFxMock(query ?? {})));
    const inv = wrap(<RealisedFxSummary by="invoice" id={valued.invoice_id} currency={valued.invoice_currency} customerId={valued.customer_id} from={valued.realised_on} />);
    const line = await screen.findByTestId("realised-fx-invoice");
    expect(line.textContent).toContain("Realised gain/loss on this invoice");
    expect(line.textContent).toContain(formatMoney({ amount: valued.gain!, currency: "INR" }).replace("−", ""));
    expect(seen[0]).toMatchObject({ customer_id: valued.customer_id, group_by: "invoice", lines: true, date_from: valued.realised_on });
    inv.unmount();

    // receipt drawer: only the receipt's own day and payer are asked for
    seen.length = 0;
    const rcpt = wrap(<RealisedFxSummary by="payment" id={valued.payment_id} currency={valued.payment_currency} customerId={valued.customer_id} from={valued.realised_on} to={valued.realised_on} />);
    expect((await screen.findByTestId("realised-fx-payment")).textContent).toContain("Realised gain/loss on this payment");
    expect(seen[0]).toMatchObject({ date_from: valued.realised_on, date_to: valued.realised_on, customer_id: valued.customer_id, group_by: "payment" });
    rcpt.unmount();

    // a receipt whose rate is missing: no gain, the missing rate and a link to add it
    const missing = all.find((l) => l.missing)!;
    wrap(<RealisedFxSummary by="payment" id={missing.payment_id} currency={missing.payment_currency} customerId={missing.customer_id} from={missing.realised_on} to={missing.realised_on} />);
    expect(await screen.findByText(/Rate missing for/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add rate" }).getAttribute("href")).toBe("/settings/fx-rates");
  });

  it("ac4_nothing_when_no_lines_base_currency_or_no_access", async () => {
    const some = lines()[0]!;
    const none = wrap(<RealisedFxSummary by="invoice" id="00000000-0000-4000-8000-00000000dead" currency="USD" from={ALL} />);
    await new Promise((r) => setTimeout(r, 400));
    expect(none.container.textContent).toBe("");
    none.unmount();

    // an invoice in the workspace's own currency has nothing to realise: no request
    const seen = serveAll();
    const base = wrap(<RealisedFxSummary by="invoice" id={some.invoice_id} currency="INR" from={ALL} />);
    await new Promise((r) => setTimeout(r, 400));
    expect(base.container.textContent).toBe("");
    expect(seen).toHaveLength(0);
    base.unmount();

    setCurrentDemo("demo_viewer");
    const denied = wrap(<RealisedFxSummary by="invoice" id={some.invoice_id} currency="USD" from={ALL} />);
    await waitFor(() => expect(denied.container.textContent).toBe(""));
    expect(seen).toHaveLength(0);
  });

  it("ac4_error_shows_a_retry", async () => {
    const user = userEvent.setup();
    const some = lines()[0]!;
    let fail = true;
    defineMockOp("payments_realised_fx", ({ query }) => {
      if (fail) throw Object.assign(new Error("range_too_large"), { status: 422 });
      return realisedFxMock(query ?? {});
    });
    wrap(<RealisedFxSummary by="payment" id={some.payment_id} currency={some.payment_currency} from={some.realised_on} to={some.realised_on} />);
    const alert = await screen.findByRole("alert", undefined, { timeout: 8000 });
    expect(alert.textContent).toContain("Couldn't load the realised gain/loss.");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("realised-fx-payment")).toBeTruthy();
  });
});
