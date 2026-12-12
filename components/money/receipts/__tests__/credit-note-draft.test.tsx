import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp, mockResponse } from "@/lib/api/core";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import { db, resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { draftRequestBody } from "@/lib/api/ai-drafts/form-drafts";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { ReceiptDrawer } from "../receipt-drawer";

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
    await draftFrom("We deducted 250 for the late delivery, as agreed");
    const note = await screen.findByRole("dialog", { name: /credit note/i });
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
    expect(within(dlg).getByRole("button", { name: "Open receipt matching" })).toBeInTheDocument();
  });

  it("ac6_hidden_without_permission", async () => {
    // The kinds list does not hold credit_note for this role (backend #879): no button, the drawer is as before.
    defineMockOp("list_ai_draft_kinds", () => mockResponse([]));
    renderWithProviders(<ReceiptDrawer id={SHORT} onClose={() => {}} />);
    await screen.findAllByText(/INV-2026-0142/);
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByRole("button", { name: "Draft credit note" })).toBeNull();
    expect(screen.getByRole("link", { name: /INV-2026-0142/ })).toBeInTheDocument();
  });

  it("ac6_hidden_when_ai_is_off", async () => {
    setMockWorkspaceAi(false);
    renderWithProviders(<ReceiptDrawer id={SHORT} onClose={() => {}} />);
    await screen.findAllByText(/INV-2026-0142/);
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByRole("button", { name: "Draft credit note" })).toBeNull();
  });

  it("ac8_request_shape_matches", () => {
    const body = draftRequestBody("credit_note", { kind: "text", text: "short" }, {}, { type: "payment", id: SHORT });
    expect(body).toMatchObject({ kind: "credit_note", subject: { type: "payment", id: SHORT } });
  });
});
