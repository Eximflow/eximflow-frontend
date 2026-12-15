import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core";
import { mockError } from "@/lib/api/core/mock";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock } from "@/lib/api/sales";
import { quotationsApi, quotationKeys } from "@/lib/api/quotations";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { createFormDraft, draftRequestBody } from "@/lib/api/ai-drafts/form-drafts";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { CostSheetTab } from "../cost-sheet";
import { applyCostSheetDraft, costSheetCurrent, type CostLine } from "../cost-sheet-draft";

const f = (path: string, value: string, from_source = false) => ({ path, label: path, value, confidence: 0.8, evidence: [], from_source });
const row = (id: string, over: Partial<CostLine> = {}): CostLine => ({ quotation_line_id: id, unit_cost: "", cost_currency: "", packing_cost: "", ...over });

// The real request the screen sends is read from the calls to `createFormDraft` (the mock still answers).
vi.mock("@/lib/api/ai-drafts/form-drafts", async (orig) => {
  const m = await orig<typeof import("@/lib/api/ai-drafts/form-drafts")>();
  return { ...m, createFormDraft: vi.fn(m.createFormDraft) };
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/sales/quotations/x",
}));

const as = (who: DemoSubject) => setCurrentDemo(who);
beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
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

const line = (n: number) => ({ product_id: sid("p", 4), description: `Item ${n}`, quantity: "100", unit: "kg", unit_price: "10.00", discount_pct: "0" });
const quotation = () => quotationsApi.create({ customer_id: sid("c", 4), currency: "USD", incoterm: "FOB", incoterm_place: "Nhava Sheva", trade_direction: "export", insurance_cover_pct: "110", lines: [line(1), line(2)] });

async function open() {
  const q = await quotation();
  renderWithProviders(<CostSheetTab q={q} canEdit />);
  await screen.findByTestId("cost-sheet");
  return q;
}

/** Click Draft with AI, paste the text, draft, tick everything and apply. */
async function draftFrom(text: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Draft with AI" }));
  const dlg = (await screen.findByRole("radio", { name: "Pasted text" })).closest("dialog") as HTMLElement;
  await user.click(within(dlg).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(dlg).getByLabelText("Text to draft from"), { target: { value: text } });
  await user.click(within(dlg).getByRole("button", { name: "Draft" }));
  const review = (await screen.findByRole("button", { name: /^Use \d+ fields?$|Choose fields to use/ })).closest("dialog") as HTMLElement;
  await user.click(within(review).getByRole("checkbox", { name: "Select all" }));
  await user.click(within(review).getByRole("button", { name: /^Use \d+ fields?$/ }));
  return user;
}

const unit = (n: number) => screen.getAllByLabelText(/^Unit cost/)[n] as HTMLInputElement;
const pack = (n: number) => screen.getAllByLabelText(/^Packing cost|^Packing/)[n] as HTMLInputElement;

describe("QUO-03 Draft with AI on the cost sheet", () => {
  it("ac1_applies_costs_to_the_matching_lines", async () => {
    await open();
    await draftFrom("Supplier quote: unit cost 412.50 packing 4.50 for item 1; unit cost 96.00 packing 1.20 for item 2, prices in USD");
    await waitFor(() => expect(unit(0).value).toBe("412.5"));
    expect(pack(0).value).toBe("4.5");
    expect(unit(1).value).toBe("96");
    expect(pack(1).value).toBe("1.2");
    expect(screen.getAllByLabelText("Cost currency").map((i) => (i as HTMLInputElement).value)).toEqual(["USD", "USD"]);
    // The amounts read from the source are marked; nothing was saved.
    expect(screen.getAllByText("An amount read from the source. Check it before you save.")).toHaveLength(4);
    const q = await quotation();
    expect((await quotationsApi.costSheet(q.id)).exists).toBe(false);
  });

  it("ac8_request_shape_matches", async () => {
    const q = await open();
    await draftFrom("unit cost 5");
    const [kind, source, current, subject] = vi.mocked(createFormDraft).mock.calls[0]!;
    // Per-row values never go out: the backend reads lines.N as the draft's own line N.
    expect(current).toEqual({});
    expect(draftRequestBody(kind, source, current, subject)).toMatchObject({ kind: "cost_sheet", subject: { type: "quotation", id: q.id }, source: { text: "unit cost 5" } });
  });

  it("ac1_never_overwrites_filled_values", async () => {
    await open();
    const user = userEvent.setup();
    await user.type(unit(0), "55");
    await draftFrom("unit cost 412.50 packing 4.50, unit cost 96.00 packing 1.20");
    await waitFor(() => expect(unit(1).value).toBe("96"));
    expect(unit(0).value).toBe("55");
    expect(pack(0).value).toBe("4.5");
  });

  it("ac2_no_quotation_line", async () => {
    const lines: CostLine[] = [row("a"), row("b")];
    const fields = [f("lines.0.quotation_line_id", "b"), f("lines.0.unit_cost", "9", true), f("lines.1.unit_cost", "5", true), f("lines.1.packing_cost", "1")];
    const draft = { fields, missing: [{ path: "lines.1.quotation_line_id", label: "Quotation line", reason: "no_quotation_line" }] };
    const r = applyCostSheetDraft({ lines }, fields, draft);
    // Line 0 names row "b"; the line without an id takes the first untouched row ("a") and is marked, nothing is guessed.
    expect(r.state.lines.map((l) => [l.unit_cost, l.packing_cost])).toEqual([["5", "1"], ["9", ""]]);
    expect(r.marks.pick).toEqual([0]);
    expect(r.marks.fromSource.sort()).toEqual(["0.unit_cost", "1.unit_cost"]);
    expect(costSheetCurrent()).toEqual({});
    // Only description ticked: nothing landed, so nothing is marked.
    expect(applyCostSheetDraft({ lines }, [f("lines.0.description", "x")], { fields: [f("lines.0.description", "x")], missing: [] }).marks.pick).toEqual([]);

    // In the screen: the second drafted item is not on the quotation, so its costs go to the first untouched row, marked.
    await open();
    await draftFrom("unit cost 412.50 packing 4.50, other item unit cost 96.00 packing 1.20");
    await waitFor(() => expect(unit(0).value).toBe("412.5"));
    expect(unit(1).value).toBe("96");
    expect(screen.getAllByText("Pick the quotation line")).toHaveLength(1);
  });

  it("b1_out_of_order_lands_on_the_named_row", () => {
    // The source covers only the quotation's second line, so the draft numbers it 0; row "a" is already costed.
    const lines = [row("a", { unit_cost: "7" }), row("b")];
    const fields = [f("lines.0.quotation_line_id", "b"), f("lines.0.unit_cost", "96", true), f("lines.0.packing_cost", "1.2"), f("lines.0.cost_currency", "USD")];
    const r = applyCostSheetDraft({ lines }, fields, { fields, missing: [] });
    expect(r.state.lines.map((l) => [l.unit_cost, l.packing_cost, l.cost_currency])).toEqual([["7", "", ""], ["96", "1.2", "USD"]]);
    expect(r.applied.map((x) => x.path)).toEqual(["lines.1.quotation_line_id", "lines.1.unit_cost", "lines.1.packing_cost", "lines.1.cost_currency"]);
    expect(r.marks.pick).toEqual([]);
  });

  it("b1_screen_source_naming_only_line_2", async () => {
    await open();
    const user = userEvent.setup();
    await user.type(unit(0), "55");
    await draftFrom("Supplier B quote, item 2 only: unit cost 96.00 packing 1.20");
    await waitFor(() => expect(unit(1).value).toBe("96"));
    expect(unit(0).value).toBe("55");
    expect(pack(1).value).toBe("1.2");
    expect(pack(0).value).toBe("");
    expect(screen.queryByText("Pick the quotation line")).toBeNull();
  });

  it("s1_currency_never_changes_what_a_typed_amount_means", () => {
    const fields = [f("lines.0.quotation_line_id", "a"), f("lines.0.unit_cost", "9"), f("lines.0.cost_currency", "EUR")];
    const typedAmount = applyCostSheetDraft({ lines: [row("a", { unit_cost: "55" })] }, fields, { fields, missing: [] });
    expect(typedAmount.state.lines[0]).toMatchObject({ unit_cost: "55", cost_currency: "" });
    // A row the person costed in another currency takes none of this line's amounts.
    const typedCurrency = applyCostSheetDraft({ lines: [row("a", { cost_currency: "GBP" })] }, fields, { fields, missing: [] });
    expect(typedCurrency.state.lines[0]).toMatchObject({ unit_cost: "", cost_currency: "GBP" });
    expect(typedCurrency.applied).toEqual([]);
  });

  it("ac3_hidden_for_roles_and_ai_off", async () => {
    // Positive control: the same screen shows the button for the owner.
    const owner = await open();
    expect(await screen.findByRole("button", { name: "Draft with AI" })).toBeInTheDocument();
    document.body.innerHTML = "";
    // A role without trade:write: the kind is not listed.
    as("demo_viewer");
    const viewer = renderWithProviders(<CostSheetTab q={owner} canEdit />);
    await screen.findByTestId("cost-sheet");
    await waitFor(() => expect(viewer.client.isFetching()).toBe(0));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    document.body.innerHTML = "";
    // AI off.
    as("demo_owner");
    setMockWorkspaceAi(false);
    const off = renderWithProviders(<CostSheetTab q={owner} canEdit />);
    await screen.findByTestId("cost-sheet");
    await waitFor(() => expect(off.client.isFetching()).toBe(0));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
  });

  it("ac3_costs_hidden_sentence", async () => {
    await open();
    defineMockOp("create_ai_draft", () => {
      throw mockError(403, "Your role can't see supplier costs.", { code: "costs_hidden" }, "Costs hidden");
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Draft with AI" }));
    const dlg = (await screen.findByRole("radio", { name: "Pasted text" })).closest("dialog") as HTMLElement;
    await user.click(within(dlg).getByRole("radio", { name: "Pasted text" }));
    fireEvent.change(within(dlg).getByLabelText("Text to draft from"), { target: { value: "unit cost 5" } });
    await user.click(within(dlg).getByRole("button", { name: "Draft" }));
    expect(await screen.findByText("Your role can't see supplier costs.")).toBeInTheDocument();
  });

  it("ac7_reports_outcome", async () => {
    await open();
    await draftFrom("unit cost 412.50 packing 4.50, unit cost 96.00 packing 1.20");
    await waitFor(() => expect(unit(0).value).toBe("412.5"));
    const user = userEvent.setup();
    await user.clear(pack(1));
    await user.type(pack(1), "2");
    await user.type(screen.getByLabelText(/^Target margin/), "20");
    await user.click(screen.getByRole("button", { name: "Save cost sheet" }));
    await screen.findByText("Cost sheet saved");
    await waitFor(() => expect(mockDraftOutcomes()).toHaveLength(1));
    const o = mockDraftOutcomes()[0]!;
    expect(o.status).toBe("saved");
    expect(o.kept).toContain("lines.0.unit_cost");
    expect(o.changed).toEqual(["lines.1.packing_cost"]);
  });
});

it("does not show stale INR totals after the quotation was saved in USD", async () => {
  const q = await quotation();
  const sheet = await quotationsApi.costSheet(q.id);
  const { client, rerender } = renderWithProviders(<div />);
  client.setDefaultOptions({ queries: { staleTime: 60000, retry: false } });
  client.setQueryData(quotationKeys.costSheet(q.id), { ...sheet, currency: "INR" });
  rerender(<CostSheetTab q={q} canEdit />);
  expect(screen.queryByText("Totals in INR")).toBeNull();
  await screen.findByText("Totals in USD");
});
