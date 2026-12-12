"use client";

// GRN-01 Goods receipt
import { useMemo, useState } from "react";
import { Button, DateInput, Dialog, NumberInput, Select, TextInput, Textarea, useToast, unitLabel } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { cmp, tryDec } from "@/lib/api/products/decimal";
import { checkReceiptLine, receiptDraft, receiptLineErrors, receiptProgress, toReceiptCreate, type ReceiptLineForm } from "@/lib/api/stock";
import { useCreateGoodsReceipt, useGoodsReceiptDetails, useGoodsReceipts, useWarehouses } from "@/lib/api/stock/hooks";
import { usePurchaseOrder, usePurchaseOrders } from "@/lib/api/purchasing/hooks";
import { issuesByField, useApiErrorText, useApiFieldErrors, useIssueText, useLooseT, useToday } from "@/components/products/shared";

const RECEIVABLE = ["issued", "acknowledged", "in_production", "ready", "dispatched"] as const;

/** The fields the form shows an error under; any other problem the backend reports is written out, not dropped. */
const LINE_FIELDS: ReadonlySet<string> = new Set(["received_qty", "accepted_qty", "rejected_qty", "rejection_reason", "lot.batch_number", "lot.manufactured_on", "lot.expires_on"]);
const HEADER_FIELDS: ReadonlySet<string> = new Set(["received_on", "location_id", "location_label", "notes"]);

/** True when the typed rejected quantity is above zero (compared as a decimal, never as text). */
const hasRejects = (v: string | null | undefined): boolean => {
  const d = tryDec(v || "0");
  return !!d && cmp(d, 0) > 0;
};

interface LineForm extends ReceiptLineForm {
  include: boolean;
}

/** Receive goods against a purchase order. Without `purchaseOrderId` the dialog first asks which order. */
export function ReceiptDialog({ purchaseOrderId, onClose, onDone }: { purchaseOrderId?: string | null; onClose: () => void; onDone?: (ref: string) => void }) {
  const t = useT("purchasing");
  const [poId, setPoId] = useState(purchaseOrderId ?? "");
  const open = usePurchaseOrders({ status: [...RECEIVABLE] }, { enabled: !purchaseOrderId });
  return (
    <Dialog open onClose={onClose} size="xl" title={t("grn.title")} description={t("grn.intro")}>
      {!poId ? (
        <div className="flex flex-col gap-3 px-5 py-4">
          <Select
            label={t("grn.pickOrder")}
            value={poId}
            onChange={setPoId}
            options={open.items.map((p) => ({ value: p.id, label: `${p.ref} · ${p.supplier_name ?? ""}` }))}
            placeholder={open.query.isLoading ? t("common.loading") : t("grn.pickOrderPlaceholder")}
          />
          {!open.query.isLoading && open.items.length === 0 && <p className="m-0 text-[13px] text-ink-4">{t("grn.noOpenOrders")}</p>}
        </div>
      ) : (
        <ReceiptForm purchaseOrderId={poId} onClose={onClose} onDone={onDone} />
      )}
    </Dialog>
  );
}

function ReceiptForm({ purchaseOrderId, onClose, onDone }: { purchaseOrderId: string; onClose: () => void; onDone?: (ref: string) => void }) {
  const t = useT("purchasing");
  const issueText = useIssueText("purchasing");
  const errorText = useApiErrorText("purchasing");
  const fieldErrorsOf = useApiFieldErrors("purchasing");
  const lt = useLooseT("purchasing");
  const common = useT("common");
  const toast = useToast();
  const today = useToday();
  const po = usePurchaseOrder(purchaseOrderId);
  const receipts = useGoodsReceipts({ purchase_order_id: purchaseOrderId });
  const warehouses = useWarehouses();
  const create = useCreateGoodsReceipt();
  // Receiving progress comes from the receipts' details (the list rows have no lines).
  const postedIds = useMemo(() => receipts.items.filter((r) => r.status === "posted").map((r) => r.id), [receipts.items]);
  const detailQueries = useGoodsReceiptDetails(postedIds);
  const details = useMemo(() => detailQueries.details.filter((d): d is NonNullable<typeof d> => !!d), [detailQueries.details]);
  const progress = useMemo(() => (po.data ? receiptProgress(po.data.lines, details) : []), [po.data, details]);
  const [warehouse, setWarehouse] = useState("");
  const [bin, setBin] = useState("");
  const [receivedOn, setReceivedOn] = useState(today);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineForm[] | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  /** Problems the backend pinned to a line (by index): a field's message, or a sentence for the whole line. */
  const [serverLines, setServerLines] = useState<Record<number, { field?: string; message: string }>>({});
  const [error, setError] = useState<string | null>(null);

  const ready = po.data && !receipts.query.isLoading && !detailQueries.isLoading && !detailQueries.error;
  if (ready && lines === null) {
    const draft = receiptDraft(progress);
    const byLine = new Map(draft.map((d) => [d.purchase_order_line_id, d]));
    setLines(po.data!.lines.map((l) => ({ ...(byLine.get(l.id) ?? { purchase_order_line_id: l.id, received_qty: "", accepted_qty: "", rejected_qty: "0" }), include: byLine.has(l.id) })));
  }

  const included = (lines ?? []).map((l, i) => ({ l, i })).filter((x) => x.l.include);
  const issues = included.flatMap(({ l, i }) => {
    const p = progress.find((x) => x.purchase_order_line_id === l.purchase_order_line_id);
    return checkReceiptLine(l, { ordered: p?.ordered ?? "0", acceptedSoFar: p?.accepted ?? "0" }, i);
  });
  if (submitted && !warehouse) issues.push({ code: "warehouse_unknown", field: "location_id" });
  if (receivedOn > today) issues.push({ code: "received_on_future", field: "received_on" });
  const lineSentence = (i: number) => (submitted && serverLines[i] && !(serverLines[i].field && LINE_FIELDS.has(serverLines[i].field!)) ? serverLines[i].message : undefined);
  const errs = {
    ...issuesByField(issues, issueText),
    ...server,
    ...Object.fromEntries(Object.entries(serverLines).flatMap(([i, e]) => (e.field && LINE_FIELDS.has(e.field) ? [[`lines.${i}.${e.field}`, e.message]] : []))),
  };
  const show = (k: string) => (submitted ? errs[k] : undefined);
  const setLine = (i: number, patch: Partial<LineForm>) => setLines((ls) => ls!.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (!warehouse || issues.length || !included.length || !po.data) {
      if (!included.length) setError(t("grn.nothingIncluded"));
      return;
    }
    try {
      const r = await create.mutateAsync(
        toReceiptCreate(
          { purchase_order_id: purchaseOrderId, received_on: receivedOn, location_id: warehouse, location_label: bin, notes },
          included.map(({ l }) => l),
        ),
      );
      toast(t("grn.posted", { ref: r.ref }), { tone: "ok", description: t("grn.postedLots", { count: r.lines.filter((x) => x.lot_id).length }) });
      onDone?.(r.ref);
      onClose();
    } catch (err) {
      // Line numbers in the problem count the posted lines; the form also holds the lines left unticked.
      const translate = (m: string) => (/^[a-z_0-9]+$/.test(m) && lt.has(`errors.${m}`) ? lt(`errors.${m}`) : m);
      const onLines = Object.fromEntries(Object.entries(receiptLineErrors(err, translate)).flatMap(([k, e]) => (included[Number(k)] ? [[included[Number(k)].i, e] as const] : [])));
      const fields = Object.fromEntries(Object.entries(fieldErrorsOf(err)).filter(([k]) => !k.startsWith("lines.")));
      setServer(fields);
      setServerLines(onLines);
      // Problems no input shows (a rule on the whole body, a field the form doesn't have) go to the callout.
      const unshown = Object.entries(fields).filter(([k]) => !HEADER_FIELDS.has(k)).map(([, m]) => m);
      setError(unshown.length ? unshown.join(" ") : Object.keys(fields).length || Object.keys(onLines).length ? null : errorText(err));
    }
  };

  // A receipt whose lines couldn't be read would make the form offer the whole order again: stop and say so.
  if (detailQueries.error && lines === null) {
    return (
      <div className="flex flex-col items-start gap-3 px-5 py-4">
        <p role="alert" className="m-0 text-[13px] text-block-ink">
          {errorText(detailQueries.error)}
        </p>
        <Button variant="ghost" onClick={detailQueries.retry}>
          {common("actions.retry")}
        </Button>
      </div>
    );
  }
  if (!ready || !lines) return <div className="m-5 h-48 rounded-card skeleton" aria-busy="true" />;
  const d = po.data!;

  return (
    <>
      <div className="flex flex-col gap-4 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-3">
          <span className="mono text-ink-2">{d.ref}</span>·<span>{d.supplier_name}</span>
        </div>
        {!(RECEIVABLE as readonly string[]).includes(d.status) && (
          <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {issueText({ code: "po_not_receivable" })}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
          <Select label={t("grn.warehouse")} required value={warehouse} onChange={setWarehouse} options={(warehouses.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.city}` }))} placeholder={t("grn.pickWarehouse")} error={show("location_id")} />
          <TextInput label={t("grn.bin")} value={bin} onChange={setBin} error={show("location_label")} optional />
          <DateInput label={t("grn.receivedOn")} required value={receivedOn} onChange={(v) => setReceivedOn(v ?? today)} error={errs.received_on} />
          <Textarea label={t("grn.notes")} value={notes} onChange={setNotes} rows={1} optional error={show("notes")} />
        </div>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {lines.map((l, i) => {
            const pl = d.lines[i];
            const p = progress.find((x) => x.purchase_order_line_id === l.purchase_order_line_id);
            const f = (k: string) => show(`lines.${i}.${k}`);
            return (
              <li key={l.purchase_order_line_id} className={`rounded-card border px-3 py-3 ${l.include ? "border-line bg-panel" : "border-hairline bg-subtle"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex min-w-0 items-center gap-2 text-[13.5px] font-medium text-ink">
                    <input type="checkbox" className="size-4 accent-[var(--color-action)]" checked={l.include} onChange={(e) => setLine(i, { include: e.target.checked })} />
                    <span className="mono text-[12px] text-ink-4">#{pl.line_no}</span>
                    <span className="truncate">{pl.description}</span>
                  </label>
                  <span className="mono tabular text-[12px] text-ink-4">{t("grn.progress", { ordered: p?.ordered ?? pl.quantity, accepted: p?.accepted ?? "0", unit: unitLabel(pl.unit) })}</span>
                </div>
                {l.include && (
                  <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4 wide:grid-cols-8">
                    <NumberInput label={t("grn.received")} value={l.received_qty} onChange={(v) => setLine(i, { received_qty: v, accepted_qty: hasRejects(l.rejected_qty) ? l.accepted_qty : v })} scale={3} min="0" error={f("received_qty")} suffix={<span className="text-[11px] text-ink-4">{unitLabel(pl.unit)}</span>} />
                    <NumberInput label={t("grn.accepted")} value={l.accepted_qty} onChange={(v) => setLine(i, { accepted_qty: v })} scale={3} min="0" error={f("accepted_qty")} />
                    <NumberInput label={t("grn.rejected")} value={l.rejected_qty} onChange={(v) => setLine(i, { rejected_qty: v })} scale={3} min="0" error={f("rejected_qty")} />
                    <TextInput label={t("grn.rejectionReason")} value={l.rejection_reason ?? ""} onChange={(v) => setLine(i, { rejection_reason: v })} error={f("rejection_reason")} disabled={!hasRejects(l.rejected_qty)} />
                    <TextInput label={t("grn.batchNo")} mono value={l.batch_no ?? ""} onChange={(v) => setLine(i, { batch_no: v })} error={f("lot.batch_number")} optional />
                    <DateInput label={t("grn.mfg")} value={l.mfg_date ?? ""} onChange={(v) => setLine(i, { mfg_date: v })} error={f("lot.manufactured_on")} optional />
                    <DateInput label={t("grn.expiry")} value={l.expiry_date ?? ""} onChange={(v) => setLine(i, { expiry_date: v })} error={f("expiry_date") ?? f("lot.expires_on")} optional />
                  </div>
                )}
                {l.include && lineSentence(i) && (
                  <p role="alert" className="m-0 mt-2 text-[12.5px] text-block-ink">
                    {lineSentence(i)}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        <p className="m-0 text-[12px] text-ink-4">{t("grn.tolerance")} {t("grn.lotAssigned")}</p>
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-hairline bg-subtle px-5 py-3 max-md:flex-col-reverse max-md:items-stretch">
        <Button variant="ghost" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" loading={create.isPending} onClick={() => void submit()}>
          {t("grn.post", { count: included.length })}
        </Button>
      </div>
    </>
  );
}
