"use client";

// JW-02 Issue material: send material to the job worker, from a stock lot or not tracked in stock
import { useMemo, useState } from "react";
import { Button, Callout, DateInput, Drawer, NumberInput, ProductPicker, Select, TextInput, UnitPicker, unitLabel, useToast } from "@/components/ui";
import { Qty, qtyText } from "@/components/stock/common";
import { issuesByField, useLooseT, useToday } from "@/components/products/shared";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { checkIssueForm } from "@/lib/api/job-work/logic";
import { useIssueMaterial } from "@/lib/api/job-work/hooks";
import type { JobWorkGoodsClass, JobWorkOrder } from "@/lib/api/job-work/types";
import { useLots } from "@/lib/api/stock/hooks";
import { useProduct } from "@/lib/api/products/hooks";
import { useJobWorkError, useJobWorkFieldErrors, useJobWorkProblemText } from "./common";

const NO_LOT = "";

export function IssueDrawer({ order, onClose, onConflict }: { order: JobWorkOrder; onClose: () => void; onConflict: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const toast = useToast();
  const today = useToday();
  const problemText = useJobWorkProblemText();
  const errorText = useJobWorkError();
  const fieldErrorsOf = useJobWorkFieldErrors();
  const issue = useIssueMaterial(order.id);
  const lots = useLots({});
  const [lotId, setLotId] = useState(NO_LOT);
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [issuedOn, setIssuedOn] = useState(today);
  const [dispatchRef, setDispatchRef] = useState("");
  const [goodsClass, setGoodsClass] = useState<JobWorkGoodsClass>("input");
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const lot = lots.items.find((l) => l.id === lotId) ?? null;
  const product = useProduct(!lot && productId ? productId : null);
  const effProduct = lot ? lot.product_id : productId;
  const effUnit = lot ? lot.unit : unit || product.data?.unit || "";
  const problems = useMemo(
    () => checkIssueForm({ product_id: effProduct, quantity, unit: effUnit, issued_on: issuedOn }, today, lot ? { ref: lot.ref, available: lot.available_qty, unit: lot.unit } : null),
    [effProduct, quantity, effUnit, issuedOn, today, lot],
  );
  const errs = { ...issuesByField(problems, problemText), ...server };
  const show = (k: string) => (submitted ? errs[k] : server[k]);

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (problems.length) return;
    try {
      await issue.mutateAsync({
        version: order.version,
        body: { product_id: effProduct, quantity, unit: effUnit, issued_on: issuedOn, lot_id: lot?.id ?? null, dispatch_ref: dispatchRef.trim() || null, goods_class: goodsClass },
      });
      toast(t("jobWork.issue.done", { quantity: `${qtyText(quantity)} ${unitLabel(effUnit)}`, worker: order.job_worker_name ?? "" }), { tone: "ok" });
      onClose();
    } catch (err) {
      if (isConflictError(err)) {
        onConflict();
        onClose();
        return;
      }
      const fields = fieldErrorsOf(err);
      const code = isApiError(err) ? err.code : undefined;
      // The lot's free quantity and a unit that can't convert belong on their fields.
      const own = code === "lot_insufficient" ? "quantity" : code === "unit_not_convertible" ? "unit" : null;
      if (own) setServer({ ...fields, [own]: errorText(err) });
      else {
        setServer(fields);
        setError(Object.keys(fields).length ? null : errorText(err));
      }
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      size="sm"
      autoFocusField
      title={t("jobWork.issue.title", { worker: order.job_worker_name ?? "" })}
      description={t("jobWork.issue.hint")}
      footer={
        <div className="flex w-full items-center justify-end gap-2 max-md:flex-col-reverse max-md:items-stretch">
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" loading={issue.isPending} onClick={() => void submit()}>
            {t("jobWork.issue.submit")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 p-4 md:p-5">
        {error && <Callout tone="block">{error}</Callout>}
        <Select
          label={t("jobWork.issue.lot")}
          value={lotId}
          onChange={setLotId}
          placeholder={lots.query.isLoading ? t("common.loading") : t("jobWork.issue.lotPlaceholder")}
          options={[
            { value: NO_LOT, label: t("jobWork.issue.lotNone") },
            ...lots.items.map((l) => ({ value: l.id, label: t("jobWork.issue.lotOption", { ref: l.ref, product: l.product_name ?? "" }), description: t("jobWork.issue.lotAvailable", { quantity: `${qtyText(l.available_qty)} ${l.unit}` }) })),
          ]}
        />
        {lot && (
          <p className="m-0 flex items-center gap-2 text-[12.5px] text-ink-3">
            {lot.product_name} <Qty value={lot.available_qty} unit={lot.unit} strong />
          </p>
        )}
        {!lot && <ProductPicker label={t("jobWork.issue.product")} required value={productId} onChange={setProductId} error={show("product_id")} />}
        <div className="grid grid-cols-2 gap-3">
          <NumberInput label={t("jobWork.issue.quantity")} required value={quantity} onChange={setQuantity} scale={3} min="0" error={show("quantity")} />
          {lot ? <TextInput label={t("jobWork.issue.unit")} value={unitLabel(lot.unit)} onChange={() => undefined} disabled /> : <UnitPicker label={t("jobWork.issue.unit")} required value={effUnit} onChange={setUnit} error={show("unit")} />}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <DateInput label={t("jobWork.issue.issuedOn")} required value={issuedOn} onChange={(v) => setIssuedOn(v ?? today)} error={show("issued_on")} />
          <TextInput label={t("jobWork.issue.dispatchRef")} mono optional value={dispatchRef} onChange={setDispatchRef} />
        </div>
        <Select label={t("jobWork.issue.goodsClass")} value={goodsClass} onChange={(v) => setGoodsClass(v as JobWorkGoodsClass)} options={(["input", "capital_goods"] as const).map((c) => ({ value: c, label: lt(`jobWork.goodsClass.${c}`) }))} />
      </div>
    </Drawer>
  );
}
