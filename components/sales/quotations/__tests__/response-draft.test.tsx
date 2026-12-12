import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock } from "@/lib/api/sales";
import { quotationsApi } from "@/lib/api/quotations";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { createFormDraft, draftRequestBody } from "@/lib/api/ai-drafts/form-drafts";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { ResponseDialog } from "../quote-dialogs";
import { applyResponseDraft, responseCurrent } from "../response-draft";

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

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
  resetDraftMock();
  setCurrentDemo("demo_owner");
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
const quotation = async () => {
  const q = await quotationsApi.create({ customer_id: sid("c", 4), currency: "USD", incoterm: "FOB", incoterm_place: "Nhava Sheva", valid_until: "2099-01-01", trade_direction: "export", insurance_cover_pct: "110", lines: [line(1), line(2)] });
  return quotationsApi.get(q.id);
};

async function open(sent = false) {
  let q = await quotation();
  if (sent) {
    const r = await quotationsApi.send(q.id, q.version, null);
    q = await quotationsApi.get(r.quotation.id);
  }
  renderWithProviders(<ResponseDialog open onClose={() => {}} q={q} />);
  return q;
}

async function draftFrom(text: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Draft with AI" }));
  const dlg = (await screen.findByRole("radio", { name: "Pasted text" })).closest("dialog") as HTMLElement;
  await user.click(within(dlg).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(dlg).getByLabelText("Text to draft from"), { target: { value: text } });
  await user.click(within(dlg).getByRole("button", { name: "Draft" }));
  const review = (await screen.findByRole("checkbox", { name: "Select all" })).closest("dialog") as HTMLElement;
  await user.click(within(review).getByRole("checkbox", { name: "Select all" }));
  await user.click(within(review).getByRole("button", { name: /^Use \d+ fields?$/ }));
  return user;
}

const decision = (n: number, name: string) => within(screen.getByRole("tablist", { name: `Decision for line ${n + 1}` })).getByRole("tab", { name });

describe("QUO-08 Draft with AI on the buyer response", () => {
  it("ac4_applies_decisions_and_counter", async () => {
    await open();
    await draftFrom("Line 1 OK. Line 2: 15 MT at USD 720");
    await waitFor(() => expect(decision(1, "Counter")).toHaveAttribute("aria-selected", "true"));
    expect(decision(0, "Accept")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText(/^Counter price/)).toHaveValue("720");
    expect(screen.getByLabelText(/^Counter quantity/)).toHaveValue("15");
    expect(screen.getByText("An amount read from the source. Check it before you save.")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Note/)).toHaveValue("Accepted line 1; countered line 2");
    // A counter with neither a price nor a quantity still fails the form's own validation.
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText(/^Counter price/));
    await user.clear(screen.getByLabelText(/^Counter quantity/));
    await user.click(screen.getByRole("button", { name: "Save response" }));
    expect(await screen.findByText("A counter-offer needs a price or a quantity.")).toBeInTheDocument();
  });

  it("ac4_currency_mismatch_leaves_price_blank", async () => {
    await open();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Draft with AI" }));
    const dlg = (await screen.findByRole("radio", { name: "Pasted text" })).closest("dialog") as HTMLElement;
    await user.click(within(dlg).getByRole("radio", { name: "Pasted text" }));
    fireEvent.change(within(dlg).getByLabelText("Text to draft from"), { target: { value: "Line 1 OK. Line 2: 15 MT at EUR 720" } });
    await user.click(within(dlg).getByRole("button", { name: "Draft" }));
    const review = (await screen.findByRole("checkbox", { name: "Select all" })).closest("dialog") as HTMLElement;
    expect(within(review).getByText("Written in a different currency than this form")).toBeInTheDocument();
    await user.click(within(review).getByRole("checkbox", { name: "Select all" }));
    await user.click(within(review).getByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(decision(1, "Counter")).toHaveAttribute("aria-selected", "true"));
    expect(screen.getByLabelText(/^Counter price/)).toHaveValue("");
    expect(screen.getByLabelText(/^Counter quantity/)).toHaveValue("15");
  });

  it("never_overwrites_what_the_person_set", () => {
    const q = { lines: [{ line_id: "a", decision: "rejected" as const, counter_unit_price: "", counter_quantity: "", note: "mine" }, { line_id: "b", decision: "accepted" as const, counter_unit_price: "", counter_quantity: "", note: "" }], note: "typed" };
    const f = (path: string, value: string, from_source = false) => ({ path, label: path, value, confidence: 0.9, evidence: [], from_source });
    const fields = [f("note", "x"), f("lines.0.line_id", "a"), f("lines.0.decision", "accepted"), f("lines.0.note", "x"), f("lines.1.line_id", "b"), f("lines.1.decision", "counter"), f("lines.1.counter_unit_price", "9", true)];
    const r = applyResponseDraft(q, fields, { fields });
    expect(r.state.note).toBe("typed");
    expect(r.state.lines[0]).toMatchObject({ decision: "rejected", note: "mine" });
    expect(r.state.lines[1]).toMatchObject({ decision: "counter", counter_unit_price: "9" });
    expect(r.fromSource).toEqual(["1.counter_unit_price"]);
    expect(responseCurrent(r.state)).toEqual({ note: "typed" });
  });

  it("s1_no_counter_amounts_on_a_row_that_is_not_a_counter", () => {
    const q = { lines: [{ line_id: "a", decision: "rejected" as const, counter_unit_price: "", counter_quantity: "", note: "" }], note: "" };
    const f = (path: string, value: string, from_source = false) => ({ path, label: path, value, confidence: 0.9, evidence: [], from_source });
    const fields = [f("lines.0.line_id", "a"), f("lines.0.counter_unit_price", "9", true), f("lines.0.counter_quantity", "3")];
    const r = applyResponseDraft(q, fields, { fields });
    expect(r.state.lines[0]).toMatchObject({ decision: "rejected", counter_unit_price: "", counter_quantity: "" });
    expect(r.fromSource).toEqual([]);
  });

  it("b1_out_of_order_lands_on_the_named_row", () => {
    // The email answers only the quotation's second line (the draft's line 0); row "a" was set to rejected.
    const q = { lines: [{ line_id: "a", decision: "rejected" as const, counter_unit_price: "", counter_quantity: "", note: "" }, { line_id: "b", decision: "accepted" as const, counter_unit_price: "", counter_quantity: "", note: "" }], note: "" };
    const f = (path: string, value: string, from_source = false) => ({ path, label: path, value, confidence: 0.9, evidence: [], from_source });
    const fields = [f("lines.0.line_id", "b"), f("lines.0.decision", "counter"), f("lines.0.counter_unit_price", "720", true), f("lines.0.counter_quantity", "15")];
    const r = applyResponseDraft(q, fields, { fields });
    expect(r.state.lines.map((l) => [l.decision, l.counter_unit_price, l.counter_quantity])).toEqual([["rejected", "", ""], ["counter", "720", "15"]]);
    expect(r.applied.map((x) => x.path)).toContain("lines.1.counter_unit_price");
    expect(r.pick).toEqual([]);
  });

  it("s2_a_line_without_an_id_goes_to_the_first_untouched_row_and_is_marked", () => {
    const row = (id: string, decision: "accepted" | "rejected") => ({ line_id: id, decision, counter_unit_price: "", counter_quantity: "", note: "" });
    const f = (path: string, value: string) => ({ path, label: path, value, confidence: 0.9, evidence: [] });
    const fields = [f("lines.0.decision", "counter"), f("lines.0.counter_quantity", "4")];
    const r = applyResponseDraft({ lines: [row("a", "rejected"), row("b", "accepted")], note: "" }, fields, { fields });
    expect(r.state.lines.map((l) => [l.decision, l.counter_quantity])).toEqual([["rejected", ""], ["counter", "4"]]);
    expect(r.pick).toEqual([1]);
  });

  it("b1_screen_email_naming_only_line_2", async () => {
    await open();
    const user = userEvent.setup();
    await user.click(decision(0, "Reject"));
    await draftFrom("Hello, line 2 only: 15 MT at USD 720");
    await waitFor(() => expect(decision(1, "Counter")).toHaveAttribute("aria-selected", "true"));
    expect(decision(0, "Reject")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText(/^Counter price/)).toHaveValue("720");
    expect(screen.queryByText("Pick the quotation line")).toBeNull();
  });

  it("ac8_request_shape_matches", async () => {
    const q = await open();
    await draftFrom("Line 1 OK. Line 2: 15 MT at USD 720");
    const [kind, source, current, subject] = vi.mocked(createFormDraft).mock.calls[0]!;
    expect(current).toEqual({});
    expect(draftRequestBody(kind, source, current, subject)).toMatchObject({ kind: "counter_offer", subject: { type: "quotation", id: q.id }, source: { text: "Line 1 OK. Line 2: 15 MT at USD 720" } });
  });

  it("hidden_when_ai_is_off", async () => {
    // Positive control: AI on shows the button on the same dialog.
    await open();
    expect(await screen.findByRole("button", { name: "Draft with AI" })).toBeInTheDocument();
    document.body.innerHTML = "";
    setMockWorkspaceAi(false);
    const q = await quotation();
    const off = renderWithProviders(<ResponseDialog open onClose={() => {}} q={q} />);
    await screen.findByRole("button", { name: "Save response" });
    await waitFor(() => expect(off.client.isFetching()).toBe(0));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
  });

  it("ac7_reports_outcome", async () => {
    await open(true);
    await draftFrom("Line 1 OK. Line 2: 15 MT at USD 720");
    await waitFor(() => expect(decision(1, "Counter")).toHaveAttribute("aria-selected", "true"));
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText(/^Counter price/));
    await user.type(screen.getByLabelText(/^Counter price/), "700");
    await user.click(screen.getByRole("button", { name: "Save response" }));
    await waitFor(() => expect(mockDraftOutcomes()).toHaveLength(1));
    const o = mockDraftOutcomes()[0]!;
    expect(o.status).toBe("saved");
    expect(o.changed).toEqual(["lines.1.counter_unit_price"]);
    expect(o.kept).toEqual(expect.arrayContaining(["lines.1.decision", "lines.1.counter_quantity", "lines.0.decision"]));
  });
});
