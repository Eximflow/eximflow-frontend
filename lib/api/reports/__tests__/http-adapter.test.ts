/** Reports on the backend report engine (ticket #21): list_reports, get_report, create_export, get_export. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { reportsHttp } from "../http";
import { fromBackendKey, toBackendKey } from "../adapt";
import { waitForReportExport } from "../hooks";

type Call = { url: string; method: string; body: unknown; headers: Headers };

function stubFetch(respond: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init?.headers) };
      calls.push(call);
      return new Response(JSON.stringify(respond(call)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const col = (key: string, type: string, extra: Record<string, unknown> = {}) => ({ key, label: key, type, sortable: true, summable: false, ...extra });

const AGEING_COLUMNS = [
  col("invoice_ref", "ref", { link_type: "invoice" }),
  col("customer", "text"),
  col("customer_country", "text"),
  col("currency", "text"),
  col("due_date", "date"),
  col("days_overdue", "integer"),
  col("outstanding", "money", { currency_column: "currency", summable: true, restricted: "amounts" }),
  col("outstanding_base", "money", { currency: "INR", summable: true, restricted: "amounts" }),
  col("share", "percent"),
  col("bucket", "enum", { options: [{ code: "31_60", label: "31–60 days" }] }),
];

const definition = (key: string, extra: Record<string, unknown> = {}) => ({
  key,
  title: key,
  description: "",
  screen: "RPT-06",
  columns: AGEING_COLUMNS,
  filters: [
    { key: "customer_id", label: "Customer", type: "party", multiple: false, parameter: false },
    { key: "supplier_id", label: "Supplier", type: "party", multiple: false, parameter: false },
    { key: "product_id", label: "Product", type: "product", multiple: false, parameter: false },
    { key: "shipment_id", label: "Shipment", type: "shipment", multiple: false, parameter: false },
    { key: "q", label: "Search", type: "text", multiple: false, parameter: false },
    { key: "rate_source", label: "Rate source", type: "enum", multiple: false, parameter: true, options: [{ code: "bank", label: "Bank" }] },
    { key: "due_date", label: "Due date", type: "date_range", multiple: false, parameter: false },
    { key: "overdue_only", label: "Overdue only", type: "flag", multiple: false, parameter: false },
    { key: "bucket", label: "Bucket", type: "enum", multiple: true, parameter: false, options: [{ code: "31_60", label: "31–60 days" }] },
  ],
  group_by: [{ key: "customer", label: "Customer" }],
  default_sort: "due_date",
  formats: ["csv", "xlsx", "pdf"],
  ...extra,
});

const BACKEND_KEYS = ["order-book", "shipment-register", "pending-documents", "receivables-ageing", "realisation-pending", "incentives-pending", "export-register", "lc", "sales"];

const reportData = (over: Record<string, unknown> = {}) => ({
  key: "receivables-ageing",
  title: "Receivables ageing",
  as_of: "2026-12-08",
  generated_at: "2026-12-08T09:30:00+05:30",
  time_zone: "Asia/Kolkata",
  base_currency: "INR",
  amounts_visible: true,
  costs_visible: false,
  columns: AGEING_COLUMNS,
  filters: { customer_id: "c1", overdue_only: true, q: "INV-2" },
  group_by: "customer",
  sort: "-outstanding",
  rows: [
    {
      id: "a1",
      group: "c1",
      links: { invoice_ref: "i9" },
      values: { invoice_ref: "INV-2026-0142", customer: "Hamburg Spice GmbH", currency: "USD", days_overdue: 41, outstanding: "12500.00", outstanding_base: null, share: "12.50", bucket: "31_60" },
    },
  ],
  next_cursor: "abc",
  groups: [{ key: "c1", label: "Hamburg Spice GmbH", count: 3, values: { outstanding: [{ amount: "18200.00", currency: "USD" }], outstanding_base: [{ amount: null, currency: "INR" }] } }],
  totals: { count: 41, values: { outstanding: [{ amount: "18200.00", currency: "USD" }, { amount: "4100.00", currency: "EUR" }], outstanding_base: [{ amount: null, currency: "INR" }], days_overdue: [{ amount: "7" }] } },
  rates: [{ currency: "EUR", rate: "90.12", rate_date: "2026-12-05", source: "manual", inverse: false }],
  missing_rates: ["USD"],
  notes: ["Base amounts are blank for currencies without a rate in the last 31 days."],
  ...over,
});

describe("reports over the report engine (#21)", () => {
  it("sorts sales by a visible column when amounts are hidden", async () => {
    stubFetch(() => ({ base_currency: "INR", time_zone: "Asia/Kolkata", items: [
      definition("sales", { default_sort: "-value_base", columns: [col("dimension", "text"), col("orders", "integer")] }),
    ] }));
    const cat = await reportsHttp.catalogue();
    expect(cat.items[0].default_sort).toBe("dimension");
  });

  it("ac1_catalogue_from_list_reports", async () => {
    const calls = stubFetch(() => ({ base_currency: "INR", time_zone: "Asia/Kolkata", items: [...BACKEND_KEYS.map((k) => definition(k)), definition("margin"), definition("tariff-lookup")] }));
    const cat = await reportsHttp.catalogue();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/api\/v1\/reports$/);
    expect(cat.items.map((i) => i.key)).toEqual(["order-book", "shipment-register", "pending-documents", "ageing", "realisation", "incentives", "export-register", "lc", "sales", "margin"]);
    // A report the frontend has no entry for is dropped; margin, freight and licences are listed when the server lists them.
    expect(cat.items.some((i) => i.key === ("tariff-lookup" as string))).toBe(false);
    const ageing = cat.items.find((i) => i.key === "ageing")!;
    expect(toBackendKey("ageing")).toBe("receivables-ageing");
    expect(fromBackendKey("incentives-pending")).toBe("incentives");
    expect(fromBackendKey("nope")).toBeNull();
    const types = Object.fromEntries(ageing.columns.map((c) => [c.key, c.type]));
    expect(types).toMatchObject({ invoice_ref: "ref", customer_country: "country", days_overdue: "days", outstanding: "money", outstanding_base: "money_base", share: "percent", bucket: "status" });
    expect(ageing.columns.find((c) => c.key === "outstanding")).toMatchObject({ aggregate: "sum", sensitivity: "finance" });
    expect(ageing.columns.find((c) => c.key === "bucket")).toMatchObject({ options: ["31_60"], option_labels: { "31_60": "31–60 days" } });
    expect(ageing.filters.map((f) => f.key)).toEqual(["customer_id", "supplier_id", "due_date", "overdue_only", "bucket"]);
    expect(ageing.filters.find((f) => f.key === "supplier_id")).toMatchObject({ type: "party", party_role: "supplier" });
    expect(ageing.filters.find((f) => f.key === "overdue_only")?.type).toBe("boolean");
    expect(ageing.filters.find((f) => f.key === "bucket")).toMatchObject({ type: "enum", multiple: true, options: ["31_60"] });
    expect(ageing).toMatchObject({ category: "money", phase: "C7", route: "/reports/ageing", default_sort: "due_date", available: true, hidden_columns: expect.arrayContaining(["bucket_current", "bucket_90_plus"]) });
    expect(ageing.chart).toMatchObject({ kind: "hbar", measure: "outstanding_base" });
  });

  it("ac2_run_request_shape", async () => {
    const calls = stubFetch(() => reportData());
    await reportsHttp.run("ageing", {
      filters: { customer_id: "c1", due_date: { from: "2026-11-01", to: "2026-11-30" }, overdue_only: true },
      q: "INV-2",
      group_by: "customer",
      sort: "-outstanding",
      limit: 500,
    });
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0].url, "http://x");
    expect(url.pathname).toBe("/api/v1/reports/receivables-ageing");
    expect(JSON.parse(url.searchParams.get("filters")!)).toEqual({ customer_id: "c1", due_date: { from: "2026-11-01", to: "2026-11-30" }, overdue_only: true, q: "INV-2" });
    expect(url.searchParams.get("group_by")).toBe("customer");
    expect(url.searchParams.get("sort")).toBe("-outstanding");
    expect(url.searchParams.get("limit")).toBe("200");
    expect(calls.some((c) => c.url.includes("/payments/ageing"))).toBe(false);

    calls.length = 0;
    await reportsHttp.run("lc", {});
    expect(new URL(calls[0].url, "http://x").searchParams.has("filters")).toBe(false);
  });

  it("ac3_result_mapping", async () => {
    stubFetch(() => reportData());
    const r = await reportsHttp.run("ageing", {});
    expect(r.key).toBe("ageing");
    expect(r.total_count).toBe(41);
    expect(r.applied_filters).toEqual({ customer_id: "c1", overdue_only: true });
    const row = r.rows[0];
    expect(row.cells.outstanding).toEqual({ amount: "12500.00", currency: "USD" });
    expect(row.cells.outstanding_base).toBeNull();
    expect(row.cells.share).toBe("0.125");
    expect(row.cells.days_overdue).toBe(41);
    expect(row.href).toBe("/payments/invoices/i9");
    expect(row.group_key).toBe("c1");
    expect(r.totals.outstanding).toEqual({ kind: "money", values: [{ amount: "18200.00", currency: "USD" }, { amount: "4100.00", currency: "EUR" }] });
    expect(r.totals.outstanding_base).toEqual({ kind: "money", values: [] });
    expect(r.totals.days_overdue).toEqual({ kind: "number", value: "7" });
    expect(r.groups[0]).toMatchObject({ key: "c1", label: "Hamburg Spice GmbH", count: 3 });
    expect(r.groups[0].totals.outstanding_base).toEqual({ kind: "money", values: [] });
    expect(r.notes).toEqual(["Base amounts are blank for currencies without a rate in the last 31 days."]);
    expect(r.missing_rates).toEqual(["USD"]);
    expect(r.rates[0]).toMatchObject({ currency: "EUR", rate: "90.12" });
    expect(r.next_cursor).toBe("abc");
  });

  it("ac4_hidden_for_role", async () => {
    const visible = AGEING_COLUMNS.filter((c) => !["outstanding", "outstanding_base"].includes(c.key));
    stubFetch(() => reportData({ amounts_visible: false, columns: visible, rows: [], totals: { count: 0, values: {} }, groups: [] }));
    const r = await reportsHttp.run("ageing", {});
    expect(r.hidden_columns).toEqual(["outstanding", "bucket_current", "bucket_1_30", "bucket_31_60", "bucket_61_90", "bucket_90_plus", "outstanding_base", "base_rate", "base_rate_date"]);
    expect(r.hidden_columns).toHaveLength(9);
    expect(r.columns.some((c) => c.key === "outstanding")).toBe(false);
  });

  it("ac6_export_body_and_poll", async () => {
    let polls = 0;
    const calls = stubFetch((c) => {
      if (c.method === "POST") return { id: "e1", status: "queued", report: "receivables-ageing", format: "pdf", resource: "report", columns: [], filters: {} };
      polls += 1;
      return { id: "e1", status: polls < 2 ? "running" : "ready", report: "receivables-ageing", format: "pdf", resource: "report", columns: [], filters: {}, download_url: "https://files/x.pdf" };
    });
    const job = await reportsHttp.startExport(
      { report: "ageing", format: "pdf", query: { filters: { customer_id: "c1" }, q: "INV", group_by: "customer", sort: "-outstanding" }, columns: ["invoice_ref"], saved_view_id: "v1" },
      { idempotencyKey: "k-1" },
    );
    expect(job.report).toBe("ageing");
    const post = calls[0];
    expect(post.url).toMatch(/\/api\/v1\/exports$/);
    expect(post.body).toEqual({ report: "receivables-ageing", format: "pdf", filters: { customer_id: "c1", q: "INV" }, group_by: "customer", sort: "-outstanding", columns: ["invoice_ref"] });
    expect(post.headers.get("Idempotency-Key")).toBe("k-1");
    expect(JSON.stringify(post.body)).not.toContain("saved_view_id");
    const done = await waitForReportExport("e1", { intervalMs: 1 });
    expect(done.status).toBe("ready");
    expect(done.download_url).toBe("https://files/x.pdf");
    expect(polls).toBe(2);
    expect(calls[1].url).toMatch(/\/api\/v1\/exports\/e1$/);
  });

  it("q and rate_source go only to reports that define them", async () => {
    const calls = stubFetch(() => reportData({ key: "lc" }));
    const params = (i: number) => JSON.parse(new URL(calls[i].url, "http://x").searchParams.get("filters") ?? "{}");
    await reportsHttp.run("lc", { q: "x", rate_source: "bank", filters: { status: "open" } });
    expect(params(0)).toEqual({ status: "open", q: "x" });
    await reportsHttp.run("order-book", { q: "x", rate_source: "bank" });
    expect(params(1)).toEqual({ q: "x" });
    await reportsHttp.run("ageing", { q: "x", rate_source: "bank" });
    expect(params(2)).toEqual({ q: "x", rate_source: "bank" });
    await reportsHttp.run("sales", { q: "x" });
    expect(params(3)).toEqual({ q: "x" });
    stubFetch(() => ({ id: "e", status: "queued", report: "lc", format: "csv", resource: "report", columns: [], filters: {} }));
    const spy = vi.mocked(fetch);
    await reportsHttp.startExport({ report: "lc", format: "csv", query: { q: "x", rate_source: "bank" } });
    expect(JSON.parse(String(spy.mock.calls[0][1]?.body)).filters).toEqual({ q: "x" });
  });

  it("a money column with no currency source renders the amount without a code, never \"null\"", async () => {
    stubFetch(() => reportData({ columns: [col("amt", "money"), col("amt2", "money", { currency_column: "cur" }), col("cur", "text")], rows: [{ id: "r", links: {}, values: { amt: "5.00", amt2: "7.00", cur: null } }], totals: { count: 1, values: {} }, groups: [] }));
    const r = await reportsHttp.run("ageing", {});
    expect(r.columns.find((c) => c.key === "amt")?.type).toBe("number");
    expect(r.rows[0].cells.amt).toBe("5.00");
    expect(r.rows[0].cells.amt2).toBeNull();
    expect(JSON.stringify(r.rows[0].cells)).not.toContain("null\"");
    expect(JSON.stringify(r.rows[0].cells.amt)).not.toMatch(/currency/);
  });

  it("failed export error and 422 too_many_rows reach the failure callback", async () => {
    const { useReportExport } = await import("../hooks");
    const { renderHook } = await import("@testing-library/react");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { createElement } = await import("react");
    const wrapper = ({ children }: { children: React.ReactNode }) => createElement(QueryClientProvider, { client: new QueryClient() }, children);
    const req = { report: "ageing" as const, format: "pdf" as const, query: {} };

    stubFetch((c) =>
      c.method === "POST"
        ? { id: "e1", status: "queued", report: "receivables-ageing", format: "pdf", resource: "report", columns: [], filters: {} }
        : { id: "e1", status: "failed", error: "Renderer crashed", report: "receivables-ageing", format: "pdf", resource: "report", columns: [], filters: {} },
    );
    const failed = vi.fn();
    const { result } = renderHook(() => useReportExport({ intervalMs: 1 }), { wrapper });
    await result.current(req, { onFailed: failed });
    expect(failed).toHaveBeenCalledWith("Renderer crashed");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ title: "Too many rows", status: 422, detail: "PDF exports are limited to 2,000 rows.", code: "too_many_rows", rows: 5000, limit: 2000 }), { status: 422, headers: { "content-type": "application/problem+json" } })),
    );
    const failed2 = vi.fn();
    await result.current(req, { onFailed: failed2 });
    expect(failed2).toHaveBeenCalledTimes(1);
    expect(String(failed2.mock.calls[0][0])).toContain("2,000 rows");
  });
});
