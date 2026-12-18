"use client";

/** SO-03 Attach buyer PO · SO-05 Cancel or short-close · SO-07 Create purchase orders. */
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AiMark } from "@/components/ai";
import { useBuyerPoDraft } from "./buyer-po-draft";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { cn } from "@/lib/cn";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Checkbox, DateInput, Dialog, DialogBody, FileDrop, IncotermPicker, NumberInput, Segmented, TextInput, Textarea, useToast } from "@/components/ui";
import { getApiMode } from "@/lib/api/core/config";
import { uploadForm, useUploadFile } from "@/lib/api/files";
import type { SalesOrder, Fulfilment } from "@/lib/api/sales";
import { attachPoBody, openToCancel, poSplitPreview, useCancelSalesOrderLine, useCreatePurchaseOrders, useUpdateSalesOrder, validateCancel } from "@/lib/api/sales-orders";
import { supplierName } from "@/lib/api/sales/directory";
import { applyBuyerPoDraft, buyerPoCurrent, buyerPoSubject } from "./draft-adapters";
import { Amount, qty, useSalesT, useSalesTx, useToday } from "../shared";
import { dec } from "@/lib/api/sales/decimal";
import { formatMoney } from "@/lib/format";

/* ------------------------------------------------------------------ SO-03 */

// SO-03 Attach buyer PO — the PO file, number and date; allowed while the order is open.
export function AttachPoDialog({ open, onClose, so }: { open: boolean; onClose: () => void; so: SalesOrder }) {
  const t = useSalesT();
  const toast = useToast();
  const errorText = useErrorText();
  const today = useToday();
  const update = useUpdateSalesOrder(so.id);
  const upload = useUploadFile();
  const [number, setNumber] = useState(so.customer_po_number ?? "");
  const [date, setDate] = useState<string | null>(so.customer_po_date);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const outcome = useDraftOutcome();
  const [drafted, setDrafted] = useState<{ number?: string; date?: string }>({});
  // The note stays only while a drafted value is still what the inputs show.
  const suggested = (drafted.number !== undefined && drafted.number === number.trim()) || (drafted.date !== undefined && drafted.date === date);
  // The draft's own dialogs sit beside this dialog, not inside it: a modal opened inside a modal is made inert with its parent.
  const draft = useBuyerPoDraft({
    subject: buyerPoSubject(so),
    outcome,
    current: () => buyerPoCurrent(so, number, date),
    apply: (picked) => {
      const applied = applyBuyerPoDraft({ number: setNumber, date: setDate }, picked);
      setDrafted((d) => ({ ...d, ...Object.fromEntries(applied.map((f) => [f.path === "customer_po_number" ? "number" : "date", f.path === "customer_po_date" ? f.value.slice(0, 10) : f.value.trim()])) }));
      return applied;
    },
  });

  const submit = async () => {
    const { body, errors: e } = attachPoBody(number, date ?? "");
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setError(null);
    try {
      const buyerPo = file ? uploadForm({ type: "sales_order", id: so.id }, file, t("order.buyerPoFile")) : undefined;
      if (buyerPo && getApiMode() === "http") {
        buyerPo.delete("subject_id");
        buyerPo.delete("subject_type");
        buyerPo.set("customer_po_number", number.trim());
        if (date) buyerPo.set("customer_po_date", date);
        await update.mutateAsync({ body, version: so.version, buyerPo });
      } else {
        if (buyerPo) await upload.mutateAsync({ form: buyerPo } as never);
        await update.mutateAsync({ body, version: so.version });
      }
      outcome.saved({ customer_po_number: body.customer_po_number, customer_po_date: body.customer_po_date });
      toast(t("order.poAttached", { po: number.trim() }), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={t("order.attachPoTitle", { ref: so.ref })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy}>
            {t("actions.attachPo")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        <FileDrop accept=".pdf,.png,.jpg,.jpeg" multiple={false} compact onFiles={(fs) => setFile(fs[0] ?? null)} title={file ? file.name : t("order.dropPo")} hint={t("order.dropPoHint")} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 max-md:flex-col max-md:items-stretch">
          {draft.available && (
            <Button variant="ai" size="lg" className="max-md:min-h-11 max-md:w-full" onClick={draft.open} loading={draft.pending}>
              {t("poDraft.button")}
            </Button>
          )}
          {suggested && (
            <p data-testid="po-draft-suggested" className="m-0 inline-flex items-center gap-1.5 text-[12.5px] text-ink-3">
              <AiMark size={12} />
              {t("poDraft.suggested")}
            </p>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextInput label={t("fields.buyerPo")} required value={number} onChange={setNumber} error={errors.customer_po_number} mono />
          <DateInput label={t("fields.buyerPoDate")} optional value={date} onChange={setDate} max={today} error={errors.customer_po_date} />
        </div>
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </DialogBody>
      </Dialog>
      {draft.element}
    </>
  );
}

/* ------------------------------------------------------------------ SO-05 */

// SO-05 Cancel or short-close — per line: cancel a quantity, or short-close the open balance, with a reason.
export function CancelLinesDialog({ open, onClose, so, fulfilment, lineId }: { open: boolean; onClose: () => void; so: SalesOrder; fulfilment: Fulfilment | undefined; lineId?: string }) {
  const t = useSalesT();
  const toast = useToast();
  const errorText = useErrorText();
  const cancel = useCancelSalesOrderLine(so.id);
  const [line, setLine] = useState(lineId ?? fulfilment?.lines.find((x) => Number(x.unallocated) > 0)?.line_id ?? so.lines[0]?.id ?? "");
  const [mode, setMode] = useState<"cancel" | "short_close">("cancel");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const l = so.lines.find((x) => x.id === line);
  const fl = fulfilment?.lines.find((x) => x.line_id === line);
  const open_ = l ? openToCancel(l, fl).toString() : "0";

  const submit = async () => {
    if (!l) return;
    const v = validateCancel(l, fl, mode, qty, reason);
    setErrors(v.errors);
    if (!v.body) return;
    setError(null);
    try {
      await cancel.mutateAsync({ lineId: l.id, body: v.body, version: so.version });
      toast(mode === "cancel" ? t("order.cancelledQty", { qty, unit: l.unit, n: l.line_no }) : t("order.shortClosed", { n: l.line_no }), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={t("order.cancelTitle", { ref: so.ref })}
      description={t("order.cancelDescription")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="dangerSolid" onClick={() => void submit()} loading={cancel.isPending}>
            {mode === "cancel" ? t("actions.cancelLine") : t("actions.shortClose")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 text-[12.5px] font-medium text-ink-2">{t("order.whichLine")}</legend>
          {so.lines.map((x) => {
            const f = fulfilment?.lines.find((y) => y.line_id === x.id);
            const o = openToCancel(x, f);
            return (
              <label key={x.id} className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-control border px-3 py-2 text-[13px] max-md:min-h-11", line === x.id ? "border-ink bg-subtle" : "border-hairline")}>
                <span className="flex items-center gap-2">
                  <input type="radio" name="cancel-line" checked={line === x.id} onChange={() => setLine(x.id)} className="accent-[var(--color-ink)]" />
                  {x.line_no}. {x.description}
                </span>
                <span className="text-[12px] text-ink-4">{t("order.openToCancel", { qty: o.toString(), unit: x.unit })}</span>
              </label>
            );
          })}
        </fieldset>
        <Segmented
          label={t("order.cancelMode")}
          value={mode}
          onChange={setMode}
          items={[
            { key: "cancel", label: t("actions.cancelLine") },
            { key: "short_close", label: t("order.shortCloseAll", { qty: open_ }) },
          ]}
        />
        {mode === "cancel" && <NumberInput label={t("fields.quantity")} value={qty} onChange={setQty} scale={4} min="0" max={open_} suffix={l?.unit} error={errors.qty} hint={t("order.openToCancel", { qty: open_, unit: l?.unit ?? "" })} />}
        <Textarea label={t("fields.reason")} required value={reason} onChange={setReason} rows={2} maxLength={500} error={errors.reason} />
        {(errors._ || error) && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {errors._ ?? error}
          </p>
        )}
      </DialogBody>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ SO-07 */

// SO-07 Create purchase orders — one PO per supplier from the order's lines, preview first.
export function PurchaseOrdersDialog({ open, onClose, so }: { open: boolean; onClose: () => void; so: SalesOrder }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const create = useCreatePurchaseOrders(so.id);
  const ordered = useMemo(() => new Set(so.ordered_line_ids ?? []), [so.ordered_line_ids]);
  const allSuppliers = useMemo(() => [...new Set(so.lines.flatMap((line) =>
    line.supplier_id && !ordered.has(line.id) && openToCancel(line).isPositive() ? [line.supplier_id] : []
  ))], [so.lines, ordered]);
  const [suppliers, setSuppliers] = useState<string[]>(allSuppliers);
  const [cargoReady, setCargoReady] = useState<string | null>(null);
  const [incoterm, setIncoterm] = useState("FCA");
  const [place, setPlace] = useState("");
  const [terms, setTerms] = useState("");
  const [error, setError] = useState<string | null>(null);
  const preview = poSplitPreview(so, ordered, suppliers);
  const cancelled = so.lines.filter((l) => dec(l.cancelled_qty ?? "0").isPositive());
  const allCancelled = so.lines.length > 0 && so.lines.every((l) => !openToCancel(l).isPositive());

  const submit = async () => {
    setError(null);
    try {
      const r = await create.mutateAsync({ supplier_ids: suppliers, cargo_ready_date: cargoReady, incoterm: incoterm as never, incoterm_place: place || null, payment_terms: terms || null });
      toast(t("order.posCreated", { count: r.purchase_orders.length }), { tone: "ok", action: r.purchase_orders[0] ? { label: t("common.open"), onClick: () => router.push(`/purchasing/orders/${r.purchase_orders[0].id}`) } : undefined });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("order.posTitle", { ref: so.ref })}
      description={t("order.posDescription")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={create.isPending} disabled={!preview.ready}>
            {t("order.createPos", { count: preview.groups.length })}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        {cancelled.length > 0 && (
          <div role="status" className="m-0 rounded-control bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">
            {cancelled.map((l) => <div key={l.id}>{t("order.cancelledQty", { n: l.line_no, qty: qty(l.cancelled_qty!), unit: l.unit })}</div>)}
          </div>
        )}
        {!allCancelled && preview.problem && <p className="m-0 rounded-control bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">{preview.problem}</p>}
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {allSuppliers.map((sid) => {
            const g = preview.groups.find((x) => x.supplier_id === sid);
            const on = suppliers.includes(sid);
            return (
              <li key={sid} className={cn("flex flex-col gap-2 rounded-control border p-3", on ? "border-hairline" : "border-dashed border-line opacity-70")}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Checkbox checked={on} onChange={(v) => setSuppliers(v ? [...suppliers, sid] : suppliers.filter((x) => x !== sid))} label={supplierName(sid) ?? t("fields.supplier")} />
                  {g?.total && <Amount amount={g.total.amount} currency={g.total.currency} size="sm" />}
                </div>
                {g && (
                  <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px] text-ink-3">
                    {g.lines.map((l) => (
                      <li key={l.id} className="flex justify-between gap-3">
                        <span>
                          {l.line_no}. {l.description}
                        </span>
                        <span className="mono shrink-0 tabular-nums">
                          {qty(l.quantity)} {l.unit} × {l.unit_cost ? formatMoney({ amount: l.unit_cost, currency: so.currency }, { display: "code" }) : "—"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
        {preview.skipped.length > 0 && (
          <p className="m-0 text-[12.5px] text-ink-4">
            {t("order.skipped")}{" "}
            {preview.skipped.map((s) => `${t("costing.lineN", { n: s.line_no })} (${tx(`order.skipReasons.${s.reason}`)})`).join(", ")}
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DateInput label={t("order.cargoReady")} optional value={cargoReady} onChange={setCargoReady} />
          <TextInput label={t("fields.paymentTerms")} optional value={terms} onChange={setTerms} />
          <IncotermPicker label={t("fields.incoterm")} value={incoterm} onChange={setIncoterm} />
          <TextInput label={t("fields.namedPlace")} optional value={place} onChange={setPlace} />
        </div>
        <p className="m-0 text-[12px] text-ink-4">{t("order.posCurrency", { currency: so.currency })}</p>
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </DialogBody>
    </Dialog>
  );
}
