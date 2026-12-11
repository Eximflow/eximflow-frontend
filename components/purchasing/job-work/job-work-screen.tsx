"use client";

// JW-01 Job work orders
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DataTable, DateText, ListPage, StatusText, useListState, type FilterField, type TableColumn } from "@/components/patterns";
import { NoAccess } from "@/components/shell/states";
import { Qty } from "@/components/stock/common";
import { useShortcut } from "@/components/shell/shortcuts";
import { useLooseT, usePermSet } from "@/components/products/shared";
import { useT } from "@/lib/i18n";
import { JOB_WORK_STATUSES, JOB_WORK_TONE, pctText } from "@/lib/api/job-work/logic";
import { searchJobWorkers } from "@/lib/api/job-work/api";
import { useJobWorkOrders } from "@/lib/api/job-work/hooks";
import type { JobWorkOrder, JobWorkStatus } from "@/lib/api/job-work/types";
import { JobWorkStatusText } from "./common";
import { JobWorkFormDialog } from "./job-work-form";

/** What the balance column says: how much was sent and the loss against the allowed loss (warn tone when over). */
function BalanceCell({ order }: { order: JobWorkOrder }) {
  const t = useT("purchasing");
  const b = order.balance;
  if (!b.materials.length || !b.sent || !b.unit) return <span className="text-ink-4">{t("jobWork.noMaterial")}</span>;
  return (
    <span className="flex flex-col">
      <Qty value={b.sent} unit={b.unit} />
      <StatusText tone={b.result === "warn" ? "warn" : "neutral"}>{t("jobWork.balanceCell", { pct: pctText(b.loss_pct) })}</StatusText>
    </span>
  );
}

export function JobWorkScreen() {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const router = useRouter();
  const { perms, ready } = usePermSet();
  const canWrite = perms.has("trade:write");
  const [creating, setCreating] = useState(false);
  const fields = useMemo<FilterField<JobWorkOrder>[]>(
    () => [
      { id: "status", label: t("jobWork.filters.status"), type: "enum", options: JOB_WORK_STATUSES.map((s) => ({ value: s, label: lt(`jobWork.statuses.${s}`), tone: JOB_WORK_TONE[s] })), value: (o) => o.status },
      { id: "worker", label: t("jobWork.filters.jobWorker"), type: "ref", param: "job_worker_id", loadOptions: searchJobWorkers, value: (o) => o.job_worker_id },
      { id: "due", label: t("jobWork.columns.due"), type: "date", value: (o) => o.due_on },
    ],
    [t, lt],
  );
  // Saved views don't know this page yet (the contract's ViewPage lacks "job-work", backend#979), so the list keeps its filters in the URL only.
  const list = useListState<JobWorkOrder>({ page: "job-work", fields, defaults: { sort: [{ id: "ref", desc: true }] }, sortToQuery: () => ({}) });
  // The list endpoint filters on one status and one job worker; every filter also runs on the loaded rows (`list.apply`).
  const statusClause = list.clauses.find((c) => c.field === "status" && c.op === "in");
  const workerClause = list.clauses.find((c) => c.field === "worker" && (c.op === "in" || c.op === "eq"));
  const orders = useJobWorkOrders({
    status: statusClause?.values.length === 1 ? (statusClause.values[0] as JobWorkStatus) : undefined,
    job_worker_id: workerClause?.values.length === 1 ? workerClause.values[0] : undefined,
  });
  const rows = useMemo(() => list.apply(orders.items, { search: (o) => `${o.ref} ${o.job_worker_name ?? ""} ${o.process} ${o.output_product_name ?? ""}` }), [list, orders.items]);
  useShortcut(canWrite ? { id: "jw-new", keys: "n", group: "lists", label: t("jobWork.new"), run: () => setCreating(true) } : null);

  const columns = useMemo<TableColumn<JobWorkOrder>[]>(
    () => [
      { id: "ref", header: t("jobWork.columns.ref"), kind: "ref", width: 140, hideable: false, value: (o) => o.ref, cell: (o) => <span className="mono text-[13px] font-medium text-ink">{o.ref}</span>, card: "title" },
      { id: "worker", header: t("jobWork.columns.jobWorker"), minWidth: 200, value: (o) => o.job_worker_name ?? "", card: "subtitle" },
      { id: "process", header: t("jobWork.columns.process"), minWidth: 240, value: (o) => o.process, cell: (o) => <span className="block max-w-[320px] truncate">{o.process}</span>, card: "meta" },
      { id: "output", header: t("jobWork.columns.output"), width: 190, align: "end", value: (o) => o.output_quantity, cell: (o) => <Qty value={o.output_quantity} unit={o.output_unit} />, card: "meta" },
      { id: "balance", header: t("jobWork.columns.balance"), width: 170, value: (o) => o.balance.sent ?? "", cell: (o) => <BalanceCell order={o} />, card: "hidden" },
      { id: "due", header: t("jobWork.columns.due"), kind: "date", width: 120, value: (o) => o.due_on ?? "", cell: (o) => (o.due_on ? <DateText value={o.due_on} /> : <span className="text-ink-4">—</span>), card: "hidden" },
      { id: "status", header: t("jobWork.columns.status"), width: 150, value: (o) => o.status, cell: (o) => <JobWorkStatusText status={o.status} />, card: "badge" },
    ],
    [t],
  );

  if (ready && !perms.has("trade:read")) return <NoAccess permission="trade:read" what={t("jobWork.forbidden")} />;

  return (
    <>
      <ListPage
        list={list}
        screen="JW-01"
        title={t("jobWork.title")}
        noun={t("jobWork.noun")}
        count={rows.length}
        primaryAction={canWrite ? { label: t("jobWork.new"), onClick: () => setCreating(true), shortcut: "N" } : null}
        archivable={false}
        savedViews={false}
        rememberView={false}
        sortOptions={[{ id: "ref", label: t("jobWork.columns.ref") }, { id: "due", label: t("jobWork.columns.due") }]}
        searchPlaceholder={t("jobWork.search")}
        loading={orders.query.isLoading}
        error={orders.query.error}
        onRetry={() => void orders.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("jobWork.emptyTitle"), body: t("jobWork.emptyBody") }}
      >
        <DataTable
          label={t("jobWork.title")}
          list={list}
          rows={rows}
          columns={columns}
          getRowId={(o) => o.id}
          sorting="client"
          rowHref={(o) => `/purchasing/job-work/${o.id}`}
          rowMuted={(o) => o.status === "cancelled"}
          hasMore={orders.hasMore}
          loadingMore={orders.isLoadingMore}
          onLoadMore={() => void orders.loadMore()}
          persistKey="job-work"
        />
      </ListPage>
      {creating && <JobWorkFormDialog onClose={() => setCreating(false)} onSaved={(o) => router.push(`/purchasing/job-work/${o.id}`)} />}
    </>
  );
}
