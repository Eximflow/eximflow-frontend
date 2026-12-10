import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import { addDays } from "@/lib/api/payments/dates";
import { db, resetAllMoneyMocks, today } from "@/lib/api/payments/mock";
import { paymentsApi, paymentsMock } from "@/lib/api/payments";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ReceiptDrawer } from "../../receipts/receipt-drawer";
import { GainLoss } from "../gain-loss";
import { ForwardsScreen } from "../forwards-screen";

vi.mock("@/lib/permissions", async (orig) => ({ ...(await orig<typeof import("@/lib/permissions")>()), usePermission: () => true }));
// jsdom has no layout width: show every column.
vi.mock("../../shared", async (orig) => ({ ...(await orig<typeof import("../../shared")>()), useFittedColumns: <T,>(columns: T[]) => columns }));

vi.setConfig({ testTimeout: 20_000 });

let search = "";
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/forwards",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }));
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  search = "";
  setApiMode("mock");
  resetAllMoneyMocks();
  setCurrentDemo(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

async function bookOne() {
  return paymentsApi.bookForward({ bank_name: "HDFC Bank", base: "USD", quote: "INR", amount: "100000", rate: "84.25", maturity_date: addDays(today(), 60) });
}

describe("gain or loss reads as words (colour is the meaning token only)", () => {
  it("positive is a Gain, negative a Loss, nothing is neither", () => {
    render(
      <>
        <GainLoss amount="14000.00" currency="INR" />
        <GainLoss amount="-5000.00" currency="INR" />
        <GainLoss amount="0.00" currency="INR" />
      </>,
      { wrapper: Providers },
    );
    expect(screen.getByText("Gain").parentElement?.className).toContain("text-ok-ink");
    expect(screen.getByText("Loss").parentElement?.className).toContain("text-block-ink");
    // The sign is in the word: the amount after "Loss" is not shown negative.
    expect(screen.queryByText(/-5,000/)).toBeNull();
  });
});

describe("gain or loss before its currency is known", () => {
  it("shows the plain amount, never a guessed currency", () => {
    render(<GainLoss amount="350.00" currency={null} />, { wrapper: Providers });
    expect(screen.getByText("350.00").parentElement?.textContent).toBe("Gain350.00");
  });
});

describe("list and drawer (AC1, AC6)", () => {
  it("lists the contracts with their state and opens one", async () => {
    await bookOne();
    render(<ForwardsScreen />, { wrapper: Providers });
    expect(await screen.findByText("FWD-2026-005")).toBeTruthy();
    expect(screen.getByText("FWD-2026-001")).toBeTruthy();
  });

  it("shows the bank reference and an Undo on each utilisation in the drawer", async () => {
    const f = await bookOne();
    await paymentsApi.utiliseForward(f.id, { amount: "40000", spot_rate: "83.90", reference: "RCP-26-0091" }, f.version);
    search = `id=${f.id}`;
    render(<ForwardsScreen />, { wrapper: Providers });
    const drawer = await screen.findByRole("dialog", { name: "FWD-2026-005" });
    expect(await within(drawer).findByText("RCP-26-0091")).toBeTruthy();
    expect(within(drawer).getAllByText("Gain").length).toBeGreaterThan(0);
    expect(within(drawer).getByRole("button", { name: "Undo" })).toBeTruthy();
  });
});

describe("dialogs (AC3, AC4)", () => {
  async function openUtilise() {
    const f = await bookOne();
    search = `id=${f.id}`;
    render(<ForwardsScreen />, { wrapper: Providers });
    const drawer = await screen.findByRole("dialog", { name: "FWD-2026-005" });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Utilise" }));
    const dialog = await screen.findByRole("dialog", { name: "Utilise FWD-2026-005" });
    return { f, dialog };
  }

  it("previews the gain, and the backend's code shows on the amount field", async () => {
    const { f, dialog } = await openUtilise();
    fireEvent.change(within(dialog).getByLabelText(/^Spot rate/), { target: { value: "83.90" } });
    expect(await within(dialog).findByText(/Gain or loss vs spot/)).toBeTruthy();
    expect(within(dialog).getAllByText("Gain").length).toBeGreaterThan(0);
    vi.spyOn(paymentsMock, "utiliseForward").mockRejectedValue(mockError(422, "That uses more than is left on the contract (USD 60,000.00).", { code: "exceeds_forward_balance" }, "Unprocessable"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Utilise" }));
    const msg = await within(dialog).findByText("That uses more than is left on the contract (USD 60,000.00).");
    expect(msg.id).toMatch(/-err$/);
    expect(paymentsMock.utiliseForward).toHaveBeenCalledWith(f.id, expect.objectContaining({ amount: "100000.00", spot_rate: "83.90" }), f.version);
  });

  it("a receipt in another currency is refused on the receipt field, using our wording when the server sends none", async () => {
    const { dialog } = await openUtilise();
    fireEvent.change(within(dialog).getByLabelText(/^Spot rate/), { target: { value: "83.90" } });
    vi.spyOn(paymentsMock, "utiliseForward").mockRejectedValue(mockError(422, "", { code: "payment_currency_mismatch" }, "Unprocessable"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Utilise" }));
    expect(await within(dialog).findByText("That receipt is not in the currency this contract sells.")).toBeTruthy();
  });

  it("the backend's rollover_date code lands on the new-maturity field", async () => {
    const f = await bookOne();
    search = `id=${f.id}`;
    render(<ForwardsScreen />, { wrapper: Providers });
    const drawer = await screen.findByRole("dialog", { name: "FWD-2026-005" });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Roll over" }));
    const dialog = await screen.findByRole("dialog", { name: "Roll over FWD-2026-005" });
    fireEvent.change(within(dialog).getByLabelText(/^New maturity/), { target: { value: "15 Jun 2027" } });
    fireEvent.blur(within(dialog).getByLabelText(/^New maturity/));
    fireEvent.change(within(dialog).getByLabelText(/^New forward rate/), { target: { value: "85" } });
    vi.spyOn(paymentsMock, "rolloverForward").mockRejectedValue(mockError(422, "Roll over to a date after the current maturity, 08 Feb 2027.", { code: "rollover_date" }, "Unprocessable"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Roll over" }));
    const msg = await within(dialog).findByText("Roll over to a date after the current maturity, 08 Feb 2027.");
    expect(msg.id).toMatch(/-err$/);
  });

  it("validation errors from the API (422 with a location) land on their field (AC2)", async () => {
    const { dialog } = await openUtilise();
    fireEvent.change(within(dialog).getByLabelText(/^Spot rate/), { target: { value: "83.90" } });
    const err = mockError(422, "Some fields need attention.", { code: "validation_error" }, "Unprocessable");
    err.problem.errors = [{ loc: ["body", "spot_rate"], msg: "Spot rate must be greater than zero.", type: "greater_than" }];
    vi.spyOn(paymentsMock, "utiliseForward").mockRejectedValue(err);
    fireEvent.click(within(dialog).getByRole("button", { name: "Utilise" }));
    const msg = await within(dialog).findByText("Spot rate must be greater than zero.");
    expect(msg.id).toMatch(/-err$/);
  });

  it("offers only receipts in the contract's currency (receipts are searched client-side)", async () => {
    const { dialog } = await openUtilise();
    const usd = db().payments.filter((p) => p.currency === "USD");
    expect(usd.length).toBeGreaterThan(0);
    const picker = within(dialog).getByRole("combobox", { name: /^Receipt(?! or)/ });
    fireEvent.focus(picker);
    fireEvent.change(picker, { target: { value: " " } });
    fireEvent.keyDown(picker, { key: "ArrowDown" });
    const options = await screen.findAllByRole("option");
    expect(options.length).toBe(usd.length);
  });

  it("undo needs a reason, then calls the operation and the amount returns", async () => {
    const f = await bookOne();
    const used = await paymentsApi.utiliseForward(f.id, { amount: "40000", spot_rate: "83.90" }, f.version);
    search = `id=${f.id}`;
    render(<ForwardsScreen />, { wrapper: Providers });
    const drawer = await screen.findByRole("dialog", { name: "FWD-2026-005" });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Undo" }));
    const confirm = await screen.findByRole("dialog", { name: /Undo the .*40,000\.00.* utilisation/ });
    const spy = vi.spyOn(paymentsMock, "undoForwardUtilisation");
    fireEvent.click(within(confirm).getByRole("button", { name: "Undo utilisation" }));
    expect(await within(confirm).findByText("Required")).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
    fireEvent.change(within(confirm).getByLabelText(/Why undo/), { target: { value: "Wrong receipt" } });
    fireEvent.click(within(confirm).getByRole("button", { name: "Undo utilisation" }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith(f.id, used.utilisations[0].id, "Wrong receipt", used.version));
    expect(await screen.findByText("Not used yet.", {}, { timeout: 8000 })).toBeTruthy();
  });
});

describe("receipt detail (AC5)", () => {
  it("lists the forward utilisations with a link to the contract, and hides the block when there are none", async () => {
    const usd = db().payments.find((p) => p.currency === "USD")!;
    const view = render(<ReceiptDrawer id={usd.id} onClose={() => {}} />, { wrapper: Providers });
    await screen.findByRole("dialog");
    await screen.findByText("Amount received");
    expect(screen.queryByText("Forward contract cover")).toBeNull();
    view.unmount();

    const f = await bookOne();
    await paymentsApi.utiliseForward(f.id, { amount: "1000", spot_rate: "83.90", payment_id: usd.id }, f.version);
    render(<ReceiptDrawer id={usd.id} onClose={() => {}} />, { wrapper: Providers });
    expect(await screen.findByText("Forward contract cover")).toBeTruthy();
    const link = screen.getByRole("link", { name: /FWD-2026-005/ });
    expect(link.getAttribute("href")).toBe(`/payments/forwards?id=${f.id}`);
    // The rate carries its pair and two decimals; the gain is in the contract's quote currency (read from the contract).
    expect(await screen.findByText("at USD/INR 83.90")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Gain").parentElement?.textContent).toContain("INR"));
  });
});
