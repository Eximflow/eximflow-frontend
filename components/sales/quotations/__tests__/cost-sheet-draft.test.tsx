import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core";
import { mockError } from "@/lib/api/core/mock";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock } from "@/lib/api/sales";
import { quotationsApi } from "@/lib/api/quotations";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { draftRequestBody } from "@/lib/api/ai-drafts/form-drafts";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { CostSheetTab } from "../cost-sheet";
import { applyCostSheetDraft, costSheetCurrent, type CostLine } from "../cost-sheet-draft";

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
    expect(screen.getAllByText("An amount read from the source. Check it before you save.").length).toBeGreaterThanOrEqual(2);
    const q = await quotation();
    expect((await quotationsApi.costSheet(q.id)).exists).toBe(false);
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
    const lines: CostLine[] = [
      { quotation_line_id: "a", unit_cost: "", cost_currency: "", packing_cost: "" },
      { quotation_line_id: "b", unit_cost: "", cost_currency: "", packing_cost: "" },
    ];
    const f = (path: string, value: string, from_source = false) => ({ path, label: path, value, confidence: 0.8, evidence: [], from_source });
    const fields = [f("lines.0.quotation_line_id", "b"), f("lines.0.unit_cost", "9", true), f("lines.1.unit_cost", "5", true), f("lines.1.packing_cost", "1")];
    const draft = { fields, missing: [{ path: "lines.1.quotation_line_id", label: "Quotation line", reason: "no_quotation_line" }] };
    const r = applyCostSheetDraft({ lines }, fields, draft);
    // Line 0 names row "b"; the line without an id takes the first untouched row ("a") and is marked, nothing is guessed.
    expect(r.state.lines.map((l) => [l.unit_cost, l.packing_cost])).toEqual([["5", "1"], ["9", ""]]);
    expect(r.marks.pick).toEqual([0]);
    expect(r.marks.fromSource.sort()).toEqual(["0.unit_cost", "1.unit_cost"]);
    expect(costSheetCurrent(r.state)).toEqual({ lines: [{ unit_cost: "5", packing_cost: "1" }, { unit_cost: "9" }] });

    // In the screen: the second drafted item is not on the quotation, so its costs go to the first untouched row, marked.
    await open();
    await draftFrom("unit cost 412.50 packing 4.50, other item unit cost 96.00 packing 1.20");
    await waitFor(() => expect(unit(0).value).toBe("412.5"));
    expect(unit(1).value).toBe("96");
    expect(screen.getAllByText("Pick the quotation line")).toHaveLength(1);
  });

  it("ac3_hidden_for_roles_and_ai_off", async () => {
    // A role without trade:write: the kind is not listed.
    as("demo_viewer");
    await open();
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    document.body.innerHTML = "";
    // AI off.
    as("demo_owner");
    setMockWorkspaceAi(false);
    renderWithProviders(<CostSheetTab q={await quotation()} canEdit />);
    await screen.findByTestId("cost-sheet");
    await new Promise((r) => setTimeout(r, 300));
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

  it("ac8_request_shape_matches", () => {
    const body = draftRequestBody("cost_sheet", { kind: "text", text: "unit cost 5" }, { lines: [{ unit_cost: "7" }] }, { type: "quotation", id: sid("q", 1) });
    expect(body).toMatchObject({ kind: "cost_sheet", subject: { type: "quotation", id: sid("q", 1) }, source: { text: "unit cost 5" }, current: { lines: [{ unit_cost: "7" }] } });
  });
});
