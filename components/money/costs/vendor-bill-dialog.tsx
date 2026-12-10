"use client";

// CST-02 Vendor bill — vendor, bill number, charge lines with tax, and the split across shipments (must add up exactly).
import { useState } from "react";
import { Button, Callout, Combobox, CurrencyPicker, DateInput, IconButton, IconClose, IconPlus, MoneyInput, Select, TextInput, Textarea } from "@/components/ui";
import { splitByWeights, useCreateVendorBill, useShipmentRefs, useUpdateVendorBill, useVendors, vendorBillProblem, vendorBillTotals, type VendorBill, type VendorBillCategory } from "@/lib/api/payments";
import * as D from "@/lib/api/payments/decimal";
import { getApiMode } from "@/lib/api/core/config";
import { isApiError } from "@/lib/api/core/errors";
import { cn } from "@/lib/cn";
import { useErrorText } from "@/lib/i18n/errors";
import { Dialog, Amount, moneyLabel, useMoneyT, useRuleText, useWorkspaceDay } from "../shared";

export const BILL_CATEGORIES: VendorBillCategory[] = ["freight", "customs_broker", "transport", "inspection", "bank", "insurance", "port", "other"];

interface AllocDraft {
  key: string;
  shipment_id: string;
  amount: string;
}
interface LineDraft {
  key: string;
  /** The saved line this edits (its charges are replaced with `If-Match` on the bill). */
  id?: string;
  category: VendorBillCategory;
  description: string;
  amount: string;
  tax_amount: string;
  /** What this line is charged to: part of its amount to each shipment. */
  allocs: AllocDraft[];
}
let seq = 0;
const k = () => `v${++seq}`;

const allocatedOf = (l: LineDraft, currency: string) => D.roundMoney(D.sum(l.allocs.filter((a) => a.amount).map((a) => a.amount)), currency);

/** A saved bill's lines as drafts, each with what it is charged to (the real API's detail carries it per line). */
const draftsOf = (bill: VendorBill): LineDraft[] =>
  bill.lines.map((l) => ({
    key: k(),
    id: l.id,
    category: l.category,
    description: l.description,
    amount: l.amount,
    tax_amount: D.isZero(l.tax_amount) ? "" : l.tax_amount,
    allocs: (l.allocations ?? []).map((a) => ({ key: k(), shipment_id: a.shipment_id, amount: a.amount })),
  }));

export function VendorBillDialog({ open, onClose, bill, onSaved }: { open: boolean; onClose: () => void; bill?: VendorBill | null; onSaved?: (b: VendorBill) => void }) {
  const t = useMoneyT();
  const ruleText = useRuleText();
  const errorText = useErrorText();
  const { today, baseCurrency } = useWorkspaceDay();
  const vendors = useVendors();
  const shipments = useShipmentRefs();
  const create = useCreateVendorBill();
  const update = useUpdateVendorBill();
  const [vendor, setVendor] = useState("");
  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState<string | null>(today);
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [currency, setCurrency] = useState(baseCurrency);
  const [lines, setLines] = useState<LineDraft[]>([]);
  // The demo's bills split across shipments as a whole (and exactly); the real API charges each line (`perLine`).
  const perLine = getApiMode() === "http";
  const [billAllocs, setBillAllocs] = useState<AllocDraft[]>([]);
  const [notes, setNotes] = useState("");
  // The backend's own words for a refused line (`allocation_exceeds_line`…), by line index.
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [allocsTouched, setAllocsTouched] = useState(false);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setVendor(bill?.vendor_id ?? "");
      setBillNo(bill?.bill_no ?? "");
      setBillDate(bill?.bill_date ?? today);
      setDueDate(bill?.due_date ?? null);
      setCurrency(bill?.currency ?? baseCurrency);
      setLines(bill ? draftsOf(bill) : [{ key: k(), category: "freight", description: "", amount: "", tax_amount: "", allocs: [] }]);
      setBillAllocs(bill && !perLine ? bill.allocations.map((a) => ({ key: k(), shipment_id: a.shipment_id, amount: a.amount })) : []);
      setNotes(bill?.notes ?? "");
      setLineErrors({});
      setAllocsTouched(false);
      setTouched(false);
      setError(null);
    }
  }

  // A saved bill's charges can't change on the real API (its PATCH takes header fields); only what they are charged to.
  const locked = !!bill && perLine;
  const lineInputs = lines
    .filter((l) => l.amount)
    .map((l) => ({
      id: l.id,
      category: l.category,
      description: l.description.trim() || t(`costs.category.${l.category}`),
      amount: l.amount,
      tax_amount: l.tax_amount || null,
      ...(perLine && (!bill || allocsTouched) ? { allocations: l.allocs.filter((a) => a.shipment_id && a.amount).map((a) => ({ shipment_id: a.shipment_id, amount: a.amount })) } : {}),
    }));
  const totals = vendorBillTotals(lineInputs, currency);
  const billAllocInputs = billAllocs.filter((a) => a.shipment_id && a.amount).map((a) => ({ shipment_id: a.shipment_id, amount: a.amount }));
  const p = vendorBillProblem({ currency, lines: lineInputs, allocations: perLine ? undefined : billAllocInputs });
  const allocatedAll = D.sum(billAllocInputs.map((a) => a.amount));
  const missing = !vendor || !billNo.trim() || !billDate;
  const busy = create.isPending || update.isPending;

  const setLine = (key: string, patch: Partial<LineDraft>) => setLines((ls) => ls.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const setAllocs = (line: LineDraft, fn: (as: AllocDraft[]) => AllocDraft[]) => {
    setAllocsTouched(true);
    setLine(line.key, { allocs: fn(line.allocs) });
  };
  const splitBillEvenly = () => {
    const ids = billAllocs.filter((a) => a.shipment_id).map((a) => a.shipment_id);
    if (!ids.length) return;
    const parts = splitByWeights(totals.total, currency, ids.map((id) => ({ id, weight: "1" })));
    setBillAllocs((as) => as.map((a) => ({ ...a, amount: parts.find((x) => x.id === a.shipment_id)?.amount ?? a.amount })));
  };
  const splitEvenly = (line: LineDraft) => {
    const ids = line.allocs.filter((a) => a.shipment_id).map((a) => a.shipment_id);
    if (!ids.length || !line.amount) return;
    const parts = splitByWeights(D.roundMoney(line.amount, currency), currency, ids.map((id) => ({ id, weight: "1" })));
    setAllocs(line, (as) => as.map((a) => ({ ...a, amount: parts.find((x) => x.id === a.shipment_id)?.amount ?? a.amount })));
  };

  async function submit() {
    setTouched(true);
    if (missing || p) return;
    setError(null);
    setLineErrors({});
    try {
      const body = { bill_no: billNo.trim(), bill_date: billDate!, due_date: dueDate, currency, lines: lineInputs, ...(perLine ? {} : { allocations: billAllocInputs }), notes: notes.trim() || null };
      const saved = bill ? await update.mutateAsync({ id: bill.id, version: bill.version, body }) : await create.mutateAsync({ vendor_id: vendor, ...body });
      onSaved?.(saved);
      onClose();
    } catch (e) {
      // The backend names the line it refused (`details.line`, from 1): show its words on that line.
      const line = isApiError(e) ? Number(e.problem.details?.line) : NaN;
      if (Number.isInteger(line) && line >= 1 && line <= lines.length) setLineErrors({ [line - 1]: e instanceof Error ? e.message : errorText(e) });
      else setError(errorText(e));
    }
  }

  const shipmentOptions = (shipments.data ?? []).map((s) => ({ value: s.id, label: s.ref, hint: s.customer_name ?? undefined }));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      title={bill ? t("costs.editTitle", { bill: bill.bill_no }) : t("costs.new")}
      description={t("costs.dialogDescription")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy}>
            {bill ? t("costs.save") : t("costs.add")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-5" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Combobox
            label={t("costs.vendor")}
            required
            value={vendor}
            onChange={setVendor}
            disabled={!!bill}
            options={(vendors.data ?? []).map((v) => ({ value: v.id, label: v.name, hint: v.country ?? undefined }))}
            error={touched && !vendor ? t("common.required") : undefined}
          />
          <TextInput label={t("costs.billNo")} required mono value={billNo} onChange={setBillNo} error={touched && !billNo.trim() ? t("common.required") : undefined} />
          <DateInput label={t("costs.billDate")} required value={billDate} onChange={setBillDate} />
          <DateInput label={t("costs.dueDate")} optional value={dueDate} onChange={setDueDate} min={billDate ?? undefined} />
          <CurrencyPicker label={t("common.currency")} required value={currency} onChange={setCurrency} />
        </div>

        <section aria-labelledby="vb-lines" className="flex flex-col gap-3">
          <h3 id="vb-lines" className="eyebrow m-0">
            {t("costs.lines")}
          </h3>
          {locked && <p className="m-0 text-[12.5px] text-ink-4">{t("costBills.linesLocked")}</p>}
          {lines.map((l, i) => (
            <div key={l.key} data-testid="bill-line" className="flex flex-col gap-2 max-md:rounded-card max-md:border max-md:border-line-soft max-md:p-3">
              <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_minmax(0,9rem)_minmax(0,8rem)_auto] items-end gap-2 max-md:grid-cols-2">
                <Select label={t("costs.category.label")} labelHidden={i > 0} disabled={locked} value={l.category} onChange={(v) => setLine(l.key, { category: v as VendorBillCategory })} options={BILL_CATEGORIES.map((c) => ({ value: c, label: t(`costs.category.${c}`) }))} />
                <TextInput label={t("costs.description")} labelHidden={i > 0} disabled={locked} value={l.description} onChange={(v) => setLine(l.key, { description: v })} placeholder={t(`costs.category.${l.category}`)} className="max-md:col-span-2" />
                <MoneyInput label={t("costs.amount")} labelHidden={i > 0} disabled={locked} currencyLocked value={{ amount: l.amount, currency }} onChange={(m) => setLine(l.key, { amount: m.amount })} />
                <MoneyInput label={t("costs.tax")} labelHidden={i > 0} disabled={locked} currencyLocked value={{ amount: l.tax_amount, currency }} onChange={(m) => setLine(l.key, { tax_amount: m.amount })} />
                {!locked && <IconButton label={t("costs.removeLine")} icon={<IconClose size={14} />} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))} disabled={lines.length === 1} />}
              </div>
              {perLine && (
              <div className="ms-3 flex flex-col gap-2 border-s-2 border-line-soft ps-3" role="group" aria-label={t("costBills.chargedTo", { n: i + 1 })}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-ink-4">{t("costBills.chargedTo", { n: i + 1 })}</span>
                  {l.allocs.length > 1 && (
                    <Button size="sm" variant="ghost" onClick={() => splitEvenly(l)}>
                      {t("costs.splitEvenly")}
                    </Button>
                  )}
                </div>
                {l.allocs.map((a, j) => (
                  <div key={a.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,10rem)_auto] items-end gap-2">
                    <Select label={t("costs.shipment")} labelHidden={j > 0} value={a.shipment_id} onChange={(v) => setAllocs(l, (as) => as.map((x) => (x.key === a.key ? { ...x, shipment_id: v } : x)))} options={shipmentOptions} placeholder={t("costs.chooseShipment")} />
                    <MoneyInput label={t("costs.amount")} labelHidden={j > 0} currencyLocked value={{ amount: a.amount, currency }} onChange={(m) => setAllocs(l, (as) => as.map((x) => (x.key === a.key ? { ...x, amount: m.amount } : x)))} />
                    <IconButton label={t("costs.removeLine")} icon={<IconClose size={14} />} onClick={() => setAllocs(l, (as) => as.filter((x) => x.key !== a.key))} />
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button variant="dashed" size="sm" icon={<IconPlus size={14} />} onClick={() => setAllocs(l, (as) => [...as, { key: k(), shipment_id: "", amount: as.length === 0 ? l.amount : "" }])}>
                    {t("costs.addShipment")}
                  </Button>
                  {l.allocs.length > 0 && l.amount && (
                    <span className={cn("text-[12.5px]", D.gt(allocatedOf(l, currency), D.roundMoney(l.amount, currency)) ? "text-block-ink" : "text-ink-3")}>
                      {t("costs.allocatedOf", { allocated: moneyLabel(allocatedOf(l, currency), currency), total: moneyLabel(D.roundMoney(l.amount, currency), currency) })}
                    </span>
                  )}
                </div>
                {lineErrors[i] && <Callout tone="block">{lineErrors[i]}</Callout>}
              </div>
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {!locked ? (
              <Button variant="dashed" size="sm" icon={<IconPlus size={14} />} onClick={() => setLines((ls) => [...ls, { key: k(), category: "other", description: "", amount: "", tax_amount: "", allocs: [] }])}>
                {t("costs.addLine")}
              </Button>
            ) : (
              <span />
            )}
            <span className="text-[13px] text-ink-3">
              {t("costs.subtotal")} <Amount amount={totals.subtotal} currency={currency} className="text-[13px]" /> · {t("costs.tax")} <Amount amount={totals.tax_total} currency={currency} className="text-[13px]" /> ·{" "}
              <span className="font-semibold text-ink">
                {t("costs.total")} <Amount amount={totals.total} currency={currency} className="text-[13px]" />
              </span>
            </span>
          </div>
        </section>

        {!perLine && (
          <section aria-labelledby="vb-allocs" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 id="vb-allocs" className="eyebrow m-0">
                {t("costs.allocate")}
              </h3>
              {billAllocs.length > 1 && (
                <Button size="sm" variant="ghost" onClick={splitBillEvenly}>
                  {t("costs.splitEvenly")}
                </Button>
              )}
            </div>
            {billAllocs.length === 0 && <p className="m-0 text-[12.5px] text-ink-4">{t("costs.allocateHint")}</p>}
            {billAllocs.map((a, i) => (
              <div key={a.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,10rem)_auto] items-end gap-2">
                <Select label={t("costs.shipment")} labelHidden={i > 0} value={a.shipment_id} onChange={(v) => setBillAllocs((as) => as.map((x) => (x.key === a.key ? { ...x, shipment_id: v } : x)))} options={shipmentOptions} placeholder={t("costs.chooseShipment")} />
                <MoneyInput label={t("costs.amount")} labelHidden={i > 0} currencyLocked value={{ amount: a.amount, currency }} onChange={(m) => setBillAllocs((as) => as.map((x) => (x.key === a.key ? { ...x, amount: m.amount } : x)))} />
                <IconButton label={t("costs.removeLine")} icon={<IconClose size={14} />} onClick={() => setBillAllocs((as) => as.filter((x) => x.key !== a.key))} />
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button variant="dashed" size="sm" icon={<IconPlus size={14} />} onClick={() => setBillAllocs((as) => [...as, { key: k(), shipment_id: "", amount: as.length === 0 ? totals.total : "" }])}>
                {t("costs.addShipment")}
              </Button>
              {billAllocs.length > 0 && (
                <span className={cn("text-[13px]", D.eq(allocatedAll, totals.total) ? "text-ok-ink" : "text-warn-ink")}>
                  {t("costs.allocatedOf", { allocated: moneyLabel(D.roundMoney(allocatedAll, currency), currency), total: moneyLabel(totals.total, currency) })}
                </span>
              )}
            </div>
          </section>
        )}

        <Textarea label={t("costs.notes")} optional value={notes} onChange={setNotes} maxLength={500} />
        {touched && p && <Callout tone="block">{ruleText(p)}</Callout>}
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}
