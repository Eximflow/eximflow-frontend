import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/parties",
}));
import { Providers } from "@/components/ui/__tests__/helpers";
import { callOp, defineMockOp, setApiMode } from "@/lib/api/core";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { partiesApi, resetPartiesMock, type DocumentRequirement, type PartyDetail } from "@/lib/api/parties";
import { PARTY_IDS } from "@/lib/api/parties/mock/fixtures";
import { applyDocumentRequirementDraft, ruleDraftCurrent, ruleDraftedValue, ruleDraftOverLimit } from "../draft-adapters";
import { RuleDrawer } from "../party-documents";

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetPartiesMock();
  resetDraftMock();
});
afterEach(() => {
  resetMockGates();
  resetDraftMock();
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

type Req = { kind: string; subject?: { type: string; id: string }; source?: { text?: string }; current?: Record<string, unknown> };
const field = (path: string, label: string, value: string, confidence = 0.95) => ({ path, label, value, display: null, confidence, reasoning: null, evidence: [{ kind: "text", quote: value, source_label: "Pasted text", verified: true }] });

async function renderDrawer(rule: DocumentRequirement | null = null) {
  const party = (await partiesApi.get(PARTY_IDS.savannah)) as PartyDetail;
  const onClose = vi.fn();
  render(<RuleDrawer party={party} rule={rule} live={[]} open onClose={onClose} />, { wrapper: Providers });
  await screen.findByRole("textbox", { name: /^Wording/ });
  return { party, onClose };
}

async function draftFromText(text = "Certificate of origin, 3 originals legalised by chamber") {
  const user = userEvent.setup();
  fireEvent.click(await screen.findByRole("button", { name: "Draft with AI" }));
  const source = (await screen.findByText(/^Choose what to draft from/)).closest("dialog") as HTMLElement;
  await user.click(within(source).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(source).getByLabelText("Text to draft from"), { target: { value: text } });
  fireEvent.click(within(source).getByRole("button", { name: "Draft" }));
  return source;
}

const quiet = () => new Promise((r) => setTimeout(r, 50));

describe("buyer document requirement draft", () => {
  it("ac4_requirement_draft", async () => {
    const seen: Req[] = [];
    defineMockOp("create_ai_draft", ({ body }) => {
      seen.push(structuredClone(body) as Req);
      return mockResponse({
        draft_id: "99999999-9999-4999-8999-999999999999",
        kind: "party_document_requirements",
        fields: [
          field("document_type_code", "Document", "COO"),
          field("originals", "Originals", "3"),
          field("copies", "Copies", "2"),
          field("legalisation", "Legalisation", "chamber_of_commerce"),
          field("wording", "Wording", "Goods are of Indian origin"),
          field("labelling", "Labelling", "Mark every carton with the PO number"),
          field("lead_time_days", "Lead time", "5"),
          field("notes", "Notes", "Per the buyer's instructions of 3 Dec"),
          field("level", "Needed", "conditional"),
          field("provider", "Provided by", "buyer"),
        ],
        missing: [{ path: "wording", label: "Wording", reason: "document_type_unknown" }],
        run: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", model: "m", prompt_version: "party_document_requirements@1" },
      } as never);
    });
    const { party } = await renderDrawer();
    await draftFromText();
    const use = await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    expect(within(use.closest("dialog") as HTMLElement).getByText("Document type not recognised")).toBeInTheDocument();
    // The party is the subject; the drawer's own starting document choice is not "filled".
    expect(seen[0]).toMatchObject({ kind: "party_document_requirements", subject: { type: "party", id: party.id } });
    expect(seen[0].current).not.toHaveProperty("document_type_code");
    fireEvent.click(use);
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Wording/ })).toHaveValue("Goods are of Indian origin"));
    expect(screen.getByRole("combobox", { name: /^Document/ })).toHaveTextContent("Certificate of origin");
    expect(screen.getByRole("textbox", { name: /^Originals/ })).toHaveValue("3");
    expect(screen.getByRole("textbox", { name: /^Copies/ })).toHaveValue("2");
    expect(screen.getByRole("textbox", { name: /^Lead time/ })).toHaveValue("5");
    expect(screen.getByRole("combobox", { name: /^Legalisation/ })).toHaveTextContent("Chamber of commerce");
    expect(screen.getByRole("textbox", { name: /^Notes/ })).toHaveValue("Per the buyer's instructions of 3 Dec");
    // Level, stage and provider stay the person's.
    expect(screen.getByRole("combobox", { name: /^Needed$/ })).toHaveTextContent("Always");
    expect(screen.getByRole("combobox", { name: /^Provided by/ })).toHaveTextContent("Seller (you)");
    expect(await screen.findByText(/fields filled by AI/)).toBeInTheDocument();
    expect(screen.getAllByText(/^Suggested by AI/).length).toBeGreaterThan(0);
    expect(mockDraftOutcomes()).toHaveLength(0);
  });

  it("the button isn't shown when editing an existing rule", async () => {
    const created = await partiesApi.createDocumentRequirement(PARTY_IDS.savannah, { document_type_code: "COO", level: "mandatory", needed_by_stage: "docs", provider: "seller", conditions: {} } as never, { idempotencyKey: "k" } as never);
    const rule = (await partiesApi.listDocumentRequirements(PARTY_IDS.savannah)).find((r) => r.id === (created as unknown as { rule?: { id: string } }).rule?.id) ?? (await partiesApi.listDocumentRequirements(PARTY_IDS.savannah))[0];
    await renderDrawer(rule);
    await quiet();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
  });

  it("ac5_requirement_gating_errors_and_blanks", async () => {
    // A filled field is sent in current and never overwritten.
    const seen: Req[] = [];
    defineMockOp("create_ai_draft", ({ body }) => {
      seen.push(structuredClone(body) as Req);
      return mockResponse({
        draft_id: "99999999-9999-4999-8999-999999999998",
        kind: "party_document_requirements",
        fields: [field("originals", "Originals", "3"), field("wording", "Wording", "Goods are of Indian origin")],
        missing: [],
        run: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab", model: "m", prompt_version: "party_document_requirements@1" },
      } as never);
    });
    const user = userEvent.setup();
    const on = await renderDrawer();
    await user.type(screen.getByRole("textbox", { name: /^Wording/ }), "Mine");
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Originals/ })).toHaveValue("3"));
    expect(seen[0].current).toMatchObject({ wording: "Mine" });
    expect(screen.getByRole("textbox", { name: /^Wording/ })).toHaveValue("Mine");
    expect(on.onClose).not.toHaveBeenCalled();
    cleanup();

    // Hidden: AI off, no trade:write, kind not listed.
    setMockWorkspaceAi(false);
    await renderDrawer();
    await quiet();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    cleanup();
    resetMockGates();
    setCurrentDemo("demo_viewer");
    await renderDrawer();
    await quiet();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    cleanup();
    setCurrentDemo("demo_owner");
    defineMockOp("list_ai_draft_kinds", () => mockResponse([{ kind: "party", label: "Party", fields: [] }]) as never);
    await renderDrawer();
    await quiet();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
  });

  it("shows the shared messages for a refused draft", async () => {
    await renderDrawer();
    const failWith = (status: number, code: string, detail: string) =>
      defineMockOp("create_ai_draft", async () => {
        throw mockError(status, detail, { code });
      });
    failWith(503, "draft_deferred", "Busy");
    const source = await draftFromText();
    expect(await within(source).findByRole("alert")).toHaveTextContent("Drafting is busy right now. Try again in a few minutes.");
    failWith(422, "draft_failed", "We couldn't draft this one.");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(within(source).getByRole("alert")).toHaveTextContent("We couldn't draft this one."));
    failWith(404, "not_found", "That party was not found.");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(within(source).getByRole("alert")).toHaveTextContent("That party was not found."));
    failWith(409, "ai_feature_disabled", "AI is off for drafts");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(screen.queryByText(/^Choose what to draft from/)).toBeNull());
    expect(await screen.findByText("AI is off for drafts")).toBeInTheDocument();
  });

  it("saving reports the draft as saved with kept and changed paths", async () => {
    const user = userEvent.setup();
    await renderDrawer();
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Originals/ })).toHaveValue("3"));
    await user.clear(screen.getByRole("textbox", { name: /^Originals/ }));
    await user.type(screen.getByRole("textbox", { name: /^Originals/ }), "2");
    fireEvent.click(screen.getAllByRole("button", { name: "Add rule" }).at(-1)!);
    await waitFor(() => expect(mockDraftOutcomes()).toHaveLength(1));
    const o = mockDraftOutcomes()[0];
    expect(o.status).toBe("saved");
    expect(o.changed).toEqual(["originals"]);
    expect(o.kept).toEqual(expect.arrayContaining(["document_type_code", "legalisation"]));
  });

  it("text longer than its field and counts past their limit are not ticked, and are never cut or dropped", async () => {
    const long = "W".repeat(1100);
    defineMockOp("create_ai_draft", () =>
      mockResponse({
        draft_id: "99999999-9999-4999-8999-999999999997",
        kind: "party_document_requirements",
        fields: [field("wording", "Wording", long), field("copies", "Copies", "99"), field("originals", "Originals", "3")],
        missing: [],
        run: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaac", model: "m", prompt_version: "party_document_requirements@1" },
      } as never),
    );
    await renderDrawer();
    await draftFromText();
    await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    expect(screen.getByRole("checkbox", { name: "Use the suggested Wording" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Use the suggested Copies" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Use the suggested Originals" })).toBeChecked();
    // Ticked on purpose, they are applied as drafted: the form's own check says what is wrong.
    fireEvent.click(screen.getByRole("checkbox", { name: "Use the suggested Wording" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Use the suggested Copies" }));
    fireEvent.click(screen.getByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Wording/ })).toHaveValue(long));
    expect(screen.getByRole("textbox", { name: /^Copies/ })).toHaveValue("99");
  });

  it("the mock lists the kind, needs a party and never offers level, stage or provider", async () => {
    const kinds = (await callOp("list_ai_draft_kinds", {})) as { kind: string; fields: { path: string }[] }[];
    const k = kinds.find((x) => x.kind === "party_document_requirements")!;
    expect(k.fields.map((x) => x.path)).toEqual(["document_type_code", "originals", "copies", "legalisation", "wording", "labelling", "lead_time_days", "notes"]);
    const d = (await callOp("create_ai_draft", { body: { kind: "party_document_requirements", subject: { type: "party", id: PARTY_IDS.savannah }, source: { text: "3 originals" }, current: { copies: "1" } } })) as { fields: { path: string }[] };
    expect(d.fields.map((x) => x.path)).not.toContain("copies");
    expect(d.fields.map((x) => x.path)).toContain("legalisation");
    // An unknown party is a 404, as in the backend.
    await expect(callOp("create_ai_draft", { body: { kind: "party_document_requirements", subject: { type: "party", id: "00000000-0000-4000-8000-000000000000" }, source: { text: "x" }, current: {} } })).rejects.toMatchObject({ status: 404 });
  });
});

describe("document requirement adapters", () => {
  const f = (path: string, value: string) => ({ path, label: path, value, confidence: 0.99, evidence: [] });
  const fakeForm = (values: Record<string, string>) => {
    const form = { values, setValues: vi.fn((v: Record<string, string>) => void (form.values = v)) };
    return form as unknown as import("@/components/patterns").FormState & { setValues: ReturnType<typeof vi.fn> };
  };

  it("takes the values the form can hold and leaves level, stage and provider alone", () => {
    const form = fakeForm({ level: "mandatory", needed_by_stage: "docs", provider: "seller" });
    const applied = applyDocumentRequirementDraft(form, [f("document_type_code", "coo"), f("originals", "3"), f("copies", "x9"), f("legalisation", "chamber"), f("lead_time_days", "5"), f("wording", "Goods are of Indian origin"), f("level", "conditional"), f("provider", "buyer")]);
    expect(applied.map((x) => x.path)).toEqual(["document_type_code", "originals", "lead_time_days", "wording"]);
    expect(form.values).toEqual({ level: "mandatory", needed_by_stage: "docs", provider: "seller", document_type_code: "COO", originals: "3", lead_time_days: "5", wording: "Goods are of Indian origin" });
    expect(applyDocumentRequirementDraft(fakeForm({}), [f("document_type_code", "ZZZ")])).toEqual([]);
    expect(applyDocumentRequirementDraft(fakeForm({}), [f("legalisation", "chamber_of_commerce")])).toHaveLength(1);
  });

  it("flags what the form can't take as drafted without changing it", () => {
    expect(ruleDraftOverLimit(f("wording", "x".repeat(1001)))).toEqual({ kind: "text", max: 1000 });
    expect(ruleDraftOverLimit(f("wording", "x".repeat(1000)))).toBeNull();
    expect(ruleDraftOverLimit(f("copies", "51"))).toEqual({ kind: "count", max: 50 });
    expect(ruleDraftOverLimit(f("originals", "20"))).toBeNull();
    const form = fakeForm({});
    applyDocumentRequirementDraft(form, [f("notes", "n".repeat(1500)), f("lead_time_days", "400")]);
    expect(form.values).toEqual({ notes: "n".repeat(1500), lead_time_days: "400" });
  });

  it("current skips the starting document choice and blank values", () => {
    expect(ruleDraftCurrent({ document_type_code: "PI", originals: "", copies: "2", wording: " Hi ", level: "mandatory" }, "PI")).toEqual({ copies: "2", wording: "Hi" });
    expect(ruleDraftCurrent({ document_type_code: "COO" }, "PI")).toEqual({ document_type_code: "COO" });
    expect(ruleDraftedValue(f("document_type_code", "coo"))).toBe("COO");
    expect(ruleDraftedValue(f("originals", "03"))).toBe("3");
  });
});
