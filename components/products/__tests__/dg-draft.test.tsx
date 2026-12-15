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
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockProduct, resetProductsMock } from "@/lib/api/products";
import { pid } from "@/lib/api/products/fixtures";
import { DangerousGoodsTab } from "../tabs/dg-tab";
import { applyDgDraft, dgDraftCurrent, dgOutcomeNormaliser, stillSuggestedDg } from "../draft-adapters";

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetProductsMock();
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

/** A product with no DG details yet (fixture 3), opened on its empty state. */
const NOT_DG = pid(3);

async function openForm() {
  const user = userEvent.setup();
  render(<DangerousGoodsTab product={mockProduct(NOT_DG)!} readOnly={false} />, { wrapper: Providers });
  await user.click(await screen.findByRole("button", { name: "Add DG details" }));
  return user;
}

async function draftFromText(text = "UN 1219 ISOPROPANOL, class 3, PG II, flash point 73 F") {
  const user = userEvent.setup();
  fireEvent.click(await screen.findByRole("button", { name: "Draft with AI" }));
  const source = (await screen.findByText(/^Choose what to draft from/)).closest("dialog") as HTMLElement;
  await user.click(within(source).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(source).getByLabelText("Text to draft from"), { target: { value: text } });
  fireEvent.click(within(source).getByRole("button", { name: "Draft" }));
  return source;
}

describe("dangerous goods draft", () => {
  it("ac3_dg_draft", async () => {
    const seen: Req[] = [];
    defineMockOp("create_ai_draft", ({ body }) => {
      seen.push(structuredClone(body) as Req);
      return mockResponse({
        draft_id: "77777777-7777-4777-8777-777777777777",
        kind: "product_dg",
        fields: [
          field("un_number", "UN number", "1219"),
          field("proper_shipping_name", "Proper shipping name", "ISOPROPANOL"),
          field("imdg_class", "IMDG class", "3"),
          field("subsidiary_risks.0", "Subsidiary risk", "8"),
          field("packing_group", "Packing group", "II"),
          field("flash_point_c", "Flash point (°C)", "22.8"),
          field("ems", "EmS", "F-E, S-D"),
          field("marine_pollutant", "Marine pollutant", "true"),
        ],
        missing: [{ path: "subsidiary_risks.1", label: "Subsidiary risk", reason: "un_number_unknown" }],
        run: { id: "88888888-8888-4888-8888-888888888888", model: "m", prompt_version: "product_dg@1" },
      } as never);
    });
    const user = await openForm();
    await user.type(screen.getByRole("textbox", { name: /^Proper shipping name/ }), "my own name");
    await draftFromText();
    const use = await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    // The missing reason shows its label.
    expect(within(use.closest("dialog") as HTMLElement).getByText("UN number not found in the dangerous goods list")).toBeInTheDocument();
    // The subject is the product; the person's own value is sent in current and kept.
    expect(seen[0]).toMatchObject({ kind: "product_dg", subject: { type: "product", id: NOT_DG }, current: { proper_shipping_name: "MY OWN NAME" } });
    fireEvent.click(use);
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^UN number/ })).toHaveValue("1219"));
    expect(screen.getByRole("textbox", { name: /^Proper shipping name/ })).toHaveValue("MY OWN NAME");
    expect(screen.getByRole("textbox", { name: /^EmS/ })).toHaveValue("F-E, S-D");
    expect(screen.getByRole("textbox", { name: /^Flash point/ })).toHaveValue("22.8");
    // Marine pollutant is never touched.
    expect(screen.getByRole("checkbox", { name: "Marine pollutant" })).not.toBeChecked();
    expect(await screen.findByText("6 fields filled by AI")).toBeInTheDocument();
    expect(screen.getByTestId("dg-draft-suggested")).toHaveTextContent("Suggested by AI: UN number, IMDG class, Subsidiary risk, Packing group, Flash point (°C), EmS");
    expect(mockDraftOutcomes()).toHaveLength(0);
  });

  it("ac5_dg_gating_errors_and_blanks", async () => {
    // AI off, no trade:write, kind not listed: no button.
    setMockWorkspaceAi(false);
    const off = render(<DangerousGoodsTab product={mockProduct(NOT_DG)!} readOnly={false} />, { wrapper: Providers });
    fireEvent.click(await screen.findByRole("button", { name: "Add DG details" }));
    await screen.findByRole("textbox", { name: /^UN number/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    off.unmount();
    resetMockGates();
    setCurrentDemo("demo_viewer");
    const viewer = render(<DangerousGoodsTab product={mockProduct(NOT_DG)!} readOnly={false} />, { wrapper: Providers });
    fireEvent.click(await screen.findByRole("button", { name: "Add DG details" }));
    await screen.findByRole("textbox", { name: /^UN number/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    viewer.unmount();
    setCurrentDemo("demo_owner");
    defineMockOp("list_ai_draft_kinds", () => mockResponse([{ kind: "party", label: "Party", fields: [] }]) as never);
    const unlisted = render(<DangerousGoodsTab product={mockProduct(NOT_DG)!} readOnly={false} />, { wrapper: Providers });
    fireEvent.click(await screen.findByRole("button", { name: "Add DG details" }));
    await screen.findByRole("textbox", { name: /^UN number/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    unlisted.unmount();
    resetDraftMock();

    // The shared messages.
    await openForm();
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
    failWith(404, "not_found", "That product was not found.");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(within(source).getByRole("alert")).toHaveTextContent("That product was not found."));
    failWith(409, "ai_feature_disabled", "AI is off for drafts");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(screen.queryByText(/^Choose what to draft from/)).toBeNull());
    expect(await screen.findByText("AI is off for drafts")).toBeInTheDocument();
  });

  it("saving reports the draft as saved with kept and changed paths", async () => {
    const user = await openForm();
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^UN number/ })).toHaveValue("1219"));
    // The person changes the packing group before saving.
    await user.click(screen.getByRole("tab", { name: "III" }));
    fireEvent.click(screen.getByRole("button", { name: "Save DG details" }));
    await waitFor(() => expect(mockDraftOutcomes()).toHaveLength(1));
    const o = mockDraftOutcomes()[0];
    expect(o.status).toBe("saved");
    expect(o.changed).toEqual(["packing_group"]);
    // Flash point and EmS are below the confidence that pre-ticks a row, so they were never applied.
    expect(o.kept).toEqual(["un_number", "proper_shipping_name", "imdg_class"]);
  });

  it("a drafted subsidiary risk joins the one the form already has", async () => {
    const seen: Req[] = [];
    defineMockOp("create_ai_draft", ({ body }) => {
      seen.push(structuredClone(body) as Req);
      return mockResponse({
        draft_id: "77777777-7777-4777-8777-777777777778",
        kind: "product_dg",
        fields: [field("subsidiary_risks.0", "Subsidiary risk", "6.1")],
        missing: [],
        run: { id: "88888888-8888-4888-8888-888888888889", model: "m", prompt_version: "product_dg@1" },
      } as never);
    });
    const user = userEvent.setup();
    // Fixture product 2 is dangerous goods with the subsidiary risk 3.
    render(<DangerousGoodsTab product={mockProduct(pid(2))!} readOnly={false} />, { wrapper: Providers });
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    expect(await screen.findByText("1 field filled by AI")).toBeInTheDocument();
    // Not sent as current, so the drafted 6.1 was not dropped as "filled".
    expect(seen[0].current).not.toHaveProperty("subsidiary_risks");
    expect(screen.getByTestId("dg-draft-suggested")).toHaveTextContent("Subsidiary risk");
  });

  it("the mock lists product_dg and drafts it for a product only", async () => {
    const kinds = (await callOp("list_ai_draft_kinds", {})) as { kind: string }[];
    expect(kinds.map((k) => k.kind)).toContain("product_dg");
    const d = (await callOp("create_ai_draft", { body: { kind: "product_dg", subject: { type: "product", id: NOT_DG }, source: { text: "UN 1219" }, current: { un_number: "1219" } } })) as { fields: { path: string; value: string }[]; missing: { reason: string }[] };
    expect(d.fields.map((x) => x.path)).not.toContain("un_number");
    expect(d.fields.map((x) => x.path)).not.toContain("marine_pollutant");
    expect(d.fields.find((x) => x.path === "flash_point_c")?.value).toBe("22.8");
    expect(d.missing.map((m) => m.reason)).toEqual(["not_stated"]);
    // An unknown product is a 404, as in the backend.
    await expect(callOp("create_ai_draft", { body: { kind: "product_dg", subject: { type: "product", id: "00000000-0000-4000-8000-000000000000" }, source: { text: "x" }, current: {} } })).rejects.toMatchObject({ status: 404 });
    await expect(callOp("create_ai_draft", { body: { kind: "product_dg", subject: { type: "party", id: "p1" }, source: { text: "x" }, current: {} } })).rejects.toMatchObject({ code: "draft_subject_unsupported" });
  });
});

describe("dg adapters", () => {
  const f = (path: string, value: string) => ({ path, label: path, value, confidence: 0.99, evidence: [] });
  const blank = { un_number: "", proper_shipping_name: "", imdg_class: "", subsidiary_risks: [] as string[], packing_group: "" as const, flash_point_c: "", ems: "" };

  it("takes what the form can hold and never the marine pollutant", () => {
    const r = applyDgDraft([f("un_number", "UN1219"), f("proper_shipping_name", "isopropanol"), f("imdg_class", "3"), f("packing_group", "IV"), f("flash_point_c", "22.8"), f("ems", "f-e, s-d"), f("marine_pollutant", "true")], blank);
    expect(r.patch).toEqual({ un_number: "1219", proper_shipping_name: "ISOPROPANOL", imdg_class: "3", flash_point_c: "22.8", ems: "F-E, S-D" });
    expect(r.applied.map((x) => x.path)).toEqual(["un_number", "proper_shipping_name", "imdg_class", "flash_point_c", "ems"]);
  });

  it("subsidiary risks join the form's: three at most, none twice, never the main class", () => {
    const form = { ...blank, imdg_class: "3", subsidiary_risks: ["8"] };
    const r = applyDgDraft([f("subsidiary_risks.0", "8"), f("subsidiary_risks.1", "3"), f("subsidiary_risks.2", "6.1"), f("subsidiary_risks.3", "4.1"), f("subsidiary_risks.4", "5.1")], form);
    expect(r.patch.subsidiary_risks).toEqual(["8", "6.1", "4.1"]);
    expect(r.applied.map((x) => x.path)).toEqual(["subsidiary_risks.2", "subsidiary_risks.3"]);
  });

  it("current has the filled inputs only", () => {
    // The subsidiary risks are never sent as current: the draft joins them to the form's.
    expect(dgDraftCurrent({ ...blank, un_number: "1219", subsidiary_risks: ["3"], ems: " " })).toEqual({ un_number: "1219" });
  });

  it("outcome compares subsidiary risks at any index; marks drop once edited", () => {
    expect(dgOutcomeNormaliser("subsidiary_risks.0", "8", { subsidiary_risks: ["3", "8"] }, {})).toBe(true);
    expect(dgOutcomeNormaliser("subsidiary_risks.0", "8", { subsidiary_risks: ["3"] }, {})).toBe(false);
    expect(dgOutcomeNormaliser("un_number", "1219", {}, {})).toBeNull();
    const applied = [f("un_number", "1219"), f("ems", "f-e")];
    expect(stillSuggestedDg(applied, { ...blank, un_number: "1219", ems: "X" }).map((x) => x.path)).toEqual(["un_number"]);
  });
});

it("keeps the dangerous goods flag visible before details are filled in", async () => {
  render(<DangerousGoodsTab product={{ ...mockProduct(NOT_DG)!, is_dg: true }} readOnly />, { wrapper: Providers });
  expect(await screen.findByText(/Marked as dangerous goods/)).toBeInTheDocument();
  expect(screen.queryByText("Not dangerous goods")).toBeNull();
  expect(screen.getByText("Dangerous goods")).toBeInTheDocument();
});
