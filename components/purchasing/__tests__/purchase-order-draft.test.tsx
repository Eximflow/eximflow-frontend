import { renderHook, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const search = vi.hoisted(() => ({ value: "sales_order=", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.value),
  useRouter: () => ({ replace: search.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/purchasing/orders/new",
}));
import { Providers } from "@/components/ui/__tests__/helpers";
import { defineMockOp, setApiMode } from "@/lib/api/core";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { salesOrdersMock } from "@/lib/api/sales-orders/mock";
import { SALES_ORDERS } from "@/lib/api/purchasing";
import { productsApi } from "@/lib/api/products";
import { setCurrentDemo } from "@/lib/auth/demo";
import { NewPurchaseOrderScreen } from "../new-order";
import { applyPurchaseOrderDraft, purchaseOrderCurrent, purchaseOrderSubject, stillSuggested, type PoDraftHeader } from "../draft-adapters";
import { useIssueText } from "@/components/products/shared";
import { blankPoRow } from "../po-lines";

it("localizes missing product and unit on incomplete purchase lines", () => {
  const { result } = renderHook(() => useIssueText("purchasing"), { wrapper: Providers });
  expect(result.current({ code: "product_required" })).toBe("Choose the product.");
  expect(result.current({ code: "unit_required" })).toBe("Choose the unit.");
});

const CARGO_READY = "10 Jan 2027";
const SO = SALES_ORDERS[0].id;
type Req = { kind: string; subject?: { type: string; id: string }; source?: { text?: string }; current?: Record<string, unknown> };

beforeEach(() => {
  window.localStorage.clear();
  search.value = `sales_order=${SO}`;
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetDraftMock();
});
afterEach(() => {
  window.localStorage.clear();
  resetMockGates();
  resetDraftMock();
  setCurrentDemo(null);
  setApiMode(null);
});

/** Spy on what the screen sends to create_ai_draft while the mock still answers. */
function spyRequests(): Req[] {
  const seen: Req[] = [];
  defineMockOp("create_ai_draft", async ({ body }) => {
    seen.push(structuredClone(body) as Req);
    return mockResponse(fakeDraft(body as Req) as never);
  });
  return seen;
}
function fakeDraft(b: Req) {
  return {
    draft_id: "11111111-1111-4111-8111-111111111111",
    kind: b.kind,
    fields: [
      { path: "cargo_ready_date", label: "Cargo ready", value: "2027-01-10", display: null, confidence: 0.95, reasoning: null, evidence: [{ kind: "text", quote: "ready 10 Jan 2027", source_label: "Pasted text", verified: true }] },
      { path: "incoterm", label: "Incoterm", value: "FOB", display: null, confidence: 0.95, reasoning: null, evidence: [{ kind: "text", quote: "FOB Kandla", source_label: "Pasted text", verified: true }] },
      { path: "lines.0.description", label: "Description", value: "Sorbitol 70%", display: null, confidence: 0.95, reasoning: null, evidence: [{ kind: "text", quote: "Sorbitol 70%", source_label: "Pasted text", verified: true }] },
      { path: "lines.0.quantity", label: "Quantity", value: "18000", display: null, confidence: 0.95, reasoning: null, evidence: [{ kind: "text", quote: "18,000 KGM", source_label: "Pasted text", verified: true }] },
      { path: "lines.0.unit", label: "Unit", value: "KGM", display: null, confidence: 0.95, reasoning: null, evidence: [{ kind: "text", quote: "KGM", source_label: "Pasted text", verified: true }] },
      { path: "lines.0.unit_price", label: "Unit price", value: "41.5000", display: null, confidence: 0.95, reasoning: null, evidence: [{ kind: "record", record_type: "sales_order", record_id: SO, quote: null, source_label: "Sales order", verified: true }] },
    ],
    missing: [
      { path: "supplier_id", label: "Supplier", reason: "supplier_required" },
      { path: "lines.0.packing", label: "Packing", reason: "no_cost_price" as const },
    ],
    run: { id: "22222222-2222-4222-8222-222222222222", model: "m", prompt_version: "purchase_order@1" },
  };
}

async function openSource(user = userEvent.setup()) {
  fireEvent.click(await screen.findByRole("button", { name: "Draft with AI" }));
  const source = (await screen.findByText(/^Choose what to draft from/)).closest("dialog") as HTMLElement;
  await user.click(within(source).getByRole("radio", { name: "Pasted text" }));
  return { user, source };
}
async function draft(text = "Offer 11/26: Sorbitol 70% 18,000 KGM, ready 10 Jan 2027, FOB Kandla") {
  const { user, source } = await openSource();
  fireEvent.change(within(source).getByLabelText("Text to draft from"), { target: { value: text } });
  fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
  return { user, source };
}

describe("purchase order draft", () => {
  it("keeps supplier shortcuts separate and resumes only the requested vendor's edits", async () => {
    const supplier = () => screen.getByRole("combobox", { name: /^Supplier/ });
    const terms = () => screen.getByLabelText(/Payment terms/);
    search.value = "supplier_id=pty_mekong";
    const first = render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await waitFor(() => expect(supplier()).toHaveValue("Mekong Textile"));
    fireEvent.change(terms(), { target: { value: "Mekong terms" } });
    first.unmount();

    search.value = "supplier_id=pty_andes";
    const second = render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await waitFor(() => expect(supplier()).toHaveValue("Andes Minerales"));
    expect(terms()).toHaveValue("");
    expect(screen.queryByText(/Restored the draft/)).toBeNull();
    second.unmount();

    search.value = "supplier_id=pty_mekong";
    render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await waitFor(() => expect(supplier()).toHaveValue("Mekong Textile"));
    expect(terms()).toHaveValue("Mekong terms");
    await userEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(terms()).toHaveValue("");
    expect(supplier()).toHaveValue("Mekong Textile");
  });

  it("retains the original edits when switching suppliers from a shortcut", async () => {
    search.value = "supplier_id=pty_mekong";
    const first = render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    const field = () => screen.getByRole("combobox", { name: /^Supplier/ });
    await waitFor(() => expect(field()).toHaveValue("Mekong Textile"));
    fireEvent.change(screen.getByLabelText(/Payment terms/), { target: { value: "Mekong terms" } });
    await userEvent.click(field());
    await userEvent.click(await screen.findByRole("option", { name: /Andes Minerales/ }));
    expect(search.replace).toHaveBeenCalledWith("/purchasing/orders/new?supplier_id=pty_andes");
    first.unmount();
    render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await waitFor(() => expect(field()).toHaveValue("Mekong Textile"));
    expect(screen.getByLabelText(/Payment terms/)).toHaveValue("Mekong terms");
  });

  it("resolves a deep link to a directory supplier on a cold page", async () => {
    search.value = "supplier_id=18a47412-0212-4cf1-90e7-8ad4182cba1b";
    render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await waitFor(() => expect(screen.getByRole("combobox", { name: /^Supplier/ })).toHaveValue("Gujarat Dyestuff"));
  });

  it("does not preselect a customer-only party as a supplier", async () => {
    search.value = "supplier_id=pty_rheinfeld";
    render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    expect(await screen.findByRole("combobox", { name: /^Supplier/ })).toHaveValue("");
  });
  it("resolves an eligible linked order outside the first page and rejects closed orders", async () => {
    const page = await salesOrdersMock.list({ status: ["confirmed"] });
    const order = await salesOrdersMock.get(page.items[0].id);
    search.value = `sales_order=${order.id}`;
    const list = vi.spyOn(salesOrdersMock, "list").mockResolvedValue({ ...page, items: [] });
    const get = vi.spyOn(salesOrdersMock, "get").mockResolvedValueOnce(order).mockResolvedValue({ ...order, status: "closed" });
    try {
      const first = render(<NewPurchaseOrderScreen />, { wrapper: Providers });
      await waitFor(() => expect(screen.getByRole("combobox", { name: /For sales order/ })).toHaveValue([order.ref, order.customer_name].filter(Boolean).join(" · ")));
      first.unmount();
      render(<NewPurchaseOrderScreen />, { wrapper: Providers });
      await waitFor(() => expect(screen.getByRole("combobox", { name: /For sales order/ })).toHaveAttribute("aria-invalid", "true"));
    } finally {
      list.mockRestore();
      get.mockRestore();
    }
  });

  it("offers only Not linked in a workspace without open orders", async () => {
    search.value = "";
    const page = await salesOrdersMock.list({});
    const list = vi.spyOn(salesOrdersMock, "list").mockResolvedValue({ ...page, items: [] });
    try {
      render(<NewPurchaseOrderScreen />, { wrapper: Providers });
      await waitFor(() => expect(list).toHaveBeenCalled());
      await userEvent.click(await screen.findByRole("combobox", { name: /For sales order/ }));
      expect(screen.getByPlaceholderText("Not linked")).toBeTruthy();
      expect(screen.queryAllByRole("option")).toHaveLength(0);
      await userEvent.type(screen.getByRole("combobox", { name: /For sales order/ }), "SO-99");
      await waitFor(() => expect(list).toHaveBeenCalledWith(expect.objectContaining({ q: "SO-99" })));
    } finally {
      list.mockRestore();
    }
  });
  it("ac1_draft_fills_po_form", async () => {
    const seen = spyRequests();
    render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await screen.findByLabelText(/Cargo ready/);
    fireEvent.change(screen.getByLabelText(/Payment terms/), { target: { value: "30 days" } });
    await draft();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: "purchase_order", subject: { type: "sales_order", id: SO }, source: { text: expect.stringContaining("Sorbitol") }, current: { sales_order_id: SO, currency: "INR", payment_terms: "30 days", lines: [] } });
    await waitFor(() => expect(screen.getByLabelText(/Cargo ready/)).toHaveValue(CARGO_READY));
    expect(screen.getByTestId("po-draft-suggested")).toHaveTextContent(/^Suggested by AI: .*Cargo ready/);
    // The line landed in the grid with its price from the sales order; nothing was saved.
    const grid = await screen.findByRole("grid");
    await waitFor(() => expect(grid).toHaveTextContent("Sorbitol 70%"));
    expect(grid).toHaveTextContent("18,000");
    expect(grid).toHaveTextContent("41.5");
    expect(mockDraftOutcomes()).toHaveLength(0);
  });

  it("ac3_filled_fields_kept_and_missing_labels", async () => {
    spyRequests();
    render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await screen.findByLabelText(/Cargo ready/);
    fireEvent.change(screen.getByLabelText(/Payment terms/), { target: { value: "50% advance" } });
    await draft();
    const review = (await screen.findByRole("button", { name: /^Use \d+ fields?$/ })).closest("dialog") as HTMLElement;
    expect(within(review).getByText("No supplier chosen yet")).toBeInTheDocument();
    expect(within(review).getByText("No cost price on the sales order")).toBeInTheDocument();
    fireEvent.click(within(review).getByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(screen.getByLabelText(/Cargo ready/)).toHaveValue(CARGO_READY));
    // What the person typed is never overwritten.
    expect(screen.getByLabelText(/Payment terms/)).toHaveValue("50% advance");
  });

  it("ac4_gating_and_errors", async () => {
    // AI off for drafts: no button.
    setMockWorkspaceAi(false);
    const first = render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await screen.findByLabelText(/Cargo ready/);
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    first.unmount();
    resetMockGates();
    // The kind isn't listed yet: no button.
    defineMockOp("list_ai_draft_kinds", () => mockResponse([{ kind: "party", label: "Party", fields: [] }]) as never);
    const second = render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await screen.findByLabelText(/Cargo ready/);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    second.unmount();
    resetDraftMock();
    // A viewer cannot write: no button.
    setCurrentDemo("demo_viewer");
    const third = render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    third.unmount();
    setCurrentDemo("demo_owner");

    // Errors by code.
    render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await screen.findByLabelText(/Cargo ready/);
    const failWith = (status: number, code: string, detail: string) =>
      defineMockOp("create_ai_draft", async () => {
        throw mockError(status, detail, { code });
      });
    failWith(503, "draft_deferred", "Busy");
    const { source } = await draft();
    expect(await within(source).findByRole("alert")).toHaveTextContent("Drafting is busy right now. Try again in a few minutes.");
    failWith(404, "not_found", "That sales order was not found.");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(within(source).getByRole("alert")).toHaveTextContent("That sales order was not found."));
    failWith(409, "ai_feature_disabled", "AI is off for drafts");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(screen.queryByText(/^Choose what to draft from/)).toBeNull());
    expect(await screen.findByText("AI is off for drafts")).toBeInTheDocument();
  });
});

describe("purchase order draft: products and edits", () => {
  it("looks a drafted product's code up on demand and drops the note for a field the person edits", async () => {
    const calls: string[] = [];
    const real = productsApi().get.bind(productsApi());
    const product = (await productsApi().list({ limit: 30 })).items[0];
    vi.spyOn(productsApi(), "get").mockImplementation((id, signal) => {
      calls.push(id);
      return real(id, signal);
    });
    defineMockOp("create_ai_draft", () =>
      mockResponse({
        draft_id: "55555555-5555-4555-8555-555555555555",
        kind: "purchase_order",
        fields: [
          { path: "lines.0.product_id", label: "Product", value: product.id, display: null, confidence: 0.95, reasoning: null, evidence: [{ kind: "text", quote: "x", source_label: "Pasted text", verified: true }] },
          { path: "incoterm_place", label: "Named place", value: "Kandla", display: null, confidence: 0.95, reasoning: null, evidence: [{ kind: "text", quote: "Kandla", source_label: "Pasted text", verified: true }] },
        ],
        missing: [],
        run: { id: "22222222-2222-4222-8222-222222222222", model: "m", prompt_version: "purchase_order@1" },
      } as never),
    );
    render(<NewPurchaseOrderScreen />, { wrapper: Providers });
    await screen.findByLabelText(/Cargo ready/);
    await draft();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    const grid = await screen.findByRole("grid");
    await waitFor(() => expect(grid).toHaveTextContent(product.sku));
    expect(calls).toEqual([product.id]);
    expect(screen.getByTestId("po-draft-suggested")).toHaveTextContent("Named place");
    fireEvent.change(screen.getByLabelText(/^Named place|Place/i), { target: { value: "Mundra" } });
    await waitFor(() => expect(screen.getByTestId("po-draft-suggested")).not.toHaveTextContent("Named place"));
    expect(screen.getByTestId("po-draft-suggested")).toHaveTextContent("Product");
  });

  it("stillSuggested keeps only values that are still showing", () => {
    const h = { supplier_id: "", currency: "USD", incoterm: "FOB", incoterm_place: "", payment_terms: "", order_date: "2026-12-11", cargo_ready_date: "", sales_order_id: "" } as PoDraftHeader;
    const rows = [{ ...blankPoRow(), quantity: "10" }];
    const applied = [{ path: "incoterm", label: "Incoterm", value: "FOB" }, { path: "currency", label: "Currency", value: "usd" }, { path: "lines.0.quantity", label: "Quantity", value: "12" }, { path: "payment_terms", label: "Payment terms", value: "30 days" }];
    expect(stillSuggested(applied, h, rows)).toEqual(["Incoterm", "Currency"]);
  });
});

describe("purchase order draft adapters", () => {
  const h: PoDraftHeader = { supplier_id: "", currency: "INR", incoterm: "", incoterm_place: "", payment_terms: "", order_date: "2026-12-11", cargo_ready_date: "", sales_order_id: "" };
  const f = (path: string, value: string) => ({ path, label: path, value, confidence: 0.99, evidence: [] });

  it("current is the filled values; subject follows the sales order, then the supplier", () => {
    const rows = [{ ...blankPoRow(), description: "Sorbitol", quantity: "5" }, blankPoRow()];
    expect(purchaseOrderCurrent({ ...h, supplier_id: "s1" }, rows)).toMatchObject({ supplier_id: "s1", sales_order_id: null, incoterm: null, lines: [{ description: "Sorbitol", quantity: "5", unit_price: null }] });
    expect(purchaseOrderSubject({ sales_order_id: "so1", supplier_id: "s1" })).toEqual({ type: "sales_order", id: "so1" });
    expect(purchaseOrderSubject({ sales_order_id: "", supplier_id: "s1" })).toEqual({ type: "party", id: "s1" });
    expect(purchaseOrderSubject({ sales_order_id: "", supplier_id: "" })).toBeUndefined();
  });

  it("applies header fields and lines (rows are added); a price only when offered", () => {
    const rows = [{ ...blankPoRow(), description: "Kept" }, blankPoRow(), blankPoRow()];
    const r = applyPurchaseOrderDraft({ h, rows }, [f("incoterm", "FOB"), f("currency", "usd"), f("lines.0.quantity", "10"), f("lines.1.description", "New"), f("lines.1.unit_price", "4.5"), f("lines.2.product_id", "p1"), f("bogus", "x")], (id) => `SKU-${id}`);
    expect(r.h).toMatchObject({ incoterm: "FOB", currency: "USD" });
    expect(r.rows.filter((x) => x.description || x.quantity || x.product_id).map((x) => [x.description, x.quantity, x.unit_price, x.sku])).toEqual([["Kept", "10", "", ""], ["New", "", "4.5", ""], ["", "", "", "SKU-p1"]]);
    expect(r.applied.map((x) => x.path)).not.toContain("bogus");
    const none = applyPurchaseOrderDraft({ h, rows }, [f("incoterm", "FOB")]);
    expect(none.rows.every((x) => !x.unit_price)).toBe(true);
  });
});
