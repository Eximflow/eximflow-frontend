"use client";

// AGT-02 Commissions payable — what each sales representative has earned, per order and invoice, and settling it as one drafted payment.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { DataTable, DateText, ErrorPanel, ListPage, useListState, type BulkAction, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { Skeleton, useToast } from "@/components/ui";
import { useCommissionAccruals, useCommissionSummary, useSettleCommissions } from "@/lib/api/commissions/hooks";
import { reversalReason, reversingNote, settleBlock, settleTotal } from "@/lib/api/commissions/logic";
import { ACCRUAL_STATUSES, type CommissionAccrual, type CommissionAccrualStatus, type CommissionSummaryRow } from "@/lib/api/commissions/types";
import { isApiError } from "@/lib/api/core/errors";
import { formatMoney } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { Amount, StatusPill, inValues, useFittedColumns, useMoneyAccess, useMoneyT } from "../shared";

/** The one value of a filter, or null when none or several are chosen. */
const only = (v: string[] | undefined): string | null => (v?.length === 1 ? v[0] : null);

const tone = (s: CommissionAccrualStatus) => (s === "settled" ? "ok" : s === "in_settlement" ? "info" : s === "reversed" ? "muted" : "warn");

/** Where "View payments" goes: there is no outgoing-payment screen yet, so the payments overview. */
const PAYMENTS_HREF = "/payments";

export function CommissionsScreen() {
  const t = useMoneyT();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const { canWrite } = useMoneyAccess();
  const summary = useCommissionSummary();
  const settle = useSettleCommissions();

  const agents = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of summary.data ?? []) if (!seen.has(r.agent_id)) seen.set(r.agent_id, r.agent_name ?? r.agent_id);
    return [...seen].map(([value, label]) => ({ value, label }));
  }, [summary.data]);

  const fields = useMemo<FilterField<CommissionAccrual>[]>(
    () => [
      { id: "rep", label: t("commissions.representative"), type: "ref", param: "agent_id", options: agents, value: (r) => r.agent_id },
      { id: "status", label: t("commissions.statusLabel"), type: "enum", options: ACCRUAL_STATUSES.map((s) => ({ value: s, label: t(`commissions.status.${s}`) })), value: (r) => r.status },
    ],
    [t, agents],
  );
  const quick = useMemo<QuickFilter[]>(() => [{ id: "accrued", label: t("commissions.status.accrued"), clauses: [{ field: "status", op: "in", values: ["accrued"] }] }], [t]);
  const list = useListState<CommissionAccrual>({ page: "commissions", fields, quickFilters: quick, defaults: { sort: [{ id: "created_at", desc: true }] } });

  // The backend filters by one representative and one status: with several chosen, fetch unfiltered and let the table narrow.
  const accruals = useCommissionAccruals({
    agent_id: only(inValues(list.clauses, "rep")),
    status: (only(inValues(list.clauses, "status")) as CommissionAccrualStatus | undefined) ?? null,
    limit: 100,
  });
  const rows = useMemo(() => list.apply(accruals.items, { search: (r) => [r.order_ref, r.invoice_number, r.agent_name].join(" ") }), [list, accruals.items]);

  const columns = useMemo<TableColumn<CommissionAccrual>[]>(
    () => [
      { id: "order", header: t("commissions.order"), kind: "ref", width: 140, hideable: false, value: (r) => r.order_ref, cell: (r) => <span className="mono text-[12.5px] font-medium">{r.order_ref ?? ""}</span>, card: "title" },
      { id: "invoice", header: t("commissions.invoice"), kind: "ref", width: 150, value: (r) => r.invoice_number, cell: (r) => <span className="mono text-[12.5px] text-ink-3">{r.invoice_number ?? ""}</span>, card: "subtitle" },
      { id: "rep", header: t("commissions.representative"), width: 200, value: (r) => r.agent_name, cell: (r) => <span className="block truncate">{r.agent_name ?? ""}</span>, card: "subtitle" },
      { id: "basis", header: t("commissions.basis"), kind: "money", width: 150, money: (r) => (r.costs_visible && r.basis_amount !== null ? { amount: r.basis_amount, currency: r.currency } : null), cell: (r) => <Amount amount={r.basis_amount} currency={r.currency} visible={r.costs_visible} />, card: "hidden" },
      {
        id: "commission",
        header: t("commissions.commission"),
        kind: "money",
        width: 230,
        money: (r) => (r.costs_visible && r.amount !== null ? { amount: r.amount, currency: r.currency } : null),
        cell: (r) => <CommissionCell row={r} />,
        card: "meta",
      },
      { id: "status", header: t("commissions.statusLabel"), kind: "status", width: 140, value: (r) => r.status, cell: (r) => <StatusPill tone={tone(r.status)}>{t(`commissions.status.${r.status}`)}</StatusPill>, card: "badge" },
      { id: "created_at", header: t("commissions.created"), kind: "date", width: 130, value: (r) => r.created_at, cell: (r) => <DateText value={r.created_at} />, card: "hidden" },
    ],
    [t],
  );
  const fitted = useFittedColumns(columns, ["rep", "basis", "created_at"], canWrite);

  const reasonText = (b: NonNullable<ReturnType<typeof settleBlock>>) => t(`commissions.settleDisabled.${b}`);
  const bulk: BulkAction<CommissionAccrual>[] = canWrite
    ? [
        {
          id: "settle",
          label: t("commissions.settle"),
          disabledReason: (sel) => {
            const b = settleBlock(sel);
            return b ? reasonText(b) : null;
          },
          run: async (sel, clear) => {
            if (settleBlock(sel)) return;
            try {
              const done = await settle.mutateAsync(sel.map((r) => r.id));
              const first = done.accruals[0];
              const amount = `${first.currency} ${formatMoney({ amount: settleTotal(done.accruals), currency: first.currency }, { display: "none" })}`;
              toast(t("commissions.drafted", { name: first.agent_name ?? t("commissions.representative"), amount }), { tone: "ok", action: { label: t("commissions.viewPayments"), onClick: () => router.push(PAYMENTS_HREF) } });
              clear();
            } catch (e) {
              toast(errorText(e), { tone: "block" });
            }
          },
        },
      ]
    : [];

  const retry = () => {
    void accruals.query.refetch();
    void summary.refetch();
  };
  const cards = (summary.data ?? []).filter((s) => !list.clauses.some((c) => c.field === "rep") || inValues(list.clauses, "rep")?.includes(s.agent_id));

  return (
    <ListPage
      list={list}
      screen="AGT-02"
      title={t("commissions.title")}
      noun={t("commissions.noun")}
      meta={
        summary.isLoading ? (
          <Skeleton className="h-[88px] w-full max-w-md" rounded="card" />
        ) : summary.isError && !isApiError(summary.error, "forbidden") ? (
          <ErrorPanel error={summary.error} onRetry={retry} compact />
        ) : cards.length > 0 ? (
          <SummaryCards rows={cards} />
        ) : null
      }
      count={rows.length}
      archivable={false}
      sortOptions={[
        { id: "created_at", label: t("commissions.created") },
        { id: "commission", label: t("commissions.commission") },
      ]}
      loading={accruals.query.isLoading}
      error={accruals.query.error ?? (isApiError(summary.error, "forbidden") ? summary.error : undefined)}
      onRetry={retry}
      isEmpty={rows.length === 0}
      empty={{ title: t("commissions.emptyTitle"), body: t("commissions.emptyBody") }}
    >
      <DataTable
        label={t("commissions.title")}
        list={list}
        rows={rows}
        columns={fitted}
        getRowId={(r) => r.id}
        sorting="client"
        selectable={canWrite}
        bulkActions={bulk}
        hasMore={accruals.hasMore}
        loadingMore={accruals.isLoadingMore}
        onLoadMore={accruals.loadMore}
        persistKey="money-commissions"
      />
    </ListPage>
  );
}

/** The commission, with the reason under a negative item ("Reversed by credit note CN-26-0004", a link when the person can open it). */
function CommissionCell({ row }: { row: CommissionAccrual }) {
  const t = useMoneyT();
  const { canRead } = useMoneyAccess();
  const reason = reversalReason(row);
  const note = reason === "credit_note" ? reversingNote(row, canRead) : null;
  return (
    <span className="flex flex-col items-end gap-0.5">
      <Amount amount={row.amount} currency={row.currency} visible={row.costs_visible} />
      {reason &&
        (note ? (
          <span className="text-[12px] text-ink-4">
            {note.href ? (
              <Link href={note.href} className="text-action hover:underline relative max-md:after:absolute max-md:after:-inset-x-1 max-md:after:top-1/2 max-md:after:h-11 max-md:after:-translate-y-1/2 max-md:after:content-[''] pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']">
                {t("commissions.reversal.credit_note_ref", { number: note.number })}
              </Link>
            ) : (
              t("commissions.reversal.credit_note_ref", { number: note.number })
            )}
          </span>
        ) : (
          <span className="text-[12px] text-ink-4">{t(`commissions.reversal.${reason}`, { invoice: row.invoice_number ?? "" })}</span>
        ))}
    </span>
  );
}

function SummaryCards({ rows }: { rows: CommissionSummaryRow[] }) {
  const t = useMoneyT();
  return (
    <ul aria-label={t("commissions.summaryTitle")} className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((r) => (
        <li key={`${r.agent_id}-${r.currency}`} aria-labelledby={`commission-card-${r.agent_id}-${r.currency}`} className="rounded-card border border-hairline bg-panel p-3.5">
          <div id={`commission-card-${r.agent_id}-${r.currency}`} className="truncate text-[13px] font-medium">
            {r.agent_name} <span className="text-ink-4">· {r.currency}</span>
          </div>
          <dl className="m-0 mt-2 grid grid-cols-3 gap-2 text-[12px]">
            {(["accrued", "in_settlement", "settled"] as const).map((k) => (
              <div key={k} className="min-w-0">
                <dt className="text-ink-4">{t(k === "in_settlement" ? "commissions.inSettlement" : `commissions.${k}`)}</dt>
                <dd className="m-0 mt-0.5 text-[13px]" data-testid={`summary-${r.agent_id}-${r.currency}-${k}`}>
                  <Amount amount={r[k]} currency={r.currency} visible={r.costs_visible} />
                </dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}

