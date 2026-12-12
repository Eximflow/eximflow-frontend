import "@/components/ui/__tests__/helpers";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/messages/en/onboarding.json";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { problem, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { CLOSED_BATCH_ID, OPEN_BATCH_ID } from "@/lib/api/onboarding-import/fixtures";
import { proposalsMock, registerOnboardingImportMockOps, registerProposalsMockOps, useOnboardingImport } from "@/lib/api/onboarding-import";

const h = vi.hoisted(() => ({ perms: [] as string[] }));
const ALL = ["master:write", "settings:manage", "finance:write", "bank:reveal", "tenant:read"];

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/settings/data/onboarding-import",
}));
vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermissions: () => ({ permissions: h.perms, role: "owner", ready: true }) };
});

const { ReviewPanel } = await import("../review-panel");
const rv = en.onboardingImport.review;

vi.setConfig({ testTimeout: 30_000 });

function Harness({ id = OPEN_BATCH_ID }: { id?: string }) {
  const batch = useOnboardingImport(id);
  return batch.data ? <ReviewPanel batch={batch.data} /> : <div aria-busy="true" />;
}

async function readEverything(): Promise<void> {
  for (let i = 0; i < 2; i++) await callOp("list_onboarding_files", { path: { onboarding_import_id: OPEN_BATCH_ID } });
}
const rows = () => screen.queryAllByTestId("review-row");
const rowOf = (name: string) => rows().find((r) => within(r).queryByRole("button", { name: `Review ${name}` }))!;
const openRow = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name: `Review ${name}` }));
  return screen.findByRole("dialog");
};
const kindTab = (label: RegExp) => screen.getByRole("tab", { name: label });

beforeEach(() => {
  resetSetupMocks();
  registerOnboardingImportMockOps();
  registerProposalsMockOps();
  h.perms = [...ALL];
  setMockActor({ role: "owner" });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  setMockActor(null);
  registerOnboardingImportMockOps();
  registerProposalsMockOps();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("IMX-05 review: list (AC1)", () => {
  it("ac1_list_states_and_marking: skeleton, then rows by kind with seen-in, AI marking, counts and the duplicate badge; the list is asked for status=proposed and the kind", async () => {
    await readEverything();
    const asked: unknown[] = [];
    defineMockOp("list_onboarding_proposals", ({ path, query }) => {
      asked.push(query);
      return proposalsMock.list(path!.onboarding_import_id, query);
    });
    renderWithProviders(<Harness />);
    await screen.findByRole("tab", { name: "Parties 8 to review" });
    expect(document.querySelector("[aria-busy=true]")).toBeTruthy();
    await waitFor(() => expect(rows().length).toBe(8));
    expect(asked[0]).toMatchObject({ kind: "party", status: "proposed", limit: 50 });
    // kind segments with counts from proposals_by_kind
    expect(screen.getByRole("tab", { name: "Products 4 to review" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Bank accounts 1 to review" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Registrations 1 to review" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Number series 1 to review" })).toBeInTheDocument();
    // the order: most seen first
    expect(rows()[0]).toHaveTextContent("Northwind Trading GmbH");
    const north = rowOf("Northwind Trading GmbH");
    expect(north).toHaveTextContent("Seen in 14 files");
    expect(north).toHaveTextContent("Hamburg, Germany");
    expect(north.querySelector("[data-ai-mark]")).toBeTruthy();
    expect(north).toHaveTextContent("90% confident");
    expect(north).toHaveTextContent("1 warning");
    const alNoor = rowOf("Al Noor Trading LLC");
    expect(alNoor).toHaveTextContent("From your Tally export");
    expect(alNoor.querySelector("[data-ai-mark]")).toBeNull();
    expect(alNoor).toHaveTextContent("Possible duplicate");
    // the backend names the existing record (BE #1044): its name shows after the colon
    expect(alNoor).toHaveTextContent("Already in EximFlow: Al Noor Trading L.L.C.");
    expect(alNoor).not.toHaveTextContent("Unnamed record");
    expect(within(alNoor).getByRole("link", { name: "Open record" }).getAttribute("href")).toMatch(/^\/parties\//);
    expect(rowOf("Sunrise Foods")).toHaveTextContent("1 error");
    expect(rowOf("Pacific Rim Imports")).toHaveTextContent("Read from the document text");
    // other kind, other query
    fireEvent.click(kindTab(/Products 4/));
    await screen.findByRole("button", { name: "Review Cotton T-shirts" });
    expect(asked.at(-1)).toMatchObject({ kind: "product", status: "proposed" });
    // filters
    fireEvent.click(kindTab(/Parties 8/));
    await screen.findByRole("button", { name: "Review Sunrise Foods" });
    fireEvent.click(screen.getByRole("checkbox", { name: rv.filter.errors }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(asked.at(-1)).toMatchObject({ has_errors: true });
    fireEvent.click(screen.getByRole("checkbox", { name: rv.filter.errors }));
    fireEvent.click(screen.getByRole("checkbox", { name: rv.filter.duplicates }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toHaveTextContent("Al Noor Trading LLC");
    fireEvent.change(screen.getByLabelText(rv.filter.status), { target: { value: "created" } });
    expect(await screen.findByText(rv.emptyFiltered)).toBeInTheDocument();
  });

  it("ac1_list_states_and_marking: empty while files are read, empty when everything is decided, error with retry", async () => {
    const first = renderWithProviders(<Harness />);
    expect(await screen.findByText(rv.emptyReading)).toBeInTheDocument();
    expect(screen.getByText(en.onboardingImport.review.reading)).toBeInTheDocument();
    first.unmount();
    // a batch with nothing reading and nothing proposed
    const made = await callOp("create_onboarding_import", { body: { name: "Empty" } });
    renderWithProviders(<Harness id={made.id} />);
    expect(await screen.findByText(rv.emptyDone)).toBeInTheDocument();
    cleanup();
    // every proposal rejected: the kind stays, the To review list is empty
    await readEverything();
    const left = await callOp("list_onboarding_proposals", { path: { onboarding_import_id: OPEN_BATCH_ID }, query: { kind: "numbering_series" } });
    await callOp("reject_onboarding_proposal", { path: { onboarding_import_id: OPEN_BATCH_ID, proposal_id: left.items[0]!.id }, ifMatch: 'W/"1"' });
    renderWithProviders(<Harness />);
    fireEvent.click(await screen.findByRole("tab", { name: /Number series 0/ }));
    expect(await screen.findByText(rv.emptyDone)).toBeInTheDocument();
    cleanup();
    // failure then retry
    let fail = true;
    defineMockOp("list_onboarding_proposals", ({ path, query }) => {
      if (fail) throw problem(500, "The server is unavailable.");
      return proposalsMock.list(path!.onboarding_import_id, query);
    });
    renderWithProviders(<Harness />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    fail = false;
    fireEvent.click(retry);
    await screen.findByRole("button", { name: "Review Northwind Trading GmbH" });
  });
});

describe("IMX-05 review: detail and edit (AC2, AC3)", () => {
  it("null_label: a duplicate whose record has no label (gone, other workspace, empty name) shows the short form, in the row and the sheet", async () => {
    await readEverything();
    await proposalsMock.seed(OPEN_BATCH_ID, [{ kind: "party", values: { legal_name: "Nameless Duplicate Ltd", country: "AE" }, duplicate_of: { type: "party", id: "00000058-0000-4000-8000-000000000002", label: null }, occurrences: 99 }]);
    renderWithProviders(<Harness />);
    await screen.findByRole("button", { name: "Review Nameless Duplicate Ltd" });
    const row = rowOf("Nameless Duplicate Ltd");
    expect(row).toHaveTextContent("Already in EximFlow");
    expect(row.textContent).not.toMatch(/Already in EximFlow:/);
    const sheet = await openRow("Nameless Duplicate Ltd");
    expect(sheet).toHaveTextContent("Already in EximFlow");
    expect(sheet.textContent).not.toMatch(/Already in EximFlow:/);
  });

  it("ac2_detail_fields_and_evidence: every field of the kind with its value, field confidence, issues beside their fields and the quotes with Open file", async () => {
    await readEverything();
    renderWithProviders(<Harness />);
    const sheet = await openRow("Northwind Trading GmbH");
    for (const f of ["legal_name", "display_name", "roles", "country", "tax_id", "email", "city", "payment_terms_days", "default_incoterm_place", "notes"]) {
      expect(within(sheet).getByLabelText(rv.fields[f as keyof typeof rv.fields])).toBeInTheDocument();
    }
    expect(within(sheet).getByLabelText("Legal name")).toHaveValue("Northwind Trading GmbH");
    expect(within(sheet).getByLabelText("City")).toHaveValue("Hamburg");
    // 0.5 is under the 0.6 vision cap: highlighted
    expect(within(sheet).getByLabelText("City")).toHaveAttribute("data-low-confidence", "true");
    expect(within(sheet).getByLabelText("Legal name")).not.toHaveAttribute("data-low-confidence");
    expect(sheet).toHaveTextContent("50% confident");
    // the inferred value reads as a suggestion
    expect(sheet).toHaveTextContent(rv.issue.from_document_terms);
    // evidence
    const quotes = within(sheet).getAllByTestId("proposal-evidence");
    expect(quotes).toHaveLength(2);
    expect(quotes[0]).toHaveTextContent("INV-2025-118.pdf · page 1");
    expect(quotes[0]).toHaveTextContent("Northwind Trading GmbH");
    fireEvent.click(within(quotes[0]!).getByRole("button", { name: "Open file" }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    // a field in error shows its message beside it
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const second = await openRow("Sunrise Foods");
    expect(within(second).getByLabelText("Country")).toBeInvalid();
    expect(second).toHaveTextContent(rv.issue.required);
    expect(within(second).getByRole("button", { name: "Accept Sunrise Foods" })).toBeEnabled();
  });

  it("ac3_edit_errors_and_masked_read_only: save sends only changed fields, the toast comes after the 200, refusals show in words, masked bank fields are read-only", async () => {
    await readEverything();
    const sent: unknown[] = [];
    let refuse: ReturnType<typeof problem> | null = null;
    defineMockOp("edit_onboarding_proposal", (init) => {
      if (refuse) throw refuse;
      sent.push({ values: init.body?.values, ifMatch: init.ifMatch });
      return proposalsMock.edit(init.path!.onboarding_import_id, init.path!.proposal_id, init.body?.values, init.ifMatch);
    });
    renderWithProviders(<Harness />);
    const sheet = await openRow("Northwind Trading GmbH");
    const save = within(sheet).getByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled();
    fireEvent.change(within(sheet).getByLabelText("City"), { target: { value: "Bremen" } });
    fireEvent.change(within(sheet).getByLabelText("Email"), { target: { value: "" } });
    expect(within(sheet).getByRole("button", { name: "Accept Northwind Trading GmbH" })).toBeDisabled();
    expect(sheet).toHaveTextContent(rv.saveFirst);
    expect(screen.queryByText(rv.action.saved)).toBeNull();
    fireEvent.click(save);
    await screen.findByText(rv.action.saved);
    expect(sent).toEqual([{ values: { city: "Bremen", email: null }, ifMatch: 'W/"1"' }]);
    await waitFor(() => expect(within(screen.getByRole("dialog")).getByLabelText("City")).toHaveValue("Bremen"));
    expect(within(screen.getByRole("dialog")).getByLabelText("City")).not.toHaveAttribute("data-low-confidence");
    expect(screen.getByRole("dialog")).toHaveTextContent(rv.edited);
    // the reading's doubt about the old city is gone with the old city
    expect(screen.getByRole("dialog")).not.toHaveTextContent("50% confident");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // the row behind shows the saved value
    expect(rowOf("Northwind Trading GmbH")).toHaveTextContent("Bremen, Germany");

    await openRow("Northwind Trading GmbH");
    const refusals: [ReturnType<typeof problem>, string][] = [
      [problem(422, "x", { code: "field_unknown", details: { field: "colour" } }), rv.errors.field_unknown],
      [problem(422, "x", { code: "value_too_long", details: { field: "city" } }), rv.errors.value_too_long],
      [problem(409, "x", { code: "proposal_decided" }), rv.errors.proposal_decided],
      [problem(412, "x", { code: "version_mismatch" }), rv.errors.changed],
    ];
    for (const [err, words] of refusals) {
      refuse = err;
      fireEvent.change(within(screen.getByRole("dialog")).getByLabelText("City"), { target: { value: `Kiel ${words.length}` } });
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save changes" }));
      await waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("alert")).toHaveTextContent(words));
    }
    cleanup();

    // masked bank fields: read-only without bank:reveal, editable with it
    h.perms = ["master:write", "finance:write", "tenant:read"];
    setMockActor({ role: "admin" });
    renderWithProviders(<Harness />);
    fireEvent.click(await screen.findByRole("tab", { name: /Bank accounts/ }));
    const bank = await openRow("Main account");
    const number = within(bank).getByLabelText("Account number");
    expect(number).toHaveValue("•••• 3000");
    expect(number).toHaveAttribute("readonly");
    expect(within(bank).getByLabelText("IBAN")).toHaveAttribute("readonly");
    expect(within(bank).getByLabelText("SWIFT/BIC")).not.toHaveAttribute("readonly");
    expect(within(bank).getAllByTestId("proposal-evidence")[0]).toHaveTextContent("•••• 3000");
    fireEvent.change(within(bank).getByLabelText("Bank name"), { target: { value: "ICICI Bank" } });
    sent.length = 0;
    refuse = null;
    fireEvent.click(within(bank).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sent).toEqual([{ values: { bank_name: "ICICI Bank" }, ifMatch: 'W/"1"' }]));
    cleanup();
    h.perms = [...ALL];
    setMockActor({ role: "owner" });
    renderWithProviders(<Harness />);
    fireEvent.click(await screen.findByRole("tab", { name: /Bank accounts/ }));
    const open = await openRow("Main account");
    expect(within(open).getByLabelText("Account number")).toHaveValue("50100123453000");
    expect(within(open).getByLabelText("Account number")).not.toHaveAttribute("readonly");
  });
});

describe("IMX-05 review: accept, link, reject (AC4, AC5)", () => {
  it("ac4_duplicate_link_or_new: Accept creates and links to the record; a duplicate offers Link to existing and Add as new; invalid lists the field errors; Reject is final", async () => {
    await readEverything();
    const asNew: boolean[] = [];
    defineMockOp("accept_onboarding_proposal", (init) => {
      asNew.push(!!init.body?.as_new);
      return proposalsMock.accept(init.path!.onboarding_import_id, init.path!.proposal_id, init.body?.as_new, init.ifMatch);
    });
    renderWithProviders(<Harness />);
    await screen.findByRole("button", { name: "Review Northwind Trading GmbH" });
    // plain accept
    fireEvent.click(within(rowOf("Northwind Trading GmbH")).getByRole("button", { name: "Accept Northwind Trading GmbH" }));
    await waitFor(() => expect(rowOf("Northwind Trading GmbH")).toHaveTextContent("Created"));
    const link = within(rowOf("Northwind Trading GmbH")).getByRole("link", { name: "Open record" });
    expect(link.getAttribute("href")).toMatch(/^\/parties\//);
    expect(within(rowOf("Northwind Trading GmbH")).queryByRole("button", { name: /Accept|Reject/ })).toBeNull();
    // duplicate: link
    const dup = rowOf("Al Noor Trading LLC");
    expect(within(dup).queryByRole("button", { name: "Accept Al Noor Trading LLC" })).toBeNull();
    fireEvent.click(within(dup).getByRole("button", { name: "Link Al Noor Trading LLC to the existing record" }));
    await waitFor(() => expect(rowOf("Al Noor Trading LLC")).toHaveTextContent("Linked"));
    // duplicate: add as new
    const [seeded] = await proposalsMock.seed(OPEN_BATCH_ID, [{ kind: "party", values: { legal_name: "Al Noor Trading FZE", country: "AE" }, duplicate_of: { type: "party", id: "00000058-0000-4000-8000-000000000001", label: "Al Noor Trading LLC" }, occurrences: 6 }]);
    expect(seeded).toBeDefined();
    fireEvent.click(kindTab(/Products/));
    fireEvent.click(await screen.findByRole("tab", { name: /Parties/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add Al Noor Trading FZE as new" }));
    await waitFor(() => expect(rowOf("Al Noor Trading FZE")).toHaveTextContent("Created"));
    expect(asNew).toEqual([false, false, true]);
    // invalid
    fireEvent.click(within(rowOf("Sunrise Foods")).getByRole("button", { name: "Accept Sunrise Foods" }));
    await waitFor(() => expect(rowOf("Sunrise Foods")).toHaveTextContent("Fix 1 field before accepting: Country is missing."));
    // reject
    fireEvent.click(within(rowOf("Sunrise Foods")).getByRole("button", { name: "Reject Sunrise Foods" }));
    await waitFor(() => expect(rowOf("Sunrise Foods")).toHaveTextContent("Rejected"));
    // the batch's counts followed
    const batch = await callOp("get_onboarding_import", { path: { onboarding_import_id: OPEN_BATCH_ID } });
    expect(batch.proposals_by_kind.party).toMatchObject({ created: 2, linked: 1, rejected: 1 });
    await waitFor(() => expect(screen.getByRole("tab", { name: /Parties 5 to review/ })).toBeInTheDocument());
  });

  it("ac5_kind_permissions: Accept is disabled with the reason for kinds the person can't accept, a 403 kind_forbidden says the same, and without master:write there is no access", async () => {
    await readEverything();
    h.perms = ["master:write", "tenant:read"];
    setMockActor({ role: "admin" });
    renderWithProviders(<Harness />);
    fireEvent.click(await screen.findByRole("tab", { name: /Bank accounts/ }));
    const bank = await screen.findByRole("button", { name: "Review Main account" });
    expect(bank).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept Main account" })).toBeDisabled();
    expect(rowOf("Main account")).toHaveTextContent("Accepting bank accounts needs finance access");
    expect(screen.getByRole("button", { name: "Reject Main account" })).toBeEnabled();
    fireEvent.click(screen.getByRole("tab", { name: /Registrations/ }));
    await screen.findByRole("button", { name: "Review 27AAAPL1234C1Z5" });
    expect(screen.getByRole("button", { name: "Accept 27AAAPL1234C1Z5" })).toBeDisabled();
    expect(screen.getByText("Accepting registrations needs settings access")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Number series/ }));
    await screen.findByRole("button", { name: "Review invoice" });
    expect(screen.getByRole("button", { name: "Accept invoice" })).toBeDisabled();
    expect(screen.getByText("Accepting number series needs settings access")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Parties/ }));
    await screen.findByRole("button", { name: "Review Northwind Trading GmbH" });
    expect(screen.getByRole("button", { name: "Accept Northwind Trading GmbH" })).toBeEnabled();
    cleanup();

    // the UI thinks the person may, the server says no: the same sentence
    h.perms = [...ALL];
    defineMockOp("accept_onboarding_proposal", () => {
      throw problem(403, "You don't have permission to add bank account.", { code: "kind_forbidden", details: { kind: "company_bank_account", permission: "finance:write" } });
    });
    renderWithProviders(<Harness />);
    fireEvent.click(await screen.findByRole("tab", { name: /Bank accounts/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Accept Main account" }));
    await waitFor(() => expect(rowOf("Main account")).toHaveTextContent("Accepting bank accounts needs finance access"));
    cleanup();

    h.perms = ["tenant:read"];
    renderWithProviders(<Harness />);
    expect(await screen.findByText(en.onboardingImport.noAccess.title)).toBeInTheDocument();
    expect(screen.queryByTestId("review-row")).toBeNull();
  });
});

describe("IMX-05 review: refusals in words", () => {
  it("ac4_duplicate_link_or_new: a 422 duplicate_not_found says the existing record is gone; the reading note shows only when nothing is proposed yet", async () => {
    await readEverything();
    defineMockOp("accept_onboarding_proposal", () => {
      throw problem(422, "The existing record this matches isn't available any more.", { code: "duplicate_not_found" });
    });
    renderWithProviders(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "Link Al Noor Trading LLC to the existing record" }));
    await waitFor(() => expect(rowOf("Al Noor Trading LLC")).toHaveTextContent(rv.errors.duplicate_not_found));
    cleanup();
    // files still being read, one record proposed, a filter that matches nothing: no reading note under the empty list
    resetSetupMocks();
    registerOnboardingImportMockOps();
    registerProposalsMockOps();
    await proposalsMock.seed(OPEN_BATCH_ID, [{ kind: "party", values: { legal_name: "Only One", country: "AE" } }]);
    renderWithProviders(<Harness />);
    await screen.findByRole("button", { name: "Review Only One" });
    fireEvent.click(screen.getByRole("checkbox", { name: rv.filter.duplicates }));
    expect(await screen.findByText(rv.emptyFiltered)).toBeInTheDocument();
    expect(screen.queryByText(rv.reading)).toBeNull();
  });
});

describe("IMX-05 review: bulk (AC6)", () => {
  it("ac6_bulk_partial_results: one decide call in order, the summary counts, failed rows stay selected with their error", async () => {
    await readEverything();
    const calls: { decision?: string; ids?: string[]; as_new?: boolean }[] = [];
    defineMockOp("decide_onboarding_proposals", ({ path, body }) => {
      calls.push({ decision: body?.decision, ids: body?.ids, as_new: body?.as_new });
      return proposalsMock.decide(path!.onboarding_import_id, body);
    });
    renderWithProviders(<Harness />);
    await screen.findByRole("button", { name: "Review Northwind Trading GmbH" });
    for (const name of ["Northwind Trading GmbH", "Al Noor Trading LLC", "Sunrise Foods"]) fireEvent.click(screen.getByRole("checkbox", { name: `Select ${name}` }));
    const bar = screen.getByTestId("bulk-bar");
    expect(bar).toHaveTextContent("3 selected");
    fireEvent.click(within(bar).getByRole("button", { name: "Accept selected" }));
    await screen.findByTestId("bulk-summary");
    expect(screen.getByTestId("bulk-summary")).toHaveTextContent("1 created · 1 linked · 1 need fixing");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.decision).toBe("accept");
    expect(calls[0]!.as_new).toBe(false);
    expect(calls[0]!.ids).toHaveLength(3);
    expect(rowOf("Northwind Trading GmbH")).toHaveTextContent("Created");
    expect(rowOf("Al Noor Trading LLC")).toHaveTextContent("Linked");
    // the failed row keeps its checkbox, its selection and its error
    const failed = rowOf("Sunrise Foods");
    expect(failed).toHaveTextContent("Country is missing.");
    expect(within(failed).getByRole("checkbox", { name: "Select Sunrise Foods" })).toBeChecked();
    expect(within(screen.getByTestId("bulk-bar")).getByText("1 selected")).toBeInTheDocument();
    // reject what is left
    fireEvent.click(within(screen.getByTestId("bulk-bar")).getByRole("button", { name: "Reject selected" }));
    await waitFor(() => expect(screen.getByTestId("bulk-summary")).toHaveTextContent("1 rejected · 0 need fixing"));
    expect(calls[1]).toMatchObject({ decision: "reject", as_new: false });
    expect(rowOf("Sunrise Foods")).toHaveTextContent("Rejected");
  });

  it("ac6_bulk_partial_results: a row someone else already decided shows its decided state and leaves the selection", async () => {
    await readEverything();
    renderWithProviders(<Harness />);
    await screen.findByRole("button", { name: "Review Pacific Rim Imports" });
    const p = (await callOp("list_onboarding_proposals", { path: { onboarding_import_id: OPEN_BATCH_ID }, query: { kind: "party" } })).items.find((x) => x.values.legal_name === "Pacific Rim Imports")!;
    await callOp("reject_onboarding_proposal", { path: { onboarding_import_id: OPEN_BATCH_ID, proposal_id: p.id }, ifMatch: 'W/"1"' });
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Pacific Rim Imports" }));
    fireEvent.click(within(screen.getByTestId("bulk-bar")).getByRole("button", { name: "Accept selected" }));
    await waitFor(() => expect(rowOf("Pacific Rim Imports")).toHaveTextContent("Rejected"));
    expect(rowOf("Pacific Rim Imports")).toHaveTextContent(rv.errors.proposal_decided);
    expect(screen.getByTestId("bulk-summary")).toHaveTextContent("0 created · 0 linked · 1 need fixing");
    await waitFor(() => expect(screen.getByTestId("bulk-bar")).not.toHaveTextContent("selected"));
  });

  it("ac6_bulk_partial_results: Select all on this page, and the 201st row can't be ticked", async () => {
    await proposalsMock.seed(OPEN_BATCH_ID, Array.from({ length: 205 }, (_, i) => ({ kind: "party" as const, occurrences: 300 - i, values: { legal_name: `Bulk Buyer ${String(i).padStart(3, "0")}`, country: "AE" } })));
    renderWithProviders(<Harness />);
    await screen.findByRole("button", { name: "Review Bulk Buyer 000" });
    expect(rows()).toHaveLength(50);
    fireEvent.click(screen.getByRole("checkbox", { name: rv.bulk.selectAll }));
    expect(screen.getByTestId("bulk-bar")).toHaveTextContent("50 selected");
    for (let i = 0; i < 4; i++) {
      fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
      await waitFor(() => expect(rows().length).toBe(Math.min(205, 100 + i * 50)));
    }
    expect(rows()).toHaveLength(205);
    // 50 of 205 ticked is a partial selection: the header box ticks everything it may (200)
    fireEvent.click(screen.getByRole("checkbox", { name: rv.bulk.selectAll }));
    expect(screen.getByTestId("bulk-bar")).toHaveTextContent("200 selected");
    const last = screen.getByRole("checkbox", { name: "Select Bulk Buyer 204" });
    expect(last).toBeDisabled();
    expect(last).toHaveAccessibleDescription(rv.bulk.limit);
    expect(screen.getByRole("checkbox", { name: "Select Bulk Buyer 199" })).toBeChecked();
    fireEvent.click(within(screen.getByTestId("bulk-bar")).getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByTestId("bulk-bar")).toBeNull();
  });
});

describe("IMX-05 review: finished import (AC7)", () => {
  it("ac7_closed_is_read_only: no edit, accept, reject or bulk control; decided states still show; a 409 closed says so", async () => {
    renderWithProviders(<Harness id={CLOSED_BATCH_ID} />);
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    expect(screen.getByText(rv.errors.onboarding_import_closed)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Accept|Reject|Link|Add) / })).toBeNull();
    expect(screen.queryAllByRole("checkbox").filter((c) => c.getAttribute("aria-label")?.startsWith("Select "))).toHaveLength(0);
    expect(screen.queryByText(rv.bulk.selectAll)).toBeNull();
    // the sheet is read-only too
    const first = rows()[0]!;
    fireEvent.click(within(first).getByRole("button", { name: /^Review / }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(within(sheet).getByLabelText("Legal name")).toHaveAttribute("readonly");
    cleanup();

    // decided rows of an import that was finished after the decisions
    await readEverything();
    const [p] = (await callOp("list_onboarding_proposals", { path: { onboarding_import_id: OPEN_BATCH_ID }, query: { kind: "party" } })).items;
    await callOp("accept_onboarding_proposal", { path: { onboarding_import_id: OPEN_BATCH_ID, proposal_id: p!.id }, ifMatch: 'W/"1"', body: { as_new: false } });
    const batch = await callOp("get_onboarding_import", { path: { onboarding_import_id: OPEN_BATCH_ID } });
    await callOp("close_onboarding_import", { path: { onboarding_import_id: OPEN_BATCH_ID }, ifMatch: `W/"${batch.version}"` });
    renderWithProviders(<Harness />);
    await screen.findByText(rv.errors.onboarding_import_closed);
    fireEvent.change(await screen.findByLabelText(rv.filter.status), { target: { value: "created" } });
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toHaveTextContent("Created");
    expect(within(rows()[0]!).getByRole("link", { name: "Open record" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Accept|Reject) / })).toBeNull();
    cleanup();

    // finished while the screen was open: the 409 says so and the controls go away
    await resetAndRead();
    renderWithProviders(<Harness />);
    await screen.findByRole("button", { name: "Review Northwind Trading GmbH" });
    const open = await callOp("get_onboarding_import", { path: { onboarding_import_id: OPEN_BATCH_ID } });
    await callOp("close_onboarding_import", { path: { onboarding_import_id: OPEN_BATCH_ID }, ifMatch: `W/"${open.version}"` });
    await act(async () => {
      fireEvent.click(within(rowOf("Northwind Trading GmbH")).getByRole("button", { name: "Accept Northwind Trading GmbH" }));
    });
    await waitFor(() => expect(rowOf("Northwind Trading GmbH")).toHaveTextContent("This import is finished"));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Accept / })).toBeNull());
  });
});

async function resetAndRead() {
  cleanup();
  resetSetupMocks();
  registerOnboardingImportMockOps();
  registerProposalsMockOps();
  await readEverything();
}
