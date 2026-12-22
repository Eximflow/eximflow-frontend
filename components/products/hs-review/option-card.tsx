"use client";

import { useId, type ReactNode } from "react";
import { Confidence } from "@/components/ai/mark";
import { Button } from "@/components/ui";
import { isFullIndianCode, type HsFact, type HsOption } from "@/lib/api/products";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { FULL_DATE, useFactText } from "./text";

/** One suggested tariff line: what it covers, the facts on both sides, and where the line comes from. */
export function HsOptionCard({ option: o, facts, canDecide, disabled, approving, problem, onApprove }: { option: HsOption; facts: HsFact[]; canDecide: boolean; disabled: boolean; approving: boolean; problem: ReactNode; onApprove: () => void }) {
  const t = useT("products");
  const id = useId();
  const fact = useFactText();
  const cite = (ids: string[]) => ids.flatMap((x) => facts.filter((f) => f.id === x)).map((f) => `${fact.label(f)}: ${fact.value(f)}`);
  const full = isFullIndianCode(o.line.code);
  const from = formatDate(o.line.valid_from, FULL_DATE);
  return (
    <li className="min-w-0 rounded-card border border-hairline">
      <article aria-labelledby={id} className="flex min-w-0 flex-col gap-3 px-4 py-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 md:flex-nowrap">
          <h4 id={id} className="m-0 min-w-0 text-[13.5px] font-medium text-ink [overflow-wrap:anywhere]">
            <span className="mono tabular me-2 text-[15px]">{o.line.formatted}</span>
            {o.line.description}
          </h4>
          <Confidence value={o.confidence} bar className="shrink-0" />
        </div>
        <p className="m-0 text-[13px] text-ink-2">{o.why}</p>
        <dl className="m-0 grid gap-3 md:grid-cols-3">
          <Points label={t("hsReview.factsFor")} items={cite(o.supporting)} />
          <Points label={t("hsReview.factsAgainst")} items={cite(o.opposing)} />
          <Points label={t("hsReview.stillNotStated")} items={o.unresolved} />
        </dl>
        <p className="m-0 text-[12px] text-ink-4 [overflow-wrap:anywhere]">
          {o.line.schedule} · {t("hsReview.edition", { edition: o.line.edition })} · {o.line.valid_to ? t("hsReview.inForceRange", { from, to: formatDate(o.line.valid_to, FULL_DATE) }) : t("hsReview.inForceSince", { from })}
        </p>
        {problem}
        {canDecide && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button variant="primary" className="max-md:min-h-11 max-md:w-full" loading={approving} disabled={disabled || !full} aria-label={t("hsReview.approveCode", { code: o.line.formatted })} onClick={onApprove}>
              {t("hsReview.approve")}
            </Button>
            {!full && <span className="text-[12.5px] text-ink-4">{t("hsReview.fullCodeNeeded")}</span>}
          </div>
        )}
      </article>
    </li>
  );
}

function Points({ label, items }: { label: string; items: string[] }) {
  const t = useT("products");
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      {items.length ? (
        items.map((x) => (
          <dd key={x} className="m-0 text-[13px] text-ink-2 [overflow-wrap:anywhere]">
            {x}
          </dd>
        ))
      ) : (
        <dd className="m-0 text-[13px] text-ink-4">{t("hsReview.none")}</dd>
      )}
    </div>
  );
}
