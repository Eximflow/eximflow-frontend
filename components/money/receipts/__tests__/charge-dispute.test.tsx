import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { disputesMock, receiptsMock, type PaymentDetail } from "@/lib/api/receipts";
import { problem, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { moneyAtRiskKeys } from "@/lib/api/money-at-risk/keys";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ChargeDisputeSection } from "../charge-dispute";

// #364 RCP-01: the bank's answer to a charge dispute, on the receipt drawer.

async function receipt(find: (p: { bank_reference: string | null; bank_charges?: unknown }) => boolean): Promise<PaymentDetail> {
  const page = await receiptsMock.list({});
  return receiptsMock.get(page.items.find((p) => find(p as never))!.id);
}
const withCharges = () => receipt((p) => p.bank_reference === "CHIPS 0336-7781");
const withoutCharges = () => receipt((p) => !p.bank_charges || Number(p.bank_charges) === 0);

function renderSection(payment: PaymentDetail) {
  return render(
    <Providers>
      <ChargeDisputeSection payment={payment} />
    </Providers>,
  );
}

beforeEach(() => {
  resetSetupMocks();
  resetAllMoneyMocks();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Record the bank's answer" }));
  return await screen.findByRole("dialog", { name: "Record the bank's answer" });
}

async function fillDate(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, day: string) {
  const date = within(dialog).getByLabelText(/^Answered on/);
  await user.clear(date);
  await user.type(date, day);
  await user.tab();
}

describe("bank charge dispute on a receipt", () => {
  it("ac5_visibility_and_states", async () => {
    const list = vi.spyOn(disputesMock, "list");
    // No bank charges: no section and no call.
    const none = await withoutCharges();
    const { container, unmount } = renderSection(none);
    await new Promise((r) => setTimeout(r, 50));
    expect(container.textContent).toBe("");
    expect(list).not.toHaveBeenCalled();
    unmount();
    // With charges and finance:read: the section, the empty line and the button.
    const p = await withCharges();
    renderSection(p);
    expect(await screen.findByRole("heading", { name: "Bank charge dispute" })).toBeTruthy();
    expect(await screen.findByText("No answer from the bank recorded.")).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Record the bank's answer" })).toBeTruthy();
  });

  it("ac5 loading, error and read-only states", async () => {
    const p = await withCharges();
    vi.spyOn(disputesMock, "list").mockRejectedValueOnce(Object.assign(new Error("boom"), {}));
    const { unmount } = renderSection(p);
    expect(await screen.findByRole("button", { name: /retry|try again/i })).toBeTruthy();
    unmount();
    // A recorded answer shows read-only for a role without finance:write (admins read, never write finance).
    await disputesMock.create(p.id, { outcome: "refunded", refunded_amount: "21.35", answered_on: "2026-12-05", bank_reference: "REF-88123", notes: "Partial refund" });
    setCurrentDemo("demo_admin");
    renderSection(p);
    expect(await screen.findByText("Refunded 21.35 USD on 5 Dec 2026")).toBeTruthy();
    expect(screen.getByText("Bank reference REF-88123")).toBeTruthy();
    expect(screen.getByText("Partial refund")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Withdraw answer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Record the bank's answer" })).toBeNull();
  });

  it("ac5 without finance:read the section is hidden", async () => {
    const p = await withCharges();
    setCurrentDemo("demo_sales");
    const list = vi.spyOn(disputesMock, "list");
    const { container } = renderSection(p);
    await new Promise((r) => setTimeout(r, 50));
    expect(container.textContent).toBe("");
    expect(list).not.toHaveBeenCalled();
  });

  it("ac6_record_refunded", async () => {
    const user = userEvent.setup();
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const p = await withCharges();
    const create = vi.spyOn(disputesMock, "create");
    renderSection(p);
    const dialog = await openDialog(user);
    expect(within(dialog).getByText(/An answer can't be edited/)).toBeTruthy();
    const amount = within(dialog).getByLabelText(/^Refunded amount/);
    expect(within(dialog).getByText("Up to 45.00 USD")).toBeTruthy();
    // Blocked on the field before the call: above the charges, zero, too many decimals, a date after today.
    await user.type(amount, "45.01");
    await fillDate(user, dialog, "2026-12-05");
    await user.click(within(dialog).getByRole("button", { name: "Record answer" }));
    expect(await within(dialog).findByText("The refund can't be more than the bank charges (45.00 USD).")).toBeTruthy();
    await user.clear(amount);
    await user.type(amount, "0");
    expect(await within(dialog).findByText("Enter an amount above zero.")).toBeTruthy();
    await user.clear(amount);
    await user.type(amount, "21.355");
    expect(await within(dialog).findByText("USD amounts can't have that many decimal places.")).toBeTruthy();
    await user.clear(amount);
    await user.type(amount, "21.35");
    await fillDate(user, dialog, "2099-01-01");
    expect(await within(dialog).findByText("The date can't be in the future.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    await fillDate(user, dialog, "2026-12-05");
    await user.type(within(dialog).getByLabelText(/^Bank reference/), "REF-88123");
    await user.click(within(dialog).getByRole("button", { name: "Record answer" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][1]).toEqual({ outcome: "refunded", refunded_amount: "21.35", answered_on: "2026-12-05", bank_reference: "REF-88123" });
    expect(await screen.findByText("Refunded 21.35 USD on 5 Dec 2026")).toBeTruthy();
    expect(screen.getByText("Bank reference REF-88123")).toBeTruthy();
    // Money at risk drops the overcharge once the bank has answered.
    expect(invalidate.mock.calls.some(([f]) => JSON.stringify((f as { queryKey?: unknown }).queryKey) === JSON.stringify(moneyAtRiskKeys.all))).toBe(true);
  });

  it("ac6 a 409 refund_above_charges that still arrives shows on the amount field; dispute_exists shows its sentence and refetches", async () => {
    const user = userEvent.setup();
    const p = await withCharges();
    renderSection(p);
    const dialog = await openDialog(user);
    // The charges changed on the server after the drawer loaded: the field carries the server's sentence.
    vi.spyOn(disputesMock, "create").mockRejectedValueOnce(problem(409, "The refund can't be more than the receipt's bank charges.", { code: "refund_above_charges" }));
    await user.type(within(dialog).getByLabelText(/^Refunded amount/), "10");
    await fillDate(user, dialog, "2026-12-05");
    await user.click(within(dialog).getByRole("button", { name: "Record answer" }));
    expect(await within(dialog).findByText("The refund can't be more than the receipt's bank charges.")).toBeTruthy();
    // Someone else records an answer in the meantime: the sentence shows and the section refetches.
    await disputesMock.create(p.id, { outcome: "declined", answered_on: "2026-12-04" });
    await user.click(within(dialog).getByRole("button", { name: "Record answer" }));
    expect(await within(dialog).findByText("The bank's answer is already recorded for this receipt. Withdraw it first to record a different one.")).toBeTruthy();
    expect(await screen.findByText("Declined on 4 Dec 2026")).toBeTruthy();
  });

  it("ac7_record_declined", async () => {
    const user = userEvent.setup();
    const p = await withCharges();
    const create = vi.spyOn(disputesMock, "create");
    renderSection(p);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole("tab", { name: "Bank declined" }));
    expect(within(dialog).queryByLabelText(/^Refunded amount/)).toBeNull();
    await fillDate(user, dialog, "2026-12-06");
    await user.click(within(dialog).getByRole("button", { name: "Record answer" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][1]).toEqual({ outcome: "declined", answered_on: "2026-12-06" });
    expect(create.mock.calls[0][1]).not.toHaveProperty("refunded_amount");
    expect(await screen.findByText("Declined on 6 Dec 2026")).toBeTruthy();
  });

  it("ac8_withdraw_if_match", async () => {
    const user = userEvent.setup();
    const p = await withCharges();
    const row = await disputesMock.create(p.id, { outcome: "refunded", refunded_amount: "21.35", answered_on: "2026-12-05" });
    const archive = vi.spyOn(disputesMock, "archive");
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderSection(p);
    await user.click(await screen.findByRole("button", { name: "Withdraw answer" }));
    const confirm = await screen.findByRole("dialog", { name: "Withdraw the bank's answer?" });
    expect(within(confirm).getByText("The overcharge will be listed again if it still applies.")).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "Withdraw answer" }));
    await waitFor(() => expect(archive).toHaveBeenCalledTimes(1));
    expect(archive.mock.calls[0][1]).toBe(row.id);
    expect(archive.mock.calls[0][2]).toBe('W/"1"');
    // The section offers to record an answer again.
    expect(await screen.findByRole("button", { name: "Record the bank's answer" })).toBeTruthy();
    // Withdrawing lists the overcharge again.
    expect(invalidate.mock.calls.some(([f]) => JSON.stringify((f as { queryKey?: unknown }).queryKey) === JSON.stringify(moneyAtRiskKeys.all))).toBe(true);
  });

  it("ac8 a 412 shows the reload message and the section refetches", async () => {
    const user = userEvent.setup();
    const p = await withCharges();
    await disputesMock.create(p.id, { outcome: "declined", answered_on: "2026-12-05" });
    renderSection(p);
    const button = await screen.findByRole("button", { name: "Withdraw answer" });
    vi.spyOn(disputesMock, "archive").mockRejectedValueOnce(problem(412, "Someone else changed this answer.", { code: "version_mismatch", details: { current_version: 2 } }));
    const list = vi.spyOn(disputesMock, "list");
    await user.click(button);
    await user.click(within(await screen.findByRole("dialog", { name: "Withdraw the bank's answer?" })).getByRole("button", { name: "Withdraw answer" }));
    expect(await screen.findByText(/Someone else changed this while you were editing/)).toBeTruthy();
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(0));
  });
});
