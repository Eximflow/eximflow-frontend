"use client";

// STK-01 Add opening stock (a lot without a receipt)
import { useMemo, useState } from "react";
import { Button, DateInput, Dialog, NumberInput, Select, TextInput, useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useProducts } from "@/lib/api/products/hooks";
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
  const [f, setF] = useState({ product_id: "", location_id: "", location_label: "", batch_number: "", quantity: "", manufactured_on: "", expires_on: "", reason: "" });
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const unit = useMemo(() => products.items.find((p) => p.id === f.product_id)?.unit ?? "", [products.items, f.product_id]);
  const local: Record<string, string> = {};
  if (!f.product_id) local.product_id = t("opening.productRequired");
  if (!f.location_id) local.location_id = t("opening.warehouseRequired");
  if (!f.quantity || Number(f.quantity) <= 0) local.quantity = lt("errors.quantity_positive");
  if (!f.reason.trim()) local.reason = t("opening.reasonRequired");
  if (f.manufactured_on && f.expires_on && f.expires_on < f.manufactured_on) local.expires_on = lt("errors.expiry_before_mfg");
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
                const lot = await create.mutateAsync({
                  product_id: f.product_id,
                  destination: "warehouse",
                  location_id: f.location_id,
                  ...(f.location_label.trim() ? { location_label: f.location_label.trim() } : {}),
                  quantity: f.quantity,
                  ...(unit ? { unit } : {}),
                  batch_number: f.batch_number.trim() || null,
                  manufactured_on: f.manufactured_on || null,
                  expires_on: f.expires_on || null,
                  reason: f.reason.trim(),
                });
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
        <Select label={t("stock.warehouse")} required value={f.location_id} onChange={(v) => set("location_id", v)} options={(warehouses.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.city}` }))} error={show("location_id")} />
        <TextInput label={t("grn.bin")} value={f.location_label} onChange={(v) => set("location_label", v)} optional />
        <NumberInput label={t("opening.quantity", { unit })} required value={f.quantity} onChange={(v) => set("quantity", v)} scale={3} min="0" error={show("quantity")} suffix={<span className="text-[12px] text-ink-4">{unit}</span>} />
        <TextInput label={t("grn.batchNo")} mono value={f.batch_number} onChange={(v) => set("batch_number", v)} optional />
        <DateInput label={t("grn.mfg")} value={f.manufactured_on} onChange={(v) => set("manufactured_on", v ?? "")} optional />
        <DateInput label={t("grn.expiry")} value={f.expires_on} onChange={(v) => set("expires_on", v ?? "")} error={show("expires_on")} optional />
        <TextInput label={t("opening.reason")} required value={f.reason} onChange={(v) => set("reason", v)} error={show("reason")} className="sm:col-span-2" />
        <p className="col-span-full m-0 text-[12.5px] text-ink-3">{t("opening.lotAssigned")}</p>
        {error && (
          <p role="alert" className="col-span-full m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
