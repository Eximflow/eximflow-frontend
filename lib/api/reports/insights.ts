/**
 * Report reading helpers: the deterministic "key figures" of a result (concentration, overdue rows, missing
 * rates, biggest movers) and the question → report reading behind "Ask in words". The mock serves the AI twin
 * (`POST /reports/ask`, `POST /reports/{key}/summary`) from these; the real AI answers the same shapes with
 * evidence (row ids) so the UI is identical in both modes.
 */
import { REPORTS, reportDefinition } from "./catalogue";
import { cellDecimal, cellLabel, compareExact, datePreset, ratio, singleMoney, type DatePreset } from "./logic";
import type { FilterValue, ReportAskResult, ReportHighlight, ReportKey, ReportQuery, ReportResult } from "./types";

/** The date filter a question's time words apply to, per report. */
export const MAIN_DATE_FILTER: Record<ReportKey, string | null> = {
  "order-book": "promised",
  "shipment-register": "etd",
  "pending-documents": "due",
  ageing: null,
  realisation: "due",
  incentives: "shipped",
  "export-register": "invoice_date",
  lc: "expiry",
  sales: "period",
  margin: "etd",
  freight: "etd",
  licences: "eo_deadline",
};

/** The measure a result's highlights talk about (the chart's measure, else the first base-money column). */
export function headlineMeasure(result: Pick<ReportResult, "key" | "columns">): string | null {
  const def = reportDefinition(result.key);
  const visible = new Set(result.columns.map((c) => c.key));
  if (def?.chart && def.chart.measure !== "count" && visible.has(def.chart.measure)) return def.chart.measure;
  return result.columns.find((c) => c.type === "money_base")?.key ?? null;
}

const pct = (r: string | null) => (r === null ? "" : `${Math.round(Number(r) * 100)}%`);

/**
 * Up to four plain findings about a result, most important first. Each carries the rows it is about (the
 * evidence) and its tone (block = needs action now).
 */
export function reportHighlights(result: ReportResult): ReportHighlight[] {
  const out: ReportHighlight[] = [];
  const blocking = result.rows.filter((r) => r.tone === "block");
  if (blocking.length) out.push({ text: `${blocking.length} ${blocking.length === 1 ? "row needs" : "rows need"} attention now (overdue or at risk).`, tone: "block", row_ids: blocking.map((r) => r.id), figure: { column: "rows", value: String(blocking.length) } });

  const watch = result.rows.filter((r) => r.tone === "warn");
  if (watch.length) out.push({ text: `${watch.length} ${watch.length === 1 ? "row is" : "rows are"} slipping (past due or close to a deadline): worth a look before they need attention.`, tone: "warn", row_ids: watch.map((r) => r.id), figure: { column: "rows", value: String(watch.length) } });

  const measure = headlineMeasure(result);
  if (measure) {
    const total = singleMoney(result.totals[measure]);
    const top = [...result.rows]
      .map((r) => ({ r, v: cellDecimal(r.cells[measure] ?? null) }))
      .filter((x): x is { r: (typeof result.rows)[number]; v: string } => x.v !== null)
      .sort((a, b) => compareExact(b.v, a.v))[0];
    if (total && top && compareExact(total.amount, "0") > 0) {
      const share = ratio(top.v, total.amount);
      const name = cellLabel(Object.values(top.r.cells).find((v) => v && typeof v === "object" && "name" in v) ?? Object.values(top.r.cells)[0] ?? null);
      if (share && compareExact(share, "0.25") >= 0) out.push({ text: `${name} is ${pct(share)} of the total.`, tone: compareExact(share, "0.5") >= 0 ? "warn" : "info", row_ids: [top.r.id], figure: { column: measure, value: top.v } });
    }
  }

  const changeCol = result.columns.find((c) => c.key === "change");
  if (changeCol) {
    const movers = result.rows.map((r) => ({ r, v: cellDecimal(r.cells.change ?? null) })).filter((x): x is { r: (typeof result.rows)[number]; v: string } => x.v !== null);
    const down = movers.sort((a, b) => compareExact(a.v, b.v))[0];
    if (down && compareExact(down.v, "-0.1") <= 0) out.push({ text: `${cellLabel(down.r.cells.dimension ?? null)} fell ${pct(down.v.replace("-", ""))} on the previous period.`, tone: "warn", row_ids: [down.r.id], figure: { column: "change", value: down.v } });
  }

  if (result.missing_rates.length) out.push({ text: `No exchange rate for ${result.missing_rates.join(", ")}: those amounts are left out of base-currency totals.`, tone: "warn", row_ids: [], figure: null });
  if (result.hidden_columns.length) out.push({ text: `${result.hidden_columns.length} ${result.hidden_columns.length === 1 ? "column is" : "columns are"} hidden for your role.`, tone: "neutral", row_ids: [], figure: null });
  return out.slice(0, 4);
}

/* ------------------------------------------------------------------ question → report */

const COUNTRY_WORDS: Record<string, string> = {
  germany: "DE",
  german: "DE",
  uae: "AE",
  emirates: "AE",
  dubai: "AE",
  brazil: "BR",
  kenya: "KE",
  vietnam: "VN",
  "united states": "US",
  usa: "US",
  america: "US",
  uk: "GB",
  britain: "GB",
  "united kingdom": "GB",
  japan: "JP",
  morocco: "MA",
  singapore: "SG",
  "south africa": "ZA",
  peru: "PE",
  estonia: "EE",
  switzerland: "CH",
};

const RULES: [RegExp, ReportKey][] = [
  [/\b(ageing|aging|overdue invoices?|owe|owes|receivables?|outstanding from)\b/, "ageing"],
  [/\b(order book|open orders?|backlog|unshipped)\b/, "order-book"],
  [/\b(pending documents?|missing documents?|documents? (due|pending|missing))\b/, "pending-documents"],
  [/\b(realis|realiz|proceeds|e-?brc|edpms)/, "realisation"],
  [/\b(incentives?|rodtep|drawback|rosctl)\b/, "incentives"],
  [/\b(export register|shipping bills?|fob)\b/, "export-register"],
  [/\b(lcs?|letters? of credit)\b/, "lc"],
  [/\b(margins?|profit|profitability)\b/, "margin"],
  [/\b(freight|logistics cost|carriers?|lanes?|forwarders?|per teu)\b/, "freight"],
  [/\b(licen[cs]es?|epcg|advance authori[sz]ation|export obligation)\b/, "licences"],
  [/\b(sales|sold|revenue|top (buyers|products|customers)|best.selling)\b/, "sales"],
  [/\b(shipments?|sailings?|containers?|etd|eta)\b/, "shipment-register"],
];

const TIME_WORDS: [RegExp, DatePreset][] = [
  [/\blast month\b/, "last_month"],
  [/\bthis month\b/, "this_month"],
  [/\blast quarter\b/, "last_quarter"],
  [/\bthis quarter\b/, "this_quarter"],
  [/\b(last|previous) (financial|fiscal) year\b/, "last_fy"],
  [/\b(this (financial|fiscal) year|this year|ytd|year to date)\b/, "this_fy"],
  [/\b(next 30 days|next month|coming month)\b/, "next_30"],
  [/\b(last 30 days|past month)\b/, "last_30"],
  [/\b(last 90 days|past 3 months)\b/, "last_90"],
  [/\b(this week|last 7 days)\b/, "last_7"],
];

/** Read a question as a report query. Deterministic; the real AI answers the same shape. */
export function interpretQuestion(question: string, ctx: { now: number; timeZone: string; fiscalStartMonth: number }): ReportAskResult {
  const text = question.toLowerCase();
  const hits = RULES.filter(([re]) => re.test(text)).map(([, k]) => k);
  const key: ReportKey = hits[0] ?? "shipment-register";
  const def = reportDefinition(key)!;
  const filters: Record<string, FilterValue> = {};
  const said: string[] = [def.title];

  const preset = TIME_WORDS.find(([re]) => re.test(text))?.[1];
  const dateKey = MAIN_DATE_FILTER[key];
  if (preset && dateKey) {
    filters[dateKey] = datePreset(preset, ctx.now, ctx.timeZone, ctx.fiscalStartMonth);
    said.push(preset.replace(/_/g, " "));
  }
  const countries = Object.entries(COUNTRY_WORDS)
    .filter(([w]) => new RegExp(`\\b${w}\\b`).test(text))
    .map(([, c]) => c);
  if (countries.length && def.filters.some((f) => f.key === "country")) {
    filters.country = [...new Set(countries)];
    said.push(`in ${[...new Set(countries)].join(", ")}`);
  }
  if (/\b(late|delayed|overdue|behind)\b/.test(text)) {
    const flag = def.filters.find((f) => f.type === "boolean" && ["delayed", "overdue", "overdue_only"].includes(f.key));
    if (flag) {
      filters[flag.key] = true;
      said.push(flag.label.toLowerCase());
    }
  }
  if (/\bexceptions?|problems?|issues?\b/.test(text) && key === "shipment-register") filters.has_exceptions = true;
  if (/\bblocking\b/.test(text) && key === "pending-documents") filters.blocking = true;

  const byMatch = /\bby (product|category|country|buyer|customer|salesperson|month|quarter|lane|carrier|forwarder|phase|owner|status|scheme)\b/.exec(text);
  let group_by: string | null = null;
  if (byMatch) {
    const want = byMatch[1] === "customer" ? "buyer" : byMatch[1];
    group_by = def.group_by.find((g) => g.key === want || g.key.startsWith(want))?.key ?? null;
    if (group_by) said.push(`by ${want}`);
  } else if (key === "sales" && /\btop buyers|customers\b/.test(text)) group_by = "buyer";

  const query: Omit<ReportQuery, "cursor" | "limit"> = { filters, group_by: group_by ?? def.default_group_by, sort: def.default_sort };
  const confident = hits.length === 1 ? 0.92 : hits.length > 1 ? 0.71 : 0.42;
  return {
    id: crypto.randomUUID(),
    question,
    status: "answered",
    report_key: key,
    title: def.title,
    query,
    explanation: said.join(", "),
    confidence: confident,
    alternatives: [...new Set(hits.slice(1))].slice(0, 2).map((k) => ({ report_key: k, title: REPORTS.find((r) => r.key === k)!.title, explanation: REPORTS.find((r) => r.key === k)!.title })),
    dropped: [],
  };
}

