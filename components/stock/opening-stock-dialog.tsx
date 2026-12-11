"use client";

// STK-01 Add opening stock (a lot without a receipt)
import { useMemo, useState } from "react";
import { Button, DateInput, Dialog, NumberInput, Select, TextInput, useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useProducts } from "@/lib/api/products/hooks";
import type { QcStatus } from "@/lib/api/stock";
import { useCreateLot, useWarehouses } from "@/lib/api/stock/hooks";
import { useApiErrorText, useApiFieldErrors, useLooseT } from "@/components/products/shared";

export function OpeningStockDialog({ onClose }: { onClose: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const errorText = useApiErrorText("purchasing");
  const fieldErrorsOf = useApiFieldErrors("purchasing");
  const toast = useToast();
  const products = useProducts({}, { limit: 200 });
  const warehouses = useWarehouses();
  const create = useCreateLot();
  const [f, setF] = useState({ product_id: "", warehouse_id: "", lot_no: "", batch_no: "", quantity: "", mfg_date: "", expiry_date: "", qc_status: "pending" as QcStatus });
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const unit = useMemo(() => products.items.find((p) => p.id === f.product_id)?.unit ?? "", [products.items, f.product_id]);
  const local: Record<string, string> = {};
  if (!f.product_id) local.product_id = t("opening.productRequired");
  if (!f.warehouse_id) local.warehouse_id = t("opening.warehouseRequired");
  if (!f.lot_no.trim()) local.lot_no = lt("errors.lot_no_required");
  if (!f.quantity || Number(f.quantity) <= 0) local.quantity = lt("errors.quantity_positive");
  if (f.mfg_date && f.expiry_date && f.expiry_date < f.mfg_date) local.expiry_date = lt("errors.expiry_before_mfg");
  const errs = { ...local, ...server };
  const show = (k: string) => (submitted ? errs[k] : undefined);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("opening.title")}
      description={t("opening.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={create.isPending}
            onClick={async () => {
              setSubmitted(true);
              setError(null);
              if (Object.keys(local).length) return;
              try {
                const lot = await create.mutateAsync({ product_id: f.product_id, warehouse_id: f.warehouse_id, lot_no: f.lot_no.trim(), batch_no: f.batch_no || null, quantity: f.quantity, unit: unit || null, mfg_date: f.mfg_date || null, expiry_date: f.expiry_date || null, qc_status: f.qc_status });
                toast(t("opening.done", { lot: lot.ref }), { tone: "ok" });
                onClose();
              } catch (err) {
                const fe = fieldErrorsOf(err);
                setServer(fe);
                if (!Object.keys(fe).length) setError(errorText(err));
              }
            }}
          >
            {t("opening.confirm")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
        <Select label={t("stock.product")} required value={f.product_id} onChange={(v) => set("product_id", v)} options={products.items.map((p) => ({ value: p.id, label: `${p.sku} · ${p.name}` }))} error={show("product_id")} className="sm:col-span-2" />
        <Select label={t("stock.warehouse")} required value={f.warehouse_id} onChange={(v) => set("warehouse_id", v)} options={(warehouses.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.city}` }))} error={show("warehouse_id")} />
        <NumberInput label={t("opening.quantity", { unit })} required value={f.quantity} onChange={(v) => set("quantity", v)} scale={3} min="0" error={show("quantity")} suffix={<span className="text-[12px] text-ink-4">{unit}</span>} />
        <TextInput label={t("grn.lotNo")} required mono value={f.lot_no} onChange={(v) => set("lot_no", v)} error={show("lot_no")} />
        <TextInput label={t("grn.batchNo")} mono value={f.batch_no} onChange={(v) => set("batch_no", v)} optional />
        <DateInput label={t("grn.mfg")} value={f.mfg_date} onChange={(v) => set("mfg_date", v ?? "")} optional />
        <DateInput label={t("grn.expiry")} value={f.expiry_date} onChange={(v) => set("expiry_date", v ?? "")} error={show("expiry_date")} optional />
        <Select label={t("stock.qc")} value={f.qc_status} onChange={(v) => set("qc_status", v as QcStatus)} options={(["pending", "passed", "on_hold"] as const).map((q) => ({ value: q, label: lt(`qc.${q}`) }))} />
        {error && (
          <p role="alert" className="col-span-full m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
