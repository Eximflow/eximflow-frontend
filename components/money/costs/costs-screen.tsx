"use client";

// CST-01 Costs and vendor bills — what we owe forwarders, brokers, transporters, inspectors and banks, by shipment.
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArchiveDialog, DataTable, DateText, ErrorPanel, ListPage, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { Button, Callout, HiddenForRole, KeyValueList, MoneyInput, PartyChip, Segmented, Skeleton, useToast } from "@/components/ui";
import { useArchiveVendorBill, useShipmentRefs, useTransitionVendorBill, useUpdateVendorBill, useVendorBill, useVendorBills, useVendors, type VendorBill, type VendorBillCategory, type VendorBillStatus } from "@/lib/api/payments";
import { isApiError } from "@/lib/api/core/errors";
import * as D from "@/lib/api/payments/decimal";
import { getApiMode } from "@/lib/api/core/config";
import { formatMoney } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { Drawer, Amount, MoneyTabs, StatusPill, inValues, useMoneyAccess, useMoneyT, useSetParams, useUrlFlag, useFittedColumns } from "../shared";
import { ReasonDialog, SupplierBillsScreen } from "./supplier-bills-screen";
import { BILL_CATEGORIES, VendorBillDialog } from "./vendor-bill-dialog";

// The real backend has no "disputed" bill status: the status and its quick filter exist in mock mode only.
const STATUSES: VendorBillStatus[] = ["unpaid", "partly_paid", "paid", "disputed"];
const tone = (s: VendorBillStatus) => (s === "paid" ? "ok" : s === "disputed" ? "block" : s === "partly_paid" ? "warn" : "neutral");
// --- #79: on the real API a bill has the backend's own statuses (draft, approved, cancelled too).
const apiTone = (s: NonNullable<VendorBill["api_status"]>) => (s === "paid" ? "ok" : s === "approved" ? "info" : s === "partially_paid" ? "warn" : s === "cancelled" ? "muted" : "neutral");
/** What is still not charged to a shipment: the backend's figure, or the total less what is allocated (never compared as numbers). */
const unallocatedOf = (b: VendorBill) => b.unallocated_amount ?? D.sub(b.total, b.allocated_amount);
// --- end #79

/** CST-01 hosts two segments: supplier bills against purchase orders and shipment costs (service bills). */
export function CostsScreen() {
  const t = useMoneyT();
  const [segment] = useUrlFlag("segment");
  const setParams = useSetParams();
  const active = segment === "supplier" ? "supplier" : "shipment";
  const meta = (
    <div className="flex flex-col items-start gap-3">
      <MoneyTabs />
      <Segmented
        label={t("supplierBills.segmentLabel")}
        value={active}
        onChange={(k) => setParams({ segment: k === "supplier" ? "supplier" : null, id: null, new: null, po: null })}
        items={[
          { key: "supplier", label: t("supplierBills.segmentSupplier") },
          { key: "shipment", label: t("supplierBills.segmentShipment") },
        ]}
      />
    </div>
  );
  return active === "supplier" ? <SupplierBillsScreen meta={meta} /> : <ShipmentCosts meta={meta} />;
}

export function ShipmentCosts({ meta }: { meta: React.ReactNode }) {
  const t = useMoneyT();
  const { canWrite } = useMoneyAccess();
  const vendors = useVendors();
  const shipmentRefs = useShipmentRefs();
  const [openId, setOpenId] = useUrlFlag("id");
  const [creating] = useUrlFlag("new");
  const setParams = useSetParams();
  const [editing, setEditing] = useState<VendorBill | null>(null);

  const hasDisputed = getApiMode() !== "http";
  const fields = useMemo<FilterField<VendorBill>[]>(
    () => [
      { id: "status", label: t("costs.statusLabel"), type: "enum", options: STATUSES.filter((s) => !hasDisputed || s !== "disputed").map((s) => ({ value: s, label: t(`costs.status.${s}`) })), value: (r) => r.status },
      { id: "vendor", label: t("costs.vendor"), type: "ref", param: "vendor_id", options: (vendors.data ?? []).map((v) => ({ value: v.id, label: v.name })), value: (r) => r.vendor_id },
      { id: "category", label: t("costs.category.label"), type: "enum", options: BILL_CATEGORIES.map((c) => ({ value: c, label: t(`costs.category.${c}`) })), value: (r) => (r.lines.length ? r.lines.map((l) => l.category) : r.listed_category ? [r.listed_category] : []), operators: ["in"] },
      { id: "shipment", label: t("costs.shipment"), type: "ref", param: "shipment_id", options: (shipmentRefs.data ?? []).map((s) => ({ value: s.id, label: s.ref })), value: (r) => (r.allocations.length ? r.allocations.map((a) => a.shipment_id) : r.listed_shipment_id ? [r.listed_shipment_id] : []) },
      { id: "due_date", label: t("costs.dueDate"), type: "date", value: (r) => r.due_date },
    ],
    [t, vendors.data, shipmentRefs.data, hasDisputed],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "unpaid", label: t("costs.quick.unpaid"), clauses: [{ field: "status", op: "in", values: ["unpaid", "partly_paid"] }] },
      ...(hasDisputed ? [{ id: "disputed", label: t("costs.status.disputed"), clauses: [{ field: "status" as const, op: "in" as const, values: ["disputed"] }] }] : []),
    ],
    [t, hasDisputed],
  );
  const list = useListState<VendorBill>({ page: "vendor-bills", fields, quickFilters: quick, defaults: { sort: [{ id: "bill_date", desc: true }] } });
  // The backend filters by one cost category at a time.
  const category = inValues(list.clauses, "category")?.[0] as VendorBillCategory | undefined;
  const bills = useVendorBills({ status: inValues(list.clauses, "status") as VendorBillStatus[] | undefined, vendor_id: inValues(list.clauses, "vendor")?.[0], category, shipment_id: inValues(list.clauses, "shipment")?.[0], kind: "service", include_archived: list.archived, limit: 100 });
  const hidden = isApiError(bills.query.error, "costs_hidden");
  const rows = useMemo(() => list.apply(bills.items, { search: (r) => [r.bill_no, r.vendor_name, ...r.allocations.map((a) => a.shipment_ref)].join(" ") }), [list, bills.items]);

  const columns = useMemo<TableColumn<VendorBill>[]>(
    () => [
      { id: "bill_no", header: t("costs.billNo"), kind: "ref", width: 140, hideable: false, value: (r) => r.bill_no, cell: (r) => <span className="mono text-[12.5px] font-medium">{r.bill_no}</span>, card: "title" },
      { id: "vendor", header: t("costs.vendor"), kind: "party", width: 210, value: (r) => r.vendor_name, cell: (r) => <PartyChip name={r.vendor_name ?? ""} size="sm" />, card: "subtitle" },
      { id: "category", hidden: true, header: t("costs.category.label"), value: (r) => r.lines[0]?.category ?? null, cell: (r) => <span className="text-ink-3">{[...new Set(r.lines.map((l) => t(`costs.category.${l.category}`)))].join(", ")}</span>, card: "hidden" },
      { id: "bill_date", hidden: true, header: t("costs.billDate"), kind: "date", value: (r) => r.bill_date, cell: (r) => <DateText value={r.bill_date} />, card: "hidden" },
      { id: "due_date", header: t("costs.dueDate"), kind: "date", value: (r) => r.due_date, cell: (r) => <DateText value={r.due_date} />, card: "subtitle" },
      { id: "total", width: 150, header: t("costs.total"), kind: "money", money: (r) => (r.amounts_visible ? { amount: r.total, currency: r.currency } : null), sum: true, card: "meta" },
      { id: "outstanding", width: 150, header: t("costs.outstanding"), kind: "money", money: (r) => (r.amounts_visible ? { amount: r.outstanding_amount, currency: r.currency } : null), sum: true, card: "hidden" },
      {
        id: "shipments",
        width: 150,
        header: t("costs.shipments"),
        value: (r) => r.allocations.map((a) => a.shipment_ref).join(", "),
        cell: (r) => {
          // A list row has no allocation lines: judge from the amount allocated to shipments.
          if (r.allocations.length) return <span className="mono block truncate text-[12px] text-ink-3">{r.allocations.map((a) => a.shipment_ref).join(", ")}</span>;
          if (D.isPositive(r.allocated_amount)) return <span className="text-[12.5px] text-ink-3">{t("costs.allocatedOf", { allocated: formatMoney({ amount: r.allocated_amount, currency: r.currency }, { display: "code" }), total: formatMoney({ amount: r.total, currency: r.currency }, { display: "code" }) })}</span>;
          return <span className="text-warn-ink text-[12.5px]">{t("costs.notAllocated")}</span>;
        },
        card: "hidden",
      },
      { id: "unallocated", width: 150, header: t("costBills.unallocated"), kind: "money", money: (r) => (r.amounts_visible ? { amount: unallocatedOf(r), currency: r.currency } : null), card: "hidden" },
      { id: "status", width: 130, header: t("costs.statusLabel"), kind: "status", value: (r) => r.api_status ?? r.status, cell: (r) => <BillStatus bill={r} />, card: "badge" },
    ],
    [t],
  );
  const fitted = useFittedColumns(columns, ["shipments", "due_date", "total"]);

  return (
    <>
      <ListPage
        list={list}
        screen="CST-01"
        title={t("costs.title")}
        noun={t("costs.noun")}
        meta={meta}
        count={rows.length}
        primaryAction={canWrite ? { label: t("costs.new"), onClick: () => setParams({ new: "1" }), shortcut: "C" } : null}
        sortOptions={[
          { id: "bill_date", label: t("costs.billDate") },
          { id: "due_date", label: t("costs.dueDate") },
          { id: "total", label: t("costs.total") },
        ]}
        loading={bills.query.isLoading}
        error={hidden ? undefined : bills.query.error}
        onRetry={() => bills.query.refetch()}
        isEmpty={hidden ? false : rows.length === 0}
        empty={{ title: t("costs.emptyTitle"), body: t("costs.emptyBody"), primary: canWrite ? { label: t("costs.new"), onClick: () => setParams({ new: "1" }) } : null }}
      >
        {hidden ? (
          <div role="alert" className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <HiddenForRole className="text-[15px]" />
            <p className="m-0 max-w-sm text-[13px] text-ink-4">{t("supplierBills.hiddenBody")}</p>
          </div>
        ) : (
          <DataTable label={t("costs.title")} list={list} rows={rows} columns={fitted} getRowId={(r) => r.id} sorting="client" onRowOpen={(r) => setOpenId(r.id)} rowMuted={(r) => !!r.archived_at || r.api_status === "cancelled"} persistKey="money-vendor-bills" />
        )}
      </ListPage>
      <BillDrawer
        id={openId}
        onClose={() => setOpenId(null)}
        canWrite={canWrite}
        onEdit={(b) => {
          setOpenId(null);
          setEditing(b);
        }}
      />
      <VendorBillDialog open={!!creating} onClose={() => setParams({ new: null })} onSaved={(b) => setParams({ new: null, id: b.id })} />
      <VendorBillDialog open={!!editing} bill={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function BillStatus({ bill }: { bill: VendorBill }) {
  const t = useMoneyT();
  return bill.api_status ? <StatusPill tone={apiTone(bill.api_status)}>{t(`supplierBills.status.${bill.api_status}`)}</StatusPill> : <StatusPill tone={tone(bill.status)}>{t(`costs.status.${bill.status}`)}</StatusPill>;
}

function BillDrawer({ id, onClose, canWrite, onEdit }: { id: string | null; onClose: () => void; canWrite: boolean; onEdit: (b: VendorBill) => void }) {
  const t = useMoneyT();
  const q = useVendorBill(id);
  const b = q.data;
  const update = useUpdateVendorBill();
  const archive = useArchiveVendorBill();
  const transition = useTransitionVendorBill();
  const toast = useToast();
  const errorText = useErrorText();
  const [paid, setPaid] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Real bills have the backend's statuses and actions (approve, cancel); the demo's have dispute and record-paid.
  const real = !!b?.api_status;
  const open = !!b && canWrite && !b.archived_at && b.api_status !== "cancelled";

  const save = async (body: Parameters<typeof update.mutateAsync>[0]["body"], done: string) => {
    if (!b) return;
    setError(null);
    try {
      await update.mutateAsync({ id: b.id, version: b.version, body });
      toast(done, { tone: "ok" });
      setPaid(null);
    } catch (e) {
      setError(errorText(e));
    }
  };
  // `If-Match` is the bill's version: a 412 means someone else changed it, so show the standard message and load their version.
  const move = async (to: "approved" | "cancelled", done: string, reason?: string) => {
    if (!b) return;
    setError(null);
    try {
      await transition.mutateAsync({ id: b.id, version: b.version, body: { to, reason: reason ?? null } });
      toast(done, { tone: "ok" });
      setCancelling(false);
    } catch (e) {
      if (isApiError(e, "precondition_failed")) void q.refetch();
      setError(errorText(e));
    }
  };

  return (
    <>
      <Drawer
        open={!!id}
        onClose={onClose}
        modal={!archiving && !cancelling}
        size="md"
        title={b ? `${b.bill_no} · ${b.vendor_name ?? ""}` : t("costs.one")}
        actions={
          b && open ? (
            <Button size="sm" variant="secondary" onClick={() => onEdit(b)}>
              {t("common.edit")}
            </Button>
          ) : undefined
        }
        footer={
          b && open && real ? (
            <div className="flex w-full flex-wrap justify-end gap-2 max-md:flex-col-reverse">
              {b.api_status === "draft" && (
                <Button variant="ghost" onClick={() => setArchiving(true)}>
                  {t("costs.archive")}
                </Button>
              )}
              {!D.isPositive(b.paid_amount) && (
                <Button variant="ghost" onClick={() => (setError(null), setCancelling(true))}>
                  {t("supplierBills.record.cancel")}
                </Button>
              )}
              {b.api_status === "draft" && (
                <Button variant="primary" loading={transition.isPending && !cancelling} onClick={() => move("approved", t("supplierBills.record.approved"))}>
                  {t("supplierBills.record.approve")}
                </Button>
              )}
            </div>
          ) : b && open ? (
            <div className="flex w-full flex-wrap justify-end gap-2 max-md:flex-col-reverse">
              <Button variant="ghost" onClick={() => setArchiving(true)}>
                {t("costs.archive")}
              </Button>
              <Button variant="secondary" onClick={() => save({ status: b.status === "disputed" ? "unpaid" : "disputed" }, b.status === "disputed" ? t("costs.disputeCleared") : t("costs.disputed"))}>
                {b.status === "disputed" ? t("costs.clearDispute") : t("costs.dispute")}
              </Button>
              {b.status !== "paid" && (
                <Button variant="primary" onClick={() => setPaid(b.total)}>
                  {t("costs.recordPaid")}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {q.isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : q.error ? (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
        ) : b ? (
          <div className="flex flex-col gap-5">
            <div className="flex items-start justify-between gap-3 rounded-card border border-line-soft bg-subtle/60 p-4">
              <div>
                <div className="text-[12px] font-medium text-ink-4">{t("costs.outstanding")}</div>
                <Amount amount={b.outstanding_amount} currency={b.currency} size="xl" visible={b.amounts_visible} />
                <div className="mt-1 text-[12.5px] text-ink-4">
                  {t("costs.total")} <Amount amount={b.total} currency={b.currency} visible={b.amounts_visible} className="text-[12.5px]" />
                </div>
              </div>
              <BillStatus bill={b} />
            </div>
            {paid !== null && (
              <div className="flex flex-wrap items-end gap-2 rounded-card border border-line-soft p-3">
                <MoneyInput className="min-w-48 flex-1" label={t("costs.paidAmount")} currencyLocked value={{ amount: paid, currency: b.currency }} onChange={(m) => setPaid(m.amount)} />
                <Button variant="primary" loading={update.isPending} onClick={() => save({ paid_amount: paid }, t("costs.paidSaved"))}>
                  {t("costs.savePaid")}
                </Button>
              </div>
            )}
            {error && !cancelling && <Callout tone="block">{error}</Callout>}
            <KeyValueList
              items={[
                { key: "date", label: t("costs.billDate"), value: <DateText value={b.bill_date} /> },
                { key: "due", label: t("costs.dueDate"), value: <DateText value={b.due_date} /> },
                { key: "paid", label: t("costs.paid"), value: <Amount amount={b.paid_amount} currency={b.currency} visible={b.amounts_visible} /> },
                ...(real ? [{ key: "unallocated", label: t("costBills.unallocated"), value: <Amount amount={unallocatedOf(b)} currency={b.currency} visible={b.amounts_visible} /> }] : []),
                ...(b.notes ? [{ key: "notes", label: t("costs.notes"), value: b.notes, wide: true }] : []),
              ]}
            />
            <section aria-labelledby="bill-lines">
              <h3 id="bill-lines" className="eyebrow m-0 mb-2">
                {t("costs.lines")}
              </h3>
              <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0">
                {b.lines.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-[13px]">
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-medium">{l.description}</span>
                      <span className="text-[12px] text-ink-4">{t(`costs.category.${l.category}`)}</span>
                      {l.allocations?.map((a) => (
                        <span key={a.id} className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
                          <Link href={`/shipments/${a.shipment_ref ?? a.shipment_id}`} className="mono text-action hover:underline">
                            {a.shipment_ref ?? a.shipment_id.slice(0, 8)}
                          </Link>
                          <Amount amount={a.amount} currency={b.currency} visible={b.amounts_visible} className="text-[12px]" />
                        </span>
                      ))}
                    </span>
                    <span className="flex flex-col items-end">
                      <Amount amount={l.amount} currency={b.currency} visible={b.amounts_visible} />
                      {!D.isZero(l.tax_amount) && (
                        <span className="text-[11.5px] text-ink-4">
                          + {t("costs.tax")} <Amount amount={l.tax_amount} currency={b.currency} visible={b.amounts_visible} className="text-[11.5px]" />
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            {!real && (
            <section aria-labelledby="bill-allocs">
              <h3 id="bill-allocs" className="eyebrow m-0 mb-2">
                {t("costs.allocate")}
              </h3>
              {b.allocations.length === 0 ? (
                <p className="m-0 text-[13px] text-warn-ink">{t("costs.notAllocated")}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0">
                  {b.allocations.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-[13px]">
                      <Link href={`/payments/margin?shipment=${a.shipment_id}`} className="hit-y mono font-medium text-action hover:underline">
                        {a.shipment_ref}
                      </Link>
                      <Amount amount={a.amount} currency={b.currency} visible={b.amounts_visible} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
            )}
          </div>
        ) : null}
      </Drawer>
      {b && real && (
        <ReasonDialog
          open={cancelling}
          title={t("supplierBills.record.cancelTitle", { ref: b.bill_no })}
          body={t("supplierBills.record.cancelBody")}
          confirmLabel={t("supplierBills.record.cancel")}
          busy={transition.isPending}
          error={error}
          onClose={() => setCancelling(false)}
          onConfirm={(reason) => move("cancelled", t("supplierBills.record.cancelled"), reason)}
        />
      )}
      {b && (
        <ArchiveDialog
          open={archiving}
          onClose={() => setArchiving(false)}
          label={b.bill_no}
          noun={t("costs.one")}
          onConfirm={() => archive.mutateAsync({ id: b.id, version: b.version })}
          onDone={onClose}
        />
      )}
    </>
  );
}
