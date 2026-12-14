/** The five P1 reports (LC register, sales, margin, freight, licences) match the backend's report catalogue (ticket #159). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ROLE_PERMISSIONS } from "@/lib/permissions-map";
import backend from "./fixtures/p1-backend-catalogue.json";
import { fromBackendKey, toBackendKey, toCatalogue, toCatalogueEntry, toReportResult } from "../adapt";
import { REPORTS, reportDefinition } from "../catalogue";
import { codeTone } from "@/components/reports/context";
import { reportsHttp } from "../http";
import { reportsMock, reportsMockApi } from "../mock";
import type { ReportKey } from "../types";

// Taken from the backend's own definitions (app/core/reports.py via definition_read, India pack): GET /reports items.
type ServerDef = (typeof backend)[number];
const SERVER = backend as ServerDef[];
const KEYS = ["lc", "sales", "margin", "freight", "licences"] as const;
// Filters the report bar doesn't draw (the viewer sends them itself, or the server sets them from group_by).
const NOT_DRAWN = new Set(["q", "rate_source", "dimension"]);

const server = (key: string) => SERVER.find((d) => d.key === key)!;
const fe = (key: string) => reportDefinition(key)!;

type Call = { url: string; method: string };
function stubFetch(respond: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const call = { url: typeof input === "string" ? input : input.url, method: (init?.method ?? "GET").toUpperCase() };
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
  vi.unstubAllGlobals();
});

describe("P1 reports match the backend catalogue (#159)", () => {
  it.each(KEYS)("ac1_p1_entries_match_backend_catalogue: %s", (key) => {
    const s = server(key);
    const f = fe(key);
    expect(f.screen).toBe(s.screen);
    expect(f.columns.map((c) => c.key)).toEqual(s.columns.map((c) => c.key));
    expect(f.filters.map((x) => x.key)).toEqual(s.filters.filter((x) => !NOT_DRAWN.has(x.key)).map((x) => x.key));
    expect(f.group_by.map((x) => x.key)).toEqual(s.group_by.map((x) => x.key));
    expect(f.default_sort).toBe(s.default_sort);
    for (const sc of s.columns) {
      const c = f.columns.find((x) => x.key === sc.key)!;
      expect(c.sortable, `${key}.${sc.key} sortable`).toBe(sc.sortable);
      expect(c.aggregate === "sum", `${key}.${sc.key} summable`).toBe(sc.summable);
      expect(c.sensitivity ?? null, `${key}.${sc.key} sensitivity`).toBe(sc.restricted === "amounts" ? "finance" : sc.restricted === "costs" ? "cost" : null);
      // Licence types are the home pack's programmes: the static entry holds every pack's, the mock narrows them (below).
      const packTyped = key === "licences" && sc.key === "type";
      if (sc.options?.length) expect(c.options, `${key}.${sc.key} options`).toEqual(packTyped ? expect.arrayContaining(sc.options.map((o) => o.code)) : sc.options.map((o) => o.code));
    }
    for (const sf of s.filters.filter((x) => !NOT_DRAWN.has(x.key))) {
      const x = f.filters.find((y) => y.key === sf.key)!;
      expect(!!x.multiple, `${key}.${sf.key} multiple`).toBe(sf.multiple);
      const packTyped = key === "licences" && sf.key === "type";
      if (sf.options?.length) expect(x.options, `${key}.${sf.key} options`).toEqual(packTyped ? expect.arrayContaining(sf.options.map((o) => o.code)) : sf.options.map((o) => o.code));
    }
  });

  it("ac1_defaults: sales groups by product, the others by nothing", () => {
    expect(fe("sales").default_group_by).toBe("product");
    for (const k of ["lc", "margin", "freight", "licences"]) expect(fe(k).default_group_by).toBeNull();
  });

  it("ac1_adapter_reads_the_backend_definitions: every key, filter and group survives toCatalogueEntry", () => {
    const cat = toCatalogue({ base_currency: "INR", time_zone: "Asia/Kolkata", items: SERVER } as never);
    expect(cat.items.map((i) => i.key)).toEqual([...KEYS]);
    for (const e of cat.items) {
      const s = server(e.key);
      expect(e.columns.map((c) => c.key)).toEqual(s.columns.map((c) => c.key));
      expect(e.group_by.map((g) => g.key)).toEqual(s.group_by.map((g) => g.key));
      expect(e.filters.map((x) => x.key)).toEqual(s.filters.filter((x) => !NOT_DRAWN.has(x.key)).map((x) => x.key));
      expect(e.default_sort).toBe(s.default_sort);
      expect(e.route).toBe(`/reports/${e.key}`);
    }
    expect(cat.items.find((i) => i.key === "sales")!.default_group_by).toBe("product");
    expect(cat.items.find((i) => i.key === "freight")!.default_group_by).toBeNull();
    for (const k of KEYS) expect(toBackendKey(k as ReportKey)).toBe(k);
    expect(fromBackendKey("licences")).toBe("licences");
  });

  it("ac2_http_runs_each_report_through_get_report", async () => {
    const calls = stubFetch((c) => {
      const key = /\/reports\/([a-z-]+)/.exec(c.url)![1];
      return { ...resultFor(key, []), rows: [] };
    });
    for (const key of KEYS) await reportsHttp.run(key, key === "sales" ? { group_by: "product" } : {});
    expect(calls.map((c) => c.url.replace(/^.*\/api\/v1/, ""))).toEqual(["/reports/lc", "/reports/sales?group_by=product", "/reports/margin", "/reports/freight", "/reports/licences"]);
    // The search box must narrow each report through the server, including aggregate totals.
    calls.length = 0;
    for (const key of KEYS) await reportsHttp.run(key, { q: "x" });
    for (const { url } of calls) {
      expect(JSON.parse(new URL(url, "http://x").searchParams.get("filters") ?? "{}")).toEqual({ q: "x" });
    }
  });

  it("ac3_cost_columns_absent: margin and freight without cost visibility list the columns as hidden and carry no zeros", () => {
    for (const [key, hidden] of [
      ["margin", ["revenue_base", "costed_cost_base", "costed_margin", "actual_cost_base", "actual_margin", "variance_base", "variance_driver"]],
      ["freight", ["freight_base", "local_base", "per_teu_base"]],
    ] as const) {
      const r = toReportResult(resultFor(key, hidden) as never);
      expect(r.hidden_columns).toEqual(hidden);
      for (const h of hidden) {
        expect(r.columns.map((c) => c.key)).not.toContain(h);
        expect(r.rows.every((row) => !(h in row.cells))).toBe(true);
        expect(r.totals).not.toHaveProperty(h);
      }
      expect(r.rows.length).toBeGreaterThan(0);
    }
    // The catalogue entry says the same, so the viewer shows "Hidden for your role" and not a gap.
    const entry = toCatalogueEntry({ ...server("freight"), columns: server("freight").columns.filter((c) => c.restricted !== "costs") } as never)!;
    expect(entry.hidden_columns).toEqual(["freight_base", "local_base", "per_teu_base"]);
  });

  it("ac3_mock: a viewer's margin and freight carry no cost columns", async () => {
    setApiMode(null);
    reportsMock.configure({ permissions: ROLE_PERMISSIONS.viewer });
    const m = await reportsMockApi.run("margin", {});
    expect(m.columns.map((c) => c.key)).toEqual(["shipment", "buyer", "etd"]);
    expect(m.hidden_columns).toContain("variance_base");
    const fr = await reportsMockApi.run("freight", {});
    expect(fr.columns.map((c) => c.key)).not.toContain("freight_base");
    expect(fr.rows.every((row) => !("freight_base" in row.cells))).toBe(true);
  });

  it("ac4_licences_not_available: absent from the server's catalogue means no entry (the viewer shows the not-available state)", async () => {
    const withoutLicences = SERVER.filter((d) => d.key !== "licences");
    stubFetch(() => ({ base_currency: "INR", time_zone: "Asia/Kolkata", items: withoutLicences }));
    const cat = await reportsHttp.catalogue();
    expect(cat.items.map((i) => i.key)).toEqual(["lc", "sales", "margin", "freight"]);
    expect(cat.items.find((i) => i.key === "licences")).toBeUndefined();
  });

  it("ac1_mock_licence_types_are_the_home_packs_programmes", async () => {
    setApiMode(null);
    reportsMock.configure({ permissions: ROLE_PERMISSIONS.owner, enabledPacks: ["IN"] });
    const cat = await reportsMockApi.catalogue();
    const lic = cat.items.find((i) => i.key === "licences")!;
    const want = server("licences").columns.find((c) => c.key === "type")!.options!.map((o) => o.code);
    expect(lic.columns.find((c) => c.key === "type")!.options).toEqual(want);
    expect(lic.filters.find((x) => x.key === "type")!.options).toEqual(want);
  });

  it("ac5_mock_keeps_working_for_all_five with the backend's values", async () => {
    setApiMode(null);
    reportsMock.configure({ permissions: ROLE_PERMISSIONS.owner, enabledPacks: ["IN"] });
    for (const key of KEYS) {
      const r = await reportsMockApi.run(key, {});
      expect(r.rows.length, key).toBeGreaterThan(0);
    }
    const lc = await reportsMockApi.run("lc", {});
    const lcCodes = new Set(fe("lc").columns.find((c) => c.key === "status")!.options);
    expect(lc.rows.every((r) => lcCodes.has(String(r.cells.status)))).toBe(true);
    const lic = await reportsMockApi.run("licences", {});
    const types = new Set(Object.keys(INDIA_TYPES));
    expect(lic.rows.every((r) => types.has(String(r.cells.type)) && ["active", "obligation_fulfilled", "closed"].includes(String(r.cells.status)))).toBe(true);
    const sales = await reportsMockApi.run("sales", { group_by: "category" });
    const cats = new Set(fe("sales").filters.find((x) => x.key === "category")!.options);
    expect(sales.rows.every((r) => cats.has(String(r.cells.dimension)))).toBe(true);
    expect(REPORTS.filter((r) => r.phase === "P1").map((r) => r.key)).toEqual([...KEYS]);
  });
});

const INDIA_TYPES = Object.fromEntries(server("licences").columns.find((c) => c.key === "type")!.options!.map((o) => [o.code, o.label]));

/** A `get_report` body for a report with the given columns absent (as the server leaves out what the caller can't see). */
function resultFor(key: string, absent: readonly string[]) {
  const s = server(key);
  const columns = s.columns.filter((c) => !absent.includes(c.key));
  const values: Record<string, unknown> = {};
  for (const c of columns) values[c.key] = c.type === "money" ? "10.00" : c.type === "integer" ? 1 : c.type === "date" ? "2026-12-01" : c.type === "boolean" ? true : c.type === "percent" ? "12.5" : c.type === "quantity" ? "5" : c.type === "enum" ? (c.options?.[0]?.code ?? "x") : "x";
  const money = Object.fromEntries(columns.filter((c) => c.summable).map((c) => [c.key, [{ amount: "10.00", currency: "INR" }]]));
  return {
    key,
    title: s.title,
    as_of: "2026-12-08",
    generated_at: "2026-12-08T09:30:00+05:30",
    time_zone: "Asia/Kolkata",
    base_currency: "INR",
    amounts_visible: true,
    costs_visible: absent.length === 0,
    columns,
    filters: {},
    group_by: null,
    sort: s.default_sort,
    rows: [{ id: "r1", group: null, links: {}, values }],
    next_cursor: null,
    groups: [],
    totals: { count: 1, values: money },
    rates: [],
    missing_rates: [],
    notes: [],
  };
}

describe("P1 review round (#159)", () => {
  const owner = () => reportsMock.configure({ permissions: ROLE_PERMISSIONS.owner, enabledPacks: ["IN", "US", "EU", "AE"] });

  it("b2_licences_follow_the_home_pack: Hong Kong has none, and neither run nor catalogue offers it", async () => {
    setApiMode(null);
    owner();
    const cases: [string, boolean][] = [["org_demo_harbourline", false], ["org_demo_meridian", true], ["org_demo_nordhafen", true], ["org_demo_lakeshore", true], ["org_demo_gulfgate", true]];
    for (const [org, has] of cases) {
      setCurrentDemo("demo_owner", org);
      const lic = (await reportsMockApi.catalogue()).items.find((i) => i.key === "licences")!;
      expect(lic.available, org).toBe(has);
      if (!has) await expect(reportsMockApi.run("licences", {})).rejects.toMatchObject({ kind: "not_found" });
      else {
        const r = await reportsMockApi.run("licences", {});
        const types = new Set(lic.columns.find((c) => c.key === "type")!.options);
        expect(r.rows.length).toBeGreaterThan(0);
        expect(r.rows.every((row) => types.has(String(row.cells.type)))).toBe(true);
        // n2: the run's own columns carry the home pack's options, not the union.
        expect(r.columns.find((c) => c.key === "type")!.options).toEqual([...types]);
      }
    }
    expect(fe("licences").packs).toBeNull();
  });

  it("n4_p1_reports_open_to_trade_read_or_finance_read like the server", async () => {
    setApiMode(null);
    reportsMock.configure({ permissions: ["finance:read"], enabledPacks: ["IN"] });
    for (const key of KEYS) expect((await reportsMockApi.run(key, {})).key).toBe(key);
    reportsMock.configure({ permissions: ["tenant:read"] });
    await expect(reportsMockApi.run("lc", {})).rejects.toMatchObject({ kind: "forbidden" });
  });

  it("s3_viewer_is_not_offered_cost_filters_or_groups", async () => {
    setApiMode(null);
    reportsMock.configure({ permissions: ROLE_PERMISSIONS.viewer, enabledPacks: ["IN"] });
    const margin = (await reportsMockApi.catalogue()).items.find((i) => i.key === "margin")!;
    expect(margin.filters.map((f) => f.key)).toEqual(["etd", "buyer"]);
    expect(margin.group_by.map((g) => g.key)).toEqual(["buyer", "etd_month"]);
    // Asked for anyway, the run ignores them: no grouping, no filtering.
    const r = await reportsMockApi.run("margin", { group_by: "variance_driver", filters: { below_costed: true } });
    expect(r.group_by).toBeNull();
    expect(r.applied_filters).toEqual({});
    // The owner still has both.
    reportsMock.configure({ permissions: ROLE_PERMISSIONS.owner });
    const full = (await reportsMockApi.catalogue()).items.find((i) => i.key === "margin")!;
    expect(full.filters.map((f) => f.key)).toContain("below_costed");
    expect(full.group_by.map((g) => g.key)).toContain("variance_driver");
  });

  it("s5_tones_are_scoped_to_the_report", () => {
    expect(codeTone("received", "lc")).toBe("warn");
    expect(codeTone("accepted", "lc")).toBe("ok");
    expect(codeTone("cancelled", "lc")).toBe("block");
    expect(codeTone("obligation_fulfilled", "licences")).toBe("ok");
    // Another report's `received` keeps its colour.
    expect(codeTone("received", "pending-documents")).toBe(codeTone("received"));
    expect(codeTone("received", "pending-documents")).toBe("neutral");
  });
});
