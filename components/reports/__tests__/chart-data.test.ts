import { describe, expect, it } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/permissions-map";
import { reportDefinition } from "@/lib/api/reports/catalogue";
import { runReport, type EngineContext } from "@/lib/api/reports/engine";
import { buildDataset } from "@/lib/api/reports/fixtures";
import { OTHER_KEY } from "@/lib/api/reports/logic";
import type { ReportKey } from "@/lib/api/reports/types";
import type { ReportLabels } from "../context";
import { buildChartData, drillFilter, isChronological } from "../chart-data";
import { chartQuery } from "../report-chart";
import { facetOptions } from "../filter-bar";
import { codeTone } from "../context";

const NOW = Date.parse("2026-12-02T06:00:00Z");
const ds = buildDataset(NOW);
const ctx: EngineContext = {
  now: NOW,
  timeZone: "Asia/Kolkata",
  baseCurrency: "INR",
  permissions: ROLE_PERMISSIONS.owner,
  fiscalStartMonth: 4,
  realisationDays: 270,
};
const run = (key: ReportKey, query = {}) =>
  runReport(ds, key, { limit: 500, ...query }, ctx);

const labels: ReportLabels = {
  title: (k) => k,
  description: () => "",
  column: (c) => c.label,
  filter: (f) => f.label,
  group: (g) => (typeof g === "string" ? g : (g?.label ?? "none")),
  code: (_f, c) => `L:${c}`,
  groupKey: (_g, _k, label) => label,
};

describe("chart data for report results", () => {
  it("order book: balance by buyer, ranked, top 8 with the rest in Other, from group totals", () => {
    const def = reportDefinition("order-book")!;
    const result = run("order-book", { group_by: "buyer" });
    const d = buildChartData(def, def.chart!, result, labels, "Other");
    expect(d.categories.length).toBeLessThanOrEqual(8);
    expect(d.categoryKeys.at(-1)).toBe(OTHER_KEY);
    expect(d.categories.at(-1)).toBe("Other");
    // ranked largest first (excluding Other)
    const vals = d.series[0].values.slice(0, -1) as number[];
    expect([...vals].sort((a, b) => b - a)).toEqual(vals);
    expect(d.currency).toBe("INR");
    expect(d.chronological).toBe(false);
  });

  it("shipment register: stacked by phase in the declared phase order, months chronological", () => {
    const def = reportDefinition("shipment-register")!;
    const result = run("shipment-register", { group_by: "etd_month" });
    const d = buildChartData(def, def.chart!, result, labels, "Other");
    expect(d.chronological).toBe(true);
    const order = [
      "planning",
      "pre_shipment",
      "in_transit",
      "post_shipment",
      "closed",
      "on_hold",
    ];
    const keys = d.series.map((s) => s.key);
    expect(
      [...keys].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
    ).toEqual(keys);
    expect(d.series.length).toBeLessThanOrEqual(8);
    // every shipment counted once
    const total = d.series.reduce(
      (a, s) => a + s.values.reduce<number>((x, v) => x + (v ?? 0), 0),
      0,
    );
    expect(total).toBe(result.total_count);
  });

  it("ageing: buckets as a sequential split per buyer, base totals preserved", () => {
    const def = reportDefinition("ageing")!;
    const result = run("ageing", { group_by: null });
    const d = buildChartData(def, def.chart!, result, labels, "Other");
    expect(
      d.series
        .map((s) => s.key)
        .every((k) =>
          ["current", "1_30", "31_60", "61_90", "90_plus", OTHER_KEY].includes(
            k,
          ),
        ),
    ).toBe(true);
    const first = result.rows.find(
      (r) =>
        d.categoryKeys[0] === (r.cells.buyer as { id: string }).id &&
        r.cells.total_base,
    );
    if (first) {
      const plotted = d.series.reduce((a, s) => a + (s.values[0] ?? 0), 0);
      expect(
        Math.abs(
          plotted -
            Number((first.cells.total_base as { amount: string }).amount),
        ),
      ).toBeLessThan(1);
    }
  });

  it("sales: the comparison rides along for the dumbbell when a period is set", () => {
    const def = reportDefinition("sales")!;
    const result = run("sales", {
      group_by: "country",
      filters: {
        period: { from: "2026-04-01", to: "2027-03-31" },
        compare: "previous_year",
      },
    });
    const d = buildChartData(
      def,
      { ...def.chart!, dimension: "dimension" },
      result,
      labels,
      "Other",
    );
    expect(d.compare).not.toBeNull();
    expect(d.compare!.length).toBe(d.categories.length);
    // "Other" compares with the previous period of every country it folds in.
    expect(d.categoryKeys.at(-1)).toBe(OTHER_KEY);
    {
      const shown = new Set(d.categoryKeys);
      const expected = result.rows
        .filter((r) => {
          const c = r.cells.dimension as { code?: string; id?: string } | string;
          const k = typeof c === "string" ? c : (c?.code ?? c?.id ?? "");
          return !shown.has(k);
        })
        .reduce(
          (sum, r) =>
            sum + Number((r.cells.previous_base as { amount: string } | null)?.amount ?? 0),
          0,
        );
      expect(d.compare!.at(-1)).not.toBeNull();
      expect(Math.abs((d.compare!.at(-1) as number) - expected)).toBeLessThan(1);
    }
    expect(isChronological("dimension", { group_by: "month" })).toBe(true);
    expect(isChronological("dimension", { group_by: "country" })).toBe(false);
  });

  it("freight: an average per TEU keeps the top lanes and never sums the rest into Other", () => {
    const def = reportDefinition("freight")!;
    const result = run("freight", { group_by: "lane" });
    const spec = { ...def.chart!, top: 3 };
    const d = buildChartData(def, spec, result, labels, "Other");
    expect(d.categoryKeys).not.toContain(OTHER_KEY);
    expect(d.categories.length).toBeLessThanOrEqual(3);
    const values = d.series[0].values.filter((v): v is number => v !== null);
    // ranked, and each value is one lane's own average (not a sum)
    expect([...values].sort((a, b) => b - a)).toEqual(values);
  });

  it("licences: meters carry the obligation as their whole", () => {
    const def = reportDefinition("licences")!;
    const result = run("licences");
    const d = buildChartData(def, def.chart!, result, labels, "Other");
    expect(d.totals).not.toBeNull();
    expect(d.totals!.every((v) => v === null || v > 0)).toBe(true);
    expect(
      d.series[0].values.every((v) => v === null || (v >= 0 && v <= 1)),
    ).toBe(true);
  });
});

describe("drill-down from a chart category to a filter", () => {
  const ob = reportDefinition("order-book")!;
  const sr = reportDefinition("shipment-register")!;
  it("maps a buyer bar to the buyer filter", () => {
    expect(drillFilter(ob, "buyer", "pty_1")).toEqual({
      key: "buyer",
      value: ["pty_1"],
    });
  });
  it("maps a month bar to the whole month on the date filter", () => {
    expect(drillFilter(sr, "etd_month", "2026-02")).toEqual({
      key: "etd",
      value: { from: "2026-02-01", to: "2026-02-28" },
    });
  });
  it("never drills on Other, unknown codes or unfilterable dimensions", () => {
    expect(drillFilter(ob, "buyer", OTHER_KEY)).toBeNull();
    expect(drillFilter(sr, "phase", "not_a_phase")).toBeNull();
    expect(drillFilter(ob, "product", "x")).toBeNull();
  });
});

describe("filter choices come from the report's own rows", () => {
  it("buyers by id with names, countries from parties, currencies from money cells, enums from the definition", () => {
    const def = reportDefinition("order-book")!;
    const rows = run("order-book", { group_by: null }).rows;
    const buyers = facetOptions(def, "buyer", rows, labels);
    expect(buyers.length).toBeGreaterThan(5);
    expect(buyers.every((b) => b.value && b.label && b.value !== b.label)).toBe(
      true,
    );
    const countries = facetOptions(def, "country", rows, labels);
    expect(countries.every((c) => /^[A-Z]{2}$/.test(c.value))).toBe(true);
    const currencies = facetOptions(def, "currency", rows, labels).map(
      (c) => c.value,
    );
    expect(currencies).toEqual(expect.arrayContaining(["EUR", "USD"]));
    expect(
      facetOptions(def, "status", rows, labels).map((o) => o.value),
    ).toEqual(["confirmed", "part_shipped"]);
    expect(facetOptions(def, "nope", rows, labels)).toEqual([]);
  });
});

describe("status tones", () => {
  it("colour means state: block can't proceed, warn needs attention, ok done", () => {
    expect(codeTone("overdue")).toBe("block");
    expect(codeTone("pending_approval")).toBe("warn");
    expect(codeTone("credited")).toBe("ok");
    expect(codeTone("planning")).toBe("neutral");
  });
});

describe("chartQuery: when a chart reads groups only", () => {
  const q = { filters: {} };
  const spec = (k: ReportKey) => reportDefinition(k)!.chart!;
  const go = (k: ReportKey) => chartQuery(reportDefinition(k)!, spec(k), q);

  it("plain grouped charts (order book by buyer) use groups_only", () => {
    expect(go("order-book")).toMatchObject({ group_by: "buyer", groups_only: true });
  });
  it("series charts read rows: shipment register, pending documents, incentives", () => {
    for (const k of ["shipment-register", "pending-documents", "incentives"] as ReportKey[]) expect(go(k).groups_only).toBe(false);
  });
  it("ageing by bucket and sales read rows", () => {
    expect(go("ageing").groups_only).toBe(false);
    expect(go("sales").groups_only).toBe(false);
  });
  it("a chart that can't group has no group_by and no groups_only", () => {
    const def = reportDefinition("order-book")!;
    expect(chartQuery(def, { dimension: "not_a_group" } as never, q)).toMatchObject({ group_by: null, groups_only: false });
  });
});
