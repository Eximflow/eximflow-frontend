"use client";

// FX-01 › Realised gain/loss: what exchange gain or loss money received in foreign currency realised, per month,
// customer, shipment, invoice or payment. The backend does the maths; this formats it. Needs finance:read.
import { useState } from "react";
import { DataTable, ErrorPanel, type TableColumn } from "@/components/patterns";
import { useWorkspaceDay } from "@/components/money/shared";
import { GainText, LossText, MissingRateLine, useRealisedT } from "@/components/money/realised-fx/shared";
import { Callout, DateInput, Select, Skeleton } from "@/components/ui";
import { REALISED_GROUPS, useRealisedFx, type RealisedFxGroup, type RealisedFxGroupBy } from "@/lib/api/fx-rates";
import { Panel } from "../kit";

export function RealisedFxTab() {
  const t = useRealisedT();
  const { today, ready } = useWorkspaceDay();
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [by, setBy] = useState<RealisedFxGroupBy>("month");
  const date_from = from ?? `${today.slice(0, 8)}01`;
  const date_to = to ?? today;
  const q = useRealisedFx({ date_from, date_to, group_by: by }, { enabled: ready });
  const r = q.data;
  const base = r?.base_currency ?? "";

  const columns: TableColumn<RealisedFxGroup>[] = [
    { id: "group", header: t("table.group"), value: (g) => g.label, card: "title", cell: (g) => <span className="font-medium text-ink">{g.label}</span> },
    { id: "count", header: t("table.count"), value: (g) => g.totals.count, width: 110, align: "end", cell: (g) => <span className="tabular text-ink-2">{g.totals.count}</span> },
    { id: "gains", header: t("table.gains"), value: (g) => g.totals.gains, width: 170, align: "end", cell: (g) => <GainText amount={g.totals.gains} currency={g.totals.base_currency} /> },
    { id: "losses", header: t("table.losses"), value: (g) => g.totals.losses, width: 170, align: "end", cell: (g) => <LossText amount={g.totals.losses} currency={g.totals.base_currency} /> },
    { id: "net", header: t("table.net"), value: (g) => g.totals.net, width: 170, align: "end", card: "subtitle", cell: (g) => <GainText amount={g.totals.net} currency={g.totals.base_currency} className="font-semibold" /> },
  ];

  return (
    <div className="flex flex-col gap-4" data-testid="realised-fx-tab">
      <p className="m-0 text-[13px] text-ink-3">{t("intro", { currency: base || "…" })}</p>
      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-end gap-3 border-b border-line-soft px-4 py-2.5">
          <DateInput label={t("filters.from")} value={date_from} onChange={(v) => setFrom(v)} max={date_to} className="w-[170px]" />
          <DateInput label={t("filters.to")} value={date_to} onChange={(v) => setTo(v)} min={date_from} className="w-[170px]" />
          <Select size="sm" label={t("filters.groupBy")} value={by} onChange={(v) => setBy(v as RealisedFxGroupBy)} options={REALISED_GROUPS.map((g) => ({ value: g, label: t(`filters.groups.${g}`) }))} className="w-[170px]" />
        </div>
        {q.error ? (
          <div className="p-4">
            <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : !r ? (
          <div className="p-4" aria-busy="true">
            <Skeleton className="h-24 w-full" />
          </div>
        ) : r.totals.count === 0 ? (
          <p className="m-0 px-4 py-10 text-center text-[13px] text-ink-4">{t("empty")}</p>
        ) : (
          <>
            <dl aria-label={t("totals.label")} className="m-0 grid grid-cols-2 gap-px bg-line-soft md:grid-cols-4">
              <Tile label={t("totals.net")}>
                <GainText amount={r.totals.net} currency={base} className="text-[18px] font-semibold" />
              </Tile>
              <Tile label={t("totals.gains")}>
                <GainText amount={r.totals.gains} currency={base} className="text-[16px]" />
              </Tile>
              <Tile label={t("totals.losses")}>
                <LossText amount={r.totals.losses} currency={base} className="text-[16px]" />
              </Tile>
              <Tile label={t("totals.count")}>
                <span className="tabular text-[16px] text-ink">{t("totals.countValue", { count: r.totals.count })}</span>
              </Tile>
            </dl>
            {r.totals.missing > 0 && (
              <div className="border-t border-line-soft p-4">
                <Callout tone="warn" title={t("missing.title", { count: r.totals.missing })}>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {r.missing_rates.map((m) => (
                      <li key={`${m.currency}${m.on}`}>
                        <MissingRateLine rate={m} />
                      </li>
                    ))}
                  </ul>
                </Callout>
              </div>
            )}
            <DataTable label={t("table.label")} rows={r.groups} columns={columns} getRowId={(g) => g.key} fill={false} empty={<p className="m-0 px-4 py-10 text-center text-[13px] text-ink-4">{t("empty")}</p>} />
          </>
        )}
      </Panel>
    </div>
  );
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 bg-panel px-4 py-3">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}
