"use client";

// SO-04 Amend order — change an agreed order with a reason: a new version; an issued PI is re-drafted with its number.
import { useMemo, useState } from "react";
import { useErrorText } from "@/lib/i18n/errors";
import { GridEditor, type GridColumn, type GridRow, type PickerOption } from "@/components/patterns";
import { Button, DateInput, Dialog, DialogBody, IncotermPicker, NumberInput, Select, TextInput, Textarea, useToast } from "@/components/ui";
import type { Fulfilment, SalesOrder } from "@/lib/api/sales";
import { Dec, dec } from "@/lib/api/sales/decimal";
import { amendBody, amendFloors, amendLinesFrom, useAmendSalesOrder, validateAmend, type AmendLineDraft } from "@/lib/api/sales-orders";
import { directorySku, productBySkuSync, searchProducts } from "@/lib/api/sales/directory";
import { useSalesT, useSalesTx } from "../shared";

type ARow = GridRow & { product_id: string; description: string; quantity: string; unit: string; unit_price: string; discount_pct: string; packing: string; line_id: string | null; unit_cost: string | null; supplier_id: string | null; tax_rate_pct: string };
const METHODS = ["advance", "mixed", "lc_sight", "lc_usance", "cad", "dp", "da", "open_account"] as const;
let n = 0;
const blank = (): ARow => ({ id: `new-${++n}`, line_id: null, product_id: "", description: "", quantity: "", unit: "", unit_price: "", discount_pct: "", packing: "", unit_cost: null, supplier_id: null, tax_rate_pct: "" });

export function AmendDialog({ open, onClose, so, fulfilment }: { open: boolean; onClose: () => void; so: SalesOrder; fulfilment: Fulfilment | undefined }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const toast = useToast();
  const errorText = useErrorText();
  const amend = useAmendSalesOrder(so.id);
  const floors = useMemo(() => amendFloors(so, fulfilment), [so, fulfilment]);
  const [rows, setRows] = useState<ARow[]>(() => amendLinesFrom(so).map((l) => ({ id: l.id ?? `new-${++n}`, line_id: l.id ?? null, product_id: l.product_id, description: l.description, quantity: String(l.quantity), unit: l.unit, unit_price: l.unit_price ? String(l.unit_price) : "", discount_pct: l.discount_pct && String(l.discount_pct) !== "0" ? String(l.discount_pct) : "", packing: l.packing ?? "", unit_cost: l.unit_cost ? String(l.unit_cost) : null, supplier_id: l.supplier_id ?? null, tax_rate_pct: l.tax_rate_pct ? dec(l.tax_rate_pct).toString() : "" })));
  const [header, setHeader] = useState({
    customer_po_number: so.customer_po_number ?? "",
    incoterm: so.incoterm ?? "",
    incoterm_place: so.incoterm_place ?? "",
    payment_terms: so.payment_terms ?? "",
    payment_method: so.payment_method ?? "",
    advance_pct: so.advance_pct ?? "",
    latest_ship_date: so.latest_ship_date ?? "",
    notes: so.notes ?? "",
  });
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const lines: AmendLineDraft[] = rows
    .filter((r) => r.product_id || r.description || r.quantity)
    .map((r) => ({ id: r.line_id, product_id: r.product_id, description: r.description, quantity: r.quantity, unit: r.unit, packing: r.packing || null, unit_price: r.unit_price || null, discount_pct: r.discount_pct || "0", unit_cost: r.unit_cost, supplier_id: r.supplier_id, tax_rate_pct: r.tax_rate_pct || null }));
  const body = amendBody(
    so,
    {
      header: {
        customer_po_number: header.customer_po_number || null,
        incoterm: (header.incoterm || null) as SalesOrder["incoterm"],
        incoterm_place: header.incoterm_place || null,
        payment_terms: header.payment_terms || null,
        payment_method: (header.payment_method || null) as SalesOrder["payment_method"],
        advance_pct: header.advance_pct || null,
        latest_ship_date: header.latest_ship_date || null,
        notes: header.notes || null,
      },
      lines,
    },
    reason,
  );
  const changedKeys = body ? Object.keys(body.changes).filter((k) => k !== "lines") : [];

  const columns = useMemo<GridColumn<ARow>[]>(
    () => [
      {
        key: "product_id",
        header: t("fields.product"),
        type: "picker",
        width: 140,
        required: true,
        readOnly: (r) => !!(r.line_id && floors.get(r.line_id)?.inUse),
        picker: {
          search: async (q) => (await searchProducts(q)).map<PickerOption>((p) => ({ value: p.id, label: `${p.sku} · ${p.name}`, hint: p.unit, data: p })),
          onPick: (row, o) => {
            const p = o.data as { id: string; name: string; unit: string };
            return { product_id: p.id, description: row.description || p.name, unit: row.unit || p.unit } as Partial<ARow>;
          },
          resolve: (text) => {
            const p = productBySkuSync(text);
            return p ? { value: p.id, label: p.sku, data: p } : null;
          },
          display: (r) => directorySku(r.product_id) ?? (r.product_id ? t("quotation.linked") : ""),
        },
      },
      { key: "description", header: t("fields.description"), type: "text", width: 220, required: true },
      {
        key: "quantity",
        header: t("fields.quantity"),
        type: "decimal",
        scale: 3,
        width: 110,
        required: true,
        min: "0.001",
        validate: (v, r) => {
          const f = r.line_id ? floors.get(r.line_id) : null;
          return f && v && Number.isFinite(Number(v)) && f.floor.gt(v) ? t("order.belowFloor", { floor: f.floor.toString(), unit: r.unit }) : null;
        },
      },
      { key: "unit", header: t("fields.unit"), type: "text", width: 72, required: true, readOnly: (r) => !!(r.line_id && floors.get(r.line_id)?.inUse) },
      { key: "unit_price", header: t("quotation.unitPriceIn", { currency: so.currency }), type: "decimal", scale: 4, width: 120 },
      { key: "discount_pct", header: t("fields.discountPct"), type: "decimal", scale: 2, width: 90, unit: "%" },
      {
        key: "tax_rate_pct",
        header: t("fields.taxRatePct"),
        type: "decimal",
        scale: 4,
        width: 100,
        unit: "%",
        min: "0",
        validate: (v) => (v && Dec.isDecimal(v) && dec(v).gt(100) ? t("fields.taxRateRange") : null),
      },
    ],
    [floors, so.currency, t],
  );

  const submit = async () => {
    const e = validateAmend(so, fulfilment, body);
    setErrors(e);
    if (Object.keys(e).length || !body) return;
    setError(null);
    try {
      const saved = await amend.mutateAsync({ body, version: so.version });
      toast(saved.pi_number ? t("order.amendedWithPi", { n: saved.amendment_no, pi: saved.pi_number }) : t("order.amended", { n: saved.amendment_no }), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const set = (k: keyof typeof header, v: string) => setHeader((h) => ({ ...h, [k]: v }));
  const lineErrors = Object.entries(errors)
    .filter(([k]) => k.startsWith("lines.") || k.startsWith("removed."))
    .map(([k, v]) => [k, k.endsWith(".tax_rate_pct") ? t("fields.taxRateRange") : v] as const);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title={t("order.amendTitle", { ref: so.ref, n: (so.amendment_no ?? 0) + 1 })}
      description={so.pi_number ? t("order.amendPiNote", { pi: so.pi_number }) : t("order.amendDescription")}
      footer={
        <>
          <span className="me-auto text-[12.5px] text-ink-3 max-md:me-0">{body ? t("order.changesCount", { count: changedKeys.length + (body.changes.lines ? 1 : 0) }) : t("order.nothingToAmend")}</span>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={amend.isPending} disabled={!body}>
            {t("actions.amend")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <TextInput label={t("fields.buyerPo")} value={header.customer_po_number} onChange={(v) => set("customer_po_number", v)} mono />
          <IncotermPicker label={t("fields.incoterm")} value={header.incoterm} onChange={(v) => set("incoterm", v)} />
          <TextInput label={t("fields.namedPlace")} value={header.incoterm_place} onChange={(v) => set("incoterm_place", v)} />
          <DateInput label={t("fields.latestShipDate")} value={header.latest_ship_date || null} onChange={(v) => set("latest_ship_date", v ?? "")} />
          <Select label={t("fields.paymentMethod")} value={header.payment_method} onChange={(v) => set("payment_method", v)} options={METHODS.map((m) => ({ value: m, label: tx(`paymentMethod.${m}`) }))} placeholder={t("convert.choose")} />
          <NumberInput label={t("order.advancePct")} value={header.advance_pct} onChange={(v) => set("advance_pct", v)} scale={2} min="0" max="100" suffix="%" />
          <TextInput className="sm:col-span-2" label={t("fields.paymentTerms")} value={header.payment_terms} onChange={(v) => set("payment_terms", v)} />
        </div>
        <GridEditor label={t("fields.lines")} columns={columns} rows={rows} onChange={setRows} newRow={blank} rowNoun={t("quotation.line")} />
        {lineErrors.length > 0 && (
          <ul role="alert" className="m-0 flex list-none flex-col gap-1 rounded-control bg-block-tint px-3 py-2 text-[12.5px] text-block-ink">
            {lineErrors.map(([k, v]) => (
              <li key={k}>{v}</li>
            ))}
          </ul>
        )}
        <Textarea label={t("fields.notes")} optional value={header.notes} onChange={(v) => set("notes", v)} rows={2} maxLength={2000} />
        <Textarea label={t("fields.reason")} required value={reason} onChange={setReason} rows={2} maxLength={500} error={errors.reason} placeholder={t("order.amendReasonHint")} />
        {(errors._ || error) && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {errors._ ?? error}
          </p>
        )}
      </DialogBody>
    </Dialog>
  );
}
