import { describe, expect, it } from "vitest";
import { ROLE_PERMISSIONS, type Permission } from "@/lib/permissions-map";
import { ageingToRows, buildAgeingReport, type AgeingReport } from "../ageing";
import { REPORT_KEYS, reportDefinition } from "../catalogue";
import { runReport, type EngineContext } from "../engine";
import { BUYERS, buildDataset, fxRate, toBase } from "../fixtures";
import { interpretQuestion, reportHighlights } from "../insights";
import { addDays, compareExact, singleMoney, subExact, sumByCurrency, sumExact } from "../logic";
import { runPipeline } from "../pipeline";
import type { Money, Quantity, ReportResult } from "../types";

const NOW = Date.parse("2026-12-02T06:00:00Z");
const ds = buildDataset(NOW);
const ctx = (o: Partial<EngineContext> = {}): EngineContext => ({ now: NOW, timeZone: "Asia/Kolkata", baseCurrency: "INR", permissions: ROLE_PERMISSIONS.owner, fiscalStartMonth: 4, realisationDays: 270, ...o });
const run = (key: Parameters<typeof runReport>[1], query = {}, o: Partial<EngineContext> = {}) => runReport(ds, key, { limit: 500, ...query }, ctx(o));
const money = (v: unknown) => v as Money;

describe("synthetic book of business", () => {
  it("is global: buyers on five continents, several currencies, nothing India-only", () => {
    expect(new Set(BUYERS.map((b) => b.country)).size).toBeGreaterThanOrEqual(12);
    expect(new Set(BUYERS.map((b) => b.currency))).toEqual(new Set(["EUR", "USD", "GBP", "JPY", "CHF"]));
    expect(ds.orders.length).toBe(30);
    expect(ds.shipments.length).toBeGreaterThan(30);
    expect(new Set(ds.shipments.map((s) => s.phase)).size).toBeGreaterThanOrEqual(5);
  });

  it("is consistent: shipped quantities are what the shipments carried", () => {
    for (const o of ds.orders) {
      o.lines.forEach((ln, i) => {
        const carried = sumExact(ds.shipments.filter((s) => s.order.id === o.id).map((s) => s.qty[i]));
        expect(compareExact(carried, o.shipped[i])).toBe(0);
        expect(compareExact(o.shipped[i], ln.qty)).toBeLessThanOrEqual(0);
      });
    }
  });

  it("converts through exact cross rates and has one currency without a rate", () => {
    expect(fxRate("USD", "INR")).toBe("83.33");
    expect(fxRate("INR", "EUR")).toBe("0.011096");
    expect(fxRate("CHF", "INR")).toBeNull();
    expect(toBase("100", "USD", "INR")).toBe("8333.00");
  });

  it("dates stay relative to now", () => {
    const later = buildDataset(NOW + 10 * 86_400_000);
    expect(later.orders[0].order_date).toBe(addDays(ds.orders[0].order_date, 10));
  });
});

describe("every report", () => {
  it.each(REPORT_KEYS)("%s runs, totals match its rows, and pages add up", (key) => {
    const all = run(key);
    expect(all.key).toBe(key);
    expect(all.total_count).toBeGreaterThan(0);
    expect(all.rows).toHaveLength(all.total_count);
    for (const c of all.columns) {
      const t = all.totals[c.key];
      if (!t || c.aggregate !== "sum") continue;
      if (t.kind === "money") expect(t.values).toEqual(sumByCurrency(all.rows.map((r) => r.cells[c.key] as Money | null)));
    }
    // Pages: 5 at a time, same rows in the same order.
    const pages: ReportResult["rows"] = [];
    let cursor: string | null = null;
    do {
      const p = runReport(ds, key, { limit: 5, cursor }, ctx());
      expect(p.total_count).toBe(all.total_count);
      expect(p.totals).toEqual(all.totals);
      pages.push(...p.rows);
      cursor = p.next_cursor;
    } while (cursor);
    expect(pages.map((r) => r.id)).toEqual(all.rows.map((r) => r.id));
  });

  it.each(REPORT_KEYS.filter((k) => k !== "sales"))("%s group subtotals add up to the report total", (key) => {
    const def = reportDefinition(key)!;
    for (const g of def.group_by) {
      const r = run(key, { group_by: g.key });
      expect(r.group_by).toBe(g.key);
      expect(r.groups.reduce((n, x) => n + x.count, 0)).toBe(r.total_count);
      // Rows come in group order.
      const order = r.groups.map((x) => x.key);
      const seen = r.rows.map((x) => order.indexOf(x.group_key ?? ""));
      expect([...seen].sort((a, b) => a - b)).toEqual(seen);
      for (const c of r.columns.filter((c) => c.type === "money_base" && c.aggregate === "sum")) {
        const total = singleMoney(r.totals[c.key]);
        if (!total) continue;
        const sum = sumExact(r.groups.map((x) => singleMoney(x.totals[c.key])?.amount ?? "0"));
        expect(compareExact(sum, total.amount)).toBe(0);
      }
    }
  });
});

describe("order book (RPT-03)", () => {
  it("lists open balances only, balance = ordered − shipped, delay against the promised date", () => {
    const r = run("order-book");
    for (const row of r.rows) {
      const c = row.cells;
      const balance = subExact((c.ordered as Quantity).value, (c.shipped as Quantity).value);
      expect(compareExact((c.balance as Quantity).value, balance)).toBe(0);
      expect(compareExact(balance, "0")).toBe(1);
      expect(c.status === "part_shipped").toBe(compareExact((c.shipped as Quantity).value, "0") > 0);
      if ((c.delay_days as number) > 14) expect(row.tone).toBe("block");
    }
    const delayed = run("order-book", { filters: { delayed: true } });
    expect(delayed.rows.every((x) => (x.cells.delay_days as number) > 0)).toBe(true);
    expect(delayed.total_count).toBeLessThan(r.total_count);
  });

  it("filters by buyer country and status and searches", () => {
    const de = run("order-book", { filters: { country: ["DE"] } });
    expect(de.rows.every((x) => (x.cells.buyer as { country: string }).country === "DE")).toBe(true);
    const q = run("order-book", { q: "pepper" });
    expect(q.rows.every((x) => String(x.cells.product).toLowerCase().includes("pepper"))).toBe(true);
  });

  it("converts balances to the workspace's base currency (Nordhafen: EUR)", () => {
    const eur = run("order-book", {}, { baseCurrency: "EUR", timeZone: "Europe/Berlin", fiscalStartMonth: 1 });
    expect(eur.base_currency).toBe("EUR");
    const usdRow = eur.rows.find((x) => money(x.cells.balance_value).currency === "USD")!;
    expect(money(usdRow.cells.balance_value_base).currency).toBe("EUR");
    expect(eur.rates.find((x) => x.currency === "USD")!.rate).toBe(fxRate("USD", "EUR"));
    // EUR orders are already in base.
    const eurRow = eur.rows.find((x) => money(x.cells.balance_value).currency === "EUR")!;
    expect(eurRow.cells.balance_value_base).toEqual(eurRow.cells.balance_value);
  });
});

describe("money reports", () => {
  it("lists a currency without a rate and leaves it out of base totals", () => {
    const r = run("export-register");
    expect(r.missing_rates).toEqual(["CHF"]);
    const chf = r.rows.filter((x) => money(x.cells.fob).currency === "CHF");
    expect(chf.length).toBeGreaterThan(0);
    expect(chf.every((x) => x.cells.fob_base === null)).toBe(true);
    expect(singleMoney(r.totals.fob_base)!.currency).toBe("INR");
  });

  it("realisation: due 270 days after the declaration (India pack), pending only unless asked", () => {
    const r = run("realisation");
    for (const row of r.rows) {
      expect(row.cells.due).toBe(addDays(row.cells.declaration_date as string, 270));
      expect(row.cells.status).not.toBe("realised");
    }
    const withRealised = run("realisation", { filters: { status: ["realised", "open", "part_realised", "overdue"] } });
    expect(withRealised.total_count).toBeGreaterThan(r.total_count);
    const shorter = run("realisation", {}, { realisationDays: 120 });
    expect(shorter.rows.filter((x) => x.cells.status === "overdue").length).toBeGreaterThanOrEqual(r.rows.filter((x) => x.cells.status === "overdue").length);
  });

  it("hides finance amounts from roles without finance:read and costs from viewers", () => {
    const sales = run("ageing", {}, { permissions: ROLE_PERMISSIONS.sales });
    expect(sales.hidden_columns).toEqual(["current", "1_30", "31_60", "61_90", "90_plus", "total", "total_base", "secured"]);
    expect(sales.rows[0].cells).not.toHaveProperty("total");
    expect(sales.totals).not.toHaveProperty("total_base");
    expect(sales.rows[0].cells.invoices).toBeGreaterThan(0);
    const viewer = run("margin", {}, { permissions: ROLE_PERMISSIONS.viewer as readonly Permission[] });
    expect(viewer.columns.map((c) => c.key)).toEqual(["shipment", "buyer", "etd"]);
    // A hidden column can't be used to sort: the report's default sort (the backend's -etd) applies.
    expect(run("margin", { sort: "variance_base" }, { permissions: ROLE_PERMISSIONS.viewer }).sort).toBe("-etd");
  });

  it("margin: variance = costed cost − actual cost; below-costed filter", () => {
    const r = run("margin");
    for (const row of r.rows.filter((x) => x.cells.variance_base !== null)) {
      const v = money(row.cells.variance_base).amount;
      expect(compareExact(v, subExact(money(row.cells.costed_cost_base).amount, money(row.cells.actual_cost_base).amount))).toBe(0);
    }
    const below = run("margin", { filters: { below_costed: true } });
    expect(below.rows.every((x) => compareExact(money(x.cells.variance_base).amount, "0") < 0)).toBe(true);
  });

  it("sales: one row per dimension, shares sum to one, change against the previous period", () => {
    const period = { from: "2026-06-01", to: "2026-11-30" };
    const r = run("sales", { group_by: "country", filters: { period, compare: "previous_period" } });
    expect(r.group_by).toBe("country");
    expect(r.groups).toEqual([]);
    const share = sumExact(r.rows.map((x) => x.cells.share as string | null));
    expect(Number(share)).toBeCloseTo(1, 3);
    expect(r.rows.some((x) => x.cells.previous_base !== null)).toBe(true);
    expect(r.applied_filters).toEqual({ period, compare: "previous_period" });
    const none = run("sales", { filters: { period, compare: "none" } });
    expect(none.rows.every((x) => x.cells.previous_base === null && x.cells.change === null)).toBe(true);
  });
});

describe("operations reports", () => {
  it("pending documents: deadlines in the workspace zone, overdue rows marked block", () => {
    const r = run("pending-documents");
    expect(r.group_by).toBe("shipment");
    for (const row of r.rows) if (Date.parse(row.cells.due as string) < NOW) expect(row.tone).toBe("block");
    const overdue = run("pending-documents", { filters: { overdue: true } });
    expect(overdue.rows.every((x) => Date.parse(x.cells.due as string) < NOW)).toBe(true);
  });

  it("shipment register filters by phase and date range, sorts by ETD", () => {
    const r = run("shipment-register", { filters: { phase: ["in_transit"], etd: { from: "2026-09-01" } } });
    expect(r.rows.every((x) => x.cells.phase === "in_transit" && (x.cells.etd as string) >= "2026-09-01")).toBe(true);
    const etds = run("shipment-register").rows.map((x) => x.cells.etd as string);
    expect([...etds].sort()).toEqual(etds);
  });

  it("export register filters HS codes by prefix", () => {
    const r = run("export-register", { filters: { hs_code: "0904" } });
    expect(r.total_count).toBeGreaterThan(0);
    expect(r.rows.every((x) => String(x.cells.hs_code).startsWith("0904"))).toBe(true);
  });
});

describe("ageing on the real endpoint's shape", () => {
  const invoices = [
    { buyer: { id: "b1", name: "Rhein" }, currency: "EUR", total: "1000.00", paid: "0", due: "2026-12-20", secured: false },
    { buyer: { id: "b1", name: "Rhein" }, currency: "EUR", total: "500.00", paid: "100.00", due: "2026-10-01", secured: true },
    { buyer: { id: "b2", name: "Savanna" }, currency: "USD", total: "2000.00", paid: "2000.00", due: "2026-09-01", secured: false },
    { buyer: { id: "b2", name: "Savanna" }, currency: "USD", total: "300.00", paid: "0", due: "2026-08-01", secured: false },
    { buyer: { id: "b3", name: "Alpine" }, currency: "CHF", total: "80.00", paid: "0", due: "2026-11-20", secured: false },
  ];
  const rates: Record<string, string> = { EUR: "90.12", USD: "83.33" };
  const build = (amountsVisible = true): AgeingReport =>
    buildAgeingReport(invoices, { today: "2026-12-02", timeZone: "Asia/Kolkata", baseCurrency: "INR", amountsVisible, rateFor: (c) => (rates[c] ? { rate: rates[c], rate_date: "2026-12-01" } : null) });

  it("buckets outstanding amounts per buyer and currency, with base totals at the rates used", () => {
    const rep = build();
    expect(rep.groups.map((g) => g.label)).toEqual(["Alpine", "Rhein", "Savanna"]);
    const rhein = rep.groups.find((g) => g.key === "b1")!;
    expect(rhein.currencies[0].buckets.map((b) => [b.bucket, b.amount])).toEqual([
      ["current", "1000.00"],
      ["1_30", "0.00"],
      ["31_60", "0.00"],
      ["61_90", "400.00"],
      ["90_plus", "0.00"],
    ]);
    expect(rhein.currencies[0]).toMatchObject({ total: "1400.00", secured: "400.00", unsecured: "1000.00", count: 2 });
    expect(rhein.base!.total).toBe("126168.00");
    expect(rep.missing_rates).toEqual(["CHF"]);
    expect(rep.groups.find((g) => g.key === "b3")!.base).toBeNull();
  });

  it("maps to report rows and runs through the same pipeline as every report", () => {
    const { rows, rates: used, missingRates } = ageingToRows(build(), (id) => ({ b1: "DE", b2: "KE", b3: "CH" })[id] ?? "");
    expect(rows.map((r) => r.id)).toEqual(["b3:CHF", "b1:EUR", "b2:USD"]);
    expect(rows[1].cells.total_base).toEqual({ amount: "126168.00", currency: "INR" });
    expect(rows[0].cells.total_base).toBeNull();
    expect(rows[2].tone).toBe("block");
    const def = reportDefinition("ageing")!;
    const result = runPipeline(def, rows, { filters: { overdue_only: true } }, { permissions: ["trade:read", "finance:read"], today: "2026-12-02", timeZone: "Asia/Kolkata", baseCurrency: "INR", generatedAt: "", rates: used, missingRates });
    // Every buyer here has something overdue; the CHF row has no base amount (no rate) and sorts last.
    expect(result.rows.map((r) => r.id)).toEqual(["b1:EUR", "b2:USD", "b3:CHF"]);
    expect(result.totals.total_base).toEqual({ kind: "money", values: [{ amount: "151167.00", currency: "INR" }] });
    expect(runPipeline(def, rows, { filters: { currency: ["EUR"] } }, { permissions: ["trade:read"], today: "2026-12-02", timeZone: "Asia/Kolkata", baseCurrency: "INR", generatedAt: "", rates: used, missingRates }).rows.map((r) => r.id)).toEqual(["b1:EUR"]);
  });

  it("handles inverse rates and withheld amounts", () => {
    const rep = build();
    const inverse: AgeingReport = { ...rep, rates: rep.rates.map((r) => (r.currency === "USD" ? { ...r, inverse: true, rate: "0.012" } : r)) };
    const usd = ageingToRows(inverse).rows.find((r) => r.id === "b2:USD")!;
    expect(usd.cells.total_base).toEqual({ amount: "25000.00", currency: "INR" });
    const hidden = ageingToRows(build(false)).rows;
    expect(hidden.every((r) => r.cells.total === null && r.cells.total_base === null)).toBe(true);
  });
});

describe("reading results", () => {
  it("highlights rows that need attention and concentration, with rows as evidence", () => {
    const r = run("order-book", { group_by: null });
    const h = reportHighlights(r);
    expect(h.length).toBeGreaterThan(0);
    const urgent = h.find((x) => x.tone === "block");
    if (urgent) expect(urgent.row_ids.every((id) => r.rows.some((row) => row.id === id))).toBe(true);
    expect(reportHighlights(run("export-register")).some((x) => x.text.includes("CHF"))).toBe(true);
    expect(reportHighlights(run("ageing", {}, { permissions: ROLE_PERMISSIONS.sales })).some((x) => x.text.includes("hidden for your role"))).toBe(true);
  });

  it("reads questions as report queries", () => {
    const c = { now: NOW, timeZone: "Asia/Kolkata", fiscalStartMonth: 4 };
    const a = interpretQuestion("Which buyers in Germany owe us money overdue?", c);
    expect(a).toMatchObject({ report_key: "ageing", query: { filters: { overdue_only: true } } });
    expect(a.confidence).toBeGreaterThan(0.9);
    const b = interpretQuestion("Sales by country this financial year", c);
    expect(b).toMatchObject({ report_key: "sales", query: { group_by: "country", filters: { period: { from: "2026-04-01", to: "2027-03-31" } } } });
    const d = interpretQuestion("late open orders for buyers in Kenya and Brazil", c);
    expect(d).toMatchObject({ report_key: "order-book", query: { filters: { delayed: true, country: ["BR", "KE"] } } });
    const e = interpretQuestion("what's going on?", c);
    expect(e.report_key).toBe("shipment-register");
    expect(e.confidence).toBeLessThan(0.5);
    const f = interpretQuestion("freight cost by carrier last quarter for shipments", c);
    expect(f.report_key).toBe("freight");
    expect(f.query.group_by).toBe("carrier");
    expect(f.alternatives.map((x) => x.report_key)).toContain("shipment-register");
  });
});
