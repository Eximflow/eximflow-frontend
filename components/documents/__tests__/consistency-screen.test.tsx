import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetMockGates } from "@/lib/api/me/mock";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, resetDocumentsMock, type ConsistencyRead } from "@/lib/api/documents";
import { ConsistencyScreen } from "../consistency-screen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/shipments/x/consistency",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const SHIPMENT = ids.shipment("EXP-0409");

beforeEach(() => {
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const renderScreen = (key: string = SHIPMENT) =>
  render(
    <Providers>
      <ConsistencyScreen shipmentId={key} />
    </Providers>,
  );

/** The synthetic view from the ticket: one unrecorded blocking finding on the BL draft, an export declaration not received yet. */
const VIEW: ConsistencyRead = {
  shipment_id: SHIPMENT,
  shipment_ref: "EXP-0409",
  computed_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  as_of: "2026-12-08",
  rules_source: "tenant",
  letter_of_credit_id: null,
  last_check_run_id: null,
  last_check_run_at: null,
  matrix_sha256: "9f2c",
  columns: [
    { source: "MASTER", kind: "master", label: "Master data", core: false, present: true, generated: false, locked: false },
    { source: "LC", kind: "letter_of_credit", label: "Letter of credit", core: true, present: true, generated: false, locked: false, record_ref: "LC-NB-2026-118" },
    { source: "BL_DRAFT", kind: "document", label: "BL draft", core: true, present: true, generated: false, locked: false, document_id: "b1", document_number: "MAEU-DRAFT-1" },
    { source: "EXPORT_DECL", kind: "customs_declaration", label: "Export declaration", core: true, present: false, generated: false, locked: false },
  ],
  rows: [
    {
      field_key: "consignee.text",
      label: "Consignee",
      status: "mismatch",
      severity: "blocking",
      cells: [
        { source: "MASTER", value: "TO ORDER OF NORDBANK AG", status: "ok", flags: [] },
        { source: "LC", value: "TO ORDER OF NORDBANK AG", status: "ok", flags: [{ rule_key: "lc.consignee", rule_name: "Consignee as the LC requires", severity: "blocking", role: "reference", explanation: "The LC asks for consignment to the bank's order." }] },
        {
          source: "BL_DRAFT",
          value: "Rhein Chemie GmbH",
          document_id: "b1",
          status: "mismatch",
          severity: "blocking",
          flags: [{ rule_key: "lc.consignee", rule_name: "Consignee as the LC requires", severity: "blocking", role: "subject", explanation: "Consignee on the BL draft reads Rhein Chemie GmbH.", discrepancy_id: null, decision: null }],
        },
        { source: "EXPORT_DECL", value: null, status: "empty", flags: [] },
      ],
    },
    {
      field_key: "goods.gross_weight_kg",
      label: "Gross weight (kg)",
      status: "ok",
      severity: null,
      cells: [
        { source: "MASTER", value: "18584", status: "ok", flags: [] },
        { source: "LC", value: null, status: "empty", flags: [] },
        { source: "BL_DRAFT", value: "18584", status: "ok", flags: [] },
        { source: "EXPORT_DECL", value: null, status: "empty", flags: [] },
      ],
    },
  ],
  summary: { fields: 2, mismatched_fields: 1, blocking: 1, warnings: 0, info: 0, unrecorded: 1, open_discrepancies: 0 },
};

describe("DOC-09 consistency screen", () => {
  it("AC3 shows summary, rule source and as-of", async () => {
    vi.spyOn(documentsApi, "consistency").mockResolvedValue(VIEW);
    renderScreen();
    expect(await screen.findByText("Your check rules")).toBeInTheDocument();
    expect(screen.getByText("differ")).toBeInTheDocument();
    expect(screen.getByText("agree")).toBeInTheDocument();
    expect(screen.getByText("As of 8 Dec 2026")).toBeInTheDocument();
    expect(screen.getByText(/Checked/)).toBeInTheDocument();
    expect(screen.getByText("1 finding not recorded yet: run the check to decide them.")).toBeInTheDocument();
  });

  it("AC3 names the starter rules and hides the unrecorded line when everything is recorded", async () => {
    vi.spyOn(documentsApi, "consistency").mockResolvedValue({ ...VIEW, rules_source: "starter", summary: { ...VIEW.summary, unrecorded: 0 } });
    renderScreen();
    expect(await screen.findByText("Starter rules")).toBeInTheDocument();
    expect(screen.queryByText(/not recorded yet/)).toBeNull();
  });

  it("AC4 renders the matrix, missing column and the selected row's findings", async () => {
    vi.spyOn(documentsApi, "consistency").mockResolvedValue(VIEW);
    renderScreen();
    const table = await screen.findByRole("table", { name: "Fields across the shipment's documents" });
    expect(within(table).getByText("Not received yet")).toBeInTheDocument();
    expect(within(table).getByText("MAEU-DRAFT-1")).toBeInTheDocument();
    const rows = within(table).getAllByRole("row");
    expect(within(rows[1]).getByText("Consignee")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Gross weight (kg)")).toBeInTheDocument();
    expect(within(table).getByText("Rhein Chemie GmbH").closest("td")).toHaveClass("bg-block-tint");
    expect(within(rows[2]).getAllByText("—").length).toBeGreaterThan(0);
    const detail = screen.getByRole("region", { name: "Consignee across the documents" });
    expect(within(detail).getByText("Compared with Letter of credit")).toBeInTheDocument();
    expect(within(detail).getByText("Consignee as the LC requires")).toBeInTheDocument();
    expect(within(detail).getByText("Consignee on the BL draft reads Rhein Chemie GmbH.")).toBeInTheDocument();
    expect(within(detail).getByText("Run the check to decide it.")).toBeInTheDocument();
  });

  it("AC4 on the EXP-0409 mock view selects the consignee row and offers Request correction on the recorded finding", async () => {
    renderScreen();
    const detail = await screen.findByRole("region", { name: "Consignee across the documents" });
    expect((await within(detail).findAllByRole("button", { name: /Request correction/ })).length).toBeGreaterThan(0);
    expect(screen.getByText("Starter rules")).toBeInTheDocument();
  });

  it("AC5 loading, error, empty and phone states", async () => {
    // loading
    vi.spyOn(documentsApi, "consistency").mockReturnValue(new Promise(() => {}));
    const first = renderScreen();
    expect(first.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    first.unmount();

    // error, with Retry
    vi.spyOn(documentsApi, "consistency").mockRejectedValue(mockError(503, "The service is down.", undefined, "Unavailable"));
    const second = renderScreen();
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument();
    second.unmount();

    // empty
    vi.spyOn(documentsApi, "consistency").mockResolvedValue({ ...VIEW, columns: VIEW.columns.slice(0, 1), rows: [], summary: { ...VIEW.summary, fields: 0, mismatched_fields: 0, unrecorded: 0 } });
    const third = renderScreen();
    expect(await screen.findByText("No documents to compare yet.")).toBeInTheDocument();
    third.unmount();

    // phone: a list, no table; the differing row shows its stated values and not the empty ones
    vi.spyOn(documentsApi, "consistency").mockResolvedValue(VIEW);
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 767px)", media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false }));
    renderScreen();
    const list = await screen.findByRole("list", { name: "Fields across the shipment's documents" });
    expect(screen.queryByRole("table")).toBeNull();
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(2));
    expect(within(list).getAllByText("Rhein Chemie GmbH").length).toBeGreaterThan(0);
    expect(within(list).queryByText("Export declaration")).toBeNull();
  });
});

describe("DOC-09 by shipment reference (#328)", () => {
  it("opens by reference: the reference resolves to the id before the view is asked for", async () => {
    const spy = vi.spyOn(documentsApi, "consistency");
    renderScreen("EXP-0409");
    expect(await screen.findByRole("table", { name: "Fields across the shipment's documents" })).toBeInTheDocument();
    expect(spy).toHaveBeenCalled();
    for (const [id] of spy.mock.calls) expect(id).not.toBe("EXP-0409");
  });

  it("opens by id", async () => {
    renderScreen(SHIPMENT);
    expect(await screen.findByRole("table", { name: "Fields across the shipment's documents" })).toBeInTheDocument();
  });

  it("shows not-found for a reference that matches no shipment", async () => {
    const spy = vi.spyOn(documentsApi, "consistency");
    renderScreen("EXP-9999");
    expect((await screen.findAllByText("This shipment doesn't exist or was removed")).length).toBeGreaterThan(0);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("DOC-09 by reference over http (#328)", () => {
  const UUID = "3f2b8c1e-5d4a-4b7e-9a10-6c2d8e4f1a77";
  afterEach(() => setApiMode(null));

  it("looks the reference up first and never sends it as the API path id", async () => {
    setApiMode("http");
    const paths: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const u = new URL(url);
        paths.push(`${init.method ?? "GET"} ${u.pathname}${u.search}`);
        const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
        if (u.pathname.endsWith("/lookup")) return json({ matches: [{ subject_type: "shipment", subject_id: UUID }] });
        if (u.pathname === `/api/v1/shipments/${UUID}/consistency`) return json({ ...VIEW, shipment_id: UUID });
        if (u.pathname.includes("EXP-0409")) return json({ detail: "not a uuid" }, 422);
        return json({ items: [], next_cursor: null });
      }),
    );
    renderScreen("EXP-0409");
    expect(await screen.findByRole("table", { name: "Fields across the shipment's documents" })).toBeInTheDocument();
    expect(paths[0]).toMatch(/^GET \/api\/v1\/lookup\?ref=EXP-0409$/);
    const consistency = paths.findIndex((p) => p.endsWith(`/shipments/${UUID}/consistency`));
    expect(consistency).toBeGreaterThan(0);
    expect(paths.filter((p) => p.includes("/shipments/EXP-0409"))).toEqual([]);
  });
});

describe("DOC-09 every documents demo reference opens (#328)", () => {
  it.each(["EXP-0409", "EXP-0415", "EXP-0430", "IMP-0107"])("%s resolves to a view", async (ref) => {
    renderScreen(ref);
    expect(await screen.findByRole("table", { name: "Fields across the shipment's documents" })).toBeInTheDocument();
  });
});

describe("DOC-09 review fixes", () => {
  const lcRow = (): ConsistencyRead => ({
    ...VIEW,
    rows: [
      {
        ...VIEW.rows[1],
        field_key: "goods.description",
        label: "Goods description",
        status: "mismatch",
        severity: "warning",
        cells: [
          { source: "MASTER", value: "Resin", status: "ok", flags: [] },
          { source: "LC", value: "Resin, grade A", status: "ok", flags: [{ rule_key: "lc.goods", rule_name: "Goods as the LC words them", severity: "warning", role: "lc", explanation: "The LC words the goods differently." }] },
          { source: "BL_DRAFT", value: "Resin", status: "mismatch", severity: "warning", flags: [{ rule_key: "lc.goods", rule_name: "Goods as the LC words them", severity: "warning", role: "subject", explanation: "Goods differ.", discrepancy_id: null, decision: null }] },
          { source: "EXPORT_DECL", value: null, status: "empty", flags: [] },
        ],
      },
    ],
    summary: { ...VIEW.summary, fields: 1, mismatched_fields: 1, blocking: 0, warnings: 1 },
  });

  it("compares with the cell carrying an lc flag when no reference flag exists", async () => {
    vi.spyOn(documentsApi, "consistency").mockResolvedValue(lcRow());
    renderScreen();
    const detail = await screen.findByRole("region", { name: "Goods description across the documents" });
    expect(within(detail).getByText("Compared with Letter of credit")).toBeInTheDocument();
  });

  it("shows a decided finding's card and doesn't list it as unrecorded", async () => {
    const view = lcRow();
    view.rows[0].cells[2].flags![0].discrepancy_id = "dx";
    view.rows[0].cells[2].flags![0].decision = "accepted";
    vi.spyOn(documentsApi, "consistency").mockResolvedValue(view);
    renderScreen();
    const detail = await screen.findByRole("region", { name: "Goods description across the documents" });
    expect(within(detail).queryByText("Run the check to decide it.")).toBeNull();
  });

  it("selects on arrival the first blocking or warning row of the sorted list, not the first in reading order", async () => {
    const view = lcRow();
    view.rows = [...view.rows, VIEW.rows[0]]; // a warning row first in reading order, the blocking consignee row after it
    vi.spyOn(documentsApi, "consistency").mockResolvedValue(view);
    renderScreen();
    expect(await screen.findByRole("region", { name: "Consignee across the documents" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Goods description across the documents" })).toBeNull();
  });
});

it("a lone gross weight is not a match, even with an ok status and zero mismatches", async () => {
  const gross = VIEW.rows[1];
  const cells = gross.cells.map((c) => c.source === "BL_DRAFT" ? { ...c, value: null, status: "empty" as const } : c);
  vi.spyOn(documentsApi, "consistency").mockResolvedValue({
    ...VIEW, rows: [{ ...gross, cells }], summary: { ...VIEW.summary, fields: 1, mismatched_fields: 0, blocking: 0, unrecorded: 0 },
  });
  renderScreen();
  const table = await screen.findByRole("table");
  fireEvent.click(within(table).getByText("Gross weight (kg)"));
  expect(await screen.findByText("No document to compare with.")).toBeInTheDocument();
  expect(screen.getByText("agree").previousElementSibling).toHaveTextContent("0");
  expect(screen.queryByText("Every document agrees.")).toBeNull();
  expect(screen.queryByText("Agrees")).toBeNull();
});

describe("06.20 gross weight only", () => {
  it.each(["BL", "BL_DRAFT"])("keeps the blocking %s cell distinct and its document reachable on desktop and phone", async (source) => {
    const columns = [
      ...VIEW.columns.slice(0, 2),
      ...["CI", "PL", source].map((key) => ({ ...VIEW.columns[2], source: key, label: key, document_id: key, document_number: key })),
      { ...VIEW.columns[3], present: true },
    ];
    const rows: ConsistencyRead["rows"] = VIEW.rows.map((row) => {
      const gross = row.field_key === "goods.gross_weight_kg";
      return {
        ...row,
        status: gross ? "mismatch" : "ok",
        severity: gross ? "blocking" : null,
        cells: columns.map((col) => {
          const changed = gross && col.source === source;
          return {
            source: col.source,
            document_id: col.document_id,
            value: gross ? (changed ? "17300" : "17250.5") : "Consignee A",
            status: changed ? "mismatch" : "ok",
            severity: changed ? "blocking" : null,
            flags: [],
          };
        }),
      };
    });
    vi.spyOn(documentsApi, "consistency").mockResolvedValue({ ...VIEW, columns, rows });
    const desktop = renderScreen();
    const table = within(await screen.findByRole("table"));
    const changed = table.getByRole("link", { name: "17300" });
    expect(changed).toHaveAttribute("href", `/documents/${source}`);
    expect(changed.closest("td")).toHaveClass("bg-block-tint", "text-block-ink");
    expect(table.getAllByText("17250.5")).toHaveLength(5);
    expect(changed.closest("tr")).not.toHaveClass("[&>*]:bg-action-tint/50");
    desktop.unmount();

    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 767px)", media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    renderScreen();
    const detail = within(await screen.findByRole("region", { name: "Gross weight (kg) across the documents" }));
    const link = detail.getByRole("link", { name: "17300" });
    expect(link).toHaveAttribute("href", `/documents/${source}`);
    expect(link.closest("dl")).not.toHaveClass("hidden");
    expect(screen.getAllByText("17300")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Consignee/ }));
    const agreed = within(screen.getByRole("region", { name: "Consignee across the documents" }));
    expect(agreed.getAllByText("Consignee A")[0].closest("dl")).not.toHaveClass("hidden");
  });
});
