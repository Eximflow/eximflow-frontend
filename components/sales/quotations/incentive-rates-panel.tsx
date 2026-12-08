"use client";

// QUO-03 the pack's dated rate for one incentive programme, line by line (ADR 0138). Presentational: the cost sheet
// fetches the preview and owns the confirm flag; nothing here saves or confirms anything by itself.
import Link from "next/link";
import { Banner } from "@/components/patterns";
import { Button, MoneyText, Pill, countryName, unitLabel } from "@/components/ui";
import { formatDate, formatDecimal } from "@/lib/format";
import type { Tone } from "@/lib/api/core/types";
import type { IncentiveLineRate, IncentiveRatesPreview } from "@/lib/api/quotations";
import { useSalesT, useSalesTx } from "../shared";

export interface PanelLine {
  line_no: number;
  description: string;
  product_id: string | null;
}

const TONES: Record<string, Tone> = { applied: "ok", unverified: "warn", cap_unit: "warn", fx_missing: "warn", no_code: "neutral", no_rate: "neutral" };
const DATE = { day: "numeric", month: "short", year: "numeric" } as const;

/** "1.2000" reads as "1.2": the pack stores four places, people read the rate. */
const plain = (v: string) => formatDecimal(v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v);

/** The source's host when it is an http(s) URL, else null (shown as plain text). */
function sourceHost(source: string): string | null {
  try {
    const u = new URL(source);
    return u.protocol === "http:" || u.protocol === "https:" ? u.host : null;
  } catch {
    return null;
  }
}

export function IncentiveRatesPanel({
  programme,
  preview,
  savedRates,
  confirm,
  savedConfirm,
  canEdit,
  lines,
  onConfirm,
}: {
  programme: { code: string; name: string };
  preview: IncentiveRatesPreview;
  /** The saved sheet's per-line rows (`result.incentive_rates`): the only place `fx_missing` can show. */
  savedRates?: readonly IncentiveLineRate[];
  /** The editor's choice to count unchecked rates (not saved until the sheet is). */
  confirm: boolean;
  /** The stored entry already has `confirm_unverified: true`. */
  savedConfirm: boolean;
  canEdit: boolean;
  lines: readonly PanelLine[];
  onConfirm: (confirm: boolean) => void;
}) {
  const t = useSalesT();
  const tx = useSalesTx();
  const rows = preview.rates.filter((r) => r.programme === programme.code);
  const unverified = rows.filter((r) => r.status === "unverified").length;

  /** The status text and tone of a line (D5): the saved fx_missing wins, an unchecked rate follows the confirmation. */
  const statusOf = (r: IncentiveLineRate): { text: string; tone: Tone } => {
    const saved = savedRates?.find((x) => x.programme === r.programme && x.line_no === r.line_no);
    if (saved?.status === "fx_missing") return { text: tx("costing.pack.status.fx_missing"), tone: "warn" };
    if (r.status === "unverified") {
      if (confirm && savedConfirm) return { text: t("costing.pack.confirmedSaved"), tone: "ok" };
      if (confirm) return { text: t("costing.pack.confirmedPending"), tone: "warn" };
    }
    if ((t as unknown as { has: (k: string) => boolean }).has(`costing.pack.status.${r.status}`)) return { text: tx(`costing.pack.status.${r.status}`), tone: TONES[r.status] ?? "neutral" };
    return { text: r.status_label, tone: "neutral" };
  };

  const when = formatDate(preview.rates_on, DATE);

  return (
    <div className="flex flex-col gap-2.5" data-testid={`pack-rates-${programme.code}`}>
      <p className="m-0 text-[12.5px] text-ink-3">{preview.destination_country ? t("costing.pack.asOf", { date: when, country: countryName(preview.destination_country) }) : t("costing.pack.asOfNoDestination", { date: when })}</p>
      {canEdit && unverified > 0 && (
        <Banner
          tone="warn"
          action={
            <Button size="sm" onClick={() => onConfirm(!confirm)}>
              {confirm ? t("costing.pack.undoConfirm") : t("costing.pack.useAnyway")}
            </Button>
          }
        >
          {t("costing.pack.unverifiedBanner", { n: unverified })}
        </Banner>
      )}
      <ol className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-control border border-line-soft p-0">
        {rows.map((r) => {
          const status = statusOf(r);
          const line = lines.find((l) => l.line_no === r.line_no);
          const open = r.valid_to === null || r.valid_to === undefined;
          return (
            <li key={`${r.programme}-${r.line_no}`} className="flex flex-col gap-1.5 px-3 py-2.5 text-[12.5px]">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="min-w-0 break-words font-medium">
                  {t("costing.lineN", { n: r.line_no })}
                  {line ? <span className="font-normal text-ink-3"> · {line.description}</span> : null}
                </span>
                <Pill tone={status.tone} className="h-auto min-h-5 max-w-full whitespace-normal py-0.5 leading-snug">
                  {status.text}
                </Pill>
              </div>
              {r.tariff_code ? (
                <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-ink-3">
                  <span className="mono text-ink">{r.tariff_code}</span>
                  {r.matched_prefix && <span>{t("costing.pack.matched", { prefix: r.matched_prefix })}</span>}
                  {r.code_source === "hs_code" && <span>{t("costing.pack.fromHs")}</span>}
                </p>
              ) : (
                line?.product_id && (
                  <Link href={`/products/${line.product_id}/classification`} className="w-fit text-action underline-offset-2 hover:underline">
                    {t("costing.pack.addCode")}
                  </Link>
                )
              )}
              {r.rate_pct && (
                <p className="m-0 flex flex-wrap items-baseline gap-x-2">
                  <span className="mono tabular text-[13px] font-medium">{t("costing.pack.rate", { rate: plain(r.rate_pct) })}</span>
                  {r.notified_rate_pct && r.notified_rate_pct !== r.rate_pct && <span className="text-ink-3">{t("costing.pack.notified", { rate: plain(r.notified_rate_pct) })}</span>}
                  {r.cap_amount && (
                    <span className="inline-flex flex-wrap items-baseline gap-1 text-ink-3">
                      {t("costing.pack.cap")}
                      {r.cap_currency ? <MoneyText amount={r.cap_amount} currency={r.cap_currency} size="sm" /> : plain(r.cap_amount)}
                      {t("costing.pack.capPer", { unit: r.cap_unit ? unitLabel(r.cap_unit) : "—" })}
                    </span>
                  )}
                </p>
              )}
              {r.valid_from && <p className="m-0 text-ink-3">{open ? t("costing.pack.inForceOpen", { from: formatDate(r.valid_from, DATE) }) : t("costing.pack.inForce", { from: formatDate(r.valid_from, DATE), to: formatDate(r.valid_to as string, DATE) })}</p>}
              {(r.notes ?? []).map((n) => (
                <p key={n} className="m-0 text-ink-3">
                  {n}
                </p>
              ))}
              {(r.sources ?? []).length > 0 && (
                <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-ink-4">
                  <span>{t("costing.pack.sources")}</span>
                  {(r.sources ?? []).map((s) => {
                    const host = sourceHost(s);
                    return host ? (
                      <a key={s} href={s} target="_blank" rel="noopener noreferrer" className="break-all text-action underline-offset-2 hover:underline">
                        {host}
                      </a>
                    ) : (
                      <span key={s} className="break-all">
                        {s}
                      </span>
                    );
                  })}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
