/**
 * The mock reports server: turns the synthetic dataset into each report's rows (cells + dims), then the shared
 * pipeline filters, sorts, groups, totals and pages them. Mirrors what `GET /reports/{key}` will do on the
 * backend (API_PLAN §14), including base-currency conversion with the rates it used, pack rules for realisation
 * deadlines and the sales period comparison.
 */
import type { Permission } from "@/lib/permissions-map";
import { mockError } from "@/lib/api/core/mock";
import { buildAgeingReport, ageingToRows } from "./ageing";
import { LICENCE_PROGRAMMES, reportDefinition } from "./catalogue";
import { BUYERS, PEOPLE, PORTS, fxRate, type FxDataset, type FxShipment } from "./fixtures";
import {
  addDays,
  changeRatio,
  compareExact,
  convertAmount,
  currencyScale,
  daysBetween,
  deadlineState,
  delayDays,
  inRange,
  localDate,
  marginRatio,
  monthKey,
  mulAmount,
  normaliseFilters,
  previousPeriod,
  quarterKey,
  ratio,
  samePeriodLastYear,
  subExact,
  sumExact,
} from "./logic";
import { runPipeline, type EngineRow, type PipelineContext } from "./pipeline";
import type { FxRateUsed, Money, ReportDefinition, ReportKey, ReportQuery, ReportResult } from "./types";

export interface EngineContext {
  now: number;
  timeZone: string;
  baseCurrency: string;
  permissions: readonly (Permission | string)[];
  fiscalStartMonth: number;
  /** Realisation period in days for the home pack (India: 9 months). */
  realisationDays: number;
  /** The workspace's home pack: its duty-relief programmes are the licence types (licences report). */
  homePack?: string;
  rateSource?: FxRateUsed["source"];
}

/** Realisation periods per pack (days from the declaration), from the packs' remittance rules. */
export const REALISATION_DAYS: Record<string, number> = { IN: 270, BD: 120, LK: 180, PK: 180, NG: 180, EG: 180 };

export class RateBook {
  used = new Map<string, FxRateUsed>();
  missing = new Set<string>();
  constructor(
    private base: string,
    private rateDate: string,
    private source: FxRateUsed["source"],
  ) {}
  /** amount in `currency` → base Money, or null (and the currency is listed as missing). */
  convert(amount: string, currency: string): Money | null {
    if (currency === this.base) return { amount, currency };
    const rate = fxRate(currency, this.base);
    if (!rate) {
      this.missing.add(currency);
      return null;
    }
    if (!this.used.has(currency)) this.used.set(currency, { currency, rate, rate_date: this.rateDate, source: this.source });
    return { amount: convertAmount(amount, rate, this.base), currency: this.base };
  }
  list(): FxRateUsed[] {
    return [...this.used.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  }
}

const party = (b: { id: string; name: string; country: string }) => ({ id: b.id, name: b.name, country: b.country });
const person = (id: string) => ({ id, name: PEOPLE[id] ?? "Not stated" });
const qty = (value: string, unit: string) => ({ value, unit });
const money = (amount: string, currency: string): Money => ({ amount, currency });
const port = (code: string) => code;

function rowsFor(key: ReportKey, ds: FxDataset, ctx: EngineContext, today: string, rates: RateBook, query: ReportQuery): EngineRow[] {
  switch (key) {
    case "order-book":
      return ds.orders.flatMap((o) =>
        o.lines
          .map((ln, li) => ({ ln, li, balance: subExact(ln.qty, o.shipped[li]) }))
          .filter((x) => compareExact(x.balance, "0") > 0)
          .map(({ ln, li, balance }) => {
            const balanceValue = mulAmount(balance, ln.price, currencyScale(o.currency));
            const delay = delayDays(o.promised, today, true);
            const status = compareExact(o.shipped[li], "0") > 0 ? "part_shipped" : "confirmed";
            return {
              id: `${o.id}:${li}`,
              href: `/sales/orders/${o.id}`,
              tone: delay > 14 ? "block" : delay > 0 ? "warn" : null,
              cells: {
                order: o.number,
                buyer: party(o.buyer),
                product: ln.product.name,
                ordered: qty(ln.qty, ln.product.unit),
                shipped: qty(o.shipped[li], ln.product.unit),
                balance: qty(balance, ln.product.unit),
                fulfilment: ratio(o.shipped[li], ln.qty),
                balance_value: money(balanceValue, o.currency),
                balance_value_base: rates.convert(balanceValue, o.currency),
                promised: o.promised,
                delay_days: delay,
                salesperson: person(o.salesperson),
                status,
                order_date: o.order_date,
              },
              dims: { buyer: o.buyer.id, country: o.buyer.country, salesperson: o.salesperson, status, promised: o.promised, delayed: delay > 0, currency: o.currency, product: ln.product.id, promised_month: monthKey(o.promised) },
              labels: { buyer: o.buyer.name, product: ln.product.name, salesperson: PEOPLE[o.salesperson] ?? "", country: o.buyer.country },
            } satisfies EngineRow;
          }),
      );

    case "shipment-register":
      return ds.shipments.map((s) => ({
        id: s.id,
        href: `/shipments/${s.id}`,
        tone: s.exceptions > 1 ? "block" : s.exceptions ? "warn" : null,
        cells: {
          shipment: s.ref,
          buyer: party(s.buyer),
          phase: s.phase,
          tracks: s.tracks,
          pol: port(s.pol),
          pod: port(s.pod),
          mode: s.mode,
          carrier: s.carrier,
          etd: s.etd,
          eta: s.eta,
          atd: s.atd,
          containers: s.containers,
          exceptions: s.exceptions,
          value: money(s.value, s.currency),
          value_base: rates.convert(s.value, s.currency),
          owner: person(s.owner),
        },
        dims: { phase: s.phase, etd: s.etd, buyer: s.buyer.id, country: s.buyer.country, carrier: s.carrier, mode: s.mode, has_exceptions: s.exceptions > 0, etd_month: monthKey(s.etd) },
        labels: { buyer: s.buyer.name, carrier: s.carrier, country: s.buyer.country },
      }));

    case "pending-documents":
      return ds.documents.map((d) => {
        const dueLocal = localDate(d.due_at, ctx.timeZone);
        const overdue = Date.parse(d.due_at) < ctx.now;
        const soon = Date.parse(d.due_at) - ctx.now <= 48 * 3_600_000;
        return {
          id: d.id,
          href: `/shipments/${d.shipment.id}?tab=documents`,
          tone: overdue ? "block" : soon ? "warn" : null,
          cells: { shipment: d.shipment.ref, document: d.type, status: d.status, owner: person(d.owner), due: d.due_at, blocking: d.blocking, buyer: party(d.shipment.buyer), etd: d.shipment.etd },
          dims: { owner: d.owner, document: d.type, status: d.status, due: dueLocal, overdue, blocking: d.blocking, shipment: d.shipment.id },
          labels: { shipment: d.shipment.ref, owner: PEOPLE[d.owner] ?? "" },
        };
      });

    case "realisation":
      return ds.invoices
        .filter((i) => i.declaration && i.declaration_date)
        .map((i) => {
          const outstanding = subExact(i.total, i.paid, currencyScale(i.currency));
          const due = addDays(i.declaration_date!, ctx.realisationDays);
          const dl = deadlineState(due, today);
          const realised = compareExact(outstanding, "0") <= 0;
          const status = realised ? "realised" : dl.days < 0 ? "overdue" : compareExact(i.paid, "0") > 0 ? "part_realised" : "open";
          return {
            id: i.id,
            href: `/shipments/${i.shipment.id}?tab=money`,
            tone: realised ? null : dl.tone === "neutral" ? null : dl.tone,
            cells: {
              declaration: i.declaration,
              declaration_date: i.declaration_date,
              shipment: i.shipment.ref,
              buyer: party(i.buyer),
              invoice_value: money(i.total, i.currency),
              realised: money(i.paid, i.currency),
              outstanding: money(outstanding, i.currency),
              outstanding_base: rates.convert(outstanding, i.currency),
              due,
              status,
              certificate: i.certificate,
            },
            dims: { due, status, buyer: i.buyer.id, currency: i.currency, overdue: status === "overdue", due_month: monthKey(due), pending: !realised },
            labels: { buyer: i.buyer.name, currency: i.currency },
          };
        });

    case "incentives":
      return ds.incentives.map((c) => {
        const shipped = c.invoice.declaration_date!;
        const age = daysBetween(shipped, today);
        const amount = rates.convert(c.amount_inr, "INR");
        return {
          id: c.id,
          href: `/payments/incentives?id=${c.id}`,
          tone: c.status === "rejected" ? "block" : c.status === "not_claimed" && age > 30 ? "warn" : null,
          cells: { declaration: c.invoice.declaration, shipment: c.invoice.shipment.ref, scheme: c.scheme, amount, status: c.status, claimed_on: c.claimed_on, credited_on: c.credited_on, age_days: age },
          dims: { scheme: c.scheme, status: c.status, shipped, shipped_month: monthKey(shipped) },
        };
      });

    case "export-register":
      return ds.invoices.map((i) => {
        const hs = i.shipment.order.lines[0].product.hs;
        const outstanding = subExact(i.total, i.paid);
        const realisation = compareExact(outstanding, "0") <= 0 ? "realised" : compareExact(i.paid, "0") > 0 ? "part_realised" : "open";
        return {
          id: i.id,
          href: `/payments/invoices/${i.id}`,
          cells: {
            invoice: i.number,
            invoice_date: i.issued,
            declaration: i.declaration,
            declaration_date: i.declaration_date,
            port: port(i.shipment.pol),
            buyer: party(i.buyer),
            country: i.buyer.country,
            hs_code: hs,
            fob: money(i.fob, i.currency),
            fob_base: rates.convert(i.fob, i.currency),
            bl: i.bl,
            realisation,
            certificate: i.certificate,
          },
          dims: { invoice_date: i.issued, buyer: i.buyer.id, country: i.buyer.country, port: i.shipment.pol, currency: i.currency, hs_code: hs, realisation, invoice_month: monthKey(i.issued), hs_chapter: hs.slice(0, 2) },
          labels: { buyer: i.buyer.name, port: PORTS[i.shipment.pol] ?? i.shipment.pol, country: i.buyer.country, hs_chapter: `Chapter ${hs.slice(0, 2)}` },
        };
      });

    case "lc":
      return ds.lcs.map((l) => {
        const balance = subExact(l.amount, l.utilised, currencyScale(l.currency));
        const exp = deadlineState(l.expiry, today);
        return {
          id: l.id,
          href: `/letters-of-credit/${l.id}`,
          tone: l.status === "expired" || l.status === "closed" ? null : exp.tone === "neutral" ? null : exp.tone,
          cells: {
            lc: l.number,
            buyer: party(l.buyer),
            bank: l.bank,
            amount: money(l.amount, l.currency),
            utilised: money(l.utilised, l.currency),
            balance: money(balance, l.currency),
            balance_base: rates.convert(balance, l.currency),
            latest_shipment: l.latest_shipment,
            expiry: l.expiry,
            presentation_days: l.presentation_days,
            status: l.status,
            currency: l.currency,
          },
          dims: { status: l.status, expiry: l.expiry, buyer: l.buyer.id, currency: l.currency, bank: l.bank, expiry_month: monthKey(l.expiry) },
          labels: { buyer: l.buyer.name, bank: l.bank, currency: l.currency },
        };
      });

    case "sales":
      return salesRows(ds, ctx, rates, query);

    case "margin":
      return ds.shipments
        .filter((s) => s.atd)
        .map((s) => {
          const m = marginOf(s, rates, ctx.baseCurrency);
          return {
            id: s.id,
            href: `/shipments/${s.id}?tab=money`,
            tone: m.variance !== null && compareExact(m.variance, "0") < 0 ? "warn" : null,
            cells: {
              shipment: s.ref,
              buyer: party(s.buyer),
              revenue_base: m.revenue === null ? null : money(m.revenue, ctx.baseCurrency),
              costed_cost_base: money(m.costedCost, ctx.baseCurrency),
              costed_margin: marginRatio(m.revenue, m.costedCost),
              actual_cost_base: money(m.actualCost, ctx.baseCurrency),
              actual_margin: marginRatio(m.revenue, m.actualCost),
              variance_base: m.variance === null ? null : money(m.variance, ctx.baseCurrency),
              variance_driver: m.driver,
              etd: s.etd,
            },
            dims: { etd: s.etd, buyer: s.buyer.id, below_costed: m.variance !== null && compareExact(m.variance, "0") < 0, etd_month: monthKey(s.etd), variance_driver: m.driver },
            labels: { buyer: s.buyer.name },
          };
        });

    case "freight":
      return ds.shipments
        .filter((s) => s.atd)
        .map((s) => {
          const freight = rates.convert(s.freight_actual_usd, "USD");
          const local = rates.convert(s.local_usd, "USD");
          const perTeu = freight && local && s.teu > 0 ? money(convertAmount(sumExact([freight.amount, local.amount]), ratio("1", String(s.teu), 8)!, ctx.baseCurrency), ctx.baseCurrency) : null;
          const transit = s.atd && s.ata ? daysBetween(s.atd, s.ata) : null;
          const onTime = s.ata ? s.ata <= s.eta : null;
          const lane = `${s.pol}-${s.pod}`;
          return {
            id: s.id,
            href: `/shipments/${s.id}`,
            cells: {
              shipment: s.ref,
              lane: `${PORTS[s.pol]} → ${PORTS[s.pod]}`,
              carrier: s.carrier,
              forwarder: s.forwarder,
              teu: s.teu,
              freight_base: freight,
              local_base: local,
              per_teu_base: perTeu,
              transit_days: transit,
              on_time: onTime,
              etd: s.etd,
            },
            dims: { etd: s.etd, carrier: s.carrier, forwarder: s.forwarder, mode: s.mode, lane, etd_month: monthKey(s.etd) },
            labels: { lane: `${PORTS[s.pol]} → ${PORTS[s.pod]}`, carrier: s.carrier, forwarder: s.forwarder },
          };
        });

    case "licences": {
      // The seed rows carry the Indian programmes; another pack's licences cycle through its own.
      // A home pack without relief programmes has no licences report (the mock gates it; no rows here either).
      const programmes = Object.keys(LICENCE_PROGRAMMES[ctx.homePack ?? "IN"] ?? {});
      if (!programmes.length) return [];
      return ds.licences.map((l, li) => {
        const type = programmes.includes(l.type) ? l.type : programmes[li % programmes.length];
        const balance = subExact(l.eo_required_inr, l.eo_fulfilled_inr, 2);
        const dl = deadlineState(l.eo_deadline, today, 90, 30);
        const open = l.status === "active";
        return {
          id: l.id,
          href: `/licences/${l.id}`,
          tone: open && dl.tone !== "neutral" ? dl.tone : null,
          cells: {
            licence: l.number,
            type,
            issued: l.issued,
            eo_required_base: rates.convert(l.eo_required_inr, "INR"),
            eo_fulfilled_base: rates.convert(l.eo_fulfilled_inr, "INR"),
            eo_balance_base: rates.convert(balance, "INR"),
            fulfilled: ratio(l.eo_fulfilled_inr, l.eo_required_inr),
            eo_deadline: l.eo_deadline,
            status: l.status,
          },
          dims: { type, status: l.status, eo_deadline: l.eo_deadline },
        };
      });
    }

    case "ageing":
      return []; // served by runAgeing
  }
}

/** Costed vs actual cost of a shipment in base currency, and what moved the margin most. */
export function marginOf(s: FxShipment, rates: RateBook, base: string): { revenue: string | null; costedCost: string; actualCost: string; variance: string | null; driver: string | null } {
  const scale = currencyScale(base);
  const revenue = rates.convert(s.value, s.currency)?.amount ?? null;
  const purchaseInr = sumExact(s.qty.map((q, i) => mulAmount(q, s.order.lines[i].product.cost_inr, 2)), 2);
  const purchaseCosted = rates.convert(purchaseInr, "INR")?.amount ?? "0";
  const purchaseActual = rates.convert(mulAmount(purchaseInr, s.purchase_factor, 2), "INR")?.amount ?? "0";
  const freightCosted = rates.convert(sumExact([s.freight_costed_usd, s.local_usd]), "USD")?.amount ?? "0";
  const freightActual = rates.convert(sumExact([s.freight_actual_usd, s.local_usd]), "USD")?.amount ?? "0";
  const costedCost = sumExact([purchaseCosted, freightCosted], scale);
  const actualCost = sumExact([purchaseActual, freightActual], scale);
  const variance = revenue === null ? null : subExact(costedCost, actualCost, scale);
  const dPurchase = subExact(purchaseActual, purchaseCosted);
  const dFreight = subExact(freightActual, freightCosted);
  const absCmp = (a: string, b: string) => compareExact(a.replace("-", ""), b.replace("-", ""));
  const driver = variance === null ? null : compareExact(dPurchase, "0") === 0 && compareExact(dFreight, "0") === 0 ? "none" : absCmp(dPurchase, dFreight) >= 0 ? "purchase" : "freight";
  return { revenue, costedCost, actualCost, variance, driver };
}

function salesRows(ds: FxDataset, ctx: EngineContext, rates: RateBook, query: ReportQuery): EngineRow[] {
  const def = reportDefinition("sales")!;
  const dim = query.group_by && def.group_by.some((g) => g.key === query.group_by) ? query.group_by : def.default_group_by!;
  const f = query.filters ?? {};
  const period = f.period && typeof f.period === "object" && !Array.isArray(f.period) ? f.period : null;
  const compare = typeof f.compare === "string" ? f.compare : "previous_period";
  const prev = period?.from && period?.to && compare !== "none" ? (compare === "previous_year" ? samePeriodLastYear({ from: period.from, to: period.to }) : previousPeriod({ from: period.from, to: period.to })) : null;
  const countries = Array.isArray(f.country) ? f.country : null;
  const categories = Array.isArray(f.category) ? f.category : null;
  const people = Array.isArray(f.salesperson) ? f.salesperson : null;

  type Line = { key: string; label: string; order: string; qty: string; unit: string; value: string | null };
  const lines = (range: { from?: string | null; to?: string | null } | null): Line[] =>
    ds.orders
      .filter((o) => (!range || inRange(o.order_date, range)) && (!countries || countries.includes(o.buyer.country)) && (!people || people.includes(o.salesperson)))
      .flatMap((o) =>
        o.lines
          .filter((ln) => !categories || categories.includes(ln.product.category))
          .map((ln) => {
            const value = rates.convert(mulAmount(ln.qty, ln.price, currencyScale(o.currency)), o.currency)?.amount ?? null;
            const [key, label] =
              dim === "product"
                ? [ln.product.id, ln.product.name]
                : dim === "category"
                  ? [ln.product.category, ln.product.category]
                  : dim === "country"
                    ? [o.buyer.country, o.buyer.country]
                    : dim === "buyer"
                      ? [o.buyer.id, o.buyer.name]
                      : dim === "salesperson"
                        ? [o.salesperson, PEOPLE[o.salesperson] ?? ""]
                        : dim === "quarter"
                          ? [quarterKey(o.order_date, ctx.fiscalStartMonth), quarterKey(o.order_date, ctx.fiscalStartMonth)]
                          : [monthKey(o.order_date), monthKey(o.order_date)];
            return { key, label, order: o.id, qty: ln.qty, unit: ln.product.unit, value };
          }),
      );

  const current = lines(period);
  const previous = prev ? lines(prev) : [];
  const total = sumExact(current.map((l) => l.value));
  const keys = [...new Set([...current.map((l) => l.key), ...previous.map((l) => l.key)])];
  return keys.map((k) => {
    const cur = current.filter((l) => l.key === k);
    const pre = previous.filter((l) => l.key === k);
    const label = cur[0]?.label ?? pre[0]?.label ?? k;
    const value = sumExact(cur.map((l) => l.value), currencyScale(ctx.baseCurrency));
    const previousValue = prev ? sumExact(pre.map((l) => l.value), currencyScale(ctx.baseCurrency)) : null;
    const units = [...new Set(cur.map((l) => l.unit))];
    return {
      id: k,
      href: dim === "buyer" ? `/parties/${k}` : dim === "product" ? `/products/${k}` : null,
      cells: {
        dimension: dim === "country" ? k : label,
        orders: new Set(cur.map((l) => l.order)).size,
        quantity: units.length === 1 ? qty(sumExact(cur.map((l) => l.qty)), units[0]) : null,
        value_base: money(value, ctx.baseCurrency),
        previous_base: previousValue === null ? null : money(previousValue, ctx.baseCurrency),
        change: changeRatio(value, previousValue),
        share: ratio(value, total),
      },
      dims: {},
    };
  });
}

/** The most groups a `groups_only` run totals (backend cap). */
export const MAX_GROUPS = 1000;

/** Run one report for one person against the dataset. */
export function runReport(ds: FxDataset, key: ReportKey, query: ReportQuery, ctx: EngineContext): ReportResult {
  const def = reportDefinition(key)!;
  const today = localDate(ctx.now, ctx.timeZone);
  const source = query.rate_source ?? ctx.rateSource ?? "reference";
  const rateDate = addDays(today, -1);
  const pctx = (rates: FxRateUsed[], missing: string[]): PipelineContext => ({
    permissions: ctx.permissions,
    today,
    timeZone: ctx.timeZone,
    baseCurrency: ctx.baseCurrency,
    generatedAt: new Date(ctx.now).toISOString(),
    rates,
    missingRates: missing,
  });

  if (key === "ageing") return runAgeing(ds, def, query, ctx, today, rateDate, source, pctx);

  const rates = new RateBook(ctx.baseCurrency, rateDate, source);
  const rows = rowsFor(key, ds, ctx, today, rates, query);
  // Realisation "pending": realised declarations only when the person asks for them.
  const filtered =
    key === "realisation" && !(Array.isArray(query.filters?.status) && query.filters.status.includes("realised"))
      ? rows.filter((r) => r.dims.pending !== false)
      : rows;
  const q: ReportQuery = key === "sales" ? { ...query, group_by: null, filters: {} } : query;
  const piped = runPipeline(def, filtered, q, pctx(rates.list(), [...rates.missing].sort()));
  if (query.groups_only) {
    if (!query.group_by) throw mockError(422, "groups_only needs a group_by", { code: "group_by_required" }, "Unprocessable");
    if (piped.groups.length > MAX_GROUPS) throw mockError(422, "Too many groups to total; read rows instead", { code: "too_many_groups" }, "Unprocessable");
  }
  const result = query.groups_only && q.group_by ? { ...piped, rows: [] } : piped;
  if (key === "sales") {
    // The dimension is the row, not a grouping; the applied filters are the sales filters.
    const dim = query.group_by && def.group_by.some((g) => g.key === query.group_by) ? query.group_by : def.default_group_by;
    return { ...result, group_by: dim, applied_filters: normaliseFilters(def, query.filters) };
  }
  return result;
}

function runAgeing(
  ds: FxDataset,
  def: ReportDefinition,
  query: ReportQuery,
  ctx: EngineContext,
  today: string,
  rateDate: string,
  source: FxRateUsed["source"],
  pctx: (rates: FxRateUsed[], missing: string[]) => PipelineContext,
): ReportResult {
  const report = buildAgeingReport(
    ds.invoices.map((i) => ({ buyer: { id: i.buyer.id, name: i.buyer.name }, currency: i.currency, total: i.total, paid: i.paid, due: i.due, secured: i.secured })),
    {
      today,
      timeZone: ctx.timeZone,
      baseCurrency: ctx.baseCurrency,
      amountsVisible: ctx.permissions.includes("finance:read"),
      rateFor: (c) => {
        const rate = fxRate(c, ctx.baseCurrency);
        return rate ? { rate, rate_date: rateDate } : null;
      },
      source,
    },
  );
  const { rows, rates, missingRates } = ageingToRows(report, (id) => BUYERS.find((b) => b.id === id)?.country ?? "");
  return runPipeline(def, rows, query, pctx(rates, missingRates));
}

