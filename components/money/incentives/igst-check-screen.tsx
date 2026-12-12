"use client";

// INC-04 IGST refund check — upload the month's GSTR-1 JSON and see each shipping bill as matched, mismatch, missing or not in our records.
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { DataTable, DateText, ErrorPanel, ListPage, NoAccess, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Button, EmptyState, Skeleton } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import type { TaxReturnCheckRow, TaxReturnMatchStatus } from "@/lib/api/tax-returns/api";
import { useTaxReturnCheck } from "@/lib/api/tax-returns/hooks";
import { countRows, IGST_REFUND, monthText, ourIgst, periodFromUrl, returnIgst, rowDeclarationDate, rowDeclarationNumber, rowInvoiceNumber, rowKey, shiftMonth, STATUS_TONE } from "@/lib/api/tax-returns/logic";
import { Drawer, Figure, IncentiveTabs, StatusPill, TableMoney, useFittedColumns, useHomePack, useMoneyAccess, useProceedsT, useSetParams, useWorkspaceDay } from "../shared";
import { RowDetail, UploadCard } from "./igst-check-parts";
import { RefundAccountBanner } from "./refund-account-banner"; // #366

type Row = TaxReturnCheckRow & { key: string };

/** The backend's order; `no_return_uploaded` is offered only when the month has such rows. */
const STATUSES: TaxReturnMatchStatus[] = ["mismatch", "missing_from_return", "no_return_uploaded", "not_in_records", "matched"];

export function IgstCheckScreen() {
  const t = useProceedsT();
  const pack = useHomePack();
  const { canRead } = useMoneyAccess();
  useBreadcrumb(t("igstCheck.title"));
  const shell = (body: React.ReactNode) => (
    <div data-screen="INC-04" className="flex min-w-0 flex-col">
      <PageHeader title={t("igstCheck.title")} meta={<IncentiveTabs />} />
      <PageBody width="narrow">{body}</PageBody>
    </div>
  );
  if (pack.loading) return shell(<Skeleton className="h-40 w-full" />);
  // A country without a pack is simply "not available"; any other failure is an error to retry, not an answer.
  if (pack.error && !isApiError(pack.error, "not_found")) return shell(<ErrorPanel error={pack.error} />);
  if (!pack.programmes.some((p) => p.code === IGST_REFUND))
    return shell(
      <EmptyState drawing="doc" title={t("igstCheck.notAvailableTitle")}>
        {t("igstCheck.notAvailableBody")}
      </EmptyState>,
    );
  if (!canRead) return shell(<NoAccess permission="finance:read" />);
  return <Check />;
}

function Check() {
  const t = useProceedsT();
  const { canWrite } = useMoneyAccess();
  const { today } = useWorkspaceDay();
  const params = useSearchParams();
  const setParams = useSetParams();
  const period = periodFromUrl(params.get("period"), today);
  const month = monthText(period);
  const q = useTaxReturnCheck(period);
  const check = q.data;
  const [openKey, setOpenKey] = useState<string | null>(null);

  const rows = useMemo<Row[]>(() => (check?.rows ?? []).map((r) => ({ ...r, key: rowKey(r) })), [check]);
  // The API's counts leave out `no_return_uploaded` on purpose: count it from the rows.
  const counts = useMemo(() => (check ? { ...countRows(rows), ...check.counts } : undefined), [check, rows]);
  const hasUpload = !!check?.upload;

  const fields = useMemo<FilterField<Row>[]>(
    () => (hasUpload ? [{ id: "status", label: t("igstCheck.col.status"), type: "enum" as const, options: STATUSES.map((s) => ({ value: s, label: t(`igstCheck.status.${s}`) })), value: (r: Row) => r.status }] : []),
    [t, hasUpload],
  );
  const quick = useMemo<QuickFilter[]>(
    () => (hasUpload ? STATUSES.filter((s) => s !== "no_return_uploaded" || (counts?.no_return_uploaded ?? 0) > 0).map((s) => ({ id: s, label: t(`igstCheck.status.${s}`), count: counts?.[s as keyof typeof counts], clauses: [{ field: "status", op: "in", values: [s] }] })) : []),
    [t, counts, hasUpload],
  );
  const list = useListState<Row>({ page: "igst-check", fields, quickFilters: quick });
  const shown = useMemo(() => list.apply(rows, { search: (r) => [rowDeclarationNumber(r), rowInvoiceNumber(r)].join(" ") }), [list, rows]);
  const selected = rows.find((r) => r.key === openKey) ?? null;

  const columns = useMemo<TableColumn<Row>[]>(
    () => [
      { id: "status", header: t("igstCheck.col.status"), width: 170, kind: "status", hideable: false, value: (r) => r.status, cell: (r) => <StatusPill tone={STATUS_TONE[r.status]}>{t(`igstCheck.status.${r.status}`)}</StatusPill>, card: "badge" },
      {
        id: "shipping_bill",
        header: t("igstCheck.col.shippingBill"),
        kind: "ref",
        width: 170,
        value: (r) => rowDeclarationNumber(r),
        cell: (r) => (
          <span className="flex flex-col leading-tight">
            <span className="mono text-[12.5px] font-medium">{rowDeclarationNumber(r) ?? "—"}</span>
            {rowDeclarationDate(r) && <DateText value={rowDeclarationDate(r)} className="text-[11.5px] text-ink-4" />}
          </span>
        ),
        card: "title",
      },
      { id: "invoice", header: t("igstCheck.col.invoice"), width: 170, value: (r) => rowInvoiceNumber(r), cell: (r) => <span className="mono text-[12.5px]">{rowInvoiceNumber(r) ?? "—"}</span>, card: "subtitle" },
      { id: "return_igst", header: t("igstCheck.col.returnIgst"), kind: "money", width: 150, money: (r) => (returnIgst(r) ? { amount: returnIgst(r)!, currency: "INR" } : null), cell: (r) => <TableMoney amount={returnIgst(r)} currency="INR" />, card: "meta" },
      { id: "our_igst", header: t("igstCheck.col.ourIgst"), kind: "money", width: 150, money: (r) => (ourIgst(r) ? { amount: ourIgst(r)!, currency: "INR" } : null), cell: (r) => <TableMoney amount={ourIgst(r)} currency="INR" />, card: "meta" },
      { id: "problems", header: t("igstCheck.col.problems"), width: 120, value: (r) => r.diffs.length, cell: (r) => (r.diffs.length ? <span className="text-[12.5px] font-medium text-warn-ink">{t("igstCheck.problems", { count: r.diffs.length })}</span> : <span className="text-ink-5">—</span>), card: "hidden" },
    ],
    [t],
  );
  const fitted = useFittedColumns(columns, ["our_igst", "problems"]);

  const setMonth = (p: string) => setParams({ period: p });
  const nextAllowed = shiftMonth(period, 1) <= today.slice(0, 7);

  return (
    <>
      <ListPage
        list={list}
        screen="INC-04"
        title={t("igstCheck.title")}
        noun={t("igstCheck.noun")}
        meta={<IncentiveTabs />}
        count={check ? rows.length : null}
        archivable={false}
        savedViews={false}
        rememberView={false}
        isEmpty={false}
        toolbarExtra={
          <div role="group" aria-label={t("igstCheck.monthLabel")} className="flex items-center gap-1">
            <Button size="sm" variant="ghost" aria-label={t("igstCheck.prevMonth")} onClick={() => setMonth(shiftMonth(period, -1))}>
              ‹
            </Button>
            <span className="min-w-28 text-center text-[13px] font-medium" aria-live="polite">
              {month}
            </span>
            <Button size="sm" variant="ghost" aria-label={t("igstCheck.nextMonth")} disabled={!nextAllowed} onClick={() => setMonth(shiftMonth(period, 1))}>
              ›
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4 px-4 py-4 md:px-6">
          {/* #366 */}
          <RefundAccountBanner />
          {/* end #366 */}
          <UploadCard period={period} monthLabel={month} check={check} loading={q.isLoading} canWrite={canWrite} onOtherMonth={setMonth} />
          {q.error ? (
            <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
          ) : q.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : !check?.upload ? null : rows.length === 0 ? (
            <EmptyState drawing="doc" title={t("igstCheck.emptyTitle")} />
          ) : (
            <>
              <section aria-label={t("igstCheck.summary")} className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                <Figure label={t("igstCheck.status.matched")}>{counts?.matched ?? 0}</Figure>
                <Figure label={t("igstCheck.status.mismatch")}>{counts?.mismatch ?? 0}</Figure>
                <Figure label={t("igstCheck.status.missing_from_return")}>{counts?.missing_from_return ?? 0}</Figure>
                {(counts?.no_return_uploaded ?? 0) > 0 && <Figure label={t("igstCheck.status.no_return_uploaded")}>{counts?.no_return_uploaded}</Figure>}
                <Figure label={t("igstCheck.status.not_in_records")}>{counts?.not_in_records ?? 0}</Figure>
              </section>
              <DataTable
                label={t("igstCheck.title")}
                list={list}
                rows={shown}
                columns={fitted}
                getRowId={(r) => r.key}
                sorting="client"
                onRowOpen={(r) => setOpenKey(r.key)}
                persistKey="money-igst-check"
              />
            </>
          )}
        </div>
      </ListPage>
      <Drawer open={!!selected} onClose={() => setOpenKey(null)} size="md" title={selected ? t("igstCheck.panelTitle", { number: rowDeclarationNumber(selected) ?? rowInvoiceNumber(selected) ?? "—" }) : ""}>
        {selected && <RowDetail row={selected} />}
      </Drawer>
    </>
  );
}
