import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/products",
}));
import { Providers } from "@/components/ui/__tests__/helpers";
import { callOp, defineMockOp, setApiMode } from "@/lib/api/core";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { NewProductDialog } from "../new-product-dialog";
import { applyProductDraft, productDraftCurrent } from "../draft-adapters";

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetDraftMock();
});
afterEach(() => {
  resetMockGates();
  resetDraftMock();
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

type Req = { kind: string; subject?: unknown; source?: { document_id?: string; text?: string }; current?: Record<string, unknown> };
const field = (path: string, label: string, value: string, confidence: number, extra: Record<string, unknown> = {}) => ({ path, label, value, display: null, confidence, reasoning: null, evidence: [{ kind: "document", page: 1, quote: value, source_label: "Spec sheet", verified: true }], ...extra });

const outcomes: { status: string; kept: string[]; changed: string[] }[] = [];
/** The sorbitol sheet from the ticket: a name, a grade, and an HS code suggestion (0.7) with the other candidate in the reasoning. */
function answerWithSheet(): Req[] {
  const seen: Req[] = [];
  outcomes.length = 0;
  defineMockOp("record_ai_draft_outcome", ({ body }) => {
    outcomes.push(body as never);
    return undefined as never;
  });
  defineMockOp("create_ai_draft", ({ body }) => {
    seen.push(structuredClone(body) as Req);
    return mockResponse({
      draft_id: "55555555-5555-4555-8555-555555555555",
      kind: "product",
      fields: [
        field("name", "Name", "Sorbitol 70% Solution", 0.97),
        field("grade", "Grade", "Technical", 0.93),
        field("description", "Description", "A sugar alcohol syrup", 0.95),
        field("hs_code", "HS code", "29054400", 0.7, { display: "2905.44.00 — D-glucitol (sorbitol)", reasoning: "Sorbitol solution named in the sheet. Also possible: 3824.60.00" }),
        field("hs_country", "HS code country", "IN", 0.7, { display: "India" }),
      ],
      missing: [{ path: "cas_number", label: "CAS number", reason: "evidence_not_found" }],
      run: { id: "66666666-6666-4666-8666-666666666666", model: "m", prompt_version: "product@1" },
    } as never);
  });
  return seen;
}

async function openSource(user = userEvent.setup()) {
  fireEvent.click(await screen.findByRole("button", { name: "Draft with AI" }));
  const source = (await screen.findByText(/^Choose what to draft from/)).closest("dialog") as HTMLElement;
  return { user, source };
}
async function draftFromText(text = "Sorbitol 70% Solution, technical grade") {
  const { user, source } = await openSource();
  await user.click(within(source).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(source).getByLabelText("Text to draft from"), { target: { value: text } });
  fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
  return { user, source };
}

describe("product draft", () => {
  it("ac1_product_draft_hs_suggestion_opt_in", async () => {
    const seen = answerWithSheet();
    const user = userEvent.setup();
    render(<NewProductDialog open onClose={vi.fn()} />, { wrapper: Providers });
    // The sheet is an uploaded document: pick it in the source dialog.
    const { source } = await openSource(user);
    await user.click(within(source).getByRole("combobox", { name: "A document" }));
    await user.type(within(source).getByRole("combobox", { name: "A document" }), "a");
    await user.click((await screen.findAllByRole("option"))[0]);
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    const use = await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: "product", source: { document_id: expect.any(String) }, current: { category: "other", weight_unit: "KGM" } });
    expect(seen[0].subject).toBeUndefined();
    expect(seen[0].current).not.toHaveProperty("is_dg");

    // The HS code row is not ticked: three of the five rows are (name, grade, description), and its reasoning is one click away.
    const review = use.closest("dialog") as HTMLElement;
    const hs = within(review).getByRole("checkbox", { name: "Use the suggested HS code" });
    expect(hs).not.toBeChecked();
    expect(within(review).getByRole("checkbox", { name: "Use the suggested Name" })).toBeChecked();
    expect(within(review).getByText("2905.44.00 — D-glucitol (sorbitol)")).toBeInTheDocument();
    const row = hs.closest("li") as HTMLElement;
    expect(within(row).getByText(/^70% confident/)).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: /why|explain/i }));
    expect(await screen.findByText(/Also possible: 3824\.60\.00/)).toBeInTheDocument();
    await user.keyboard("{Escape}");

    // Applying without the HS row leaves the HS inputs empty.
    const noHs = within(review).getByRole("button", { name: /^Use \d+ fields?$/ });
    fireEvent.click(noHs);
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue("Sorbitol 70% Solution"));
    expect(screen.getByRole("textbox", { name: /^Grade/ })).toHaveValue("Technical");
    expect(screen.getByTestId("product-draft-suggested")).toHaveTextContent("Suggested by AI: Name, Grade");
    expect(screen.getByRole("combobox", { name: "HS code" })).toHaveValue("");
    // No "saved" toast: the form isn't saved.
    expect(await screen.findByText("2 fields filled by AI")).toBeInTheDocument();
    expect(screen.queryByText(/created/i)).toBeNull();
    expect(outcomes).toHaveLength(0);
  });

  it("ticking the HS row sets the HS code and the HS country", async () => {
    answerWithSheet();
    render(<NewProductDialog open onClose={vi.fn()} />, { wrapper: Providers });
    const { user } = await draftFromText();
    const use = await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    const review = use.closest("dialog") as HTMLElement;
    await user.click(within(review).getByRole("checkbox", { name: "Use the suggested HS code" }));
    fireEvent.click(within(review).getByRole("button", { name: /^Use \d+ fields?$/ }));
    // description has no input in the dialog: name, grade and the HS code are applied; the HS country comes with the code.
    // The HS country counts too: it was taken from the draft.
    expect(await screen.findByText("4 fields filled by AI")).toBeInTheDocument();
    expect(screen.getByTestId("product-draft-suggested")).toHaveTextContent("Suggested by AI: Name, Grade, HS code, HS code country");
    // A drafted value the person retypes stops claiming to be AI.
    fireEvent.change(screen.getByRole("textbox", { name: /^Grade/ }), { target: { value: "Pharma" } });
    expect(screen.getByTestId("product-draft-suggested")).toHaveTextContent("Suggested by AI: Name, HS code, HS code country");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "HS code" })).toHaveValue("29054400"));
    expect(screen.getByRole("combobox", { name: /Country of the HS code/ })).toHaveValue("India");
  });

  it("ac4_gating_errors_and_blanks", async () => {
    // A filled input is sent in `current` and never overwritten.
    const seen = answerWithSheet();
    const user = userEvent.setup();
    const on = render(<NewProductDialog open onClose={vi.fn()} />, { wrapper: Providers });
    await user.type(await screen.findByRole("textbox", { name: /^Name/ }), "My own name");
    await draftFromText();
    await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    expect(seen[0].current).toMatchObject({ name: "My own name" });
    fireEvent.click(screen.getByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Grade/ })).toHaveValue("Technical"));
    expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue("My own name");
    on.unmount();

    // Hidden: AI off, no trade:write, kind not listed.
    setMockWorkspaceAi(false);
    const off = render(<NewProductDialog open onClose={vi.fn()} />, { wrapper: Providers });
    await screen.findByRole("textbox", { name: /^Name/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    off.unmount();
    resetMockGates();
    setCurrentDemo("demo_viewer");
    const viewer = render(<NewProductDialog open onClose={vi.fn()} />, { wrapper: Providers });
    await screen.findByRole("textbox", { name: /^Name/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    viewer.unmount();
    setCurrentDemo("demo_owner");
    defineMockOp("list_ai_draft_kinds", () => mockResponse([{ kind: "party", label: "Party", fields: [] }]) as never);
    const unlisted = render(<NewProductDialog open onClose={vi.fn()} />, { wrapper: Providers });
    await screen.findByRole("textbox", { name: /^Name/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    unlisted.unmount();
    resetDraftMock();

    // The shared messages.
    render(<NewProductDialog open onClose={vi.fn()} />, { wrapper: Providers });
    const failWith = (status: number, code: string, detail: string) =>
      defineMockOp("create_ai_draft", async () => {
        throw mockError(status, detail, { code });
      });
    failWith(503, "draft_deferred", "Busy");
    const { source } = await draftFromText();
    expect(await within(source).findByRole("alert")).toHaveTextContent("Drafting is busy right now. Try again in a few minutes.");
    failWith(422, "draft_failed", "We couldn't draft this one.");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(within(source).getByRole("alert")).toHaveTextContent("We couldn't draft this one."));
    failWith(409, "ai_feature_disabled", "AI is off for drafts");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(screen.queryByText(/^Choose what to draft from/)).toBeNull());
    expect(await screen.findByText("AI is off for drafts")).toBeInTheDocument();
  });

  it("hs_suggest_unavailable shows its label and the rest of the draft still applies", async () => {
    answerWithSheet();
    defineMockOp("create_ai_draft", async () =>
      mockResponse({
        draft_id: "55555555-5555-4555-8555-555555555556",
        kind: "product",
        fields: [field("name", "Name", "Sorbitol 70% Solution", 0.97)],
        missing: [
          { path: "hs_code", label: "HS code", reason: "hs_suggest_unavailable" },
          { path: "hs_country", label: "HS code country", reason: "no_valid_hs_code" },
        ],
        run: { id: "66666666-6666-4666-8666-666666666667", model: "m", prompt_version: "product@1" },
      } as never),
    );
    render(<NewProductDialog open onClose={vi.fn()} />, { wrapper: Providers });
    await draftFromText();
    const use = await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    const review = use.closest("dialog") as HTMLElement;
    expect(within(review).getByText("HS suggestion unavailable right now")).toBeInTheDocument();
    expect(within(review).getByText("No valid HS code found")).toBeInTheDocument();
    fireEvent.click(use);
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue("Sorbitol 70% Solution"));
  });

  it("saving reports the draft as saved with kept and changed paths", async () => {
    answerWithSheet();
    const user = userEvent.setup();
    render(<NewProductDialog open onClose={vi.fn()} />, { wrapper: Providers });
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue("Sorbitol 70% Solution"));
    await user.type(screen.getByRole("textbox", { name: /^SKU/ }), "sorb70");
    await user.clear(screen.getByRole("textbox", { name: /^Grade/ }));
    await user.type(screen.getByRole("textbox", { name: /^Grade/ }), "Pharma");
    await user.click(screen.getByRole("combobox", { name: /^Base unit/ }));
    await user.click((await screen.findAllByRole("option"))[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Create product" }).at(-1)!);
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect(outcomes[0]).toMatchObject({ status: "saved", kept: ["name"], changed: ["grade"] });
  });

  it("ac5_phone_and_mock", async () => {
    // The mock lists the three kinds and drafts a product from pasted text; the HS suggestion carries "Also possible".
    const kinds = (await callOp("list_ai_draft_kinds", {})) as { kind: string }[];
    expect(kinds.map((k) => k.kind)).toEqual(expect.arrayContaining(["product", "company_profile", "registration"]));
    const d = (await callOp("create_ai_draft", { body: { kind: "product", source: { text: "Sorbitol 70%" }, current: { category: "other" } } })) as { fields: { path: string; confidence: number; reasoning: string | null }[]; missing: { path: string }[] };
    const hs = d.fields.find((x) => x.path === "hs_code")!;
    expect(hs.confidence).toBeLessThanOrEqual(0.7);
    expect(hs.reasoning).toMatch(/Also possible: 3824\.60\.00/);
    expect(d.fields.map((x) => x.path)).not.toContain("is_dg");
    // A document source is the only subject a product draft takes.
    await expect(callOp("create_ai_draft", { body: { kind: "product", subject: { type: "party", id: "p1" }, source: { text: "x" }, current: {} } })).rejects.toMatchObject({ code: "draft_subject_unsupported" });

    // The button is the dialog's first row: full width and 44 px high on a phone.
    render(<NewProductDialog open onClose={vi.fn()} />, { wrapper: Providers });
    const button = await screen.findByRole("button", { name: "Draft with AI" });
    expect(button.className).toMatch(/max-md:min-h-11/);
    expect(button.className).toMatch(/max-md:w-full/);
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue("Sorbitol 70% Solution"));
  });
});

describe("product adapters", () => {
  const f = (path: string, value: string) => ({ path, label: path, value, confidence: 0.99, evidence: [] });
  it("takes the inputs the dialog has, drops the rest, and an HS code brings the draft's HS country", () => {
    const fields = [f("name", "Sorbitol"), f("description", "x"), f("default_packing", "x"), f("customs_description", "x"), f("hs_code", "2905.44.00"), f("origin_country", "in"), f("is_dg", "true")];
    const offered = [...fields, f("hs_country", "in")];
    const r = applyProductDraft(fields, offered, { hs_country: "" });
    expect(r.patch).toEqual({ name: "Sorbitol", hs_code: "29054400", origin_country: "IN", hs_country: "IN" });
    expect(r.applied.map((x) => x.path)).toEqual(["name", "hs_code", "origin_country", "hs_country"]);
    // A country the person already chose stays.
    expect(applyProductDraft(fields, offered, { hs_country: "DE" }).patch).not.toHaveProperty("hs_country");
    // Without the HS code there is no HS country.
    expect(applyProductDraft([f("name", "x")], offered, { hs_country: "" }).patch).toEqual({ name: "x" });
  });
  it("current has the filled inputs only, never is_dg", () => {
    const blank = { sku: "", name: " A ", category: "other", unit: "", hs_code: "", hs_country: "", origin_country: "", cas_number: "", technical_name: "", grade: "", net_weight_per_unit: "", weight_unit: "KGM" };
    expect(productDraftCurrent(blank)).toEqual({ name: "A", category: "other", weight_unit: "KGM" });
  });
});
