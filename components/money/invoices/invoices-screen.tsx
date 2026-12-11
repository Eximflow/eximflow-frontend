"use client";

// INV-01 Invoices — every receivable invoice with its status, due date and what is still owed; list or board.
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DataTable, DateText, ListPage, useListState, type BulkAction, type FilterField, type GroupDef, type QuickFilter, type TableColumn } from "@/components/patterns";
import { Board, type BoardColumn } from "@/components/views";
import { PartyChip, RefChip, Segmented, Skeleton, useToast } from "@/components/ui";
import { useShortcut } from "@/components/shell/shortcuts";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { invoiceTone, useDraftReminder, useInvoiceBoard, useInvoiceList, type Invoice, type InvoiceGroupBy, type InvoiceStatus } from "@/lib/api/invoices";
import { BUCKET_ORDER, dueTone, useCustomers } from "@/lib/api/payments";
import { cn } from "@/lib/cn";
import { useErrorText } from "@/lib/i18n/errors";
import { Amount, CurrencyStack, TableMoney, MoneyTabs, StatusPill, inValues, useMoneyAccess, useMoneyT, useSetParams, useUrlFlag, useWorkspaceDay, useFittedColumns } from "../shared";
import { NewInvoiceDrawer } from "./invoice-create";
// BM-180 government files (#162) start
import { useGovFilesBulk } from "@/components/gov-files";
// #162 end

const STATUSES: InvoiceStatus[] = ["draft", "open", "partially_paid", "paid", "credited", "cancelled"];

export function InvoicesScreen() {
  const t = useMoneyT();
  const router = useRouter();
  const { canWrite } = useMoneyAccess();
  const { today } = useWorkspaceDay();
  const customers = useCustomers();
  const [creating] = useUrlFlag("new");
  const [orderId] = useUrlFlag("order");
  const setParams = useSetParams();
  const [boardBy, setBoardBy] = useState<InvoiceGroupBy>("bucket");
  const draft = useDraftReminder();
  const toast = useToast();
  const errorText = useErrorText();

  const fields = useMemo<FilterField<Invoice>[]>(
    () => [
      { id: "status", label: t("invoice.statusLabel"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })), value: (r) => r.status },
      { id: "bucket", label: t("invoice.bucketLabel"), type: "enum", options: BUCKET_ORDER.map((b) => ({ value: b, label: t(`bucket.${b}`) })), value: (r) => r.bucket },
      { id: "customer", label: t("invoice.customer"), type: "ref", param: "customer_id", options: (customers.data ?? []).map((c) => ({ value: c.id, label: c.name, hint: c.country ?? undefined })), value: (r) => r.customer_id },
      { id: "kind", label: t("invoice.kindLabel"), type: "enum", options: [{ value: "commercial", label: t("invoice.kind.commercial") }, { value: "proforma", label: t("invoice.kind.proforma") }], value: (r) => r.kind },
      { id: "currency", label: t("common.currency"), type: "text", value: (r) => r.currency, group: t("common.money") },
      { id: "outstanding", label: t("invoice.outstanding"), type: "money", value: (r) => r.outstanding_amount, group: t("common.money") },
      { id: "due_date", label: t("invoice.dueDate"), type: "date", value: (r) => r.due_date, group: t("common.dates") },
      { id: "issue_date", label: t("invoice.issueDate"), type: "date", value: (r) => r.issue_date, group: t("common.dates") },
    ],
    [t, customers.data],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "overdue", label: t("invoice.quick.overdue"), clauses: [{ field: "bucket", op: "in", values: ["1_30", "31_60", "61_90", "90_plus"] }] },
      { id: "due_week", label: t("invoice.quick.dueWeek"), clauses: [{ field: "due_date", op: "next_days", values: ["7"] }] },
      { id: "open", label: t("invoice.quick.open"), clauses: [{ field: "status", op: "in", values: ["open", "partially_paid"] }] },
      { id: "partly", label: t("invoice.quick.partly"), clauses: [{ field: "status", op: "in", values: ["partially_paid"] }] },
      { id: "drafts", label: t("invoice.quick.drafts"), clauses: [{ field: "status", op: "in", values: ["draft"] }] },
    ],
    [t],
  );
  const list = useListState<Invoice>({ page: "invoices", fields, quickFilters: quick, defaults: { sort: [{ id: "due_date", desc: false }] } });
  const status = inValues(list.clauses, "status") as InvoiceStatus[] | undefined;
  const buckets = inValues(list.clauses, "bucket");
  const customer = inValues(list.clauses, "customer")?.[0];
  const query = { status, bucket: buckets?.length === 1 ? (buckets[0] as Invoice["bucket"]) : undefined, customer_id: customer, q: list.q.trim() || undefined, limit: 100 };
  const isBoard = list.view === "board";
  const invoices = useInvoiceList(query, { enabled: !isBoard });
  const board = useInvoiceBoard({ ...query, group_by: boardBy, show_empty: boardBy === "bucket" }, { enabled: isBoard });
  const rows = useMemo(() => list.apply(invoices.items, { search: (r) => [r.ref, r.pi_number, r.buyer_reference, r.customer_name].join(" ") }), [list, invoices.items]);

  const openNew = () => setParams({ new: "1" });
  useShortcut(canWrite ? { id: "money-new-invoice", keys: "c", group: "lists", label: t("invoice.new"), run: openNew } : null);
  usePaletteAction(canWrite ? { id: "money-new-invoice", label: t("invoice.new"), keywords: t("invoice.keywords"), icon: "plus", run: openNew } : null);

  const groups = useMemo<GroupDef<Invoice>[]>(
    () => [
      { id: "bucket", label: t("invoice.bucketLabel"), value: (r) => r.bucket ?? "none", labelOf: (k) => (k === "none" ? t("invoice.noBucket") : t(`bucket.${k as "current"}`)), order: [...BUCKET_ORDER, "none"] },
      { id: "customer", label: t("invoice.customer"), value: (r) => r.customer_id, labelOf: (_k, r) => r?.customer_name ?? "" },
      { id: "status", label: t("invoice.statusLabel"), value: (r) => r.status, labelOf: (k) => t(`status.${k as InvoiceStatus}`), order: STATUSES },
      { id: "currency", label: t("common.currency"), value: (r) => r.currency },
    ],
    [t],
  );

  const columns = useMemo<TableColumn<Invoice>[]>(
    () => [
      { id: "ref", header: t("invoice.ref"), kind: "ref", width: 150, hideable: false, value: (r) => r.ref, cell: (r) => <RefChip value={r.ref ?? t("invoice.draft")} href={`/payments/invoices/${r.id}`} />, card: "title" },
      { id: "customer", header: t("invoice.customer"), kind: "party", width: 210, value: (r) => r.customer_name, cell: (r) => <PartyChip name={r.customer_name ?? ""} size="sm" />, card: "subtitle" },
      { id: "kind", header: t("invoice.kindLabel"), value: (r) => r.kind, cell: (r) => <span className="text-ink-3">{t(`invoice.kindShort.${r.kind}`)}</span>, hidden: true, card: "hidden" },
      { id: "issue_date", header: t("invoice.issueDate"), kind: "date", value: (r) => r.issue_date, cell: (r) => <DateText value={r.issue_date} />, card: "hidden" },
      {
        id: "due_date",
        header: t("invoice.dueDate"),
        kind: "date",
        value: (r) => r.due_date,
        cell: (r) => {
          const open = r.status === "open" || r.status === "partially_paid";
          const tone = open ? dueTone(r.due_date, today) : "neutral";
          return (
            <span className="flex flex-col leading-tight">
              <DateText value={r.due_date} />
              {open && r.days_overdue > 0 && <span className={cn("text-[11.5px] font-medium", tone === "block" ? "text-block-ink" : "text-warn-ink")}>{t("reminder.daysLate", { count: r.days_overdue })}</span>}
            </span>
          );
        },
        card: "subtitle",
      },
      { id: "total", width: 150, header: t("invoice.total"), kind: "money", money: (r) => (r.amounts_visible && r.total_amount ? { amount: r.adjusted_total ?? r.total_amount, currency: r.currency } : null), card: "hidden" },
      {
        id: "outstanding",
        width: 150,
        header: t("invoice.outstanding"),
        kind: "money",
        money: (r) => (r.amounts_visible && r.outstanding_amount ? { amount: r.outstanding_amount, currency: r.currency } : null),
        cell: (r) => <TableMoney amount={r.outstanding_amount} currency={r.currency} visible={r.amounts_visible} className="font-medium" />,
        sum: true,
        card: "meta",
      },
      { id: "status", width: 130, header: t("invoice.statusLabel"), kind: "status", value: (r) => r.status, cell: (r) => <StatusPill tone={invoiceTone(r)}>{t(`status.${r.status}`)}</StatusPill>, card: "badge" },
      { id: "bucket", header: t("invoice.bucketLabel"), hidden: true, value: (r) => r.bucket, cell: (r) => (r.bucket ? <span className="text-ink-3">{t(`bucket.${r.bucket}`)}</span> : <span className="text-ink-5">—</span>), card: "hidden" },
      { id: "buyer_reference", header: t("invoice.buyerReference"), value: (r) => r.buyer_reference, cell: (r) => <span className="mono text-[12.5px] text-ink-3">{r.buyer_reference ?? "—"}</span>, hidden: true, card: "hidden" },
    ],
    [t, today],
  );

  // BM-180 government files (#162) start
  const gov = useGovFilesBulk<Invoice>("invoice", canWrite);
  // #162 end
  const bulk: BulkAction<Invoice>[] = canWrite
    ? [
        {
          id: "remind",
          label: t("invoice.bulkRemind"),
          disabledReason: (rs) => (rs.some((r) => r.status !== "open" && r.status !== "partially_paid") ? t("invoice.bulkRemindOpenOnly") : null),
          run: async (rs, clear) => {
            let ok = 0;
            const failed: string[] = [];
            for (const r of rs) {
              try {
                await draft.mutateAsync({ invoiceId: r.id });
                ok += 1;
              } catch (e) {
                failed.push(`${r.ref}: ${errorText(e)}`);
              }
            }
            toast(t("invoice.bulkRemindDone", { count: ok }), { tone: failed.length ? "warn" : "ok", description: failed.join("\n") || undefined });
            clear();
          },
        },
        // #162 government files: one "Download <file>" per kind the workspace's packs define
        ...gov.actions,
      ]
    : [];
  const fitted = useFittedColumns(columns, ["issue_date", "total"], bulk.length > 0);

  const boardColumns = useMemo<BoardColumn<Invoice>[]>(
    () =>
      (board.data?.groups ?? []).map((g) => ({
        key: g.key,
        label: boardBy === "bucket" ? t(`bucket.${g.key as "current"}`) : g.label,
        items: g.items,
        meta: (
          <span className="flex flex-col items-end text-[11.5px]">
            <CurrencyStack items={g.totals} size="sm" empty="—" />
            {g.payment_pattern && g.payment_pattern.sample_size > 0 && <span className="text-ink-4">{g.payment_pattern.label}</span>}
          </span>
        ),
      })),
    [board.data, boardBy, t],
  );

  return (
    <>
      <ListPage
        list={list}
        screen="INV-01"
        title={t("invoice.title")}
        noun={t("invoice.nounPlural")}
        meta={<MoneyTabs />}
        count={isBoard ? board.data?.groups.reduce((n, g) => n + g.count, 0) ?? null : rows.length}
        views={["list", "board"]}
        archivable={false}
        primaryAction={canWrite ? { label: t("invoice.new"), onClick: openNew, shortcut: "C" } : null}
        exportResource="invoices"
        exportColumns={[
          { key: "ref", label: t("invoice.ref") },
          { key: "customer", label: t("invoice.customer") },
          { key: "due_date", label: t("invoice.dueDate") },
          { key: "total", label: t("invoice.total") },
          { key: "outstanding", label: t("invoice.outstanding") },
          { key: "status", label: t("invoice.statusLabel") },
        ]}
        groupOptions={groups.map((g) => ({ id: g.id, label: g.label }))}
        sortOptions={[
          { id: "due_date", label: t("invoice.dueDate") },
          { id: "issue_date", label: t("invoice.issueDate") },
          { id: "outstanding", label: t("invoice.outstanding") },
          { id: "ref", label: t("invoice.ref") },
        ]}
        searchPlaceholder={t("invoice.search")}
        toolbarExtra={
          isBoard ? (
            <Segmented
              size="sm"
              label={t("invoice.boardBy")}
              value={boardBy}
              onChange={setBoardBy}
              items={[
                { key: "bucket", label: t("invoice.bucketLabel") },
                { key: "customer", label: t("invoice.customer") },
              ]}
            />
          ) : undefined
        }
        loading={isBoard ? board.isLoading : invoices.query.isLoading}
        error={isBoard ? board.error : invoices.query.error}
        onRetry={() => (isBoard ? board.refetch() : invoices.query.refetch())}
        isEmpty={isBoard ? (board.data?.groups.every((g) => g.count === 0) ?? false) : rows.length === 0}
        empty={{ title: t("invoice.emptyTitle"), body: t("invoice.emptyBody"), primary: canWrite ? { label: t("invoice.new"), onClick: openNew } : null }}
      >
        {(view) =>
          view === "board" ? (
            board.isLoading ? (
              <Skeleton className="h-96 w-full" />
            ) : (
              <Board
                label={t("invoice.title")}
                columns={boardColumns}
                getId={(i) => i.id}
                getLabel={(i) => `${i.ref ?? t("invoice.draft")} · ${i.customer_name ?? ""}`}
                href={(i) => `/payments/invoices/${i.id}`}
                lockedReason={t("invoice.boardLocked")}
                emptyText={t("invoice.boardEmpty")}
                renderCard={(i) => (
                  <>
                    <span className="flex items-center justify-between gap-2">
                      <span className="mono text-[12px] font-medium text-ink-3">{i.ref ?? t("invoice.draft")}</span>
                      <StatusPill tone={invoiceTone(i)}>{t(`status.${i.status}`)}</StatusPill>
                    </span>
                    <span className="text-[13px] font-medium leading-tight">{i.customer_name}</span>
                    <span className="flex items-center justify-between text-[12px] text-ink-4">
                      <DateText value={i.due_date} />
                      <Amount amount={i.outstanding_amount} currency={i.currency} visible={i.amounts_visible} className="text-[12px]" />
                    </span>
                  </>
                )}
              />
            )
          ) : (
            <DataTable
              label={t("invoice.title")}
              list={list}
              rows={rows}
              columns={fitted}
              getRowId={(r) => r.id}
              groups={groups}
              sorting="client"
              rowHref={(r) => `/payments/invoices/${r.id}`}
              rowActions={(r) => [
                { id: "open", label: t("common.open"), href: `/payments/invoices/${r.id}` },
                ...(canWrite && (r.status === "open" || r.status === "partially_paid") ? [{ id: "pay", label: t("invoice.recordPayment"), onSelect: () => router.push(`/payments/invoices/${r.id}?pay=1`) }] : []),
              ]}
              bulkActions={bulk}
              selectable={canWrite}
              hasMore={invoices.hasMore}
              loadingMore={invoices.isLoadingMore}
              onLoadMore={invoices.loadMore}
              persistKey="money-invoices"
            />
          )
        }
      </ListPage>
      <NewInvoiceDrawer open={!!creating} salesOrderId={orderId} onClose={() => setParams({ new: null, order: null })} />
      {gov.dialogs}
    </>
  );
}
