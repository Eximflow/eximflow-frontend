"use client";

// RCP-01 Receipts — money received and how much of it is matched to invoices.
import { useMemo, useState } from "react";
import { DataTable, DateText, ListPage, NotStated, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { IconUpload, PartyChip } from "@/components/ui";
import { useShortcut } from "@/components/shell/shortcuts";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { useCustomers } from "@/lib/api/payments";
import * as D from "@/lib/api/payments/decimal";
import { useReceiptList, type Payment } from "@/lib/api/receipts";
import { formatDate } from "@/lib/format";
import { MoneyTabs, TableMoney, StatusPill, inValues, useMoneyAccess, useMoneyT, useSetParams, useUrlFlag, useFittedColumns } from "../shared";
import { AllocateDialog } from "./allocate-dialog";
import { ReceiptDrawer, receiptTone } from "./receipt-drawer";
import { RecordReceiptDrawer } from "./record-receipt";
import { StatementDialog } from "./statement-dialog";
import { useReceipt } from "@/lib/api/receipts";

const STATUSES = ["unallocated", "partially_allocated", "allocated"] as const;

export function ReceiptsScreen() {
  const t = useMoneyT();
  const { canWrite } = useMoneyAccess();
  const customers = useCustomers();
  const [openId, setOpenId] = useUrlFlag("id");
  const [creating, setCreating] = useUrlFlag("new");
  const [advice] = useUrlFlag("advice");
  const setParams = useSetParams();
  const [uploading, setUploading] = useState(false);
  const [matchId, setMatchId] = useState<string | null>(null);
  const matchPayment = useReceipt(matchId);

  const fields = useMemo<FilterField<Payment>[]>(
    () => [
      { id: "status", label: t("receipt.statusLabel"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: t(`receipt.status.${s}`), tone: receiptTone(s) })), value: (r) => r.status },
      { id: "payer", label: t("receipt.payer"), type: "ref", param: "payer_party_id", options: (customers.data ?? []).map((c) => ({ value: c.id, label: c.name, hint: c.country ?? undefined })), value: (r) => r.payer_party_id },
      { id: "currency", label: t("common.currency"), type: "text", value: (r) => r.currency, group: t("common.money") },
      { id: "amount", label: t("receipt.amount"), type: "money", value: (r) => r.amount, group: t("common.money") },
      { id: "value_date", label: t("receipt.valueDate"), type: "date", value: (r) => r.value_date, group: t("common.dates") },
      { id: "source", label: t("receipt.sourceLabel"), type: "enum", options: (["manual", "advice_email", "upload", "statement_line"] as const).map((s) => ({ value: s, label: t(`receipt.source.${s}`) })), value: (r) => r.source },
    ],
    [t, customers.data],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "unmatched", label: t("receipt.status.unallocated"), clauses: [{ field: "status", op: "in", values: ["unallocated"] }] },
      { id: "partly", label: t("receipt.status.partially_allocated"), clauses: [{ field: "status", op: "in", values: ["partially_allocated"] }] },
      { id: "matched", label: t("receipt.status.allocated"), clauses: [{ field: "status", op: "in", values: ["allocated"] }] },
    ],
    [t],
  );
  const list = useListState<Payment>({ page: "receipts", fields, quickFilters: quick, defaults: { sort: [{ id: "value_date", desc: true }] } });
  const status = inValues(list.clauses, "status") as Payment["status"][] | undefined;
  const payer = inValues(list.clauses, "payer")?.[0];
  const receipts = useReceiptList({ status, payer_party_id: payer, limit: 100 });
  const rows = useMemo(() => list.apply(receipts.items, { search: (r) => [r.payer_name, r.remitter_text, r.bank_reference, r.amount, r.currency].join(" ") }), [list, receipts.items]);

  useShortcut(canWrite ? { id: "money-record-payment", keys: "n", group: "lists", label: t("receipt.record"), run: () => setCreating("1") } : null);
  useShortcut(canWrite ? { id: "money-upload-statement", keys: "u", group: "lists", label: t("overview.uploadStatement"), run: () => setUploading(true) } : null);
  usePaletteAction(canWrite ? { id: "money-record-payment", label: t("receipt.record"), keywords: t("receipt.keywords"), icon: "plus", run: () => setCreating("1") } : null);

  const columns = useMemo<TableColumn<Payment>[]>(
    () => [
      { id: "value_date", header: t("receipt.valueDate"), kind: "date", width: 128, value: (r) => r.value_date, cell: (r) => <DateText value={r.value_date} />, card: "subtitle" },
      {
        id: "payer",
        header: t("receipt.payer"),
        kind: "party",
        width: 200,
        value: (r) => r.payer_name ?? r.remitter_text,
        cell: (r) => (r.payer_name ? <PartyChip name={r.payer_name} size="sm" /> : <span className="block min-w-0 truncate text-ink-3">{r.remitter_text ?? t("receipt.unknownPayer")}</span>),
        card: "title",
      },
      { id: "bank_reference", width: 160, header: t("receipt.bankReference"), value: (r) => r.bank_reference, cell: (r) => (r.bank_reference ? <span className="mono truncate text-[12.5px] text-ink-3">{r.bank_reference}</span> : <NotStated />), card: "subtitle" },
      { id: "amount", width: 150, header: t("receipt.amountShort"), kind: "money", money: (r) => ({ amount: r.amount, currency: r.currency }), sum: true, card: "meta" },
      { id: "charges", header: t("receipt.chargesShort"), kind: "money", money: (r) => (r.bank_charges ? { amount: r.bank_charges, currency: r.currency } : null), hidden: true, card: "hidden" },
      {
        id: "base",
        width: 150,
        header: t("receipt.baseEquivalent"),
        kind: "money",
        money: (r) => (r.converted_amount && r.converted_currency ? { amount: r.converted_amount, currency: r.converted_currency } : null),
        cell: (r) =>
          r.converted_amount && r.converted_currency ? (
            <span className="flex flex-col items-end leading-tight" title={t("receipt.atRateOn", { rate: r.fx_rate ?? "", date: r.fx_rate_date ? formatDate(r.fx_rate_date) : "" })}>
              <TableMoney amount={r.converted_amount} currency={r.converted_currency} />
              <span className="text-[11.5px] text-ink-4">{t("receipt.atRate", { rate: r.fx_rate ?? "" })}</span>
            </span>
          ) : (
            <span className="text-ink-5">—</span>
          ),
        card: "hidden",
      },
      { id: "matched", header: t("receipt.matched"), kind: "money", money: (r) => ({ amount: r.allocated_amount, currency: r.currency }), hidden: true, card: "hidden" },
      { id: "left", width: 140, header: t("receipt.left"), kind: "money", money: (r) => ({ amount: r.unallocated_amount, currency: r.currency }), sum: true, card: "hidden" },
      { id: "status", width: 140, header: t("receipt.statusLabel"), kind: "status", value: (r) => r.status, cell: (r) => <StatusPill tone={receiptTone(r.status)}>{t(`receipt.status.${r.status}`)}</StatusPill>, card: "badge" },
      { id: "source", header: t("receipt.sourceLabel"), value: (r) => r.source, cell: (r) => <span className="text-ink-3">{t(`receipt.source.${r.source}`)}</span>, hidden: true, card: "hidden" },
    ],
    [t],
  );
  const fitted = useFittedColumns(columns, ["bank_reference", "base", "left"]);

  return (
    <>
      <ListPage
        list={list}
        screen="RCP-01"
        title={t("receipt.title")}
        noun={t("receipt.noun")}
        meta={<MoneyTabs />}
        count={rows.length}
        archivable={false}
        primaryAction={canWrite ? { label: t("receipt.record"), onClick: () => setCreating("1"), shortcut: "N" } : null}
        moreActions={canWrite ? [{ id: "upload", label: t("overview.uploadStatement"), icon: <IconUpload size={14} />, hint: "U", onSelect: () => setUploading(true) }] : []}
        sortOptions={[
          { id: "value_date", label: t("receipt.valueDate") },
          { id: "amount", label: t("receipt.amountShort") },
        ]}
        loading={receipts.query.isLoading}
        error={receipts.query.error}
        onRetry={() => receipts.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("receipt.emptyTitle"), body: t("receipt.emptyBody"), primary: canWrite ? { label: t("receipt.record"), onClick: () => setCreating("1") } : null }}
      >
        <DataTable
          label={t("receipt.title")}
          list={list}
          rows={rows}
          columns={fitted}
          getRowId={(r) => r.id}
          sorting="client"
          onRowOpen={(r) => setOpenId(r.id)}
          rowActions={(r) => [
            { id: "open", label: t("common.open"), onSelect: () => setOpenId(r.id) },
            ...(canWrite && D.isPositive(r.unallocated_amount) ? [{ id: "match", label: t("receipt.match"), onSelect: () => setMatchId(r.id) }] : []),
          ]}
          hasMore={receipts.hasMore}
          loadingMore={receipts.isLoadingMore}
          onLoadMore={receipts.loadMore}
          persistKey="money-receipts"
        />
      </ListPage>
      <ReceiptDrawer id={openId} onClose={() => setOpenId(null)} />
      <RecordReceiptDrawer open={canWrite && (!!creating || !!advice)} adviceMessageId={advice} onClose={() => setParams({ new: null, advice: null })} onRecorded={(p) => (D.isPositive(p.unallocated_amount) ? setMatchId(p.id) : undefined)} />
      <StatementDialog open={uploading} onClose={() => setUploading(false)} />
      {matchPayment.data && <AllocateDialog payment={matchPayment.data} open={!!matchId} onClose={() => setMatchId(null)} />}
    </>
  );
}
