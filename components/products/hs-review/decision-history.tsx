"use client";

import { useId, useState } from "react";
import { Button, Pill } from "@/components/ui";
import { usePersonName } from "@/lib/api/parties/people";
import { formatHs, type HsDecision } from "@/lib/api/products";
import { formatDate, formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { FULL_DATE } from "./text";

const SHORT = 5;

/** Every decision for the country, newest first (the server's order). */
export function DecisionHistory({ decisions }: { decisions: HsDecision[] }) {
  const t = useT("products");
  const id = useId();
  const personName = usePersonName();
  const [all, setAll] = useState(false);
  if (!decisions.length) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1 border-t border-line-soft pt-4">
      <h3 id={id} className="m-0 text-[14px] font-semibold text-ink">
        {t("hsReview.history")}
      </h3>
      <ol className="m-0 flex list-none flex-col p-0">
        {(all ? decisions : decisions.slice(0, SHORT)).map((d) => (
          <li key={d.id} className="flex min-w-0 flex-col gap-1 border-t border-line-soft py-2.5 text-[13px] text-ink-2 first:border-t-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Pill tone={d.outcome === "approved" ? "ok" : "neutral"}>{t(`hsReview.outcome.${d.outcome}`)}</Pill>
              {d.formatted && <span className="mono tabular text-ink">{d.formatted}</span>}
              {d.description && <span className="min-w-0 [overflow-wrap:anywhere]">{d.description}</span>}
            </div>
            {d.reason && <p className="m-0 [overflow-wrap:anywhere]">{t("hsReview.because", { reason: d.reason })}</p>}
            <p className="m-0 text-[12px] text-ink-4 [overflow-wrap:anywhere]">
              {[
                personName(d.decided_by) ?? t("bom.unknownPerson"),
                formatDateTime(d.decided_at, { year: true }),
                t("hsReview.classifiedOn", { date: formatDate(d.classified_on, FULL_DATE) }),
                d.code && d.previous_code && d.previous_code !== d.code ? t("hsReview.replaced", { code: formatHs(d.previous_code) }) : null,
                d.edition ? t("hsReview.edition", { edition: d.edition }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </li>
        ))}
      </ol>
      {!all && decisions.length > SHORT && (
        <Button variant="link" className="self-start" onClick={() => setAll(true)}>
          {t("hsReview.showAll", { count: decisions.length })}
        </Button>
      )}
    </section>
  );
}
