import { describe, expect, it } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/permissions-map";
import { REPORTS, reportDefinition, reportHref, reportKeyFromRoute } from "../catalogue";
import {
  addsExternalRecipient,
  ageingBucket,
  bucketTone,
  canSeeColumn,
  changeRatio,
  chartData,
  classifyRecipients,
  columnTotal,
  compareCells,
  convertAmount,
  datePreset,
  daysBetween,
  deadlineState,
  defaultViewState,
  delayDays,
  exportFileName,
  exportGuard,
  filterChips,
  groupRows,
  isFilterSet,
  isViewDirty,
  kpi,
  marginRatio,
  moveWidget,
  needsApproval,
  nextRunAt,
  normaliseFilters,
  paramsToReportQuery,
  previousPeriod,
  quarterKey,
  ratio,
  reportAvailability,
  reportQueryToParams,
  chartMeasureAvailable,
  reportViewPage,
  resultPoints,
  samePeriodLastYear,
  savedViewToReportView,
  scheduleTransition,
  searchParamsToViewState,
  shownColumns,
  sortRows,
  splitColumns,
  stableSeriesOrder,
  sumByCurrency,
  sumByUnit,
  sumExact,
  validateDashboard,
  validateSchedule,
  viewStateToSavedView,
  viewStateToSearchParams,
  widgetQuery,
  zonedInstant,
  OTHER_KEY,
} from "../logic";
import type { ReportColumn, ReportRow, ReportScheduleCreate, ReportViewState, SavedView } from "../types";

const def = (k: Parameters<typeof reportDefinition>[0]) => reportDefinition(k)!;
const at = (iso: string) => Date.parse(iso);

describe("exact decimals", () => {
  it("sums, divides and converts without floats", () => {
    expect(sumExact(["0.10", "0.20", null, ""])).toBe("0.30");
    expect(sumExact(["1.005", "2"], 2)).toBe("3.01");
    expect(ratio("1", "3")).toBe("0.3333");
    expect(ratio("5", "0")).toBeNull();
    expect(changeRatio("120", "100")).toBe("0.2000");
    expect(changeRatio("80", "100")).toBe("-0.2000");
    expect(changeRatio("80", "0")).toBeNull();
    expect(marginRatio("1000", "830")).toBe("0.1700");
    expect(convertAmount("1500.50", "83.33", "INR")).toBe("125036.67");
    expect(convertAmount("100", "149.9", "JPY")).toBe("14990");
    expect(convertAmount("10", "0.3771", "KWD")).toBe("3.771");
  });

  it("totals money per currency and quantities per unit, never across", () => {
    expect(sumByCurrency([{ amount: "10.50", currency: "USD" }, { amount: "5", currency: "EUR" }, { amount: "0.50", currency: "USD" }, null])).toEqual([
      { amount: "5.00", currency: "EUR" },
      { amount: "11.00", currency: "USD" },
    ]);
    expect(sumByCurrency([{ amount: "1500", currency: "JPY" }])).toEqual([{ amount: "1500", currency: "JPY" }]);
    expect(sumByUnit([{ value: "18.400", unit: "MT" }, { value: "1.6", unit: "MT" }, { value: "80", unit: "drums" }])).toEqual([
      { value: "80", unit: "drums" },
      { value: "20.000", unit: "MT" },
    ]);
  });
});

describe("dates and periods", () => {
  const now = at("2026-12-02T06:00:00Z");

  it("follows the workspace's fiscal year (India from April, most packs from January)", () => {
    expect(datePreset("this_fy", now, "Asia/Kolkata", 4)).toEqual({ from: "2026-04-01", to: "2027-03-31" });
    expect(datePreset("last_fy", now, "Asia/Kolkata", 4)).toEqual({ from: "2025-04-01", to: "2026-03-31" });
    expect(datePreset("this_fy", now, "Europe/Berlin", 1)).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(datePreset("this_quarter", now, "Asia/Kolkata", 4)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(datePreset("last_quarter", now, "Asia/Kolkata", 4)).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(datePreset("this_month", now, "UTC")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(datePreset("last_month", now, "UTC")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(datePreset("last_30", now, "UTC")).toEqual({ from: "2026-11-03", to: "2026-12-02" });
    expect(datePreset("ytd", now, "Asia/Kolkata", 4)).toEqual({ from: "2026-04-01", to: "2026-12-02" });
  });

  it("uses the local date of the zone, not UTC", () => {
    // 20:00 UTC on 1 Dec is already 2 Dec in Tokyo.
    expect(datePreset("today", at("2026-12-01T20:00:00Z"), "Asia/Tokyo").from).toBe("2026-12-02");
    expect(datePreset("today", at("2026-12-01T20:00:00Z"), "America/Sao_Paulo").from).toBe("2026-12-01");
  });

  it("compares with the period before and the same period last year", () => {
    expect(previousPeriod({ from: "2026-10-01", to: "2026-12-31" })).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(samePeriodLastYear({ from: "2028-02-01", to: "2028-02-29" })).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(quarterKey("2026-12-02", 4)).toBe("FY2026-Q3");
    expect(quarterKey("2027-02-10", 4)).toBe("FY2026-Q4");
    expect(quarterKey("2026-12-02", 1)).toBe("FY2026-Q4");
    expect(daysBetween("2026-11-30", "2026-12-02")).toBe(2);
  });
});

describe("ageing, delays and deadlines", () => {
  it("buckets days past due like the backend", () => {
    expect([-5, 0, 1, 30, 31, 60, 61, 90, 91].map(ageingBucket)).toEqual(["current", "current", "1_30", "1_30", "31_60", "31_60", "61_90", "61_90", "90_plus"]);
    expect(bucketTone("90_plus")).toBe("block");
    expect(bucketTone("current")).toBe("neutral");
  });

  it("counts delay only while a balance is open", () => {
    expect(delayDays("2026-11-20", "2026-12-02", true)).toBe(12);
    expect(delayDays("2026-12-20", "2026-12-02", true)).toBe(0);
    expect(delayDays("2026-11-20", "2026-12-02", false)).toBe(0);
  });

  it("tones deadlines by days left", () => {
    expect(deadlineState("2027-02-01", "2026-12-02")).toEqual({ days: 61, tone: "neutral" });
    expect(deadlineState("2026-12-20", "2026-12-02").tone).toBe("warn");
    expect(deadlineState("2026-11-30", "2026-12-02")).toEqual({ days: -2, tone: "block" });
  });
});

describe("columns and permissions", () => {
  it("hides finance amounts without finance:read and costs without finance:read or trade:write", () => {
    expect(canSeeColumn({ sensitivity: "finance" }, ROLE_PERMISSIONS.sales)).toBe(false);
    expect(canSeeColumn({ sensitivity: "finance" }, ROLE_PERMISSIONS.finance)).toBe(true);
    expect(canSeeColumn({ sensitivity: "cost" }, ROLE_PERMISSIONS.sales)).toBe(true);
    expect(canSeeColumn({ sensitivity: "cost" }, ROLE_PERMISSIONS.viewer)).toBe(false);
    const { visible, hidden } = splitColumns(def("margin"), ROLE_PERMISSIONS.viewer);
    expect(hidden).toEqual(["revenue_base", "costed_cost_base", "costed_margin", "actual_cost_base", "actual_margin", "variance_base", "variance_driver"]);
    expect(visible.map((c) => c.key)).toContain("etd");
  });

  it("says why a report isn't available", () => {
    expect(reportAvailability(def("realisation"), { permissions: ROLE_PERMISSIONS.owner, enabledPacks: ["IN", "US"] })).toBe("ok");
    expect(reportAvailability(def("realisation"), { permissions: ROLE_PERMISSIONS.owner, enabledPacks: ["EU", "US"] })).toBe("pack_not_enabled");
    expect(reportAvailability(def("order-book"), { permissions: ["tenant:read"], enabledPacks: ["IN"] })).toBe("forbidden");
  });

  it("shows the chosen columns in order, keeping the pinned reference first", () => {
    const cols = def("order-book").columns;
    expect(shownColumns(cols, null).map((c) => c.key)).not.toContain("fulfilment");
    expect(shownColumns(cols, ["status", "buyer", "nope"]).map((c) => c.key)).toEqual(["order", "status", "buyer"]);
  });

  it("has a complete, consistent catalogue", () => {
    expect(REPORTS.map((r) => r.screen)).toEqual(["RPT-03", "RPT-04", "RPT-05", "RPT-06", "RPT-07", "RPT-08", "RPT-09", "RPT-10", "RPT-11", "RPT-12", "RPT-13", "RPT-14"]);
    for (const r of REPORTS) {
      const keys = r.columns.map((c) => c.key);
      expect(new Set(keys).size).toBe(keys.length);
      expect(r.columns.filter((c) => c.pinned)).toHaveLength(1);
      expect(keys).toContain(r.default_sort.replace(/^-/, ""));
      if (r.default_group_by) expect(r.group_by.map((g) => g.key)).toContain(r.default_group_by);
      if (r.chart && r.chart.measure !== "count") expect(keys).toContain(r.chart.measure);
    }
    expect(reportHref("shipment-register")).toBe("/reports/shipments");
    expect(reportKeyFromRoute("shipments")).toBe("shipment-register");
    expect(reportKeyFromRoute("order-book")).toBe("order-book");
    expect(reportKeyFromRoute("nope")).toBeNull();
  });
});

describe("filters, query string and URL", () => {
  const ob = def("order-book");

  it("drops unknown filters and values, never guesses", () => {
    expect(normaliseFilters(ob, { status: ["confirmed", "bogus"], nope: "x", delayed: false, promised: { from: "2026-11-01", to: null }, buyer: [] })).toEqual({
      status: ["confirmed"],
      promised: { from: "2026-11-01", to: null },
    });
    expect(isFilterSet({ from: null, to: null })).toBe(false);
  });

  it("round-trips a query through the API's query string", () => {
    const query = { filters: { status: ["confirmed", "part_shipped"], promised: { from: "2026-11-01", to: "2026-12-31" }, delayed: true, country: ["DE", "KE"] }, group_by: "buyer", sort: "-delay_days", q: "pepper", limit: 50 };
    const params = reportQueryToParams(ob, query);
    expect(params).toMatchObject({ status: ["confirmed", "part_shipped"], promised_from: "2026-11-01", promised_to: "2026-12-31", delayed: true, group_by: "buyer", sort: "-delay_days" });
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) (Array.isArray(v) ? v : [v]).forEach((x) => sp.append(k, String(x)));
    const back = paramsToReportQuery(ob, sp);
    expect(back.filters).toEqual(query.filters);
    expect(back).toMatchObject({ group_by: "buyer", sort: "-delay_days", q: "pepper", limit: 50 });
    expect(paramsToReportQuery(ob, { group_by: "not-a-group" }).group_by).toBeNull();
  });

  it("encodes by shape without a definition (http adapter)", () => {
    expect(reportQueryToParams(null, { filters: { etd: { from: "2026-01-01" }, phase: ["in_transit"], blocked: false } })).toEqual({ etd_from: "2026-01-01", phase: ["in_transit"] });
  });

  it("builds chips for the filter bar", () => {
    expect(filterChips(ob, { status: ["confirmed"], promised: { from: "2026-11-01", to: null } })).toEqual([
      { key: "status", label: "Status", values: ["confirmed"], range: null },
      { key: "promised", label: "Promised ship date", values: [], range: { from: "2026-11-01", to: null } },
    ]);
  });

  it("keeps the viewer's state in the URL and leaves defaults out", () => {
    const state: ReportViewState = { ...defaultViewState(ob), filters: { delayed: true }, group_by: "buyer", columns: ["order", "buyer", "balance"], show: "table" };
    const sp = viewStateToSearchParams(ob, state, "view-1");
    expect(sp.toString()).toBe("delayed=true&group_by=buyer&cols=order%2Cbuyer%2Cbalance&show=table&view=view-1");
    const back = searchParamsToViewState(ob, sp);
    expect(back.viewId).toBe("view-1");
    expect(isViewDirty(back.state, state)).toBe(false);
    expect(viewStateToSearchParams(ob, defaultViewState(ob)).toString()).toBe("");
    // Clearing a default grouping is remembered as "none".
    const pd = def("pending-documents");
    const ungrouped = viewStateToSearchParams(pd, { ...defaultViewState(pd), group_by: null });
    expect(ungrouped.get("group_by")).toBe("none");
    expect(searchParamsToViewState(pd, ungrouped).state.group_by).toBeNull();
  });
});

describe("saved report views", () => {
  const ob = def("order-book");
  const sv = (filters: SavedView["filters"], group_by: string | null = "buyer"): SavedView => ({
    id: "v1",
    page: "report:order-book" as SavedView["page"],
    name: "Delayed",
    scope: "team",
    filters,
    group_by,
    layout: "list",
    show_empty: false,
    owner_user_id: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    version: 3,
  });

  it("stores the state under short keys and reads it back", () => {
    const state: ReportViewState = { ...defaultViewState(ob), filters: { delayed: true, status: ["confirmed"] }, group_by: "buyer", sort: "-balance_value_base", columns: ["order", "buyer"], show: "chart" };
    const body = viewStateToSavedView(state);
    expect(body.filters).toEqual({ rf: { delayed: true, status: ["confirmed"] } });
    expect(body).toMatchObject({ sort: "-balance_value_base", columns: ["order", "buyer"], display: { show: "chart" } });
    const view = savedViewToReportView({ ...sv(body.filters, body.group_by), sort: body.sort, columns: body.columns, display: body.display }, ob);
    expect(view).toMatchObject({ id: "v1", report_key: "order-book", version: 3 });
    expect(isViewDirty(view.state, state)).toBe(false);
    expect(reportViewPage("order-book")).toBe("report:order-book");
  });

  it("names the page by the backend key", () => {
    expect(reportViewPage("ageing")).toBe("report:receivables-ageing");
    expect(reportViewPage("realisation")).toBe("report:realisation-pending");
    expect(reportViewPage("incentives")).toBe("report:incentives-pending");
  });

  it("sends the report's default sort as null, so a team view never names a restricted sort column", () => {
    const sales = def("sales");
    const state: ReportViewState = { ...defaultViewState(sales), sort: sales.default_sort };
    expect(viewStateToSavedView(state, sales).sort).toBeNull();
    expect(viewStateToSavedView({ ...state, sort: "-other" }, sales).sort).toBe("-other");
  });

  it("ignores a chart measure that isn't in the returned columns", () => {
    expect(chartMeasureAvailable("unit_cost", [{ key: "order" }, { key: "buyer" }])).toBe(false);
    expect(chartMeasureAvailable("unit_cost", [{ key: "unit_cost" }])).toBe(true);
    expect(chartMeasureAvailable("count", [{ key: "order" }])).toBe(true);
    expect(chartMeasureAvailable("unit_cost", undefined)).toBe(true);
  });

  it("falls back to defaults for unknown filters, columns, show values and group-bys", () => {
    const view = savedViewToReportView({ ...sv({ rf: { status: ["bogus"] }, } as never, "not-a-group"), columns: ["gone"], display: { show: "weird" } }, ob);
    expect(view.state.filters).toEqual({});
    expect(view.state.columns).toBeNull();
    expect(view.state.show).toBe("both");
    expect(view.state.group_by).toBeNull();
  });
});

describe("sorting, totals and groups", () => {
  const rows: ReportRow[] = [
    { id: "a", href: null, cells: { v: { amount: "10.00", currency: "USD" }, n: 3, d: "2026-11-02", p: { id: "p1", name: "Zeta", country: "DE" } } },
    { id: "b", href: null, cells: { v: { amount: "2.50", currency: "EUR" }, n: null, d: "2026-10-01", p: { id: "p2", name: "Alpha", country: "KE" } } },
    { id: "c", href: null, cells: { v: { amount: "100.00", currency: "USD" }, n: 1, d: null, p: { id: "p3", name: "Mid", country: "BR" } } },
  ];

  it("sorts money by currency then amount, keeps blanks last in both directions", () => {
    expect(sortRows(rows, "v").map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(sortRows(rows, "n").map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(sortRows(rows, "-n").map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(sortRows(rows, "-d").map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(sortRows(rows, "p").map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(compareCells("10", "9")).toBeGreaterThan(0);
  });

  it("totals by aggregate", () => {
    const money: ReportColumn = { key: "v", label: "", type: "money", sortable: true, default_visible: true, aggregate: "sum" };
    expect(columnTotal(rows, money)).toEqual({ kind: "money", values: [{ amount: "2.50", currency: "EUR" }, { amount: "110.00", currency: "USD" }] });
    expect(columnTotal(rows, { ...money, key: "n", type: "number", aggregate: "avg" })).toEqual({ kind: "number", value: "2.0" });
    expect(columnTotal(rows, { ...money, key: "n", type: "days", aggregate: "max" })).toEqual({ kind: "number", value: "3" });
    expect(columnTotal(rows, { ...money, key: "n", type: "number", aggregate: "count" })).toEqual({ kind: "count", value: 2 });
    expect(columnTotal(rows, { ...money, aggregate: null })).toBeNull();
  });

  it("orders groups chronologically, by declared order, or by label; blanks last", () => {
    const cols: ReportColumn[] = [{ key: "n", label: "", type: "number", sortable: true, default_visible: true, aggregate: "sum" }];
    const g = (keys: string[]) => keys.map((k, i) => ({ id: String(i), href: null, group_key: k, cells: { n: 1 } }));
    expect(groupRows(g(["2026-11", "", "2026-09", "2026-11"]), cols, (k) => k).map((x) => [x.key, x.count])).toEqual([
      ["2026-09", 1],
      ["2026-11", 2],
      ["", 1],
    ]);
    expect(groupRows(g(["closed", "planning", "in_transit"]), cols, (k) => k, ["planning", "pre_shipment", "in_transit", "closed"]).map((x) => x.key)).toEqual(["planning", "in_transit", "closed"]);
    expect(groupRows(g(["p2", "p1"]), cols, (k) => ({ p1: "Zulu", p2: "Alpha" })[k]!).map((x) => x.label)).toEqual(["Alpha", "Zulu"]);
  });
});

describe("chart data", () => {
  const pt = (category: string, series: string, value: string) => ({ category, categoryLabel: category.toUpperCase(), series, seriesLabel: series, value });

  it("ranks categories, folds the tail into Other, keeps exact sums", () => {
    const d = chartData([pt("a", "s", "5"), pt("b", "s", "50"), pt("c", "s", "20"), pt("d", "s", "1.25"), pt("e", "s", "1.25")], { top: 3, otherLabel: "Other" });
    expect(d.categories).toEqual(["B", "C", "Other"]);
    expect(d.categoryKeys[2]).toBe(OTHER_KEY);
    expect(d.series[0].values).toEqual([50, 20, 7.5]);
    expect(d.folded).toBe(true);
  });

  it("keeps periods chronological and series in a stable, declared order (colour follows the entity)", () => {
    const pts = [pt("2026-10", "closed", "1"), pt("2026-09", "planning", "2"), pt("2026-10", "planning", "4")];
    const d = chartData(pts, { chronological: true, seriesOrder: ["planning", "in_transit", "closed"] });
    expect(d.categories).toEqual(["2026-09", "2026-10"]);
    expect(d.series.map((s) => s.key)).toEqual(["planning", "closed"]);
    expect(d.series[1].values).toEqual([null, 1]);
    // Filtering out a series doesn't change the others' order.
    expect(stableSeriesOrder(["closed", "planning"], ["planning", "in_transit", "closed"])).toEqual(["planning", "closed"]);
  });

  it("caps series at 8 with the lightest folded into Other", () => {
    const pts = Array.from({ length: 11 }, (_, i) => pt("x", `s${String(i).padStart(2, "0")}`, String(i + 1)));
    const d = chartData(pts);
    expect(d.series).toHaveLength(8);
    expect(d.series.at(-1)!.key).toBe(OTHER_KEY);
    expect(d.series.at(-1)!.values).toEqual([1 + 2 + 3 + 4]);
  });

  it("reads points from groups or rows", () => {
    const result = {
      group_by: "buyer",
      groups: [
        { key: "p1", label: "Rhein", count: 2, totals: { m: { kind: "money" as const, values: [{ amount: "10.00", currency: "INR" }] } } },
        { key: "p2", label: "Savanna", count: 1, totals: { m: { kind: "money" as const, values: [{ amount: "4.00", currency: "INR" }] } } },
      ],
      rows: [],
    };
    expect(resultPoints(result, { measure: "m", dimension: "buyer" }).map((p) => [p.categoryLabel, p.value])).toEqual([
      ["Rhein", "10.00"],
      ["Savanna", "4.00"],
    ]);
    expect(resultPoints(result, { measure: "count", dimension: "buyer" }).map((p) => p.value)).toEqual(["2", "1"]);
  });

  it("makes KPI tiles with change against the previous period", () => {
    const cur = { kind: "money" as const, values: [{ amount: "120.00", currency: "INR" }] };
    const prev = { kind: "money" as const, values: [{ amount: "150.00", currency: "INR" }] };
    expect(kpi(cur, prev)).toEqual({ value: "120.00", currency: "INR", change: "-0.2000", tone: "warn" });
    expect(kpi(cur)).toEqual({ value: "120.00", currency: "INR", change: null, tone: "neutral" });
  });
});

describe("schedules", () => {
  const valid: ReportScheduleCreate = {
    name: "Monday order book",
    target: { kind: "report", report_key: "order-book" },
    cadence: { frequency: "weekly", weekdays: [1], time: "08:00", timezone: "Asia/Kolkata" },
    format: "xlsx",
    recipients: [{ email: "asha@meridian-exports.example" }],
  };

  it("validates every field with the API's paths", () => {
    expect(validateSchedule(valid)).toEqual({});
    expect(validateSchedule({ ...valid, name: " ", cadence: { ...valid.cadence, weekdays: [], time: "25:00", timezone: "Mars/Base" }, recipients: [{ email: "x" }, { email: "a@b.co" }, { email: "A@b.co" }] })).toEqual({
      name: "nameRequired",
      "cadence.time": "timeInvalid",
      "cadence.timezone": "timezoneInvalid",
      "cadence.weekdays": "weekdaysRequired",
      "recipients.0.email": "emailInvalid",
      "recipients.2.email": "emailDuplicate",
    });
    expect(validateSchedule({ ...valid, cadence: { frequency: "monthly", day_of_month: 31, time: "08:00", timezone: "UTC" } })).toEqual({ "cadence.day_of_month": "dayOfMonthInvalid" });
    expect(validateSchedule({ ...valid, cadence: { frequency: "monthly", day_of_month: -1, time: "08:00", timezone: "UTC" } })).toEqual({});
    expect(validateSchedule({ ...valid, recipients: Array.from({ length: 21 }, (_, i) => ({ email: `p${i}@x.example` })) })).toEqual({ recipients: "tooManyRecipients" });
    expect(validateSchedule({ ...valid, format: "pdf" }, { reportFormats: ["xlsx", "csv"] })).toEqual({ format: "formatNotAllowed" });
  });

  it("marks outside recipients, which need an approval (nothing leaves without one)", () => {
    const members = [{ id: "u1", email: "asha@meridian-exports.example", name: "Asha" }];
    const r = classifyRecipients([{ email: "ASHA@meridian-exports.example" }, { email: "ledger@harbourview.example" }], members);
    expect(r).toEqual([
      { user_id: "u1", email: "asha@meridian-exports.example", name: "Asha", external: false },
      { user_id: null, email: "ledger@harbourview.example", name: null, external: true },
    ]);
    expect(needsApproval(r)).toBe(true);
    expect(needsApproval(r.slice(0, 1))).toBe(false);
    expect(addsExternalRecipient(r, r)).toBe(false);
    expect(addsExternalRecipient(r, [...r, { email: "new@else.example", external: true }])).toBe(true);
    expect(addsExternalRecipient(r, r.slice(0, 1))).toBe(false);
  });

  it("allows only legal status changes", () => {
    expect(scheduleTransition("active", "pause")).toBe("paused");
    expect(scheduleTransition("paused", "pause")).toBeNull();
    expect(scheduleTransition("paused", "resume")).toBe("active");
    expect(scheduleTransition("pending_approval", "approve")).toBe("active");
    expect(scheduleTransition("pending_approval", "reject")).toBe("rejected");
    expect(scheduleTransition("active", "approve")).toBeNull();
    expect(scheduleTransition("pending_approval", "send_now")).toBeNull();
    expect(scheduleTransition("rejected", "send_now")).toBeNull();
    expect(scheduleTransition("paused", "send_now")).toBe("paused");
  });

  it("finds the next run in the schedule's own zone", () => {
    // Wed 2 Dec 2026 06:00 UTC = 11:30 IST. Weekly Monday 08:00 IST → Mon 7 Dec 02:30 UTC.
    const now = at("2026-12-02T06:00:00Z");
    expect(nextRunAt({ frequency: "weekly", weekdays: [1], time: "08:00", timezone: "Asia/Kolkata" }, now)).toBe("2026-12-07T02:30:00.000Z");
    expect(nextRunAt({ frequency: "daily", time: "12:00", timezone: "Asia/Kolkata" }, now)).toBe("2026-12-02T06:30:00.000Z");
    expect(nextRunAt({ frequency: "daily", time: "11:00", timezone: "Asia/Kolkata" }, now)).toBe("2026-12-03T05:30:00.000Z");
    expect(nextRunAt({ frequency: "monthly", day_of_month: -1, time: "18:00", timezone: "Asia/Kolkata" }, now)).toBe("2026-12-31T12:30:00.000Z");
    expect(nextRunAt({ frequency: "monthly", day_of_month: 1, time: "09:00", timezone: "America/New_York" }, now)).toBe("2027-01-01T14:00:00.000Z");
    expect(nextRunAt({ frequency: "weekly", weekdays: [], time: "08:00", timezone: "UTC" }, now)).toBeNull();
  });

  it("is safe across daylight-saving changes", () => {
    // Berlin moves to summer time on 29 Mar 2026: 08:00 local is 07:00 UTC before and 06:00 UTC after.
    expect(new Date(zonedInstant("2026-03-27", "08:00", "Europe/Berlin")).toISOString()).toBe("2026-03-27T07:00:00.000Z");
    expect(new Date(zonedInstant("2026-03-30", "08:00", "Europe/Berlin")).toISOString()).toBe("2026-03-30T06:00:00.000Z");
    expect(nextRunAt({ frequency: "daily", time: "08:00", timezone: "Europe/Berlin" }, at("2026-03-28T08:00:00Z"))).toBe("2026-03-29T06:00:00.000Z");
  });
});

describe("dashboards and exports", () => {
  it("validates widgets against the catalogue", () => {
    expect(validateDashboard({ name: "Owner", widgets: [{ kind: "kpi", report_key: "ageing", measure: "total_base", title: null, saved_view_id: null, filters: {}, group_by: null, chart_kind: null, compare: null, size: "s" }] }, { definitions: REPORTS })).toEqual({});
    const bad = validateDashboard(
      {
        name: "",
        widgets: [
          { kind: "kpi", report_key: "ageing", measure: "buyer", title: null, saved_view_id: null, filters: {}, group_by: null, chart_kind: null, compare: null, size: "s" },
          { kind: "chart", report_key: "nope" as never, measure: "x", title: null, saved_view_id: null, filters: {}, group_by: null, chart_kind: null, compare: null, size: "s" },
          { kind: "chart", report_key: "order-book", measure: "count", title: null, saved_view_id: null, filters: {}, group_by: "colour", chart_kind: "bar", compare: null, size: "s" },
        ],
      },
      { definitions: REPORTS },
    );
    expect(bad).toEqual({ name: "nameRequired", "widgets.0.measure": "measureInvalid", "widgets.1.report_key": "unknownReport", "widgets.2.group_by": "groupByInvalid" });
    expect(validateDashboard({ widgets: Array.from({ length: 13 }, () => ({ kind: "table" as const, report_key: "lc" as const, measure: null, title: null, saved_view_id: null, filters: {}, group_by: null, chart_kind: null, compare: null, size: "s" as const })) }, { definitions: REPORTS, partial: true })).toEqual({ widgets: "tooManyWidgets" });
  });

  it("moves widgets and builds their query", () => {
    expect(moveWidget(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveWidget(["a", "b", "c"], 2, -5)).toEqual(["c", "a", "b"]);
    expect(moveWidget(["a"], 3, 0)).toEqual(["a"]);
    const view = { ...defaultViewState(def("order-book")), filters: { delayed: true }, group_by: "buyer" };
    expect(widgetQuery({ kind: "kpi", filters: { country: ["DE"] }, group_by: null }, view)).toMatchObject({ filters: { delayed: true, country: ["DE"] }, group_by: "buyer", limit: 1 });
    expect(widgetQuery({ kind: "table", filters: {}, group_by: "product" }, null)).toMatchObject({ group_by: "product", limit: 10 });
  });

  it("guards exports", () => {
    const d = def("order-book");
    expect(exportGuard(d, "xlsx", 10, 12)).toEqual({ ok: true });
    expect(exportGuard(d, "pdf", 2001, 5)).toEqual({ ok: false, reason: "tooManyRowsForPdf" });
    expect(exportGuard(d, "pdf", 10, 15)).toEqual({ ok: false, reason: "tooManyColumnsForPdf" });
    expect(exportGuard(d, "csv", 0, 5)).toEqual({ ok: false, reason: "nothingToExport" });
    expect(exportGuard({ formats: ["xlsx"] }, "csv", 3, 3)).toEqual({ ok: false, reason: "formatNotAllowed" });
    expect(exportFileName("ageing", "pdf", "2026-12-02")).toBe("ageing-2026-12-02.pdf");
  });
});
