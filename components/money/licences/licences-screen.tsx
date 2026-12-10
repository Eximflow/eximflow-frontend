"use client";

// LIC-01 Licences — duty-relief authorisations of the workspace's packs (India Advance Authorisation and EPCG, EU inward processing,
// Mexico IMMEX…), each named by its pack, with the obligation to discharge and the next date that matters.
import { useMemo } from "react";
import { DataTable, DateText, ListPage, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Pill } from "@/components/ui";
import { isOverEntitlement, licenceProgress, useLicences, type Licence, type LicenceStatus } from "@/lib/api/incentives";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { IncentiveTabs, Meter, StatusPill, TableMoney, moneyLabel, useFittedColumns, useMoneyAccess, useMoneyT, useProceedsT, useSetParams, useUrlFlag, useWorkspaceDay } from "../shared";
import { CreateLicenceDialog } from "./licence-dialogs";

const STATUSES: LicenceStatus[] = ["active", "obligation_fulfilled", "closure_applied", "closed", "expired"];
export const licenceTone = (s: LicenceStatus) => (s === "obligation_fulfilled" || s === "closed" ? "ok" : s === "expired" ? "block" : s === "closure_applied" ? "info" : "neutral");

/** "Next: obligation due 31 Mar 2028": the nearest date still open, in words (null when nothing is open). */
export function useNextDueText() {
  const tm = useMoneyT();
  return (l: Pick<Licence, "next_due">): string | null =>
    l.next_due ? tm(`licences.nextDue.${l.next_due.kind}`, { date: formatDate(l.next_due.on, { day: "numeric", month: "short", year: "numeric" }) }) : null;
}

export function LicencesScreen() {
  const t = useProceedsT();
  const tm = useMoneyT();
  useBreadcrumb(t("licence.title"));
  const nextDueText = useNextDueText();
  const { canWrite } = useMoneyAccess();
  const { today } = useWorkspaceDay();
  const q = useLicences();
  const [creating] = useUrlFlag("new");
  const setParams = useSetParams();
  const fields = useMemo<FilterField<Licence>[]>(() => {
    const programmes = [...new Map(q.items.map((l) => [l.programme_code, l.programme_name])).entries()];
    return [
      { id: "status", label: t("licence.statusLabel"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: tm(`licences.status.${s}`) })), value: (r) => r.status },
      { id: "programme", label: tm("licences.programme"), type: "enum", options: programmes.map(([value, label]) => ({ value, label })), value: (r) => r.programme_code },
      { id: "eo_due_on", label: t("licence.eoDue"), type: "date", value: (r) => r.eo_due_on },
    ];
  }, [t, tm, q.items]);
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "active", label: tm("licences.status.active"), clauses: [{ field: "status", op: "in", values: ["active"] }] },
      { id: "eo_soon", label: t("licence.quick.eoSoon"), clauses: [{ field: "eo_due_on", op: "next_days", values: ["90"] }] },
    ],
    [t, tm],
  );
  const list = useListState<Licence>({ page: "licences", fields, quickFilters: quick, defaults: { sort: [{ id: "eo_due_on", desc: false }] } });
  const rows = useMemo(() => list.apply(q.items, { search: (r) => [r.number, r.programme_name].join(" ") }), [list, q.items]);

  const columns = useMemo<TableColumn<Licence>[]>(
    () => [
      { id: "number", header: t("licence.number"), kind: "ref", width: 170, hideable: false, value: (r) => r.number, cell: (r) => <span className="mono text-[12.5px] font-medium">{r.number}</span>, card: "title" },
      { id: "programme", width: 190, header: tm("licences.programme"), value: (r) => r.programme_name, card: "subtitle" },
      { id: "issued_on", hidden: true, header: t("licence.issued"), kind: "date", value: (r) => r.issued_on, cell: (r) => <DateText value={r.issued_on} />, card: "hidden" },
      { id: "import_valid_until", header: t("licence.importValidity"), kind: "date", value: (r) => r.import_valid_until, cell: (r) => <DateText value={r.import_valid_until} />, card: "hidden" },
      { id: "eo_due_on", hidden: true, header: t("licence.eoDue"), kind: "date", value: (r) => r.eo_due_on, cell: (r) => <DateText value={r.eo_due_on} />, card: "hidden" },
      {
        id: "obligation",
        header: t("licence.obligation"),
        width: 230,
        value: (r) => (r.amounts_visible ? Number(licenceProgress(r, today).eoFulfilledPct) : -1),
        cell: (r) => {
          const p = licenceProgress(r, today);
          return (
            <span className="flex w-48 flex-col gap-1">
              {r.amounts_visible ? (
                <span className="text-[12.5px] tabular-nums">{tm("licences.obligationProgress", { done: moneyLabel(r.eo_fulfilled_value, r.currency) || "—", required: moneyLabel(r.eo_required_value, r.currency) || "—" })}</span>
              ) : (
                <TableMoney amount={null} currency={r.currency} visible={false} />
              )}
              {r.amounts_visible && <Meter pct={Number(p.eoFulfilledPct)} label={t("licence.eoFulfilled")} tone={p.tone === "ok" ? "ok" : p.tone === "block" ? "block" : p.tone === "warn" ? "warn" : "info"} />}
            </span>
          );
        },
        card: "meta",
      },
      {
        id: "next_due",
        header: tm("licences.nextDueHeader"),
        width: 250,
        kind: "date",
        value: (r) => r.next_due?.on ?? "",
        cell: (r) => {
          const text = nextDueText(r);
          const days = r.next_due ? licenceProgress({ ...r, eo_due_on: r.next_due.on }, today).daysToEo : null;
          return text ? (
            <span className="flex flex-col leading-tight">
              <span className="text-[12.5px]">{text}</span>
              {days !== null && days <= 90 && <span className={cn("text-[11.5px] font-medium", days < 30 ? "text-warn-ink" : "text-ink-4")}>{t("licence.daysLeft", { count: days })}</span>}
            </span>
          ) : (
            <span className="text-ink-5">{tm("licences.nothingDue")}</span>
          );
        },
        card: "subtitle",
      },
      {
        id: "status",
        header: t("licence.statusLabel"),
        kind: "status",
        value: (r) => r.status,
        cell: (r) => (
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusPill tone={licenceTone(r.status)}>{tm(`licences.status.${r.status}`)}</StatusPill>
            {isOverEntitlement(r) && <Pill tone="warn">{tm("licences.overEntitlement")}</Pill>}
          </span>
        ),
        card: "badge",
      },
    ],
    [t, tm, today, nextDueText],
  );
  const fitted = useFittedColumns(columns, ["import_valid_until", "programme", "status"]);

  return (
    <>
      <ListPage
        list={list}
        screen="LIC-01"
        title={t("licence.title")}
        noun={t("licence.noun")}
        meta={<IncentiveTabs />}
        count={rows.length}
        archivable={false}
        primaryAction={canWrite ? { label: tm("licences.new"), onClick: () => setParams({ new: "1" }), shortcut: "C" } : null}
        sortOptions={[{ id: "eo_due_on", label: t("licence.eoDue") }]}
        loading={q.query.isLoading}
        error={q.query.error}
        onRetry={() => q.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("licence.emptyTitle"), body: t("licence.emptyBody") }}
      >
        <DataTable
          label={t("licence.title")}
          list={list}
          rows={rows}
          columns={fitted}
          getRowId={(r) => r.id}
          sorting="client"
          rowHref={(r) => `/licences/${r.id}`}
          hasMore={q.hasMore}
          loadingMore={q.isLoadingMore}
          onLoadMore={q.loadMore}
          persistKey="money-licences"
        />
      </ListPage>
      <CreateLicenceDialog open={!!creating} onClose={() => setParams({ new: null })} />
    </>
  );
}
