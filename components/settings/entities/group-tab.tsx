"use client";

// SET-18 Group: per-entity figures and the consolidated total. The backend does the maths (consolidated excludes
// inter-company); this only formats decimal strings.
import { useGroupSummary } from "@/lib/api/entities/hooks";
import { GROUP_MEASURES, isZeroAmount, type SummaryAmount } from "@/lib/api/entities";
import { formatDate, formatMoney } from "@/lib/format";
import { ErrorPanel } from "@/components/patterns";
import { EmptyState } from "@/components/ui";
import { Panel, PanelHead } from "../kit";
import { useEntitiesT } from "./t";

function Amounts({ rows }: { rows: readonly SummaryAmount[] }) {
  const { t } = useEntitiesT();
  const shown = rows.filter((r) => !isZeroAmount(r.external) || !isZeroAmount(r.intercompany));
  if (!shown.length) return <span className="text-ink-4">{t("group.none")}</span>;
  return (
    <span className="flex flex-col gap-0.5">
      {shown.map((r) => (
        <span key={r.currency} className="flex flex-col">
          <span className="mono whitespace-nowrap text-ink">{formatMoney({ amount: r.external, currency: r.currency })}</span>
          {!isZeroAmount(r.intercompany) && <span className="text-[11.5px] text-ink-4">{t("group.intercompany", { amount: formatMoney({ amount: r.intercompany, currency: r.currency }) })}</span>}
        </span>
      ))}
    </span>
  );
}

export function GroupTab() {
  const { t, tx } = useEntitiesT();
  const q = useGroupSummary();
  if (q.error) return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <div className="skeleton h-[220px] rounded-card" aria-busy="true" />;
  const g = q.data;
  if (!g.entities.length) {
    return (
      <Panel>
        <EmptyState title={t("group.empty.title")} drawing="doc">
          {t("group.empty.body")}
        </EmptyState>
      </Panel>
    );
  }
  return (
    <div className="flex flex-col gap-4" data-testid="group-summary">
      <Panel className="overflow-hidden">
        <PanelHead title={t("group.consolidated")} meta={t("group.consolidatedMeta", { currency: g.base_currency, date: formatDate(g.as_of) })} />
        <dl className="m-0 grid gap-px bg-line-soft sm:grid-cols-3">
          {g.consolidated.map((c) => (
            <div key={c.measure} className="flex flex-col gap-1 bg-panel px-4 py-3">
              <dt className="text-[12px] text-ink-4">{tx(`group.measures.${c.measure}`)}</dt>
              <dd className="m-0 mono text-[15px] font-semibold text-ink">{formatMoney({ amount: c.amount, currency: g.base_currency })}</dd>
              {!!c.unconverted?.length && (
                <dd className="m-0 text-[11.5px] text-warn-ink">{t("group.unconverted", { list: c.unconverted.map((u) => formatMoney({ amount: u.external, currency: u.currency })).join(", ") })}</dd>
              )}
            </div>
          ))}
        </dl>
      </Panel>
      <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2" aria-label={t("group.perEntity")}>
        {g.entities.map((e) => (
          <li key={e.entity_id}>
            <Panel as="article" className="h-full">
              <PanelHead title={<span className="mono">{e.code}</span>} meta={t("group.baseCurrency", { currency: e.base_currency })} />
              <dl className="m-0 flex flex-col divide-y divide-hairline px-4">
                {GROUP_MEASURES.map((m) => (
                  <div key={m} className="flex items-start justify-between gap-4 py-2.5">
                    <dt className="text-[13px] text-ink-3">{tx(`group.measures.${m}`)}</dt>
                    <dd className="m-0 text-end text-[13.5px]">
                      <Amounts rows={e[m]} />
                    </dd>
                  </div>
                ))}
              </dl>
            </Panel>
          </li>
        ))}
      </ul>
      <p className="m-0 text-[12.5px] text-ink-4">{t("group.footnote")}</p>
    </div>
  );
}
