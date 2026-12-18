import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/parties",
}));
import { Providers } from "@/components/ui/__tests__/helpers";
import { callOp, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me";
import { partiesApi, resetPartiesMock } from "@/lib/api/parties";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { NewPartyDrawer } from "../new-party-drawer";

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetPartiesMock();
  resetDraftMock();
});
afterEach(() => {
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
});

const count = async () => ((await callOp("list_parties", { query: { limit: 200, include_inactive: true } })) as { items: unknown[] }).items.length;

async function draftAndUse(onClose = vi.fn()) {
  const user = userEvent.setup();
  render(<NewPartyDrawer open onClose={onClose} />, { wrapper: Providers });
  fireEvent.click(await screen.findByRole("button", { name: "Fill from a document or email" }));
  const source = (await screen.findByText(/^Choose what to draft from/)).closest("dialog") as HTMLElement;
  await user.click(within(source).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(source).getByLabelText("Text to draft from"), { target: { value: "Harborline Imports Inc.\nLong Beach, CA" } });
  fireEvent.click(within(source).getByRole("button", { name: "Draft" }));
  fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields$/ }));
  return { user, onClose };
}

describe("party drafting", () => {
  it("apply_fills_form_and_creates_nothing", async () => {
    const before = await count();
    await draftAndUse();
    await waitFor(() => expect(screen.getByLabelText(/Legal name/)).toHaveValue("Harborline Imports Inc."));
    // Low-confidence fields (website, registration) start unticked, so they stay empty.
    expect(screen.getByLabelText(/Website/)).toHaveValue("");
    expect(screen.getByLabelText(/Email domains/)).toHaveValue("harborline.example");
    expect(await screen.findByText("3 fields filled by AI")).toBeInTheDocument();
    expect(await count()).toBe(before);
    expect(mockDraftOutcomes()).toHaveLength(0);
  });

  it("save_posts_saved_outcome_after_create", async () => {
    const before = await count();
    const { user } = await draftAndUse();
    const name = await screen.findByLabelText(/Legal name/);
    await waitFor(() => expect(name).toHaveValue("Harborline Imports Inc."));
    await user.clear(name);
    await user.type(name, "Harborline Imports, Inc.");
    const submit = screen.getAllByRole("button", { name: "Add party" }).at(-1)!;
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() => expect(mockDraftOutcomes()).toHaveLength(1));
    expect(await count()).toBe(before + 1);
    const o = mockDraftOutcomes()[0];
    expect(o.status).toBe("saved");
    expect(o.changed).toEqual(["legal_name"]);
    expect(o.kept).toEqual(expect.arrayContaining(["country", "email_domains.0"]));
  });

  it("a failed save posts nothing", async () => {
    const spy = vi.spyOn(partiesApi, "create").mockRejectedValue(new Error("boom"));
    await draftAndUse();
    await waitFor(() => expect(screen.getByLabelText(/Legal name/)).toHaveValue("Harborline Imports Inc."));
    const submit = screen.getAllByRole("button", { name: "Add party" }).at(-1)!;
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(mockDraftOutcomes()).toHaveLength(0);
    spy.mockRestore();
  });

  it("close_posts_discarded", async () => {
    const onClose = vi.fn();
    const { user } = await draftAndUse(onClose);
    await waitFor(() => expect(screen.getByLabelText(/Legal name/)).toHaveValue("Harborline Imports Inc."));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const closeBtn = screen.queryByRole("button", { name: /^close$/i });
    if (closeBtn) await user.click(closeBtn);
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(mockDraftOutcomes()).toEqual([expect.objectContaining({ status: "discarded", kept: [], changed: [] })]));
    expect(onClose).toHaveBeenCalled();
  });
});

describe("party adapters", () => {
  const f = (path: string, value: string) => ({ path, label: path, value, confidence: 0.99, evidence: [] });
  const fakeForm = (values: Record<string, string>) => {
    const form = { values, setValues: vi.fn((v: Record<string, string>) => void (form.values = v)) };
    return form as unknown as import("@/components/patterns").FormState & { setValues: ReturnType<typeof vi.fn> };
  };

  it("tax ids go through the country's field, domains merge, country sets the country", async () => {
    const { applyPartyDraft, partyOutcomeNormaliser } = await import("../draft-adapters");
    const form = fakeForm({ email_domains: "acme.example" });
    const setCountry = vi.fn();
    const fields = [f("country", "US"), f("tax_ids.0.type", "EIN"), f("tax_ids.0.value", "84-2219031"), f("email_domains.0", "Harborline.example"), f("email_domains.1", "acme.example")];
    const applied = applyPartyDraft(form, fields, setCountry);
    expect(setCountry).toHaveBeenCalledWith("US");
    expect(form.values).toMatchObject({ country: "US", "tax:EIN": "84-2219031", email_domains: "acme.example, harborline.example" });
    expect(applied.map((x) => x.path)).toEqual(["country", "tax_ids.0.value", "tax_ids.0.type", "email_domains.0", "email_domains.1"]);

    // Outcome: list paths compare at any index.
    const saved = { tax_ids: [{ type: "VAT", value: "X1" }, { type: "EIN", value: "842219031" }], email_domains: ["acme.example", "harborline.example"] };
    const asMap = Object.fromEntries(applied.map((x) => [x.path, x.value]));
    expect(partyOutcomeNormaliser("tax_ids.0.value", "84-2219031", saved, asMap)).toBe(true);
    expect(partyOutcomeNormaliser("tax_ids.0.type", "EIN", saved, asMap)).toBe(true);
    expect(partyOutcomeNormaliser("email_domains.0", "Harborline.example", saved, asMap)).toBe(true);
    expect(partyOutcomeNormaliser("email_domains.0", "other.example", saved, asMap)).toBe(false);
    expect(partyOutcomeNormaliser("legal_name", "A", saved, asMap)).toBeNull();
  });
});
