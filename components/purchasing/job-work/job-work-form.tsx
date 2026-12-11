"use client";

// JW-01 New job work order / JW-02 Edit (draft only): the header fields, shared by both dialogs
import { useState } from "react";
import { Button, Callout, CurrencyPicker, DateInput, Dialog, DialogBody, NumberInput, PartyPicker, ProductPicker, Select, Textarea, UnitPicker, useToast } from "@/components/ui";
import { issuesByField, useLooseT } from "@/components/products/shared";
import { isConflictError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { checkOrderForm } from "@/lib/api/job-work/logic";
import { useCreateJobWork, useUpdateJobWork } from "@/lib/api/job-work/hooks";
import type { JobWorkChargeBasis, JobWorkOrder } from "@/lib/api/job-work/types";
import { useProduct } from "@/lib/api/products/hooks";
import { useSalesOrders } from "@/lib/api/sales-orders/hooks";
import { useJobWorkError, useJobWorkFieldErrors, useJobWorkProblemText } from "./common";

interface Values {
  job_worker_id: string;
  process: string;
  output_product_id: string;
  output_quantity: string;
  output_unit: string;
  allowed_loss_pct: string;
  charge_amount: string;
  charge_basis: JobWorkChargeBasis | "";
  currency: string;
  due_on: string;
  sales_order_id: string;
}

const BLANK: Values = { job_worker_id: "", process: "", output_product_id: "", output_quantity: "", output_unit: "", allowed_loss_pct: "0", charge_amount: "", charge_basis: "", currency: "", due_on: "", sales_order_id: "" };

const fromOrder = (o: JobWorkOrder): Values => ({
  job_worker_id: o.job_worker_id,
  process: o.process,
  output_product_id: o.output_product_id,
  output_quantity: o.output_quantity,
  output_unit: o.output_unit,
  allowed_loss_pct: o.allowed_loss_pct,
  charge_amount: o.charge_amount ?? "",
  charge_basis: o.charge_basis ?? "",
  currency: o.currency ?? "",
  due_on: o.due_on ?? "",
  sales_order_id: o.sales_order_id ?? "",
});

/** Create a job work order, or (with `order`) edit a draft one. */
export function JobWorkFormDialog({ order, onClose, onSaved, onConflict }: { order?: JobWorkOrder; onClose: () => void; onSaved?: (order: JobWorkOrder) => void; onConflict?: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const toast = useToast();
  const problemText = useJobWorkProblemText();
  const errorText = useJobWorkError();
  const fieldErrorsOf = useJobWorkFieldErrors();
  const create = useCreateJobWork();
  const update = useUpdateJobWork(order?.id ?? "");
  const [v, setV] = useState<Values>(() => (order ? fromOrder(order) : BLANK));
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const product = useProduct(v.output_product_id || null);
  const sales = useSalesOrders({});
  const set = <K extends keyof Values>(k: K, val: Values[K]) => {
    setV((x) => ({ ...x, [k]: val }));
    setServer((s) => Object.fromEntries(Object.entries(s).filter(([key]) => key !== k)));
  };
  // A picked product proposes its own unit until the person chooses another.
  const unit = v.output_unit || product.data?.unit || "";
  const problems = checkOrderForm({ ...v, output_unit: unit });
  const errs = { ...issuesByField(problems, problemText), ...server };
  const show = (k: string) => (submitted ? errs[k] : server[k]);
  const pending = create.isPending || update.isPending;

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (problems.length) return;
    const body = {
      job_worker_id: v.job_worker_id,
      process: v.process.trim(),
      output_product_id: v.output_product_id,
      output_quantity: v.output_quantity,
      output_unit: unit,
      allowed_loss_pct: v.allowed_loss_pct === "" ? "0" : v.allowed_loss_pct,
      charge_amount: v.charge_amount === "" ? null : v.charge_amount,
      charge_basis: v.charge_basis === "" ? null : v.charge_basis,
      currency: v.charge_amount === "" ? null : v.currency,
      due_on: v.due_on || null,
      sales_order_id: v.sales_order_id || null,
    };
    try {
      const saved = order ? await update.mutateAsync({ body, version: order.version }) : await create.mutateAsync(body);
      toast(t(order ? "jobWork.form.saved" : "jobWork.form.created", { ref: saved.ref }), { tone: "ok" });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      // Someone saved the order first: close and let the record show its refreshed figures with the conflict banner.
      if (onConflict && isConflictError(err)) {
        onConflict();
        onClose();
        return;
      }
      const fields = fieldErrorsOf(err);
      setServer(fields);
      setError(Object.keys(fields).length ? null : errorText(err));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      dismissible={!pending}
      title={order ? t("jobWork.form.editTitle", { ref: order.ref }) : t("jobWork.form.createTitle")}
      description={order ? t("jobWork.form.editHint") : t("jobWork.form.createHint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" loading={pending} onClick={() => void submit()}>
            {order ? t("jobWork.form.save") : t("jobWork.form.create")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        {error && <Callout tone="block">{error}</Callout>}
        <PartyPicker label={t("jobWork.form.jobWorker")} required role="supplier" allowCreate={false} value={v.job_worker_id} onChange={(id) => set("job_worker_id", id)} error={show("job_worker_id")} />
        <Textarea label={t("jobWork.form.process")} required rows={2} value={v.process} onChange={(x) => set("process", x)} placeholder={t("jobWork.form.processPlaceholder")} error={show("process")} />
        <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <ProductPicker label={t("jobWork.form.outputProduct")} required value={v.output_product_id} onChange={(id) => set("output_product_id", id)} error={show("output_product_id")} />
          <NumberInput label={t("jobWork.form.outputQuantity")} required value={v.output_quantity} onChange={(x) => set("output_quantity", x)} scale={4} min="0" error={show("output_quantity")} />
          <UnitPicker label={t("jobWork.form.outputUnit")} required value={unit} onChange={(x) => set("output_unit", x)} error={show("output_unit")} />
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <NumberInput label={t("jobWork.form.allowedLoss")} hint={t("jobWork.form.allowedLossHint")} value={v.allowed_loss_pct} onChange={(x) => set("allowed_loss_pct", x)} scale={2} min="0" max="100" suffix={<span className="text-[11px] text-ink-4">%</span>} error={show("allowed_loss_pct")} />
          <DateInput label={t("jobWork.form.dueOn")} optional value={v.due_on} onChange={(x) => set("due_on", x ?? "")} error={show("due_on")} />
          <Select
            label={t("jobWork.form.salesOrder")}
            value={v.sales_order_id}
            onChange={(x) => set("sales_order_id", x)}
            options={[{ value: "", label: t("jobWork.form.noSalesOrder") }, ...sales.items.map((s) => ({ value: s.id, label: `${s.ref} · ${s.customer_name ?? ""}` }))]}
            error={show("sales_order_id")}
          />
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <NumberInput label={t("jobWork.form.charge")} optional value={v.charge_amount} onChange={(x) => set("charge_amount", x)} scale={4} min="0" error={show("charge_amount")} />
          <Select
            label={t("jobWork.form.chargeBasis")}
            value={v.charge_basis}
            onChange={(x) => set("charge_basis", x as JobWorkChargeBasis)}
            options={[{ value: "", label: t("jobWork.record.none") }, ...(["per_unit", "lump_sum"] as const).map((b) => ({ value: b, label: lt(`jobWork.basis.${b}`) }))]}
            error={show("charge_basis")}
          />
          <CurrencyPicker label={t("jobWork.form.currency")} value={v.currency} onChange={(x) => set("currency", x)} error={show("currency")} />
        </div>
      </DialogBody>
    </Dialog>
  );
}
