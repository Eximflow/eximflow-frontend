import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { defineMockOp, setApiMode } from "@/lib/api/core";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { registrationsMock } from "@/lib/api/registrations";
import { workspaceApi } from "@/lib/api/workspace";
import { mockTenant } from "@/lib/api/workspace/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { applyCompanyAddressDraft, applyCompanyIdentityDraft, applyRegistrationDraft } from "../draft-adapters";

const nav = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => "/settings/company",
}));
const { CompanyScreen } = await import("../company/company-screen");
const { RegistrationsScreen } = await import("../registrations/registrations-screen");

beforeEach(() => {
  resetSetupMocks();
  resetDraftMock();
  nav.search = "";
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  resetMockGates();
  resetDraftMock();
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

type Req = { kind: string; subject?: unknown; source?: { document_id?: string; text?: string }; current?: Record<string, unknown> };
const field = (path: string, label: string, value: string, confidence = 0.95, extra: Record<string, unknown> = {}) => ({ path, label, value, display: null, confidence, reasoning: null, evidence: [{ kind: "text", quote: value, source_label: "Pasted text", verified: true }], ...extra });
const outcomes: { status: string; kept: string[]; changed: string[] }[] = [];
const RUN = { id: "88888888-8888-4888-8888-888888888888", model: "m", prompt_version: "x@1" };

function answer(kind: string, fields: unknown[], missing: unknown[] = []): Req[] {
  const seen: Req[] = [];
  outcomes.length = 0;
  defineMockOp("record_ai_draft_outcome", ({ body }) => {
    outcomes.push(body as never);
    return undefined as never;
  });
  defineMockOp("create_ai_draft", ({ body }) => {
    seen.push(structuredClone(body) as Req);
    return mockResponse({ draft_id: "77777777-7777-4777-8777-777777777777", kind, fields, missing, run: RUN } as never);
  });
  return seen;
}

const COMPANY_FIELDS = () => [
  field("legal_name", "Legal name", "Demo Harbour Spice Exports Private Limited", 0.97),
  field("trade_name", "Trade name", "Demo Harbour Spice", 0.93),
  field("registered_address.line1", "Address line 1", "Plot 14, GIDC Estate", 0.95),
  field("registered_address.city", "City", "Vadodara", 0.96),
];

async function sourceDialog(user = userEvent.setup()) {
  fireEvent.click(await screen.findByRole("button", { name: "Draft with AI" }));
  return { user, source: (await screen.findByText(/^Choose what to draft from/)).closest("dialog") as HTMLElement };
}
async function draftFromText(text = "Demo Harbour Spice Exports Private Limited, Plot 14, GIDC Estate, Vadodara") {
  const { user, source } = await sourceDialog();
  await user.click(within(source).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(source).getByLabelText("Text to draft from"), { target: { value: text } });
  fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
  return { user, source };
}
async function openIdentity(user = userEvent.setup()) {
  const view = render(<CompanyScreen />, { wrapper: Providers });
  await user.click(await screen.findByRole("button", { name: "Edit identity" }));
  const drawer = await screen.findByRole("dialog", { name: "Edit identity" });
  return { user, drawer, view };
}
const legal = () => screen.getByRole("textbox", { name: /^Legal name/ });
const trade = () => screen.getByRole("textbox", { name: /^Trade name/ });

describe("company profile draft", () => {
  it("ac2_company_profile_draft", async () => {
    const seen = answer("company_profile", COMPANY_FIELDS());
    const { user, drawer } = await openIdentity();
    await user.clear(legal());
    await user.clear(trade());
    expect(within(drawer).getAllByRole("button", { name: "Draft with AI" })).toHaveLength(1);
    await draftFromText();
    const use = await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    expect(seen).toHaveLength(1);
    // No subject; the pasted letterhead is the source; the address the company already has is sent so it isn't drafted again.
    expect(seen[0]).toMatchObject({ kind: "company_profile", source: { text: expect.stringContaining("Demo Harbour Spice") }, current: { registered_address: expect.objectContaining({ city: "Mumbai" }) } });
    expect(seen[0].subject).toBeUndefined();
    expect(seen[0].current).not.toHaveProperty("legal_name");
    for (const never of ["name", "country", "base_currency", "timezone", "trade_roles", "signatories"]) expect(seen[0].current).not.toHaveProperty(never);
    fireEvent.click(use);
    // The identity form takes the two names; the address rows belong to the address drawer and are not applied here.
    await waitFor(() => expect(legal()).toHaveValue("Demo Harbour Spice Exports Private Limited"));
    expect(trade()).toHaveValue("Demo Harbour Spice");
    expect(await screen.findByText("2 fields filled by AI")).toBeInTheDocument();
    expect(screen.getAllByText(/Suggested by AI/)).toHaveLength(2);
    // Retyping a drafted field takes its mark away.
    await user.type(trade(), "!");
    await waitFor(() => expect(screen.getAllByText(/Suggested by AI/)).toHaveLength(1));
    expect((await workspaceApi().get()).legal_name).toBe("Demo Exports Private Limited");
    expect(outcomes).toHaveLength(0);
    // Saving is the person's: it reports kept and changed.
    await user.type(legal(), " Ltd");
    await user.click(within(drawer).getByRole("button", { name: "Save Edit identity" }));
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect((await workspaceApi().get()).legal_name).toBe("Demo Harbour Spice Exports Private Limited Ltd");
    expect(outcomes[0]).toMatchObject({ status: "saved", kept: [], changed: expect.arrayContaining(["legal_name", "trade_name"]) });
  });

  it("rows that belong to the other drawer are announced, not silently dropped", async () => {
    // A company with no trade name: the address drawer's draft offers one it can't take.
    answer("company_profile", COMPANY_FIELDS());
    (mockTenant() as { trade_name: string | null }).trade_name = null;
    const user = userEvent.setup();
    render(<CompanyScreen />, { wrapper: Providers });
    await user.click(await screen.findByRole("button", { name: "Edit registered address" }));
    const drawer = await screen.findByRole("dialog", { name: "Edit registered address" });
    await user.clear(within(drawer).getByRole("textbox", { name: /^City/ }));
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    expect(await screen.findByText("1 field filled by AI")).toBeInTheDocument();
    expect(await screen.findByText(/Trade name: not applied here\. Open “Edit identity”/)).toBeInTheDocument();
  });

  it("the address drawer takes the address parts only", async () => {
    const seen = answer("company_profile", COMPANY_FIELDS());
    const user = userEvent.setup();
    render(<CompanyScreen />, { wrapper: Providers });
    await user.click(await screen.findByRole("button", { name: "Edit registered address" }));
    const drawer = await screen.findByRole("dialog", { name: "Edit registered address" });
    await user.clear(within(drawer).getByRole("textbox", { name: /^Street address/ }));
    await user.clear(within(drawer).getByRole("textbox", { name: /^City/ }));
    await draftFromText();
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(within(drawer).getByRole("textbox", { name: /^Street address/ })).toHaveValue("Plot 14, GIDC Estate"));
    expect(within(drawer).getByRole("textbox", { name: /^City/ })).toHaveValue("Vadodara");
    // The postal code the company already has is untouched, and the draft was told about it.
    expect(within(drawer).getByRole("textbox", { name: /^Postal code/ })).toHaveValue("400051");
    expect(seen[0].current).toMatchObject({ registered_address: { postal_code: "400051", region: "Maharashtra" }, legal_name: "Demo Exports Private Limited" });
    expect(await screen.findByText("2 fields filled by AI")).toBeInTheDocument();
    // Closing the drawer without saving reports the draft as discarded.
    await user.click(within(drawer).getByRole("button", { name: "Cancel" }));
    await user.click(await within(drawer).findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(outcomes).toEqual([expect.objectContaining({ status: "discarded", kept: [], changed: [] })]));
  });
});

describe("registration draft", () => {
  async function openDrawer(user = userEvent.setup()) {
    render(<RegistrationsScreen />, { wrapper: Providers });
    await user.click(await screen.findByRole("button", { name: "Add registration" }));
    return { user, drawer: await screen.findByRole("dialog", { name: "Add registration" }) };
  }

  it("ac3_registration_draft", async () => {
    const create = vi.spyOn(registrationsMock, "create");
    let doc = "";
    defineMockOp("record_ai_draft_outcome", ({ body }) => {
      outcomes.push(body as never);
      return undefined as never;
    });
    outcomes.length = 0;
    const seen: Req[] = [];
    defineMockOp("create_ai_draft", ({ body }) => {
      seen.push(structuredClone(body) as Req);
      doc = (body as Req).source?.document_id ?? "";
      return mockResponse({
        draft_id: "99999999-9999-4999-8999-999999999999",
        kind: "registration",
        fields: [field("type_code", "Registration type", "REX", 0.95), field("number", "Registration number", "INREX00000123", 0.96), field("country", "Country", "IN", 0.93), field("issuer", "Issuer", "Export Inspection Council", 0.9), field("valid_from", "Valid from", "2025-01-10", 0.9), { ...field("document_id", "Certificate", doc, 0.99), display: "Uploaded document" }],
        missing: [{ path: "valid_to", label: "Valid to", reason: "not_stated" }],
        run: RUN,
      } as never);
    });
    const { user, drawer } = await openDrawer();
    const { source } = await sourceDialog(user);
    await user.click(within(source).getByRole("combobox", { name: "A document" }));
    await user.type(within(source).getByRole("combobox", { name: "A document" }), "a");
    await user.click((await screen.findAllByRole("option"))[0]);
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    const use = await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    expect(seen[0]).toMatchObject({ kind: "registration", source: { document_id: expect.any(String) } });
    expect(seen[0].subject).toBeUndefined();
    // Never offered: the entity, the location, whether it prints.
    for (const never of ["entity_id", "location_id", "print_on_documents"]) expect(seen[0].current).not.toHaveProperty(never);
    fireEvent.click(use);
    await waitFor(() => expect(within(drawer).getByRole("textbox", { name: /^Number/ })).toHaveValue("INREX00000123"));
    expect(within(drawer).getByRole("combobox", { name: /^Type/ }).textContent).toContain("Registered Exporter (REX) number");
    expect(within(drawer).getByLabelText(/^Issued by/)).toHaveValue("Export Inspection Council");
    expect(within(drawer).getByLabelText(/^Valid from/)).toHaveValue("2025-01-10");
    expect(await screen.findByText("6 fields filled by AI")).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
    await user.click(within(drawer).getByRole("button", { name: "Add registration" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    // The certificate stays attached.
    expect(create.mock.calls[0][0]).toMatchObject({ type_code: "REX", number: "INREX00000123", country: "IN", issuer: "Export Inspection Council", valid_from: "2025-01-10", document_id: doc });
    await waitFor(() => expect(outcomes).toHaveLength(1));
    expect(outcomes[0]).toMatchObject({ status: "saved", changed: [] });
    expect(outcomes[0].kept).toEqual(expect.arrayContaining(["type_code", "number", "issuer", "valid_from"]));
  });

  it("a draft country with no type clears the type that no longer fits", async () => {
    answer("registration", [field("country", "Country", "AE")]);
    const { user, drawer } = await openDrawer();
    await user.click(within(drawer).getByRole("combobox", { name: /^Type/ }));
    await user.click((await screen.findAllByRole("option"))[0]);
    const before = within(drawer).getByRole("combobox", { name: /^Type/ }).textContent;
    expect(before).not.toMatch(/^\s*$/);
    await draftFromText("Certificate");
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(within(drawer).getByRole("combobox", { name: /^Type/ }).textContent).not.toBe(before));
  });

  it("shows the labels of the registration reasons", async () => {
    answer("registration", [], [
      { path: "type_code", label: "Registration type", reason: "registration_type_unknown" },
      { path: "number", label: "Registration number", reason: "registration_invalid" },
    ]);
    await openDrawer();
    await draftFromText("Certificate of registration");
    const review = (await screen.findByText("Registration type not recognised for this country")).closest("dialog") as HTMLElement;
    expect(within(review).getByText("Found, but the number fails the country’s check")).toBeInTheDocument();
  });

  it("ac4_gating_errors_and_blanks", async () => {
    // A typed number is sent in `current` and never overwritten; the country the drawer opened with is a default and may change.
    const seen = answer("registration", [field("number", "Registration number", "INREX00000123"), field("issuer", "Issuer", "Export Inspection Council"), field("country", "Country", "AE")]);
    const { user, drawer } = await openDrawer();
    await user.type(within(drawer).getByRole("textbox", { name: /^Number/ }), "MINE1");
    await draftFromText("Certificate");
    fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));
    await waitFor(() => expect(within(drawer).getByLabelText(/^Issued by/)).toHaveValue("Export Inspection Council"));
    expect(seen[0].current).toMatchObject({ number: "MINE1" });
    expect(seen[0].current).not.toHaveProperty("country");
    expect(within(drawer).getByRole("textbox", { name: /^Number/ })).toHaveValue("MINE1");
    expect(await screen.findByText("2 fields filled by AI")).toBeInTheDocument();
  });
});

describe("gating and errors (company and registration)", () => {
  it("ac4_gating_errors_and_blanks", async () => {
    // AI off: no button in the company drawer.
    answer("company_profile", COMPANY_FIELDS());
    setMockWorkspaceAi(false);
    const off = await openIdentity();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    off.view.unmount();
    resetMockGates();

    // A viewer can't edit the company and has no trade:write.
    setCurrentDemo("demo_viewer");
    const viewer = render(<CompanyScreen />, { wrapper: Providers });
    await screen.findByText(/Demo Exports Private Limited/);
    expect(screen.queryByRole("button", { name: "Edit identity" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    viewer.unmount();
    setCurrentDemo("demo_owner");

    // The kind is not listed yet.
    defineMockOp("list_ai_draft_kinds", () => mockResponse([{ kind: "party", label: "Party", fields: [] }]) as never);
    const unlisted = await openIdentity();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    unlisted.view.unmount();
    resetDraftMock();

    // The shared messages.
    await openIdentity();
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
});

describe("setup draft adapters", () => {
  const f = (path: string, value: string) => ({ path, label: path, value, confidence: 0.99, evidence: [] });
  it("the company takes names and address parts, never the rest", () => {
    const fields = [f("legal_name", "A Ltd"), f("trade_name", "A"), f("registered_address.line1", "Plot 1"), f("registered_address.country", "in"), f("name", "x"), f("base_currency", "INR"), f("timezone", "Asia/Kolkata")];
    expect(applyCompanyIdentityDraft(fields).values).toEqual({ legal_name: "A Ltd", trade_name: "A" });
    const a = applyCompanyAddressDraft(fields);
    expect(a.values).toEqual({ line1: "Plot 1", country: "IN" });
    expect(a.applied.map((x) => x.path)).toEqual(["registered_address.line1", "registered_address.country"]);
  });
  it("a registration puts the country first, keeps the certificate, ignores a bad date", () => {
    const r = applyRegistrationDraft([f("number", "0512345678"), f("valid_to", "soon"), f("valid_from", "2019-04-12"), f("type_code", "iec"), f("country", "in"), f("document_id", "d1"), f("entity_id", "e1"), f("print_on_documents", "true")]);
    expect(Object.keys(r.values)).toEqual(["country", "type_code", "number", "valid_from"]);
    expect(r.values).toMatchObject({ country: "IN", type_code: "IEC" });
    expect(r.documentId).toBe("d1");
    expect(r.applied.map((x) => x.path)).toEqual(["country", "type_code", "number", "valid_from", "document_id"]);
  });
});
