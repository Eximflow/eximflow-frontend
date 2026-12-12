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
import type { Lot } from "@/lib/api/stock/types";
import { cmp } from "@/lib/api/products/decimal";
import { useProduct } from "@/lib/api/products/hooks";
import { useJobWorkError, useJobWorkFieldErrors, useJobWorkProblemText } from "./common";

const NO_LOT = "";
const LOT_CODES = ["lot_not_found", "lot_product_mismatch", "lot_entity_mismatch", "lot_reversed", "lot_on_hold", "lot_expired"];

export function IssueDrawer({ order, onClose, onConflict }: { order: JobWorkOrder; onClose: () => void; onConflict: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const toast = useToast();
  const today = useToday();
  const problemText = useJobWorkProblemText();
  const errorText = useJobWorkError();
  const fieldErrorsOf = useJobWorkFieldErrors();
  const issue = useIssueMaterial(order.id);
  const [lotId, setLotId] = useState(NO_LOT);
  const [lotSearch, setLotSearch] = useState("");
  const [picked, setPicked] = useState<Lot | null>(null);
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [issuedOn, setIssuedOn] = useState(today);
  const [dispatchRef, setDispatchRef] = useState("");
  const [goodsClass, setGoodsClass] = useState<JobWorkGoodsClass>("input");
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // Lots of the chosen product that still have stock (the lots list leaves empty lots out unless asked).
  const lots = useLots({ product_id: productId || null, q: lotSearch.trim() || null }, { enabled: !!productId });
  const lot = picked && picked.id === lotId ? picked : (lots.items.find((l) => l.id === lotId) ?? null);
  const product = useProduct(!lot && productId ? productId : null);
  const effProduct = productId;
  const effUnit = lot ? lot.unit : unit || product.data?.unit || "";
  const problems = useMemo(
    () => checkIssueForm({ product_id: effProduct, quantity, unit: effUnit, issued_on: issuedOn }, today, lot ? { ref: lot.ref, available: lot.available_qty, unit: lot.unit } : null),
    [effProduct, quantity, effUnit, issuedOn, today, lot],
  );
  const errs = { ...issuesByField(problems, problemText), ...server };
  const show = (k: string) => (submitted ? errs[k] : server[k]);
  const chooseProduct = (id: string) => {
    setProductId(id);
    setLotId(NO_LOT);
    setPicked(null);
    setLotSearch("");
    setUnit("");
    setServer({});
  };
  const chooseLot = (id: string) => {
    setLotId(id);
    setPicked(lots.items.find((l) => l.id === id) ?? null);
    setServer({});
  };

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
      // The lot's free quantity, a lot that can't be used and a unit that can't convert belong on their fields.
      const own = code === "lot_insufficient" ? "quantity" : code === "unit_not_convertible" ? "unit" : code && LOT_CODES.includes(code) ? "lot_id" : null;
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
        <ProductPicker label={t("jobWork.issue.product")} required value={productId} onChange={chooseProduct} error={show("product_id")} />
        {productId && (
          <div className="flex flex-col gap-2">
            <TextInput label={t("jobWork.issue.lotSearch")} optional value={lotSearch} onChange={setLotSearch} />
            <Select
              label={t("jobWork.issue.lot")}
              value={lotId}
              onChange={chooseLot}
              placeholder={lots.query.isLoading ? t("common.loading") : t("jobWork.issue.lotPlaceholder")}
              error={show("lot_id")}
              options={[
                { value: NO_LOT, label: t("jobWork.issue.lotNone") },
                ...lots.items.filter((l) => cmp(l.available_qty, 0) > 0).map((l) => ({ value: l.id, label: t("jobWork.issue.lotOption", { ref: l.ref, product: l.product_name ?? "" }), description: t("jobWork.issue.lotAvailable", { quantity: `${qtyText(l.available_qty)} ${unitLabel(l.unit)}` }) })),
              ]}
            />
            {lots.hasMore && (
              <div>
                <Button size="sm" variant="ghost" loading={lots.isLoadingMore} onClick={() => void lots.loadMore()}>
                  {t("jobWork.issue.moreLots")}
                </Button>
              </div>
            )}
            {lot && (
              <p className="m-0 flex items-center gap-2 text-[12.5px] text-ink-3">
                {lot.product_name} <Qty value={lot.available_qty} unit={lot.unit} strong />
              </p>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <NumberInput label={t("jobWork.issue.quantity")} required value={quantity} onChange={setQuantity} scale={4} min="0" error={show("quantity")} />
          {lot ? <TextInput label={t("jobWork.issue.unit")} value={unitLabel(lot.unit)} onChange={() => undefined} disabled /> : <UnitPicker label={t("jobWork.issue.unit")} required value={effUnit} onChange={setUnit} error={show("unit")} />}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <DateInput label={t("jobWork.issue.issuedOn")} required value={issuedOn} onChange={(v) => setIssuedOn(v ?? today)} error={show("issued_on")} />
          <TextInput label={t("jobWork.issue.dispatchRef")} mono optional value={dispatchRef} onChange={setDispatchRef} />
        </div>
        <Select label={t("jobWork.issue.goodsClass")} value={goodsClass} onChange={(v) => setGoodsClass(v as JobWorkGoodsClass)} options={(["input", "capital_goods", "tools"] as const).map((c) => ({ value: c, label: lt(`jobWork.goodsClass.${c}`) }))} />
      </div>
    </Drawer>
  );
}
