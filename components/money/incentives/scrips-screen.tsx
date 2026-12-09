"use client";

// INC-03 Duty credit scrips — balance and expiry; transfer (sell) or use against imports.
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useMemo, useState } from "react";
import { DataTable, DateText, ListPage, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { useScrips, type Scrip, type ScripStatus } from "@/lib/api/incentives";
import * as D from "@/lib/api/payments/decimal";
import { moneyLabel, IncentiveTabs, TableMoney, Meter, StatusPill, useHomePack, useMoneyAccess, useMoneyT, useProceedsT, useSetParams, useUrlFlag, useWorkspaceDay, useFittedColumns } from "../shared";
import { AddScripDialog, ScripActionDialog, ScripMovementsDialog, scripTransferable } from "./scrip-dialogs";

/** A live scrip this close to its expiry gets a warning pill. */
const EXPIRING_DAYS = 60;

const STATUSES: ScripStatus[] = ["active", "partly_used", "used", "transferred", "expired"];
const tone = (s: ScripStatus) => (s === "active" ? "ok" : s === "partly_used" ? "info" : s === "expired" ? "block" : "neutral");

export function ScripsScreen() {
  const t = useProceedsT();
  const tm = useMoneyT();
  const pack = useHomePack();
  useBreadcrumb(t("scrip.title"));
  const { canWrite } = useMoneyAccess();
  const { today } = useWorkspaceDay();
  const q = useScrips();
  const [creating] = useUrlFlag("new");
  const setParams = useSetParams();
  const [acting, setActing] = useState<{ s: Scrip; kind: "utilise" | "transfer" } | null>(null);
  const [viewing, setViewing] = useState<Scrip | null>(null);

  const fields = useMemo<FilterField<Scrip>[]>(
    () => [
      { id: "status", label: t("scrip.statusLabel"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: t(`scrip.status.${s}`) })), value: (r) => r.status },
      { id: "expires_on", label: t("scrip.expires"), type: "date", value: (r) => r.expires_on },
    ],
    [t],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "usable", label: t("scrip.quick.usable"), clauses: [{ field: "status", op: "in", values: ["active", "partly_used"] }] },
      { id: "expiring", label: t("scrip.quick.expiring"), clauses: [{ field: "expires_on", op: "next_days", values: ["60"] }] },
    ],
    [t],
  );
  const list = useListState<Scrip>({ page: "scrips", fields, quickFilters: quick, defaults: { sort: [{ id: "expires_on", desc: false }] } });
  const rows = useMemo(() => list.apply(q.items, { search: (r) => [r.number, r.programme_name].join(" ") }), [list, q.items]);

  const columns = useMemo<TableColumn<Scrip>[]>(
    () => [
      { id: "number", header: t("scrip.number"), kind: "ref", width: 210, hideable: false, value: (r) => r.number, cell: (r) => <span className="mono text-[12.5px] font-medium">{r.number}</span>, card: "title" },
      { id: "programme", width: 130, header: t("scrip.programme"), value: (r) => r.programme_name, card: "subtitle" },
      { id: "issued_on", hidden: true, header: t("scrip.issued"), kind: "date", value: (r) => r.issued_on, cell: (r) => <DateText value={r.issued_on} />, card: "hidden" },
      {
        id: "expires_on",
        header: t("scrip.expires"),
        kind: "date",
        value: (r) => r.expires_on,
        cell: (r) => {
          const days = Math.round((Date.parse(r.expires_on) - Date.parse(today)) / 86_400_000);
          const live = r.status === "active" || r.status === "partly_used";
          return (
            <span className="flex flex-col items-start leading-tight">
              <DateText value={r.expires_on} />
              {live && days < 0 && <span className="text-[11.5px] font-medium text-block-ink">{t("scrip.expired")}</span>}
              {live && days >= 0 && days <= EXPIRING_DAYS && <StatusPill tone={days <= 30 ? "block" : "warn"}>{t("scrip.daysLeft", { count: days })}</StatusPill>}
              {live && days > EXPIRING_DAYS && <span className="text-[11.5px] font-medium text-ink-4">{t("scrip.daysLeft", { count: days })}</span>}
            </span>
          );
        },
        card: "subtitle",
      },
      { id: "credited", header: tm("scrip.credited"), kind: "money", money: (r) => (r.amounts_visible && r.credited_total != null ? { amount: r.credited_total, currency: r.currency } : null), card: "hidden" },
      { id: "face", header: t("scrip.face"), kind: "money", money: (r) => (r.amounts_visible ? { amount: r.face_value, currency: r.currency } : null), card: "hidden" },
      { id: "used", hidden: true, header: t("scrip.utilised"), kind: "money", money: (r) => (r.amounts_visible ? { amount: r.utilised_amount, currency: r.currency } : null), card: "hidden" },
      { id: "transferred", header: t("scrip.transferred"), kind: "money", money: (r) => (r.amounts_visible ? { amount: r.transferred_amount, currency: r.currency } : null), hidden: true, card: "hidden" },
      {
        id: "balance",
        width: 150,
        header: t("scrip.balance"),
        kind: "money",
        money: (r) => (r.amounts_visible ? { amount: r.balance_amount, currency: r.currency } : null),
        cell: (r) => (
          <span className="flex w-28 flex-col items-end gap-1">
            <TableMoney amount={r.balance_amount} currency={r.currency} visible={r.amounts_visible} className="font-medium" />
            <Meter pct={D.isPositive(r.face_value) ? Number(D.share(r.balance_amount, r.face_value, 1)) : 0} label={t("scrip.balance")} tone={tone(r.status) === "block" ? "block" : "ok"} />
          </span>
        ),
        sum: true,
        card: "meta",
      },
      { id: "status", header: t("scrip.statusLabel"), kind: "status", value: (r) => r.status, cell: (r) => (
          <span className="flex flex-col items-start gap-0.5">
            <StatusPill tone={tone(r.status)}>{t(`scrip.status.${r.status}`)}</StatusPill>
            {r.amounts_visible && D.isPositive(r.transfer_discount ?? "0") && <span className="text-[11.5px] text-ink-4">{tm("scrip.discountLine", { amount: moneyLabel(r.transfer_discount, r.currency) })}</span>}
          </span>
        ),
        card: "badge",
      },
    ],
    [t, tm, today],
  );
  const fitted = useFittedColumns(columns, ["transferred", "credited", "programme", "face"]);

  return (
    <>
      <ListPage
        list={list}
        screen="INC-03"
        title={t("scrip.title")}
        noun={t("scrip.noun")}
        meta={<IncentiveTabs />}
        count={rows.length}
        archivable={false}
        primaryAction={canWrite ? { label: t("scrip.add"), onClick: () => setParams({ new: "1" }), shortcut: "C" } : null}
        sortOptions={[
          { id: "expires_on", label: t("scrip.expires") },
          { id: "balance", label: t("scrip.balance") },
        ]}
        loading={q.query.isLoading}
        error={q.query.error}
        onRetry={() => q.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("scrip.emptyTitle"), body: t("scrip.emptyBody") }}
      >
        <DataTable
          label={t("scrip.title")}
          list={list}
          rows={rows}
          columns={fitted}
          getRowId={(r) => r.id}
          sorting="client"
          rowActions={(r) => {
            const live = canWrite && D.isPositive(r.balance_amount) && r.status !== "expired";
            return [
              ...(live ? [{ id: "utilise", label: t("scrip.utilise"), onSelect: () => setActing({ s: r, kind: "utilise" }) }] : []),
              ...(live && scripTransferable(pack.programmes, r.programme_code) ? [{ id: "transfer", label: t("scrip.transfer"), onSelect: () => setActing({ s: r, kind: "transfer" }) }] : []),
              ...(r.movements.length > 0 ? [{ id: "movements", label: tm("scrip.movements"), onSelect: () => setViewing(r) }] : []),
            ];
          }}
          onRowOpen={(r) => (canWrite && D.isPositive(r.balance_amount) && r.status !== "expired" ? setActing({ s: r, kind: "utilise" }) : r.movements.length > 0 ? setViewing(r) : undefined)}
          hasMore={q.hasMore}
          loadingMore={q.isLoadingMore}
          onLoadMore={q.loadMore}
          persistKey="money-scrips"
        />
      </ListPage>
      {acting && <ScripActionDialog scrip={acting.s} kind={acting.kind} onClose={() => setActing(null)} />}
      {viewing && <ScripMovementsDialog scrip={viewing} canWrite={canWrite} onClose={() => setViewing(null)} />}
      <AddScripDialog open={!!creating} onClose={() => setParams({ new: null })} />
    </>
  );
}
