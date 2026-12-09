"use client";

// CST-02 Supplier bill — a supplier's bill for one purchase order: lines pre-filled from the order, then matched.
import { useState } from "react";
import { Button, Callout, Combobox, DateInput, IconButton, IconClose, MoneyInput, Select, Skeleton, TextInput, Textarea } from "@/components/ui";
import { add, isDecimal, mul, quantize, sum, toFixed, toPlain } from "@/lib/api/products/decimal";
import { usePurchaseOrder, usePurchaseOrders } from "@/lib/api/purchasing/hooks";
import { billEtag, useCreateSupplierBill, useUpdateSupplierBill, type SupplierBillCreate, type SupplierBillDetail, type SupplierBillUpdate } from "@/lib/api/supplier-bills";
import { useErrorText } from "@/lib/i18n/errors";
import { Amount, Dialog, useMoneyT, useWorkspaceDay } from "../shared";

/** Orders that can be billed (ADR 0141: issued, not cancelled). */
export const BILLABLE_PO_STATUSES = ["issued", "acknowledged", "in_production", "ready", "dispatched", "closed"] as const;

interface LineDraft {
  line_id: string;
  description: string;
  unit: string;
  ordered: string | null;
  quantity: string;
  unit_price: string;
}

const placesOf = (currency: string) => (currency === "JPY" ? 0 : 2);
const num = (v: string) => (v.trim() !== "" && isDecimal(v.trim()) ? v.trim() : null);

/** Line amounts rounded once each, then the charges: the same arithmetic the backend does. */
export function billTotals(lines: Pick<LineDraft, "quantity" | "unit_price">[], charges: { freight: string; other: string; tax: string }, currency: string) {
  const dp = placesOf(currency);
  const amounts = lines.map((l) => (num(l.quantity) && num(l.unit_price) ? quantize(mul(l.quantity, l.unit_price), dp) : null)).filter((a): a is NonNullable<typeof a> => a !== null);
  const subtotal = sum(amounts);
  const extra = [charges.freight, charges.other, charges.tax].map((c) => num(c) ?? "0");
  return { subtotal: toFixed(subtotal, dp), total: toFixed(add(subtotal, sum(extra)), dp) };
}

export function SupplierBillDialog({
  open,
  onClose,
  bill,
  initialPoId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  bill?: SupplierBillDetail | null;
  initialPoId?: string | null;
  onSaved?: (b: SupplierBillDetail) => void;
}) {
  const t = useMoneyT();
  const errorText = useErrorText();
  const { today } = useWorkspaceDay();
  const create = useCreateSupplierBill();
  const update = useUpdateSupplierBill();
  const [poId, setPoId] = useState("");
  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState<string | null>(today);
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [edited, setEdited] = useState<LineDraft[] | null>(null);
  const [freight, setFreight] = useState("");
  const [other, setOther] = useState("");
  const [tax, setTax] = useState("");
  const [stated, setStated] = useState("");
  const [matchType, setMatchType] = useState<"three_way" | "two_way">("three_way");
  const [notes, setNotes] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const zero = (v: string | null | undefined) => (v && Number(v) !== 0 ? toPlain(v) : "");
      setPoId(bill?.purchase_order_id ?? initialPoId ?? "");
      setBillNo(bill?.supplier_bill_number ?? "");
      setBillDate(bill?.bill_date ?? today);
      setDueDate(bill?.due_date ?? null);
      setEdited(
        bill
          ? bill.lines.map((l) => ({ line_id: l.purchase_order_line_id ?? "", description: l.description, unit: l.unit, ordered: l.po_quantity ?? null, quantity: toPlain(l.quantity), unit_price: toPlain(l.unit_price) }))
          : null,
      );
      setFreight(zero(bill?.freight_amount));
      setOther(zero(bill?.other_charges_amount));
      setTax(zero(bill?.tax_amount));
      setStated(bill?.stated_total_amount ? toPlain(bill.stated_total_amount) : "");
      setMatchType(bill?.match_type === "two_way" ? "two_way" : "three_way");
      setNotes(bill?.notes ?? "");
      setTouched(false);
      setError(null);
    }
  }

  const orders = usePurchaseOrders({ status: [...BILLABLE_PO_STATUSES], limit: 100 }, { enabled: open && !bill });
  const po = usePurchaseOrder(open && poId ? poId : null);
  const currency = bill?.currency ?? po.data?.currency ?? orders.items.find((o) => o.id === poId)?.currency ?? "";
  const prefilled: LineDraft[] = (po.data?.lines ?? []).map((l) => ({ line_id: l.id, description: l.description, unit: l.unit, ordered: l.quantity, quantity: toPlain(l.quantity), unit_price: l.unit_price ? toPlain(l.unit_price) : "" }));
  const lines = edited ?? (bill ? [] : prefilled);
  const setLine = (id: string, patch: Partial<LineDraft>) => setEdited(lines.map((l) => (l.line_id === id ? { ...l, ...patch } : l)));

  const complete = lines.filter((l) => num(l.quantity) && num(l.unit_price));
  const incomplete = lines.length > complete.length;
  const totals = billTotals(complete, { freight, other, tax }, currency || "USD");
  const missing = !poId || !billNo.trim() || !billDate || complete.length === 0 || incomplete;
  const busy = create.isPending || update.isPending;

  async function submit() {
    setTouched(true);
    if (missing || (!bill && po.isLoading)) return;
    setError(null);
    const dec = (v: string) => num(v) ?? undefined;
    const payload = {
      supplier_bill_number: billNo.trim(),
      bill_date: billDate!,
      due_date: dueDate,
      lines: complete.map((l) => ({ purchase_order_line_id: l.line_id, quantity: l.quantity.trim(), unit: l.unit, unit_price: l.unit_price.trim(), description: l.description })),
      freight_amount: dec(freight) ?? "0",
      other_charges_amount: dec(other) ?? "0",
      tax_amount: dec(tax) ?? "0",
      stated_total_amount: dec(stated) ?? null,
      match_type: matchType,
      notes: notes.trim() || null,
    };
    try {
      const saved = bill
        ? await update.mutateAsync({ path: { vendor_bill_id: bill.id }, body: payload as SupplierBillUpdate, ifMatch: billEtag(bill) })
        : await create.mutateAsync({ body: { purchase_order_id: poId, ...payload } as SupplierBillCreate });
      onSaved?.(saved as SupplierBillDetail);
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }

  const orderOptions = orders.items.map((o) => ({ value: o.id, label: o.ref, hint: o.supplier_name ?? undefined }));
  const selectedOrder = poId && !orderOptions.some((o) => o.value === poId) && po.data ? { value: poId, label: po.data.ref, hint: po.data.supplier_name ?? undefined } : undefined;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      title={bill ? t("supplierBills.dialog.editTitle", { bill: bill.ref }) : t("supplierBills.new")}
      description={t("supplierBills.dialog.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy}>
            {bill ? t("supplierBills.dialog.save") : t("supplierBills.dialog.add")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-5" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Combobox
            label={t("supplierBills.dialog.order")}
            required
            value={poId}
            onChange={(v) => {
              setPoId(v);
              setEdited(null);
            }}
            disabled={!!bill}
            options={orderOptions}
            selectedOption={selectedOrder}
            placeholder={t("supplierBills.dialog.orderPlaceholder")}
            hint={bill ? undefined : t("supplierBills.dialog.orderHint")}
            error={touched && !poId ? t("common.required") : undefined}
          />
          <TextInput label={t("supplierBills.billNo")} required mono value={billNo} onChange={setBillNo} error={touched && !billNo.trim() ? t("common.required") : undefined} />
          <DateInput label={t("supplierBills.billDate")} required value={billDate} onChange={setBillDate} />
          <DateInput label={t("supplierBills.dueDate")} optional value={dueDate} onChange={setDueDate} min={billDate ?? undefined} />
        </div>

        <section aria-labelledby="sb-lines" className="flex flex-col gap-2">
          <h3 id="sb-lines" className="eyebrow m-0">
            {t("supplierBills.dialog.lines")}
          </h3>
          {poId && !bill && po.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : lines.length === 0 ? (
            <p className="m-0 text-[12.5px] text-ink-4">{t("supplierBills.dialog.noLines")}</p>
          ) : (
            lines.map((l, i) => (
              <div key={l.line_id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,9rem)_minmax(0,9rem)_auto] items-end gap-2 max-md:grid-cols-2 max-md:rounded-card max-md:border max-md:border-line-soft max-md:p-3">
                <div className="flex min-w-0 flex-col max-md:col-span-2">
                  <span className="truncate text-[13px] font-medium">{l.description}</span>
                  {l.ordered && <span className="text-[12px] text-ink-4">{t("supplierBills.dialog.ordered", { qty: toPlain(l.ordered), unit: l.unit })}</span>}
                </div>
                <TextInput label={t("supplierBills.dialog.quantity")} labelHidden={i > 0} mono inputMode="decimal" value={l.quantity} onChange={(v) => setLine(l.line_id, { quantity: v })} error={touched && !num(l.quantity) ? t("common.required") : undefined} />
                <TextInput label={t("supplierBills.dialog.unitPrice")} labelHidden={i > 0} mono inputMode="decimal" value={l.unit_price} onChange={(v) => setLine(l.line_id, { unit_price: v })} error={touched && !num(l.unit_price) ? t("common.required") : undefined} />
                <IconButton label={t("supplierBills.dialog.removeLine")} icon={<IconClose size={14} />} onClick={() => setEdited(lines.filter((x) => x.line_id !== l.line_id))} />
              </div>
            ))
          )}
        </section>

        <div className="grid gap-3 sm:grid-cols-3">
          <MoneyInput label={t("supplierBills.dialog.freight")} optional currencyLocked value={{ amount: freight, currency: currency || "USD" }} onChange={(m) => setFreight(m.amount)} />
          <MoneyInput label={t("supplierBills.dialog.other")} optional currencyLocked value={{ amount: other, currency: currency || "USD" }} onChange={(m) => setOther(m.amount)} />
          <MoneyInput label={t("supplierBills.dialog.tax")} optional currencyLocked value={{ amount: tax, currency: currency || "USD" }} onChange={(m) => setTax(m.amount)} />
          <MoneyInput label={t("supplierBills.dialog.statedTotal")} optional hint={t("supplierBills.dialog.statedHint")} currencyLocked value={{ amount: stated, currency: currency || "USD" }} onChange={(m) => setStated(m.amount)} />
          <Select
            label={t("supplierBills.dialog.matchType")}
            value={matchType}
            onChange={(v) => setMatchType(v as "three_way" | "two_way")}
            options={[
              { value: "three_way", label: t("supplierBills.dialog.threeWay") },
              { value: "two_way", label: t("supplierBills.dialog.twoWay") },
            ]}
          />
        </div>

        {currency && (
          <p className="m-0 flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-3">
            <span>{t("supplierBills.dialog.currencyNote", { currency })}</span>
            <span>
              {t("supplierBills.dialog.subtotal")} <Amount amount={totals.subtotal} currency={currency} className="text-[13px]" /> ·{" "}
              <span className="font-semibold text-ink">
                {t("supplierBills.dialog.total")} <Amount amount={totals.total} currency={currency} className="text-[13px]" />
              </span>
            </span>
          </p>
        )}

        <Textarea label={t("supplierBills.dialog.notes")} optional value={notes} onChange={setNotes} maxLength={500} />
        {touched && poId && complete.length === 0 && <Callout tone="block">{t("supplierBills.dialog.needLine")}</Callout>}
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}
