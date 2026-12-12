"use client";

// CST-01 (Supplier bills segment) and CST-02 (the supplier bill) — bills from suppliers against purchase orders.
import { useMemo, useRef, useState } from "react";
import { DataTable, DateText, ErrorPanel, ListPage, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { Button, Callout, HiddenForRole, KeyValueList, PartyChip, RefChip, Skeleton, Textarea, useToast } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import { useParties } from "@/lib/api/parties";
import {
  MATCH_STATUSES,
  SUPPLIER_BILL_STATUSES,
  amountsVisible,
  billEtag,
  useMatchSupplierBill,
  useSupplierBill,
  useSupplierBills,
  useTransitionSupplierBill,
  type MatchIssue,
  type MatchStatus,
  type SupplierBill,
  type SupplierBillDetail,
  type SupplierBillStatus,
} from "@/lib/api/supplier-bills";
import { formatMoney } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { Amount, Dialog, Drawer, StatusPill, inValues, useFittedColumns, useMoneyAccess, useMoneyT, useSetParams, useUrlFlag } from "../shared";
import { SupplierBillDialog } from "./supplier-bill-dialog";

const statusTone = (s: SupplierBillStatus) => (s === "paid" ? "ok" : s === "approved" ? "info" : s === "partially_paid" ? "warn" : s === "cancelled" ? "muted" : "neutral");
const matchTone = (m: MatchStatus) => (m === "matched" ? "ok" : m === "within_tolerance" ? "warn" : m === "mismatch" ? "block" : "muted");

export function SupplierBillsScreen({ meta }: { meta: React.ReactNode }) {
  const t = useMoneyT();
  const { canWrite } = useMoneyAccess();
  const suppliers = useParties({ role: "supplier" }, { limit: 100 });
  const [openId, setOpenId] = useUrlFlag("id");
  const [creating] = useUrlFlag("new");
  const [poParam] = useUrlFlag("po");
  const setParams = useSetParams();
  const [editing, setEditing] = useState<SupplierBillDetail | null>(null);
  // The dialog calls onSaved then onClose; both rewrite the URL from the same location, so the second would drop `id`.
  const saved = useRef(false);

  const fields = useMemo<FilterField<SupplierBill>[]>(
    () => [
      { id: "status", label: t("supplierBills.statusLabel"), type: "enum", options: SUPPLIER_BILL_STATUSES.map((s) => ({ value: s, label: t(`supplierBills.status.${s}`) })), value: (r) => r.status },
      { id: "match", label: t("supplierBills.match"), type: "enum", options: MATCH_STATUSES.map((s) => ({ value: s, label: t(`supplierBills.matchStatus.${s}`) })), value: (r) => r.match_status },
      { id: "supplier", label: t("supplierBills.supplier"), type: "ref", param: "supplier_id", options: suppliers.items.map((p) => ({ value: p.id, label: p.legal_name })), value: (r) => r.supplier_id },
      { id: "due", label: t("supplierBills.dueDate"), type: "date", operators: ["between"], value: (r) => r.due_date },
    ],
    [t, suppliers.items],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "toApprove", label: t("supplierBills.quick.toApprove"), clauses: [{ field: "status", op: "in", values: ["draft"] }] },
      { id: "mismatch", label: t("supplierBills.quick.mismatch"), clauses: [{ field: "match", op: "in", values: ["mismatch"] }] },
    ],
    [t],
  );
  const list = useListState<SupplierBill>({ page: "supplier-bills", fields, quickFilters: quick, defaults: { sort: [{ id: "bill_date", desc: true }] } });
  const dueClause = list.clauses.find((c) => c.field === "due");
  const bills = useSupplierBills({
    status: inValues(list.clauses, "status") as SupplierBillStatus[] | undefined,
    match_status: inValues(list.clauses, "match") as MatchStatus[] | undefined,
    supplier_id: inValues(list.clauses, "supplier")?.[0],
    due_by: dueClause?.op === "between" ? dueClause.values[1] : undefined, // inclusive: the server returns bills due on that day
    q: list.q || undefined,
    include_archived: list.archived || undefined,
  });
  const rows = useMemo(() => list.apply(bills.items, { search: (r) => [r.ref, r.supplier_bill_number, r.supplier_name, r.purchase_order_ref].join(" ") }), [list, bills.items]);
  const hidden = isApiError(bills.query.error, "costs_hidden");

  const columns = useMemo<TableColumn<SupplierBill>[]>(
    () => [
      { id: "ref", header: t("supplierBills.ref"), kind: "ref", width: 130, hideable: false, value: (r) => r.ref, cell: (r) => <span className="mono text-[12.5px] font-medium">{r.ref}</span>, card: "title" },
      { id: "bill_no", header: t("supplierBills.billNo"), width: 150, value: (r) => r.supplier_bill_number, cell: (r) => <span className="mono text-[12.5px]">{r.supplier_bill_number}</span>, card: "subtitle" },
      { id: "po", header: t("supplierBills.po"), width: 140, value: (r) => r.purchase_order_ref, cell: (r) => (r.purchase_order_id ? <RefChip value={r.purchase_order_ref ?? ""} href={`/purchasing/orders/${r.purchase_order_id}`} size="sm" /> : <span className="text-ink-5">—</span>), card: "hidden" },
      { id: "supplier", header: t("supplierBills.supplier"), kind: "party", width: 200, value: (r) => r.supplier_name, cell: (r) => <PartyChip name={r.supplier_name ?? ""} size="sm" />, card: "subtitle" },
      { id: "bill_date", hidden: true, header: t("supplierBills.billDate"), kind: "date", value: (r) => r.bill_date, cell: (r) => <DateText value={r.bill_date} />, card: "hidden" },
      { id: "due_date", header: t("supplierBills.dueDate"), kind: "date", value: (r) => r.due_date, cell: (r) => <DateText value={r.due_date} />, card: "meta" },
      { id: "total", width: 150, header: t("supplierBills.total"), kind: "money", money: (r) => (amountsVisible(r) ? { amount: r.total_amount, currency: r.currency } : null), card: "meta" },
      { id: "settled", width: 150, header: t("supplierBills.settled"), kind: "money", money: (r) => (amountsVisible(r) ? { amount: r.settled_amount, currency: r.currency } : null), card: "hidden" },
      { id: "match", width: 150, header: t("supplierBills.match"), value: (r) => r.match_status, cell: (r) => <StatusPill tone={matchTone(r.match_status)}>{r.match_status_label || t(`supplierBills.matchStatus.${r.match_status}`)}</StatusPill>, card: "hidden" },
      { id: "status", width: 130, header: t("supplierBills.statusLabel"), kind: "status", value: (r) => r.status, cell: (r) => <StatusPill tone={statusTone(r.status)}>{t(`supplierBills.status.${r.status}`)}</StatusPill>, card: "badge" },
    ],
    [t],
  );
  const fitted = useFittedColumns(columns, ["settled", "po", "due_date", "total"]);
  const newBill = canWrite ? { label: t("supplierBills.new"), onClick: () => setParams({ new: "1" }), shortcut: "C" } : null;

  return (
    <>
      <ListPage
        list={list}
        screen="CST-01"
        title={t("costs.title")}
        noun={t("supplierBills.noun")}
        meta={meta}
        count={rows.length}
        primaryAction={newBill}
        sortOptions={[
          { id: "bill_date", label: t("supplierBills.billDate") },
          { id: "due_date", label: t("supplierBills.dueDate") },
          { id: "total", label: t("supplierBills.total") },
        ]}
        loading={bills.query.isLoading}
        error={hidden ? undefined : bills.query.error}
        onRetry={() => bills.query.refetch()}
        isEmpty={hidden ? false : rows.length === 0}
        empty={{ title: t("supplierBills.emptyTitle"), body: t("supplierBills.emptyBody"), primary: newBill ? { label: newBill.label, onClick: newBill.onClick } : null }}
      >
        {hidden ? (
          <div role="alert" className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <HiddenForRole className="text-[15px]" />
            <p className="m-0 max-w-sm text-[13px] text-ink-4">{t("supplierBills.hiddenBody")}</p>
          </div>
        ) : (
          <DataTable label={t("supplierBills.title")} list={list} rows={rows} columns={fitted} getRowId={(r) => r.id} sorting="client" onRowOpen={(r) => setOpenId(r.id)} rowMuted={(r) => !!r.archived_at || r.status === "cancelled"} persistKey="money-supplier-bills" />
        )}
      </ListPage>
      <SupplierBillDrawer
        id={openId}
        onClose={() => setOpenId(null)}
        canWrite={canWrite}
        onEdit={(b) => {
          setOpenId(null);
          setEditing(b);
        }}
      />
      <SupplierBillDialog open={!!creating} initialPoId={poParam} onClose={() => (saved.current ? (saved.current = false) : setParams({ new: null, po: null }))} onSaved={(b) => ((saved.current = true), setParams({ new: null, po: null, id: b.id }))} />
      <SupplierBillDialog open={!!editing} bill={editing} onClose={() => setEditing(null)} onSaved={(b) => setOpenId(b.id)} />
    </>
  );
}

function Issues({ issues, empty }: { issues: MatchIssue[]; empty?: string }) {
  if (issues.length === 0) return empty ? <p className="m-0 text-[13px] text-ink-4">{empty}</p> : null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {issues.map((i, n) => (
        <li key={`${i.code}-${n}`} className="flex items-start gap-2 text-[13px]">
          <StatusPill tone={i.severity === "mismatch" ? "block" : i.severity === "within_tolerance" ? "warn" : "neutral"}>{i.label}</StatusPill>
          <span className="mono text-[11.5px] text-ink-4">{i.code}</span>
        </li>
      ))}
    </ul>
  );
}

export function ReasonDialog({ open, title, body, confirmLabel, busy, error, onClose, onConfirm }: { open: boolean; title: string; body: string; confirmLabel: string; busy: boolean; error: string | null; onClose: () => void; onConfirm: (reason: string) => void }) {
  const t = useMoneyT();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setReason("");
      setTouched(false);
    }
  }
  const submit = () => {
    setTouched(true);
    if (reason.trim()) onConfirm(reason.trim());
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={body}
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("supplierBills.record.back")}
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), submit())}>
        <Textarea label={t("supplierBills.record.reason")} required value={reason} onChange={setReason} maxLength={500} error={touched && !reason.trim() ? t("supplierBills.record.reasonRequired") : undefined} />
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}

function SupplierBillDrawer({ id, onClose, canWrite, onEdit }: { id: string | null; onClose: () => void; canWrite: boolean; onEdit: (b: SupplierBillDetail) => void }) {
  const t = useMoneyT();
  const q = useSupplierBill(id);
  const b = q.data;
  const match = useMatchSupplierBill();
  const transition = useTransitionSupplierBill();
  const toast = useToast();
  const errorText = useErrorText();
  const [dialog, setDialog] = useState<null | "cancel" | "approve">(null);
  const [error, setError] = useState<string | null>(null);
  const visible = !!b && amountsVisible(b);
  const open = !!b && canWrite && !b.archived_at;
  const settled = !!b && Number(b.settled_amount) > 0;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setError(null);
    try {
      await fn();
      toast(done, { tone: "ok" });
      setDialog(null);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const approve = async (reason?: string) => {
    setError(null);
    try {
      await transition.mutateAsync({ path: { vendor_bill_id: b!.id }, body: { to: "approved", reason: reason ?? null }, ifMatch: billEtag(b!) });
      toast(t("supplierBills.record.approved"), { tone: "ok" });
      setDialog(null);
    } catch (e) {
      // Approving re-runs the match: if it now mismatches, show the issues and ask for the reason.
      if (!reason && isApiError(e) && e.code === "bill_mismatch") {
        await q.refetch();
        setDialog("approve");
        return;
      }
      setError(errorText(e));
    }
  };
  const cancel = (reason: string) => run(() => transition.mutateAsync({ path: { vendor_bill_id: b!.id }, body: { to: "cancelled", reason }, ifMatch: billEtag(b!) }), t("supplierBills.record.cancelled"));
  const rematch = () => run(() => match.mutateAsync({ path: { vendor_bill_id: b!.id }, ifMatch: billEtag(b!) }), t("supplierBills.record.rematched"));

  return (
    <>
      <Drawer
        open={!!id}
        onClose={onClose}
        modal={!dialog}
        size="md"
        title={b ? `${b.ref} · ${b.supplier_name ?? ""}` : t("supplierBills.one")}
        actions={
          open && b.status === "draft" ? (
            <Button size="sm" variant="secondary" onClick={() => onEdit(b)}>
              {t("supplierBills.record.edit")}
            </Button>
          ) : undefined
        }
        footer={
          open && (b.status === "draft" || b.status === "approved" || b.status === "partially_paid") ? (
            <div className="flex w-full flex-wrap justify-end gap-2 max-md:flex-col-reverse">
              {!settled && (
                <Button variant="ghost" onClick={() => (setError(null), setDialog("cancel"))}>
                  {t("supplierBills.record.cancel")}
                </Button>
              )}
              <Button variant="secondary" loading={match.isPending} onClick={rematch}>
                {t("supplierBills.record.rematch")}
              </Button>
              {b.status === "draft" && (
                <Button variant="primary" loading={transition.isPending && dialog === null} onClick={() => (b.match_status === "mismatch" ? (setError(null), setDialog("approve")) : approve())}>
                  {b.match_status === "mismatch" ? t("supplierBills.record.approveMismatch") : t("supplierBills.record.approve")}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {q.isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : q.error ? (
          isApiError(q.error, "costs_hidden") ? <HiddenForRole /> : <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
        ) : b ? (
          <div className="flex flex-col gap-5">
            <div className="flex items-start justify-between gap-3 rounded-card border border-line-soft bg-subtle/60 p-4">
              <div>
                <div className="text-[12px] font-medium text-ink-4">{t("supplierBills.outstanding")}</div>
                <Amount amount={b.outstanding_amount} currency={b.currency} size="xl" visible={visible} />
                <div className="mt-1 text-[12.5px] text-ink-4">
                  {t("supplierBills.total")} <Amount amount={b.total_amount} currency={b.currency} visible={visible} className="text-[12.5px]" />
                </div>
              </div>
              <div className="flex flex-col items-end gap-1">
                <StatusPill tone={statusTone(b.status)}>{t(`supplierBills.status.${b.status}`)}</StatusPill>
                <StatusPill tone={matchTone(b.match_status)}>{b.match_status_label || t(`supplierBills.matchStatus.${b.match_status}`)}</StatusPill>
              </div>
            </div>
            {error && !dialog && <Callout tone="block">{error}</Callout>}
            <KeyValueList
              items={[
                { key: "po", label: t("supplierBills.po"), value: b.purchase_order_id ? <RefChip value={b.purchase_order_ref ?? ""} href={`/purchasing/orders/${b.purchase_order_id}`} size="sm" /> : "—" },
                { key: "no", label: t("supplierBills.billNo"), value: <span className="mono">{b.supplier_bill_number}</span> },
                { key: "date", label: t("supplierBills.billDate"), value: <DateText value={b.bill_date} /> },
                { key: "due", label: t("supplierBills.dueDate"), value: <DateText value={b.due_date} /> },
                { key: "settled", label: t("supplierBills.settled"), value: <Amount amount={b.settled_amount} currency={b.currency} visible={visible} /> },
                ...(b.status_reason ? [{ key: "reason", label: t("supplierBills.record.statusReason"), value: b.status_reason, wide: true }] : []),
                ...(b.approval_note ? [{ key: "approval", label: t("supplierBills.record.approvedNote"), value: b.approval_note, wide: true }] : []),
                ...(b.notes ? [{ key: "notes", label: t("supplierBills.dialog.notes"), value: b.notes, wide: true }] : []),
              ]}
            />
            <section aria-labelledby="sb-issues">
              <h3 id="sb-issues" className="eyebrow m-0 mb-2">
                {t("supplierBills.record.issues")}
              </h3>
              <Issues issues={b.issues} empty={b.match_status === "not_applicable" ? t("supplierBills.record.notChecked") : t("supplierBills.record.noIssues")} />
            </section>
            <section aria-labelledby="sb-lines">
              <h3 id="sb-lines" className="eyebrow m-0 mb-2">
                {t("supplierBills.record.lines")}
              </h3>
              <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0">
                {b.lines.map((l) => (
                  <li key={l.id} className="flex flex-col gap-1.5 px-3 py-2.5 text-[13px]">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-medium">{l.description}</span>
                        <span className="text-[12px] text-ink-4">
                          {l.quantity} {l.unit} × <Amount amount={l.unit_price} currency={b.currency} visible={visible} className="text-[12px]" />
                          {l.po_quantity ? ` · ${t("supplierBills.record.ordered", { qty: l.po_quantity, unit: l.po_unit ?? l.unit })}` : ""}
                        </span>
                      </span>
                      <span className="flex flex-col items-end">
                        <Amount amount={l.line_amount} currency={b.currency} visible={visible} />
                        {visible && l.expected_amount && l.expected_amount !== l.line_amount && (
                          <span className="text-[11.5px] text-ink-4">
                            {t("supplierBills.record.expected", { amount: formatMoney({ amount: l.expected_amount, currency: b.currency }) })}
                          </span>
                        )}
                      </span>
                    </div>
                    <Issues issues={l.issues} />
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : null}
      </Drawer>
      {b && (
        <>
          <ReasonDialog open={dialog === "cancel"} title={t("supplierBills.record.cancelTitle", { ref: b.ref })} body={t("supplierBills.record.cancelBody")} confirmLabel={t("supplierBills.record.cancel")} busy={transition.isPending} error={error} onClose={() => setDialog(null)} onConfirm={cancel} />
          <ReasonDialog open={dialog === "approve"} title={t("supplierBills.record.approveMismatchTitle", { ref: b.ref })} body={t("supplierBills.record.approveMismatchBody")} confirmLabel={t("supplierBills.record.approveMismatch")} busy={transition.isPending} error={error} onClose={() => setDialog(null)} onConfirm={approve} />
        </>
      )}
    </>
  );
}
