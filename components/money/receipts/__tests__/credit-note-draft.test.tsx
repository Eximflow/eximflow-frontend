import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp, mockResponse } from "@/lib/api/core";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import { db, resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { createFormDraft, draftRequestBody } from "@/lib/api/ai-drafts/form-drafts";
import { invoicesMock } from "@/lib/api/invoices";
import { mockError } from "@/lib/api/core/mock";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { ReceiptDrawer } from "../receipt-drawer";

// The real request the screen sends is read from the calls to `createFormDraft` (the mock still answers).
vi.mock("@/lib/api/ai-drafts/form-drafts", async (orig) => {
  const m = await orig<typeof import("@/lib/api/ai-drafts/form-drafts")>();
  return { ...m, createFormDraft: vi.fn(m.createFormDraft) };
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/payments/receipts",
}));

const SHORT = "00000000-0000-4000-8005-000000005002"; // matched to INV-2026-0142, 16,600.00 outstanding
const PAID = "00000000-0000-4000-8005-000000005001"; // matched to INV-2026-0141, nothing outstanding
const as = (who: DemoSubject) => setCurrentDemo(who);

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
  resetDraftMock();
  as("demo_owner");
});
afterEach(() => {
  vi.mocked(createFormDraft).mockClear();
  vi.restoreAllMocks();
  resetDraftMock();
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
});

async function draftFrom(text: string, review = true) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Draft credit note" }));
  const dlg = (await screen.findByRole("radio", { name: "Pasted text" })).closest("dialog") as HTMLElement;
  await user.click(within(dlg).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(dlg).getByLabelText("Text to draft from"), { target: { value: text } });
  await user.click(within(dlg).getByRole("button", { name: "Draft" }));
  if (!review) return { user, dlg };
  const rev = (await screen.findByRole("checkbox", { name: "Select all" })).closest("dialog") as HTMLElement;
  await user.click(within(rev).getByRole("checkbox", { name: "Select all" }));
  await user.click(within(rev).getByRole("button", { name: /^Use \d+ fields?$/ }));
  return { user, dlg };
}

describe("RCP-01 Draft credit note from a receipt", () => {
  it("ac5_opens_note_dialog_prefilled", async () => {
    renderWithProviders(<ReceiptDrawer id={SHORT} onClose={() => {}} />);
    const { user: u0 } = await draftFrom("We deducted 250 for the late delivery, as agreed", false);
    // The amount comes from the record: its row in the review is not marked as read from the source, and it is ticked.
    const rev = (await screen.findByRole("checkbox", { name: "Select all" })).closest("dialog") as HTMLElement;
    const amountBox = within(rev).getByRole("checkbox", { name: "Use the suggested Amount" });
    expect(amountBox).toBeChecked();
    expect(amountBox.closest("li")).not.toHaveAttribute("data-from-source");
    await u0.click(within(rev).getByRole("checkbox", { name: "Select all" }));
    await u0.click(within(rev).getByRole("button", { name: /^Use \d+ fields?$/ }));
    // What the screen really sent.
    const [kind, source, current, subject] = vi.mocked(createFormDraft).mock.calls[0]!;
    expect(draftRequestBody(kind, source, current, subject)).toMatchObject({ kind: "credit_note", subject: { type: "payment", id: SHORT }, source: { text: "We deducted 250 for the late delivery, as agreed" } });
    const note = await screen.findByRole("dialog", { name: /credit note/i });
    expect(within(note).getByRole("tab", { name: "Credit note" })).toHaveAttribute("aria-selected", "true");
    // The amount is the invoice's outstanding amount (from the record, not highlighted as read from the source).
    await waitFor(() => expect(within(note).getByLabelText(/^Amount/)).toHaveValue("16600"));
    expect(within(note).getByLabelText(/^Reason/)).toHaveValue("Short payment: deduction stated by the buyer");
    expect(within(note).queryByText("An amount read from the source. Check it before you save.")).toBeNull();
    expect(within(note).getByText(/INV-2026-0142/)).toBeInTheDocument();
    // Saving it reports the draft's outcome.
    const user = userEvent.setup();
    await user.click(within(note).getByRole("button", { name: /Issue credit note/i }));
    await waitFor(() => expect(mockDraftOutcomes().some((o) => o.status === "saved" && o.kept.includes("amount"))).toBe(true));
  });

  it("ac5_nothing_outstanding", async () => {
    renderWithProviders(<ReceiptDrawer id={PAID} onClose={() => {}} />);
    await draftFrom("short payment");
    expect(await screen.findByText("This invoice has nothing outstanding, so there is no short payment to credit.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /credit note/i })).toBeNull();
  });

  it("ac5_receipt_needs_one_invoice", async () => {
    const d = db();
    const a = d.allocations.find((x) => x.payment_id === SHORT)!;
    const other = d.invoices.find((i) => i.id !== a.invoice_id)!;
    d.allocations.push({ ...a, id: "00000000-0000-4000-8006-0000000000ff", invoice_id: other.id });
    renderWithProviders(<ReceiptDrawer id={SHORT} onClose={() => {}} />);
    const { dlg } = await draftFrom("short payment", false);
    expect(await within(dlg).findByText("Draft the credit note from a receipt matched to exactly one invoice, or from the invoice.")).toBeInTheDocument();
    await userEvent.setup().click(within(dlg).getByRole("button", { name: "Open receipt matching" }));
    expect(await screen.findByRole("dialog", { name: "Match payment" })).toBeInTheDocument();
    expect(screen.queryByText("Choose what to draft from")).toBeNull();
  });

  it("ac6_hidden_without_permission", async () => {
    // Positive control: the finance role has the button on the same drawer.
    as("demo_finance");
    const on = renderWithProviders(<ReceiptDrawer id={SHORT} onClose={() => {}} />);
    expect(await screen.findByRole("button", { name: "Draft credit note" })).toBeInTheDocument();
    on.unmount();
    // The kinds list does not hold credit_note for this role (backend #879): no button, the drawer is as before.
    defineMockOp("list_ai_draft_kinds", () => mockResponse([]));
    const r = renderWithProviders(<ReceiptDrawer id={SHORT} onClose={() => {}} />);
    await screen.findAllByText(/INV-2026-0142/);
    await waitFor(() => expect(r.client.isFetching()).toBe(0));
    expect(screen.queryByRole("button", { name: "Draft credit note" })).toBeNull();
    expect(screen.getByRole("link", { name: /INV-2026-0142/ })).toBeInTheDocument();
    r.unmount();
    // A role without finance:write (sales) can't open the drawer's data at all: nothing to draft from.
    resetDraftMock();
    as("demo_sales");
    const s = renderWithProviders(<ReceiptDrawer id={SHORT} onClose={() => {}} />);
    await screen.findByText(/You don't have access/);
    await waitFor(() => expect(s.client.isFetching()).toBe(0));
    expect(screen.queryByRole("button", { name: "Draft credit note" })).toBeNull();
  });

  it("ac6_hidden_when_ai_is_off", async () => {
    setMockWorkspaceAi(false);
    const r = renderWithProviders(<ReceiptDrawer id={SHORT} onClose={() => {}} />);
    await screen.findAllByText(/INV-2026-0142/);
    await waitFor(() => expect(r.client.isFetching()).toBe(0));
    expect(screen.queryByRole("button", { name: "Draft credit note" })).toBeNull();
  });

  it("s3_another_receipt_starts_clean", async () => {
    const r = renderWithProviders(<ReceiptDrawer id={PAID} onClose={() => {}} />);
    await draftFrom("short payment");
    expect(await screen.findByText("This invoice has nothing outstanding, so there is no short payment to credit.")).toBeInTheDocument();
    r.rerender(<ReceiptDrawer id={SHORT} onClose={() => {}} />);
    await screen.findAllByText(/INV-2026-0142/);
    expect(screen.queryByText("This invoice has nothing outstanding, so there is no short payment to credit.")).toBeNull();
    expect(await screen.findByRole("button", { name: "Draft credit note" })).toBeInTheDocument();
  });

  it("s4_an_unreadable_invoice_says_so_and_frees_the_drawer", async () => {
    renderWithProviders(<ReceiptDrawer id={SHORT} onClose={() => {}} />);
    await screen.findAllByText(/INV-2026-0142/);
    vi.spyOn(invoicesMock, "get").mockRejectedValue(mockError(403, "You can't open this invoice.", { code: "forbidden" }, "Forbidden"));
    await draftFrom("short payment");
    expect(await screen.findByText("You can't open this invoice.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /credit note/i })).toBeNull();
    await waitFor(() => expect(mockDraftOutcomes().some((o) => o.status === "discarded")).toBe(true));
  });

});
