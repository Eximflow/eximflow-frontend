"use client";

// RET-02 (create): "Return goods": open a return from a shipment. Lines prefilled with what is still returnable, a reason per
// line, the resolution and "Goods come back". The shipment record's More menu opens it.
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { Button, Callout, Checkbox, Drawer, NumberInput, Select, Switch, TextInput, useToast } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import type { ShipmentDetail } from "@/lib/api/shipments";
import { allowances, RETURN_REASONS, RETURN_RESOLUTIONS, useCreateReturn, useShipmentReturns, type ReturnReason, type ReturnResolution } from "@/lib/api/returns";
import * as D from "@/lib/api/payments/decimal";
import { useErrorText } from "@/lib/i18n/errors";
import { InvoicePicker } from "./invoice-picker";
import { useReturnsT } from "./i18n";

interface LineDraft {
  on: boolean;
  qty: string;
  reason: ReturnReason;
  note: string;
}

/** The "Return goods" label for the shipment record's More menu. */
export function useReturnGoodsLabel(): string {
  return useReturnsT()("returns.returnGoods");
}

type Shipment = Pick<ShipmentDetail, "id" | "ref" | "customer_id" | "customer_name" | "trade_direction" | "lines">;

export function ReturnGoodsDrawer({ shipment, open, onClose }: { shipment: Shipment; open: boolean; onClose: () => void }) {
  const t = useReturnsT();
  const errorText = useErrorText();
  const toast = useToast();
  const router = useRouter();
  const formId = useId();
  const earlier = useShipmentReturns(shipment.id, { enabled: open });
  const create = useCreateReturn();
  const allowed = useMemo(() => allowances(shipment.lines, earlier.data?.items ?? []), [shipment.lines, earlier.data]);
  const [drafts, setDrafts] = useState<Record<string, LineDraft>>({});
  const [resolution, setResolution] = useState<ReturnResolution>("credit_note");
  const [physical, setPhysical] = useState(false);
  const [invoiceId, setInvoiceId] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const returnable = shipment.lines.filter((l) => l.product_id && D.isPositive(allowed[l.id]?.available ?? "0"));
  const draftOf = (id: string): LineDraft => drafts[id] ?? { on: false, qty: allowed[id]?.available ?? "", reason: "quality", note: "" };
  const patch = (id: string, p: Partial<LineDraft>) => {
    setDrafts((d) => ({ ...d, [id]: { ...draftOf(id), ...p } }));
    setErrors((e) => {
      const { [id]: _drop, ...rest } = e;
      void _drop;
      return rest;
    });
  };

  const close = () => {
    if (create.isPending) return;
    setDrafts({});
    setErrors({});
    setFormError(null);
    onClose();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const chosen = returnable.filter((l) => draftOf(l.id).on);
    if (chosen.length === 0) {
      setFormError(t("returns.drawer.errors.noLines"));
      return;
    }
    const next: Record<string, string> = {};
    for (const l of chosen) {
      const d = draftOf(l.id);
      const avail = allowed[l.id].available;
      if (!d.qty || !D.isPositive(d.qty)) next[l.id] = t("returns.drawer.errors.quantity", { available: avail, unit: l.quantity_unit });
      else if (D.gt(d.qty, avail)) next[l.id] = t("returns.drawer.errors.exceeds", { available: avail, unit: l.quantity_unit });
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      const made = await create.mutateAsync({
        body: {
          shipment_id: shipment.id,
          buyer_id: shipment.customer_id,
          resolution,
          physical_return: physical,
          invoice_id: resolution === "credit_note" && invoiceId ? invoiceId : null,
          lines: chosen.map((l) => {
            const d = draftOf(l.id);
            return { shipment_line_id: l.id, quantity: d.qty, unit: l.quantity_unit, reason: d.reason, note: d.note.trim() || null };
          }),
        },
      });
      toast(t("returns.drawer.created", { ref: made.ref }), { tone: "ok" });
      setDrafts({});
      onClose();
      router.push(`/returns/${made.id}`);
    } catch (err) {
      const d = isApiError(err) && err.code === "quantity_exceeds_shipped" ? (err.problem.details ?? {}) : null;
      const lineId = String(d?.shipment_line_id ?? "");
      if (d && shipment.lines.some((l) => l.id === lineId)) setErrors({ [lineId]: t("returns.drawer.errors.exceeds", { available: String(d.available ?? "0"), unit: String(d.unit ?? "") }) });
      else setFormError(errorText(err));
    }
  };

  return (
    <Drawer
      open={open}
      onClose={close}
      size="md"
      autoFocusField
      title={t("returns.drawer.title", { ref: shipment.ref })}
      description={t("returns.drawer.description")}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={create.isPending}>
            {t("returns.drawer.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={create.isPending}>
            {t("returns.drawer.submit")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4 px-5 py-4" data-screen="RET-02">
        {formError && <Callout tone="block">{formError}</Callout>}
        {earlier.isLoading ? (
          <p className="m-0 text-[13px] text-ink-4">{t("returns.drawer.loading")}</p>
        ) : earlier.error ? (
          // Without the earlier returns the returnable quantities are unknown: don't offer lines to pick.
          <Callout
            tone="block"
            action={
              <Button size="sm" variant="secondary" onClick={() => void earlier.refetch()}>
                {t("returns.drawer.retry")}
              </Button>
            }
          >
            {errorText(earlier.error)}
          </Callout>
        ) : returnable.length === 0 ? (
          <Callout tone="info">{t("returns.drawer.nothing")}</Callout>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0" aria-label={t("returns.drawer.lines")}>
            {returnable.map((l) => {
              const d = draftOf(l.id);
              const a = allowed[l.id];
              return (
                <li key={l.id} className="flex flex-col gap-2 px-3 py-3" data-line={l.id}>
                  <Checkbox
                    checked={d.on}
                    onChange={(on) => patch(l.id, { on })}
                    label={`${l.line_no}. ${l.description}`}
                    description={t("returns.drawer.lineFact", { shipped: a.shipped, unit: l.quantity_unit, returnable: a.available })}
                  />
                  {d.on && (
                    <div className="grid gap-2 ps-6 sm:grid-cols-2">
                      <NumberInput label={t("returns.drawer.quantity")} value={d.qty} onChange={(qty) => patch(l.id, { qty })} min="0" max={a.available} scale={4} suffix={l.quantity_unit} error={errors[l.id]} />
                      <Select label={t("returns.drawer.reason")} value={d.reason} onChange={(v) => patch(l.id, { reason: v as ReturnReason })} options={RETURN_REASONS.map((r) => ({ value: r, label: t(`returns.reason.${r}`) }))} />
                      <TextInput className="sm:col-span-2" label={t("returns.drawer.note")} optional value={d.note} onChange={(note) => patch(l.id, { note })} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Select label={t("returns.drawer.resolution")} value={resolution} onChange={(v) => setResolution(v as ReturnResolution)} options={RETURN_RESOLUTIONS.map((r) => ({ value: r, label: t(`returns.resolution.${r}`) }))} />
        {resolution === "credit_note" && <InvoicePicker shipmentId={shipment.id} value={invoiceId} onChange={setInvoiceId} />}
        <Switch checked={physical} onChange={setPhysical} label={t("returns.drawer.physical")} description={t("returns.drawer.physicalHint")} />
      </form>
    </Drawer>
  );
}
