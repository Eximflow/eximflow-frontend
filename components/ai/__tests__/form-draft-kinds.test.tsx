import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { FormDraftButton, DraftReviewDialog } from "@/components/ai";
import { NoteDialog } from "@/components/money/invoices/note-dialog";
import { LinesGrid } from "@/components/products/price-lists/lines-grid";
import { defineMockOp, mockResponse, setApiMode } from "@/lib/api/core";
import { mockError } from "@/lib/api/core/mock";
import { invoicesApi, type InvoiceDetail } from "@/lib/api/invoices";
import { db, resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { priceListsApi } from "@/lib/api/price-lists";
import { resetMockGates } from "@/lib/api/me";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import { toUiDraft, useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { Providers } from "@/components/ui/__tests__/helpers";

vi.mock("next/navigation", () => ({
  usePathname: () => "/x",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

function Wrap({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

function Host({ kind, onApply = vi.fn() }: { kind: "quotation" | "credit_note" | "price_list" | "registration"; onApply?: (paths: string[]) => void }) {
  const outcome = useDraftOutcome();
  return (
    <FormDraftButton
      kind={kind}
      label={`Draft ${kind}`}
      outcome={outcome}
      current={() => ({})}
      apply={(fields) => {
        onApply(fields.map((f) => f.path));
        return fields;
      }}
    />
  );
}

const as = (who: DemoSubject) => setCurrentDemo(who);

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
  resetDraftMock();
  as("demo_owner");
});
afterEach(() => {
  resetDraftMock();
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
});

async function invoice(): Promise<InvoiceDetail> {
  const id = db().invoices.find((i) => i.ref === "INV-2026-0149")!.id;
  return invoicesApi.get(id);
}

const draftFromText = async (text: string, opener: string | RegExp) => {
  const user = userEvent.setup();
  fireEvent.click(await screen.findByRole("button", { name: opener }));
  const dlg = (await screen.findByRole("radio", { name: "Pasted text" })).closest("dialog") as HTMLElement;
  await user.click(within(dlg).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(dlg).getByLabelText("Text to draft from"), { target: { value: text } });
  fireEvent.click(within(dlg).getByRole("button", { name: "Draft" }));
};

describe("the button follows the kinds list", () => {
  it("AC-K1: finance (finance:write, no trade:write) drafts a credit note and not a quotation", async () => {
    as("demo_finance");
    const inv = await invoice();
    render(<NoteDialog invoice={inv} kind="credit" open onClose={() => {}} />, { wrapper: Wrap });
    expect(await screen.findByRole("button", { name: "Draft with AI" })).toBeInTheDocument();
    render(<Host kind="quotation" />, { wrapper: Wrap });
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByRole("button", { name: "Draft quotation" })).toBeNull();
  });

  it("AC-K2: master:write without finance:write sees the price list button and not the credit note one", async () => {
    as("demo_sales");
    const inv = await invoice();
    render(
      <>
        <NoteDialog invoice={inv} kind="credit" open onClose={() => {}} />
        <Host kind="price_list" />
      </>,
      { wrapper: Wrap },
    );
    expect(await screen.findByRole("button", { name: "Draft price_list" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
  });

  it("AC-K3: a role with none of the four permissions sends no kinds request and sees no button", async () => {
    as("demo_viewer");
    const asked = vi.fn();
    defineMockOp("list_ai_draft_kinds", () => {
      asked();
      return mockResponse([]);
    });
    render(
      <>
        <Host kind="credit_note" />
        <Host kind="price_list" />
        <Host kind="quotation" />
      </>,
      { wrapper: Wrap },
    );
    await new Promise((r) => setTimeout(r, 400));
    expect(asked).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("AC-K5: a sales role is not offered registration or company profile drafts; an admin is", async () => {
    as("demo_sales");
    const first = render(<Host kind="registration" />, { wrapper: Wrap });
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByRole("button", { name: "Draft registration" })).toBeNull();
    first.unmount();
    as("demo_admin");
    render(<Host kind="registration" />, { wrapper: Wrap });
    expect(await screen.findByRole("button", { name: "Draft registration" })).toBeInTheDocument();
  });
});

describe("AC-K4: 403 draft_kind_forbidden", () => {
  it("shows the sentence in the draft dialog, hides the button and leaves the form untouched", async () => {
    const onApply = vi.fn();
    defineMockOp("create_ai_draft", () => {
      throw mockError(403, "Your role can't fill this form.", { code: "draft_kind_forbidden" }, "Forbidden");
    });
    render(<Host kind="credit_note" onApply={onApply} />, { wrapper: Wrap });
    await draftFromText("Credit note 1,240.50", "Draft credit_note");
    const dlg = await screen.findByRole("dialog");
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Your role can't fill this form.");
    expect(within(dlg).getByRole("button", { name: "Draft" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Use \d+ field/ })).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Draft credit_note" })).toBeNull();
    // Closing the dialog leaves nothing behind.
    fireEvent.click(within(dlg).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("an outcome refused with draft_kind_forbidden is dropped without a toast", async () => {
    render(<Host kind="credit_note" />, { wrapper: Wrap });
    await draftFromText("Credit note 1,240.50", "Draft credit_note");
    const review = (await screen.findByRole("button", { name: /^(Use \d+ fields?|Choose fields to use)$/ })).closest("dialog") as HTMLElement;
    defineMockOp("record_ai_draft_outcome", () => {
      throw mockError(403, "Your role can't fill this form.", { code: "draft_kind_forbidden" }, "Forbidden");
    });
    fireEvent.click(within(review).getByRole("button", { name: "Discard draft" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText("Your role can't fill this form.")).toBeNull();
  });
});

describe("credit note draft (INV-03)", () => {
  it("highlights the amounts read from the source, leaves them unticked, and marks them in the form until retyped", async () => {
    as("demo_finance");
    const inv = await invoice();
    const notesBefore = db().notes.length;
    render(<NoteDialog invoice={inv} kind="credit" open onClose={() => {}} />, { wrapper: Wrap });
    await draftFromText("Credit note: 1,240.50 incl. tax 198.00. 2 cartons not received.", "Draft with AI");
    const review = (await screen.findByRole("button", { name: /^(Use \d+ fields?|Choose fields to use)$/ })).closest("dialog") as HTMLElement;
    const amountRow = within(review).getByRole("checkbox", { name: "Use the suggested Amount" }).closest("li")!;
    expect(amountRow).toHaveAttribute("data-from-source", "true");
    expect(within(amountRow as HTMLElement).getByRole("note")).toHaveTextContent("An amount read from the source. Check it before you save.");
    expect(within(review).getByRole("checkbox", { name: "Use the suggested Amount" })).not.toBeChecked();
    expect(within(review).getByRole("checkbox", { name: "Use the suggested Reason" })).toBeChecked();
    await userEvent.setup().click(within(review).getByRole("checkbox", { name: "Use the suggested Amount" }));
    fireEvent.click(await within(review).findByRole("button", { name: "Use 2 fields" }));
    expect((await screen.findByText(/filled by AI/)).textContent).toBe("2 fields filled by AI");
    await waitFor(() => expect(screen.getByLabelText(/^Amount/)).toHaveValue("1,240.50"));
    expect(screen.getByText("An amount read from the source. Check it before you save.")).toBeInTheDocument();
    // Typing over it clears the mark.
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: "1000" } });
    expect(screen.queryByText("An amount read from the source. Check it before you save.")).toBeNull();
    // Nothing was saved by drafting: no AI outcome and no note on the invoice. The amount is in the invoice's currency.
    expect(mockDraftOutcomes()).toHaveLength(0);
    expect(db().notes).toHaveLength(notesBefore);
    expect(screen.getAllByText(inv.currency).length).toBeGreaterThan(0);
  });

  it("B2: an amount the pasted text doesn't write is left out with a reason that has copy", async () => {
    as("demo_finance");
    const inv = await invoice();
    render(<NoteDialog invoice={inv} kind="credit" open onClose={() => {}} />, { wrapper: Wrap });
    await draftFromText("Credit note: 1,240.50. 2 cartons not received.", "Draft with AI");
    const review = (await screen.findByRole("button", { name: /^(Use \d+ fields?|Choose fields to use)$/ })).closest("dialog") as HTMLElement;
    // The tax amount 198.00 is not in the text: the backend's amount_not_in_quote.
    expect(within(review).getByText("The source doesn\u2019t state this amount")).toBeInTheDocument();
    expect(within(review).queryByText(/amount not in quote/i)).toBeNull();
    expect(within(review).queryByRole("checkbox", { name: "Use the suggested Tax amount" })).toBeNull();
  });

  it("S5: a 403 draft_kind_forbidden from the note dialog shows the sentence, hides its button and leaves the form empty", async () => {
    as("demo_finance");
    const inv = await invoice();
    defineMockOp("create_ai_draft", () => {
      throw mockError(403, "Your role can't fill this form.", { code: "draft_kind_forbidden" }, "Forbidden");
    });
    render(<NoteDialog invoice={inv} kind="credit" open onClose={() => {}} />, { wrapper: Wrap });
    await draftFromText("Credit note: 1,240.50", "Draft with AI");
    const source = (await screen.findByRole("alert")).closest("dialog") as HTMLElement;
    expect(source).toHaveTextContent("Your role can't fill this form.");
    await waitFor(() => expect(screen.queryAllByRole("button", { name: "Draft with AI" })).toHaveLength(0));
    expect(screen.getByLabelText(/^Amount/)).toHaveValue("");
    expect(screen.getByLabelText(/^Reason/)).toHaveValue("");
  });
});

describe("price list draft (PRL-02 lines)", () => {
  it("fills the grid rows, marks the prices read from the source, and saves nothing", async () => {
    as("demo_sales");
    const list = (await priceListsApi().list({} as never)).items[0]!;
    const detail = await priceListsApi().get(list.id);
    render(<LinesGrid detail={{ ...detail, lines: [], line_count: 0 }} readOnly={false} />, { wrapper: Wrap });
    await draftFromText("Black pepper 550 GL 6.20/kg MOQ 500; Green cardamom 24.80/kg", "Draft with AI");
    const review = (await screen.findByRole("button", { name: /^(Use \d+ fields?|Choose fields to use)$/ })).closest("dialog") as HTMLElement;
    // Header values belong to the New price list dialog; the grid review has lines only.
    expect(within(review).queryByRole("checkbox", { name: "Use the suggested Name" })).toBeNull();
    expect(within(review).queryByRole("checkbox", { name: "Use the suggested Description" })).toBeNull();
    const prices = within(review).getAllByRole("checkbox", { name: "Use the suggested Unit price" });
    expect(prices).toHaveLength(2);
    prices.forEach((p) => expect(p).not.toBeChecked());
    await userEvent.setup().click(within(review).getByRole("checkbox", { name: "Select all" }));
    fireEvent.click(within(review).getByRole("button", { name: /^Use \d+ fields?$/ }));
    expect(await screen.findByTestId("price-list-from-source")).toHaveTextContent("An amount read from the source. Check it before you save.");
    expect((await screen.findAllByText(/Black pepper 550 GL/)).length).toBeGreaterThan(0);
    expect(mockDraftOutcomes()).toHaveLength(0);
    // Saved nothing: the stored list has the lines it had.
    expect((await priceListsApi().get(list.id)).line_count).toBe(detail.line_count);
  });

  it("B1: the list's currency goes with the request; a sheet in another currency yields no prices and a reason", async () => {
    as("demo_sales");
    const list = (await priceListsApi().list({} as never)).items[0]!;
    const detail = await priceListsApi().get(list.id);
    render(<LinesGrid detail={{ ...detail, currency: "EUR", lines: [], line_count: 0 }} readOnly={false} />, { wrapper: Wrap });
    // The mock answers `currency_mismatch` only when the request carries the list's currency (EUR) and the sheet is in USD.
    await draftFromText("Black pepper 550 GL 6.20/kg MOQ 500", "Draft with AI");
    const review = (await screen.findByRole("button", { name: /^(Use \d+ fields?|Choose fields to use)$/ })).closest("dialog") as HTMLElement;
    expect(within(review).queryByRole("checkbox", { name: "Use the suggested Unit price" })).toBeNull();
    expect(within(review).getAllByText("Written in a different currency than this form").length).toBeGreaterThan(0);
  });
});

describe("draft mock fixtures", () => {
  it("B3: the price list ids written out in the mock equal the products fixtures' pid(4) and pid(5)", async () => {
    const { pid } = await import("@/lib/api/products/fixtures");
    const m = await import("@/lib/api/ai-drafts/mock");
    expect([m.PRICE_LIST_PRODUCT_1, m.PRICE_LIST_PRODUCT_2]).toEqual([pid(4), pid(5)]);
  });

  it("B4: the credit note date and the price list start are workspace days", async () => {
    const { createFormDraft } = await import("@/lib/api/ai-drafts/form-drafts");
    const { addDays, dayKey } = await import("@/lib/dates");
    const note = await createFormDraft("credit_note", { kind: "text", text: "Credit note 1,240.50 incl. tax 198.00" }, {}, { type: "invoice", id: (await invoice()).id });
    expect(note.fields.find((x) => x.path === "note_date")!.value).toBe(addDays(dayKey(Date.now()), -2));
    const pl = await createFormDraft("price_list", { kind: "text", text: "List" }, {}, null);
    expect(pl.fields.find((x) => x.path === "valid_from")!.value).toBe(addDays(dayKey(Date.now()), 7));
    expect(pl.fields.find((x) => x.path === "lines.0.product_id")!.display).toBe("Black pepper 550 GL");
  });
});

describe("the review dialog", () => {
  it("highlights a from_source field and never pre-ticks it, whatever its confidence", () => {
    const d = toUiDraft({
      draft_id: "11111111-1111-4111-8111-111111111111",
      kind: "credit_note",
      fields: [
        { path: "amount", label: "Amount", value: "10.00", display: null, confidence: 0.99, reasoning: null, from_source: true, evidence: [] },
        { path: "reason", label: "Reason", value: "Late", display: null, confidence: 0.99, reasoning: null, from_source: false, evidence: [] },
      ],
      missing: [],
      run: { id: "22222222-2222-4222-8222-222222222222", model: "m", prompt_version: "v" },
    } as never);
    expect(d.fields[0]!.from_source).toBe(true);
    expect(d.fields[1]!.from_source).toBeUndefined();
    render(
      <Providers>
        <DraftReviewDialog draft={d} onApply={() => {}} onClose={() => {}} />
      </Providers>,
    );
    expect(screen.getByRole("checkbox", { name: "Use the suggested Amount" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Use the suggested Reason" })).toBeChecked();
  });
});
