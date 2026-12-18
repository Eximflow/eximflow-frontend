"use client";

// PRD-03h Price history
import { useMemo, useState } from "react";
import { DataTable, ErrorPanel, DateText, NotStated, StatusText, type TableColumn } from "@/components/patterns";
import { Checkbox, DateInput, RefChip, Select, Skeleton, unitLabel } from "@/components/ui";
import { formatDecimal } from "@/lib/format";
import { useT } from "@/lib/i18n";
import type { PriceHistoryEntry, ProductDetail } from "@/lib/api/products";
import { usePriceHistory } from "@/lib/api/products/hooks";
import { subjectHref } from "@/components/shell/subject-links";
import { Section, useLooseT } from "../shared";

/** Unit prices keep up to 4 places (never rounded for display). */
function price(p: string | null): string {
  if (!p) return "—";
  const places = Math.min(4, Math.max(2, (p.split(".")[1] ?? "").replace(/0+$/, "").length));
  return formatDecimal(p, places);
}

export function PriceHistoryTab({ product: p }: { product: ProductDetail }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const [buyer, setBuyer] = useState("");
  const [currency, setCurrency] = useState("");
  const [kind, setKind] = useState("");
  const [range, setRange] = useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  const [drafts, setDrafts] = useState(false);
  const all = usePriceHistory(p.id, {});
  const history = usePriceHistory(p.id, {
    buyer: buyer || undefined,
    currency: currency || undefined,
    kind: (kind || undefined) as PriceHistoryEntry["kind"] | undefined,
    priced_from: range.from || undefined,
    priced_to: range.to || undefined,
    include_drafts: drafts || undefined,
  });
  const buyers = history.first?.buyers ?? [];
  const buyerOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const b of all.first?.buyers ?? []) seen.set(b.buyer_id, b.buyer_name);
    return [{ value: "", label: t("prices.allBuyers") }, ...[...seen].map(([value, label]) => ({ value, label }))];
  }, [all.first, t]);
  const currencyOptions = useMemo(() => [{ value: "", label: t("prices.allCurrencies") }, ...[...new Set((all.first?.buyers ?? []).map((b) => b.currency))].map((c) => ({ value: c, label: c }))], [all.first, t]);

  const columns = useMemo<TableColumn<PriceHistoryEntry>[]>(
    () => [
      { id: "date", header: t("prices.date"), kind: "date", width: 108, value: (r) => r.priced_at, cell: (r) => <DateText value={r.priced_at} />, card: "meta" },
      { id: "kind", header: t("prices.kind"), width: 120, hidden: true, value: (r) => r.kind, cell: (r) => <span className="text-ink-2">{lt(`prices.kinds.${r.kind}`)}</span>, card: "hidden" },
      { id: "ref", header: t("prices.ref"), kind: "ref", width: 136, value: (r) => r.ref, cell: (r) => <RefChip value={r.ref} href={subjectHref(r.kind, r.document_id) ?? undefined} size="sm" />, card: "title" },
      { id: "buyer", header: t("prices.buyer"), minWidth: 180, value: (r) => r.buyer_name, cell: (r) => <span className="truncate">{r.buyer_name}</span>, card: "subtitle" },
      { id: "incoterm", header: t("prices.incoterm"), width: 150, hidden: true, value: (r) => r.incoterm, cell: (r) => (r.incoterm ? <span className="text-ink-2">{`${r.incoterm}${r.incoterm_place ? ` ${r.incoterm_place}` : ""}`}</span> : <NotStated />), card: "hidden" },
      { id: "qty", header: t("prices.quantity"), width: 120, align: "end", value: (r) => r.quantity, cell: (r) => <span className="mono tabular">{formatDecimal(r.quantity, (r.quantity.split(".")[1] ?? "").replace(/0+$/, "").length)} <span className="text-ink-4">{unitLabel(r.unit)}</span></span>, card: "meta" },
      { id: "price", header: t("prices.unitPrice"), width: 140, align: "end", value: (r) => r.unit_price, cell: (r) => <span className="mono tabular font-medium text-ink">{price(r.unit_price)} <span className="font-normal text-ink-4">{r.currency}</span></span>, card: "badge" },
      { id: "discount", header: t("prices.discount"), width: 90, hidden: true, align: "end", value: (r) => r.discount_pct, cell: (r) => (Number(r.discount_pct) ? <span className="mono tabular">{r.discount_pct}%</span> : <span className="text-ink-5">—</span>), card: "hidden" },
      { id: "status", header: t("prices.status"), width: 130, hidden: true, value: (r) => r.status, cell: (r) => <StatusText tone={r.status === "draft" ? "neutral" : r.status === "accepted" || r.status === "confirmed" ? "ok" : "info"}>{r.status_label}</StatusText>, card: "hidden" },
    ],
    [t, lt],
  );

  return (
    <div className="flex flex-col gap-4">
      {all.query.isError && !history.query.isError && (
        <ErrorPanel error={all.query.error} onRetry={() => void all.query.refetch()} />
      )}
      {history.query.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 wide:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24" rounded="card" />
          ))}
        </div>
      ) : buyers.length > 0 ? (
        <ul aria-label={t("prices.summary")} className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 wide:grid-cols-3">
          {buyers.map((b) => (
            <li key={`${b.buyer_id}-${b.currency}-${b.unit}`} className="flex flex-col gap-1.5 rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise">
              <span className="truncate text-[13px] font-medium text-ink-2">{b.buyer_name}</span>
              <span className="mono tabular text-[20px] font-semibold tracking-[-0.01em] text-ink">
                {price(b.last_price)} <span className="text-[13px] font-normal text-ink-4">{b.currency}/{unitLabel(b.unit)}</span>
              </span>
              <span className="text-[12px] text-ink-4">
                {t("prices.range", { min: price(b.min_price), max: price(b.max_price) })} · {t("prices.entries", { count: b.count })}
              </span>
              <span className="text-[12px] text-ink-4">
                {t("prices.last")} <span className="mono">{b.last_ref}</span> · <DateText value={b.last_priced_at} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <Section id="prd-prices" title={t("prices.title")}>
        <div className="border-b border-line-soft px-4 py-3 md:px-5">
          <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
            <Select label={t("prices.buyer")} value={buyer} onChange={setBuyer} options={buyerOptions} className="col-span-2" size="sm" />
            <Select label={t("prices.currency")} value={currency} onChange={setCurrency} options={currencyOptions} size="sm" />
            <Select
              label={t("prices.kind")}
              value={kind}
              onChange={setKind}
              options={[{ value: "", label: t("prices.allKinds") }, { value: "quotation", label: lt("prices.kinds.quotation") }, { value: "sales_order", label: lt("prices.kinds.sales_order") }]}
              size="sm"
            />
            <DateInput label={t("prices.from")} value={range.from ?? ""} onChange={(v) => setRange((r) => ({ ...r, from: v || null }))} />
            <DateInput label={t("prices.to")} value={range.to ?? ""} onChange={(v) => setRange((r) => ({ ...r, to: v || null }))} />
            <Checkbox checked={drafts} onChange={setDrafts} label={t("prices.includeDrafts")} className="col-span-2 sm:pb-2" />
          </div>
        </div>
        <div className="p-2 md:p-3">
          {history.query.isError ? (
            <ErrorPanel error={history.query.error} onRetry={() => void history.query.refetch()} />
          ) : (
            <DataTable
              label={t("prices.title")}
              rows={history.items}
              columns={columns}
              getRowId={(r) => r.line_id}
              sorting="server"
              loading={history.query.isLoading}
              hasMore={history.hasMore}
              loadingMore={history.isLoadingMore}
              onLoadMore={() => void history.loadMore()}
              fill={false}
              persistKey="product-price-history"
              empty={<p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{t("prices.empty")}</p>}
            />
          )}
        </div>
      </Section>
    </div>
  );
}
