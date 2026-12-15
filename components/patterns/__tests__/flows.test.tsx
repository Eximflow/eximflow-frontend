import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, mockError } from "@/lib/api/core";
import { resetCommentsMock } from "@/lib/api/comments";
import { clausesToQuery } from "../list/filters";
import { ExportDialog } from "../export/export-dialog";
import { exportFiltersFrom } from "@/lib/api/exports";
import { resetImportsMock } from "@/lib/api/imports";
import { resetTasksMock } from "@/lib/api/tasks";
import { patternsT } from "../i18n";
import { CreateDrawer } from "../form/create";
import { packFields } from "../form/pack-form";
import { skippedRows } from "../import/result";
import { ImportWizard } from "../import/import-wizard";
import { CommentsPanel } from "../panels/comments";
import { HistoryList } from "../panels/history";
import { TasksPanel } from "../panels/tasks";
import { renderWithProviders } from "./utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/x", useSearchParams: () => new URLSearchParams() }));

describe("CreateDrawer (W-03)", () => {
  beforeEach(() => window.localStorage.clear());

  const fields = [
    { name: "full_name", label: "Name", type: "text" as const, required: true },
    { name: "email", label: "Email", type: "email" as const },
  ];

  it("keeps in-progress edits but drops discarded values when the same drawer opens again", async () => {
    const close = vi.fn();
    const drawer = (open: boolean) => <CreateDrawer open={open} onClose={close} noun="contact" fields={fields} create={vi.fn()} />;
    const view = renderWithProviders(drawer(true));
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: "Old contact" } });
    view.rerender(drawer(true));
    expect(screen.getByLabelText(/Name/)).toHaveValue("Old contact");
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    expect(close).toHaveBeenCalledOnce();
    view.rerender(drawer(false));
    view.rerender(drawer(true));
    expect(screen.getByLabelText(/Name/)).toHaveValue("");
  });

  it("validates, keeps one Idempotency-Key across a retry, and adds another keeping the context", async () => {
    const keys: string[] = [];
    let fail = true;
    const create = vi.fn(async (v: Record<string, unknown>, key: string) => {
      keys.push(key);
      if (fail) {
        fail = false;
        throw mockError(0, undefined, undefined, "Network error");
      }
      return { id: "c1", ref: String(v.full_name) };
    });
    renderWithProviders(<CreateDrawer open onClose={vi.fn()} noun="contact" fields={fields} initial={{ party_id: "p1" }} keepOnAnother={["party_id"]} create={create} />);
    fireEvent.click(screen.getByRole("button", { name: "Create contact" }));
    expect(await screen.findByText("Enter Name")).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: "Lena Vogel" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "not-an-email" } });
    fireEvent.click(screen.getByRole("button", { name: "Create contact" }));
    expect(await screen.findByText(/Enter an email like/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "lena@rhein.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Create and add another" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    // The network error is shown; the retry sends the same key.
    fireEvent.click(await screen.findByRole("button", { name: "Create and add another" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(keys[0]).toBe(keys[1]);
    expect(create.mock.calls[1][0]).toMatchObject({ party_id: "p1", full_name: "Lena Vogel" });
    // Ready for the next one: the name is cleared, the party is kept.
    await waitFor(() => expect(screen.getByLabelText(/Name/)).toHaveValue(""));
  });
});

describe("PackForm fields", () => {
  it("checks identifiers against the pack's formats, one per line for multiple values", () => {
    const [gstin, ad] = packFields(
      [
        { key: "GSTIN", label: "GSTIN", hint: "15 characters", kind: "text", required: true, multiple: false, onTradeDocuments: true, expires: false },
        { key: "AD_CODE", label: "AD code", hint: "14 digits", kind: "text", required: false, multiple: true, onTradeDocuments: false, expires: false },
      ],
      patternsT,
    );
    expect(gstin.required).toBe(true);
    expect(gstin.help).toContain("Printed on trade documents");
    expect(gstin.validateOnChange?.("27AAPFU0939F1ZW")).toBe(true);
    expect(gstin.validate!("27AAPFU0939F1ZW", {})).toMatch(/check character/);
    expect(gstin.validate!("27AAPFU0939F1ZV", {})).toBeNull();
    expect(gstin.validate!("27AAACM1234", {})).toMatch(/doesn't match the GSTIN format/);
    expect(ad.type).toBe("textarea");
    expect(ad.validate!("12345678901234\n98765432109876", {})).toBeNull();
    expect(ad.validate!("12345678901234\n123", {})).toMatch(/123 doesn't match/);
  });
});

describe("export filters", () => {
  it.each(["291631", "QA1215-SB"])("shows the submitted product search %s even without filter chips", (q) => {
    renderWithProviders(<ExportDialog open onClose={vi.fn()} resource="products" noun="products" query={{ q }} />);
    expect(screen.getByText("Filters applied:").parentElement).toHaveTextContent(`Search: ${q}`);
    expect(screen.queryByText(/No filters/)).toBeNull();
  });

  it("keeps the search alongside the other filters and clears it on reset", () => {
    const props = { open: true, onClose: vi.fn(), resource: "products" as const, noun: "products" };
    const view = renderWithProviders(<ExportDialog {...props} query={{ q: "QA" }} filterSummary={["Category is Chemicals"]} />);
    expect(screen.getByText("Filters applied:").parentElement).toHaveTextContent("Search: QA · Category is Chemicals");
    view.rerender(<ExportDialog {...props} />);
    expect(screen.getByText("No filters. All visible records (products) will be exported.")).toBeInTheDocument();
  });

  it.each(["29", "01"])("retains the exact product HS chapter %s alongside search", (chapter) => {
    const query = clausesToQuery([{ field: "hs_chapter", op: "eq", values: [chapter] }], []);
    expect(exportFiltersFrom({ ...query, q: "291631" })).toEqual({ q: "291631", hs_chapter: chapter, include_inactive: false });
  });

  it.each(["empty", "not_empty"] as const)("preserves HS chapter %s including explicit false", (op) => {
    const query = clausesToQuery([{ field: "hs_chapter", op, values: [] }], []);
    expect(exportFiltersFrom(query)).toEqual({ hs_chapter_empty: op === "empty", include_inactive: false });
  });

  it("keeps only what the export understands", () => {
    expect(exportFiltersFrom({ q: "noor", status: ["a", "b"], include_archived: true, sort: "-eta", value_min: "10" })).toEqual({ q: "noor", status: ["a", "b"], include_inactive: true });
  });
});

describe("Comments (W-08)", () => {
  afterEach(() => resetCommentsMock());
  it("mentions people with @ and posts with their ids", async () => {
    renderWithProviders(<CommentsPanel subject={{ type: "shipment", id: "s-mention" }} />);
    expect(await screen.findByText(/Proforma is out/)).toBeInTheDocument();
    const box = screen.getByRole("textbox", { name: "Write a comment" });
    fireEvent.change(box, { target: { value: "Please check @Kwa", selectionStart: 17 } });
    const option = await screen.findByRole("option", { name: /Kwame Mensah/ });
    fireEvent.mouseDown(option);
    expect(box).toHaveValue("Please check @Kwame Mensah ");
    fireEvent.change(box, { target: { value: "Please check @Kwame Mensah the LC" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(await screen.findByText("@Kwame Mensah", { selector: "span" }, { timeout: 3000 })).toBeInTheDocument();
    const page = await callOp("list_comments", { query: { subject_type: "shipment", subject_id: "s-mention" } });
    expect(page.items.find((c) => c.body.startsWith("Please check"))?.mentioned_user_ids).toEqual(["usr_demo_kwame"]);
  });
});

describe("Tasks", () => {
  afterEach(() => resetTasksMock());
  it("adds a task and marks one done", async () => {
    renderWithProviders(<TasksPanel subject={{ type: "shipment", id: "s-tasks" }} />);
    expect(await screen.findByText("Raise proforma invoice")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Add a task" }), { target: { value: "Book survey" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("Book survey")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Mark Raise proforma invoice done" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /2 done/ })).toBeInTheDocument());
  });
});

describe("History (W-06)", () => {
  it("filters AI changes and links to the run; masked values say so", async () => {
    renderWithProviders(<HistoryList subject={{ type: "sales_order", id: "so-hist" }} />);
    expect(await screen.findByText(/Document reading filled 3 fields/)).toBeInTheDocument();
    expect(screen.getAllByText("Hidden for your role").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("radio", { name: /AI/ }));
    expect(screen.queryByText(/changed 2 fields/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /See what the AI did/ })).toHaveAttribute("href", "/ai/activity/run_mock_7d21");
  });
});

describe("Import wizard (IMX-02)", () => {
  afterEach(() => resetImportsMock());
  it("waits for contact errors and refreshes both counts after a Tab correction", async () => {
    const form = new FormData();
    const file = new File(["Name,Company\nAlpha,\nBeta,\n"], "contacts.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: async () => "Name,Company\nAlpha,\nBeta,\n" });
    form.set("file", file);
    form.set("kind", "contacts");
    const uploaded = await callOp("upload", { form } as never);
    const job = await callOp("confirm_mapping", { path: { import_id: uploaded.id }, body: { columns: [{ column: 0, field: "contact_name" }, { column: 1, field: "legal_name" }] } });
    renderWithProviders(<ImportWizard closeHref="/settings/data" resume={job} />);
    expect(screen.queryByText("All rows look right.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    const grid = await screen.findByRole("grid");
    expect(screen.getByText("2 with problems")).toBeTruthy();
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    fireEvent.keyDown(grid, { key: "A" });
    const editor = screen.getByRole("textbox");
    fireEvent.change(editor, { target: { value: "Synthetic Buyer" } });
    fireEvent.keyDown(editor, { key: "Tab" });
    expect(await screen.findByText("1 ready")).toBeTruthy();
    expect(screen.getByText("1 with problems")).toBeTruthy();
    expect(await screen.findByText("1 row still has problems")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Skip the rest/ }));
    expect(screen.getByRole("button", { name: /Create 1 contact/ })).toBeEnabled();
  });
  it("offers both required parent keys and a party import correction for detected contacts", async () => {
    renderWithProviders(<ImportWizard closeHref="/settings/data" resume={{
      id: "detected", kind: "contacts", filename: "buyers.csv", headers: ["Name", "Country", "Role", "City", "Email"],
      mapping: { "0": "contact_name" }, proposal: [], row_count: 2, message: "", status: "mapping_proposed",
      created_at: "2026-12-13T12:00:00Z", completed_at: null,
      summary: { pending: 2, created: 0, duplicate: 0, skipped: 0, valid: 0, invalid: 0 },
    }} />);
    const field = await screen.findByRole("combobox", { name: "Field for Name" });
    expect(field).toHaveValue("contact_name");
    expect(field.querySelector('option[value="legal_name"]')).toBeTruthy();
    expect(field.querySelector('option[value="tax_id"]')).toBeTruthy();
    expect(screen.getByLabelText(/Upload · Parties/)).toBeEnabled();
  });

  it("goes from upload to created records, fixing rows on the way", async () => {
    const onDone = vi.fn();
    renderWithProviders(<ImportWizard kind="parties" closeHref="/parties" onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: "I have my file" }));
    fireEvent.click(screen.getByRole("button", { name: "Try a sample file" }));
    // Mapping: synonyms by name, and suggestions by AI.
    expect(await screen.findByText("Match the columns")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Field for Company" })).toHaveValue("legal_name");
    expect(screen.getAllByText(/Suggested by AI/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Check 8 rows/ }));
    // Fix rows: problems shown per cell.
    expect(await screen.findByText("Fix the rows with problems")).toBeInTheDocument();
    const grid = await screen.findByRole("grid");
    expect(within(grid).getAllByRole("row").length).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole("button", { name: /Skip the rest/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Create \d+ parties/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone.mock.calls[0][0].summary.created).toBeGreaterThan(0);
    expect(screen.getByText(/Created \d+ parties/)).toBeInTheDocument();
  });

  it.each([[9, 1, 0], [1, 0, 1], [1, 1, 0], [2, 0, 0]])("counts rejected and duplicate rows after %i creations", (created, invalid, duplicate) => {
    const summary = { created, invalid, duplicate, skipped: 0, pending: 0, valid: 0 };
    expect(skippedRows({ summary, row_count: created + invalid + duplicate })).toBe(invalid + duplicate);
  });
});
