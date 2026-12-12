import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/sales/orders",
}));
import { Providers } from "@/components/ui/__tests__/helpers";
import { defineMockOp, setApiMode } from "@/lib/api/core";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { resetSalesMock, type SalesOrder } from "@/lib/api/sales";
import { salesOrdersApi } from "@/lib/api/sales-orders";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AttachPoDialog } from "../order-dialogs";
import { applyBuyerPoDraft, buyerPoCurrent, buyerPoSubject, onlyBuyerPo } from "../draft-adapters";

const Q = "q0000000-0000-4000-8000-0000000000aa";
let so: SalesOrder;

beforeEach(async () => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetSalesMock();
  resetDraftMock();
  // An open order without a buyer PO yet, from a quotation.
  const base = await salesOrdersApi.get("so000000-0000-4000-8000-000000000005");
  so = { ...base, quotation_id: Q, customer_po_number: null, customer_po_date: null };
});
afterEach(() => {
  resetMockGates();
  resetDraftMock();
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

type Req = { kind: string; subject?: { type: string; id: string }; current?: Record<string, unknown> };
const text = (path: string, label: string, value: string) => ({ path, label, value, display: null, confidence: 0.96, reasoning: null, evidence: [{ kind: "text", quote: value, source_label: "Pasted text", verified: true }] });

/** The mock answers with the PO number and date, and one field the dialog doesn't take. Records every request. */
const outcomes: { status: string; kept: string[]; changed: string[] }[] = [];
function recordRequests(): Req[] {
  const seen: Req[] = [];
  outcomes.length = 0;
  defineMockOp("record_ai_draft_outcome", ({ body }) => {
    outcomes.push(body as never);
    return undefined as never;
  });
  defineMockOp("create_ai_draft", ({ body }) => {
    seen.push(structuredClone(body) as Req);
    return mockResponse({
      draft_id: "33333333-3333-4333-8333-333333333333",
      kind: "sales_order",
      fields: [text("customer_po_number", "Buyer PO number", "PO-4471-26"), text("customer_po_date", "Buyer PO date", "2026-12-01"), text("latest_ship_date", "Latest ship date", "2027-01-31"), text("payment_terms", "Payment terms", "30 days"), text("lines.0.description", "Description", "Extra line")],
      missing: [{ path: "lines.0.unit_price", label: "Unit price", reason: "no_cost_price" }],
      run: { id: "44444444-4444-4444-8444-444444444444", model: "m", prompt_version: "sales_order@1" },
    } as never);
  });
  return seen;
}

async function draftFromText(user = userEvent.setup()) {
  fireEvent.click(await screen.findByRole("button", { name: "Draft with AI" }));
  const source = (await screen.findByText(/^Choose what to draft from/)).closest("dialog") as HTMLElement;
  await user.click(within(source).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(source).getByLabelText("Text to draft from"), { target: { value: "Purchase Order No. PO-4471-26 dated 1 Dec 2026" } });
  fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
  return source;
}

describe("Attach buyer PO draft", () => {
  it("ac2_attach_po_draft_number_and_date", async () => {
    const seen = recordRequests();
    const stored = (await salesOrdersApi.get(so.id)).customer_po_number;
    expect(stored).not.toBe("PO-4471-26");
    const onClose = vi.fn();
    render(<AttachPoDialog open onClose={onClose} so={so} />, { wrapper: Providers });
    await draftFromText();
    // The review lists only the PO number and date: the other fields and the missing row are cut before it opens.
    const use = await screen.findByRole("button", { name: "Use 2 fields" });
    const review = use.closest("dialog") as HTMLElement;
    expect(within(review).getByText("Buyer PO number")).toBeInTheDocument();
    expect(within(review).getByText("Buyer PO date")).toBeInTheDocument();
    for (const gone of ["Latest ship date", "Payment terms", "Description", "Unit price"]) expect(within(review).queryByText(gone)).toBeNull();
    fireEvent.click(use);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: "sales_order", subject: { type: "quotation", id: Q }, current: { customer_id: so.customer_id, currency: so.currency } });
    expect(seen[0].current?.lines).toHaveLength(so.lines.length);
    await waitFor(() => expect(screen.getByRole("textbox", { name: /Buyer PO/ })).toHaveValue("PO-4471-26"));
    expect(screen.getByTestId("po-draft-suggested")).toHaveTextContent("Suggested by AI");
    // Only the number and date were applied (the extra field was dropped) and nothing was attached yet.
    expect(await screen.findByText("2 fields filled by AI")).toBeInTheDocument();
    // Editing a drafted value removes the note once nothing drafted is left showing.
    fireEvent.change(screen.getByRole("textbox", { name: /Buyer PO/ }), { target: { value: "PO-9" } });
    expect(screen.getByTestId("po-draft-suggested")).toBeInTheDocument(); // the date is still the drafted one
    fireEvent.change(screen.getByRole("textbox", { name: /PO date/ }), { target: { value: "2 Dec 2026" } });
    fireEvent.blur(screen.getByRole("textbox", { name: /PO date/ }));
    await waitFor(() => expect(screen.queryByTestId("po-draft-suggested")).toBeNull());
    fireEvent.change(screen.getByRole("textbox", { name: /Buyer PO/ }), { target: { value: "PO-4471-26" } });
    fireEvent.change(screen.getByRole("textbox", { name: /PO date/ }), { target: { value: "1 Dec 2026" } });
    fireEvent.blur(screen.getByRole("textbox", { name: /PO date/ }));
    expect((await salesOrdersApi.get(so.id)).customer_po_number).toBe(stored);
    expect(onClose).not.toHaveBeenCalled();
    expect(outcomes).toHaveLength(0);
    // Saving attaches the two values and reports the draft as saved.
    fireEvent.click(screen.getAllByRole("button", { name: "Attach buyer PO" }).at(-1)!);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const after = await salesOrdersApi.get(so.id);
    expect([after.customer_po_number, after.customer_po_date]).toEqual(["PO-4471-26", "2026-12-01"]);
    await waitFor(() => expect(outcomes).toEqual([expect.objectContaining({ status: "saved", kept: ["customer_po_number", "customer_po_date"], changed: [] })]));
  });

  it("subject is the party when the order has no quotation", async () => {
    const seen = recordRequests();
    render(<AttachPoDialog open onClose={vi.fn()} so={{ ...so, quotation_id: null }} />, { wrapper: Providers });
    await draftFromText();
    await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    expect(seen[0].subject).toEqual({ type: "party", id: so.customer_id });
  });

  it("a 403 draft_kind_forbidden shows the sentence, hides the button and leaves the form alone (the kinds list gates it, not trade:write)", async () => {
    defineMockOp("create_ai_draft", () => {
      throw mockError(403, "Your role can't fill this form.", { code: "draft_kind_forbidden" }, "Forbidden");
    });
    render(<AttachPoDialog open onClose={vi.fn()} so={so} />, { wrapper: Providers });
    const source = await draftFromText();
    expect(await within(source).findByRole("alert")).toHaveTextContent("Your role can't fill this form.");
    expect(within(source).getByRole("button", { name: /^Draft$/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    expect(screen.getByRole("textbox", { name: /Buyer PO/ })).toHaveValue("");
  });

  it("ac4_gating_and_errors", async () => {
    setMockWorkspaceAi(false);
    const off = render(<AttachPoDialog open onClose={vi.fn()} so={so} />, { wrapper: Providers });
    await screen.findByLabelText(/PO date|Date/i, undefined, { timeout: 3000 }).catch(() => null);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    off.unmount();
    resetMockGates();

    setCurrentDemo("demo_viewer");
    const viewer = render(<AttachPoDialog open onClose={vi.fn()} so={so} />, { wrapper: Providers });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    viewer.unmount();
    setCurrentDemo("demo_owner");

    defineMockOp("list_ai_draft_kinds", () => mockResponse([{ kind: "party", label: "Party", fields: [] }]) as never);
    const unlisted = render(<AttachPoDialog open onClose={vi.fn()} so={so} />, { wrapper: Providers });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    unlisted.unmount();
    resetDraftMock();

    render(<AttachPoDialog open onClose={vi.fn()} so={so} />, { wrapper: Providers });
    const failWith = (status: number, code: string, detail: string) =>
      defineMockOp("create_ai_draft", async () => {
        throw mockError(status, detail, { code });
      });
    failWith(503, "draft_deferred", "Busy");
    const source = await draftFromText();
    expect(await within(source).findByRole("alert")).toHaveTextContent("Drafting is busy right now. Try again in a few minutes.");
    failWith(404, "not_found", "That quotation was not found.");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(within(source).getByRole("alert")).toHaveTextContent("That quotation was not found."));
    failWith(409, "ai_feature_disabled", "AI is off for drafts");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(screen.queryByText(/^Choose what to draft from/)).toBeNull());
    expect(await screen.findByText("AI is off for drafts")).toBeInTheDocument();
  });

  it("ac5_phone_and_mock", async () => {
    // The mock lists both kinds and drafts the buyer PO without inventing a price.
    const { callOp } = await import("@/lib/api/core");
    const kinds = (await callOp("list_ai_draft_kinds", {})) as { kind: string }[];
    expect(kinds.map((k) => k.kind)).toEqual(expect.arrayContaining(["sales_order", "purchase_order"]));
    const po = (await callOp("create_ai_draft", { body: { kind: "purchase_order", source: { text: "Offer: Sorbitol 18,000 KGM at INR 41.5 per kg" }, current: {} } })) as { fields: { path: string }[]; missing: { path: string; reason: string }[] };
    expect(po.fields.map((f) => f.path)).not.toContain("lines.0.unit_price");
    expect(po.missing).toContainEqual(expect.objectContaining({ path: "lines.0.unit_price", reason: "no_cost_price" }));
    const sales = (await callOp("create_ai_draft", { body: { kind: "sales_order", subject: { type: "quotation", id: Q }, source: { text: "PO-4471-26" }, current: { customer_id: so.customer_id } } })) as { fields: { path: string }[] };
    expect(sales.fields.map((f) => f.path)).toEqual(["customer_po_number", "customer_po_date"]);

    // The button sits in the dialog, full width and 44 px high on a phone.
    render(<AttachPoDialog open onClose={vi.fn()} so={so} />, { wrapper: Providers });
    const button = await screen.findByRole("button", { name: "Draft with AI" });
    expect(button.className).toMatch(/max-md:min-h-11/);
    expect(button.className).toMatch(/max-md:w-full/);
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: /Buyer PO/ })).toHaveValue("PO-4471-26"));
  });
});

describe("buyer PO adapters", () => {
  const f = (path: string, value: string) => ({ path, label: path, value, confidence: 0.99, evidence: [] });
  it("only the PO number and date are taken; subject falls back to the customer", () => {
    const set = { number: vi.fn(), date: vi.fn() };
    const chosen = [f("customer_po_number", " PO-1 "), f("latest_ship_date", "2027-01-31"), f("customer_po_date", "2026-12-01")];
    expect(onlyBuyerPo(chosen).map((x) => x.path)).toEqual(["customer_po_number", "customer_po_date"]);
    expect(applyBuyerPoDraft(set, chosen).map((x) => x.path)).toEqual(["customer_po_number", "customer_po_date"]);
    expect(set.number).toHaveBeenCalledWith("PO-1");
    expect(set.date).toHaveBeenCalledWith("2026-12-01");
    expect(buyerPoSubject({ quotation_id: null, customer_id: "c1" })).toEqual({ type: "party", id: "c1" });
  });
  it("current carries the order's filled header and the dialog's inputs", () => {
    expect(buyerPoCurrent({ customer_id: "c1", latest_ship_date: null, currency: "USD", incoterm: "CIF", incoterm_place: " ", payment_terms: null, lines: [] } as never, " PO-9 ", null)).toMatchObject({ customer_id: "c1", customer_po_number: "PO-9", customer_po_date: null, currency: "USD", incoterm: "CIF", incoterm_place: null, lines: [] });
  });
});
