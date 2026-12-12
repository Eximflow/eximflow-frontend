"use client";

// ORG-01 result panel: pass/fail with the rule, RVC % against its threshold, tariff shift, de minimis, per-input chips.
import { Callout, Pill, Ring } from "@/components/ui";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { useLooseT } from "@/components/products/shared";
import { useT } from "@/lib/i18n";
import { chapterOf, findingKind, FINDING_TONE, isExcludedChapter, rvcNumber, type OriginWorksheet } from "@/lib/api/origin";
import { useOriginAgreements } from "@/lib/api/origin/hooks";

export function ResultPanel({ worksheet: w, busy, stale }: { worksheet: OriginWorksheet; busy: boolean; stale: boolean }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const r = w.result;
  const agreement = useOriginAgreements().data?.find((a) => a.code === w.agreement_code);
  const excluded = isExcludedChapter(agreement, w.hs_code);
  // The API's own sentence when the result carries it, else the same words from here.
  const own = /[^.·]*no value tolerance[^.]*\./.exec(r.explanation ?? "")?.[0].trim();
  const level = lt(`origin.textile.level.${r.rule === "CC" ? "chapter" : r.rule === "CTSH" ? "subheading" : "heading"}`);
  const textile = own ?? t("origin.textile.note", { agreement: w.agreement_name ?? w.agreement_code, chapter: chapterOf(w.hs_code), level });
  const pass = r.status === "pass";
  const rule = lt(`origin.rules.${r.rule}`);
  const hasRvc = r.rvc_pct !== null && r.rvc_pct !== undefined;
  return (
    <section aria-label={t("origin.result.title")} aria-busy={busy} data-testid="origin-result" className={cn("flex min-w-0 flex-col gap-4 rounded-card border border-hairline bg-panel p-4 md:p-5", busy && "opacity-70")}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-[14px] font-semibold text-ink">{t("origin.result.title")}</h2>
        <Pill tone={pass ? "ok" : "block"}>{pass ? t("origin.result.qualifies", { rule }) : t("origin.result.fails", { rule })}</Pill>
      </header>

      <div className="flex flex-wrap items-center gap-4">
        {hasRvc && (
          <Ring pct={rvcNumber(r)} label={t("origin.result.rvcLabel", { pct: r.rvc_pct! })} tone={pass ? "ok" : "block"} size={84}>
            {`${r.rvc_pct} %`}
          </Ring>
        )}
        <p className="m-0 min-w-0 flex-1 text-[13.5px] leading-snug text-ink-2" data-testid="origin-explanation">
          {r.explanation}
        </p>
      </div>
      {stale && <p className="m-0 text-[12px] text-ink-4">{t("origin.result.stale")}</p>}

      {excluded && (
        <Callout tone="info">
          <span data-testid="origin-textile-note">{textile}</span>
        </Callout>
      )}

      <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-3">
        <Fact label={t("origin.result.rvc")}>{hasRvc ? (r.threshold_pct ? t("origin.result.rvcAgainst", { pct: r.rvc_pct!, threshold: r.threshold_pct }) : t("origin.result.rvcOnly", { pct: r.rvc_pct! })) : t("origin.result.shiftNone")}</Fact>
        <Fact label={t("origin.result.shift")}>{r.tariff_shift_ok === null || r.tariff_shift_ok === undefined ? t("origin.result.shiftNone") : r.tariff_shift_ok ? t("origin.result.shiftOk") : t("origin.result.shiftBad")}</Fact>
        <Fact label={t("origin.result.deMinimis")}>{excluded || Number(r.de_minimis_pct) === 0 ? t("origin.textile.none") : r.de_minimis_used ? t("origin.result.deMinimisUsed", { pct: r.de_minimis_pct }) : t("origin.result.deMinimisUnused", { pct: r.de_minimis_pct })}</Fact>
      </dl>

      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-[12.5px] font-semibold uppercase tracking-wide text-ink-4">{t("origin.result.inputs")}</h3>
        {w.inputs.length === 0 ? (
          <p className="m-0 text-[13px] text-ink-4">{t("origin.result.noInputs")}</p>
        ) : (
          <ul className="m-0 list-none divide-y divide-line-soft p-0">
            {w.inputs.map((input, i) => {
              const f = r.inputs.find((x) => x.index === i);
              const kind = findingKind(f);
              return (
                <li key={i} data-testid="origin-input-finding" className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[13px] font-medium text-ink">{t("origin.result.inputLine", { n: i + 1, description: input.description })}</span>
                    <span className="text-[12px] text-ink-4">{f?.note}</span>
                  </span>
                  {kind && <Pill tone={FINDING_TONE[kind]}>{lt(`origin.findings.${kind}`)}</Pill>}
                </li>
              );
            })}
          </ul>
        )}
        <p className="m-0 text-[12px] text-ink-4">{t("origin.result.values", { originating: formatMoney({ amount: r.originating_value, currency: w.price_currency }), non: formatMoney({ amount: r.non_originating_value, currency: w.price_currency }) })}</p>
      </div>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className="m-0 text-ink">{children}</dd>
    </div>
  );
}
