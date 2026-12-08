import { act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { useShortcutListener } from "@/components/shell/shortcuts";
import { quotationsApi, quotationsMock } from "@/lib/api/quotations";
import { defineMockOp } from "@/lib/api/core";
import { emptyGridRow } from "@/lib/api/quotations/logic";
import { resetSalesMock, salesDb } from "@/lib/api/sales";
import { setCurrentDemo } from "@/lib/auth/demo";
import { fireEvent, screen, within } from "@testing-library/react";
import { resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { QuotationScreen } from "../quotations/quotation-screen";
import { applyQuotationDraft, quotationCurrent } from "../quotations/draft-adapter";
import { QuoteEditor, editorStateFrom, type EditorState, type QRow } from "../quotations/quote-editor";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/sales/quotations/x",
}));

beforeEach(() => {
  resetDraftMock();
  resetSalesMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => setCurrentDemo(null));

const row = (over: Partial<QRow>) => {
  const r = { ...emptyGridRow(), ...over } as QRow;
  r.id = r.key;
  return r;
};
const f = (path: string, value: string) => ({ path, label: path, value, confidence: 0.95, evidence: [] });

function state(rows: QRow[]): EditorState {
  return { rows, terms: { currency: "EUR", incoterm: "CIF", freight_amount: "", insurance_amount: "", insurance_rate_pct: "", insurance_cover_pct: "110", discount_pct: "", discount_amount: "" }, header: { incoterm_place: "", payment_terms: "Net 30", valid_until: "", notes: "" } };
}

describe("quotation drafting", () => {
  it("current_from_editor_state", () => {
    const s = state([row({ description: "Guar gum", quantity: "18", unit: "MT" }), row({}), row({ description: "Salt", quantity: "2", unit: "MT", unit_price: "5", price_source: "price_list", price_source_ref: "PL-1" })]);
    const c = quotationCurrent({ customer_id: "cus_1", requirement_id: "req_1" }, s, false) as { lines: Record<string, unknown>[] } & Record<string, unknown>;
    expect(c).toMatchObject({ customer_id: "cus_1", requirement_id: "req_1", currency: "EUR", incoterm: "CIF", incoterm_place: null, payment_terms: "Net 30", valid_until: null });
    expect(c.lines).toHaveLength(2);
    expect(c.lines[0]).toMatchObject({ description: "Guar gum", quantity: "18", unit: "MT", unit_price: null });
    expect(c.lines[0]).not.toHaveProperty("price_source");
    expect(c.lines[1]).toMatchObject({ unit_price: "5", price_source: "price_list", price_source_ref: "PL-1" });
  });

  it("apply_maps_lines_and_price_provenance", () => {
    const s = state([row({}), row({ description: "Guar gum", quantity: "18", unit: "MT" })]);
    const offered = [f("incoterm_place", "Hamburg"), f("lines.0.unit_price", "812.5"), f("lines.0.price_source", "price_list"), f("lines.0.price_source_ref", "PL-26-003"), f("lines.1.quantity", "4"), f("lines.1.description", "Salt"), f("currency", "USD")];
    const chosen = offered.filter((x) => !x.path.includes("price_source") && x.path !== "currency");
    const r = applyQuotationDraft(s, chosen, offered);
    // lines.0 is the first NON-BLANK row (Guar gum), not the leading blank row; lines.1 is appended.
    const nonBlank = r.state.rows.filter((x) => x.description || x.quantity || x.unit_price);
    expect(nonBlank).toHaveLength(2);
    expect(nonBlank[0]).toMatchObject({ description: "Guar gum", unit_price: "812.5", price_source: "price_list", price_source_ref: "PL-26-003" });
    expect(nonBlank[1]).toMatchObject({ description: "Salt", quantity: "4" });
    expect(r.state.header.incoterm_place).toBe("Hamburg");
    expect(r.state.terms.currency).toBe("EUR");
    expect(r.applied.map((x) => x.path)).toEqual(["incoterm_place", "lines.0.unit_price", "lines.0.price_source", "lines.0.price_source_ref", "lines.1.quantity", "lines.1.description"]);
    // The input state is not changed.
    expect(s.rows).toHaveLength(2);
  });

  it("ignores the customer and the enquiry", () => {
    const r = applyQuotationDraft(state([]), [f("customer_id", "x"), f("requirement_id", "y")]);
    expect(r.applied).toEqual([]);
  });

  it("new rows go before the grid's trailing blank row", () => {
    const s = state([row({ description: "Guar gum", quantity: "18", unit: "MT" }), row({})]);
    const r = applyQuotationDraft(s, [f("lines.1.description", "Salt")]);
    expect(r.state.rows.map((x) => x.description)).toEqual(["Guar gum", "Salt", ""]);
  });

  it("a failed save does not report", async () => {
    const q = await quotationsApi.get(salesDb().quotations.all().find((x) => x.status === "draft" && x.lines.length > 0)!.id);
    const spy = vi.spyOn(quotationsMock, "update").mockRejectedValue(new Error("boom"));
    const onSaved = vi.fn();
    function Host() {
      useShortcutListener();
      return createElement(QuoteEditor, { q, editable: true, costsVisible: true, state: editorStateFrom(q), setState: () => {}, onStatus: () => {}, autosavePaused: true, onResumeAutosave: () => {}, onSaved });
    }
    renderWithProviders(createElement(Host));
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(onSaved).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("the screen discards applied drafts when the editor starts over for another quotation", async () => {
    const [a, b] = salesDb().quotations.all().filter((x) => x.status === "draft" && x.lines.length > 0);
    function Screen({ id }: { id: string }) {
      useShortcutListener();
      return createElement(QuotationScreen, { id });
    }
    // A draft for a line the quotation doesn't have yet, so applying it changes the editor.
    defineMockOp("create_ai_draft", () => ({
      draft_id: "11111111-1111-4111-8111-111111111111",
      kind: "quotation",
      fields: [{ path: "lines.9.description", label: "Description", value: "Salt", display: null, confidence: 0.95, reasoning: null, evidence: [{ kind: "text", source_label: "Pasted text", quote: "Salt" }] }],
      missing: [],
      run: { id: "22222222-2222-4222-8222-222222222222", model: "m", prompt_version: "v" },
    }) as never);
    const posted: unknown[] = [];
    defineMockOp("record_ai_draft_outcome", ({ body }) => {
      posted.push(body);
      return undefined as never;
    });
    const view = renderWithProviders(createElement(Screen, { id: a.id }));
    // Narrow screens keep one secondary action in the header; the rest is under "More actions".
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^More( actions)?$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Draft with AI" }, { timeout: 8000 }));
    const source = (await screen.findByText(/^Choose what to draft from/)).closest("dialog") as HTMLElement;
    fireEvent.click(within(source).getByRole("radio", { name: "Pasted text" }));
    fireEvent.change(within(source).getByLabelText("Text to draft from"), { target: { value: "Quote 18 MT guar gum" } });
    fireEvent.click(within(source).getByRole("button", { name: "Draft" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    await screen.findByText(/filled by AI/);
    expect(posted).toHaveLength(0);
    view.rerender(createElement(Screen, { id: b.id }));
    await waitFor(() => expect(posted).toEqual([{ status: "discarded", kept: [], changed: [] }]));
  });

  it("editor_onSaved_reports_body", async () => {
    const q0 = salesDb().quotations.all().find((x) => x.status === "draft" && x.lines.length > 0)!;
    const q = await quotationsApi.get(q0.id);
    const onSaved = vi.fn();
    function Host() {
      useShortcutListener();
      return createElement(QuoteEditor, { q, editable: true, costsVisible: true, state: editorStateFrom(q), setState: () => {}, onStatus: () => {}, autosavePaused: true, onResumeAutosave: () => {}, onSaved });
    }
    renderWithProviders(createElement(Host));
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const body = onSaved.mock.calls[0][0];
    expect(body.currency).toBe(q.currency);
    expect(body.lines).toHaveLength(q.lines.length);
  });
});
