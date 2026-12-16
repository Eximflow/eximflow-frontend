import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/reports/pending-documents",
  useSearchParams: () => new URLSearchParams(),
}));

const { ReportViewer } = await import("../report-viewer");

const col = (key: string, type: string, extra: Record<string, unknown> = {}) => ({ key, label: key, type, sortable: true, summable: false, ...extra });

const DOC_COLUMNS = [
  col("shipment_ref", "ref", { link_type: "shipment" }),
  col("document", "text"),
  col("status", "enum", { options: [{ code: "awaiting_countersign", label: "Awaiting counter-sign" }] }),
];

const definition = (key: string, columns: unknown[], groupBy: { key: string; label: string }[]) => ({
  key,
  title: key,
  description: "",
  screen: "RPT-05",
  columns,
  filters: [],
  group_by: groupBy,
  default_sort: "due_at",
  formats: ["csv"],
});

const AGEING_COLUMNS = [col("invoice_ref", "ref", { link_type: "invoice" }), col("customer", "text"), col("days_overdue", "integer")];

function data(key: string, over: Record<string, unknown>) {
  return {
    key,
    title: key,
    as_of: "2026-12-08",
    generated_at: "2026-12-08T09:30:00+05:30",
    time_zone: "Asia/Kolkata",
    base_currency: "INR",
    amounts_visible: true,
    costs_visible: true,
    columns: DOC_COLUMNS,
    filters: {},
    group_by: null,
    sort: "due_at",
    rows: [],
    next_cursor: null,
    groups: [],
    totals: { count: 0, values: {} },
    rates: [],
    missing_rates: [],
    notes: [],
    ...over,
  };
}

const row = (id: string, ref: string, group: string) => ({ id, group, links: { shipment_ref: `s-${id}` }, values: { shipment_ref: ref, document: "Bill of lading", status: "awaiting_countersign" } });
const block = (key: string, label: string) => ({ key, label, count: 1, values: {} });

const VISIBLE_AGEING = [
  ...AGEING_COLUMNS,
  ...["outstanding", "bucket_current", "bucket_1_30", "bucket_31_60", "bucket_61_90", "bucket_90_plus", "outstanding_base"].map((key) => col(key, "money", { currency: "INR", summable: true })),
  col("base_rate", "rate"),
  col("base_rate_date", "date"),
];

function stub(ageing?: { count: number; values: { outstanding_base?: unknown[] } }) {
  const columns = ageing ? VISIBLE_AGEING : AGEING_COLUMNS;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request) => {
      const url = new URL(typeof input === "string" ? input : input.url, "http://x");
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
      if (url.pathname.endsWith("/reports"))
        return json({
          base_currency: "INR",
          time_zone: "Asia/Kolkata",
          items: [
            definition("pending-documents", DOC_COLUMNS, [{ key: "shipment", label: "Shipment" }]),
            definition("receivables-ageing", columns, [{ key: "customer", label: "Customer" }]),
          ],
        });
      if (url.pathname.endsWith("/reports/pending-documents")) {
        const second = url.searchParams.get("cursor") === "next";
        return json(
          data("pending-documents", {
            group_by: "shipment",
            rows: [second ? row("2", "SHP-B", "sB") : row("1", "SHP-A", "sA")],
            next_cursor: second ? null : "next",
            groups: [second ? block("sB", "Group on page two") : block("sA", "Group on page one")],
            totals: { count: 2, values: {} },
            notes: ["Documents due in the next 7 days are included."],
            missing_rates: ["USD"],
          }),
        );
      }
      if (url.pathname.endsWith("/reports/receivables-ageing"))
        return json(
          data("receivables-ageing", {
            amounts_visible: !!ageing,
            columns,
            rows: ageing?.count === 0 ? [] : [{ id: "a", group: null, links: { invoice_ref: "i1" }, values: { invoice_ref: "INV-1", customer: "Acme", days_overdue: 12 } }],
            totals: ageing ?? { count: 1, values: {} },
          }),
        );
      return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
    }),
  );
}

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
  stub();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("report viewer in http mode (#21)", () => {
  it.each([
    { count: 0, values: {}, expected: "—" },
    { count: 3, values: {}, expected: "—" },
    { count: 3, values: { outstanding_base: [{ amount: "0.00", currency: "INR" }] }, expected: "0" },
    { count: 7, values: { outstanding_base: [{ amount: null, currency: "INR" }] }, expected: "—" },
    { count: 7, values: { outstanding_base: [{ amount: "125.00", currency: "INR" }] }, expected: "125" },
  ])("uses the invoice count and base outstanding for ageing ($count rows, $expected)", async ({ count, values, expected }) => {
    stub({ count, values });
    render(<Providers><ReportViewer reportKey="ageing" /></Providers>);
    const label = await screen.findByText("Total (base)");
    expect(label.nextElementSibling).toHaveTextContent(expected);
    expect(screen.getByText("Invoices").nextElementSibling).toHaveTextContent(String(count));
    expect(screen.queryByText("Hidden for your role")).toBeNull();
    expect(screen.queryByText(/columns hidden for your role/i)).toBeNull();
  });

  it("ac4_hidden_chip_no_amounts", async () => {
    render(
      <Providers>
        <ReportViewer reportKey="ageing" />
      </Providers>,
    );
    expect(await screen.findByText(/columns hidden for your role/i)).toBeInTheDocument();
    expect(await screen.findByText("INV-1")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("reports.facts.");
    expect(screen.getByText("Total (base)").nextElementSibling).toHaveTextContent("Hidden for your role");
    expect(screen.getByText("Invoices").nextElementSibling).toHaveTextContent("1");
    expect(screen.queryByText("Outstanding")).not.toBeInTheDocument();
    expect(screen.queryByText("0.00")).not.toBeInTheDocument();
  });

  it("ac5_notes_rates_groups_labels_absent", async () => {
    const { unmount } = render(
      <Providers>
        <ReportViewer reportKey="pending-documents" />
      </Providers>,
    );
    expect(await screen.findByText("Documents due in the next 7 days are included.")).toBeInTheDocument();
    expect(await screen.findByText(/No exchange rate for USD/)).toBeInTheDocument();
    expect(await screen.findByText("Group on page one")).toBeInTheDocument();
    expect(screen.queryByText("Group on page two")).not.toBeInTheDocument();
    // enum code without an i18n key: the server's label
    expect((await screen.findAllByText("Awaiting counter-sign")).length).toBeGreaterThan(0);

    fireEvent.click((await screen.findAllByRole("button", { name: "Show more rows" }))[0]);
    expect(await screen.findByText("Group on page two")).toBeInTheDocument();
    expect(screen.getByText("Group on page one")).toBeInTheDocument();
    unmount();

    render(
      <Providers>
        <ReportViewer reportKey="margin" />
      </Providers>,
    );
    expect(await screen.findByText("Not used in this workspace")).toBeInTheDocument();
  });
});
