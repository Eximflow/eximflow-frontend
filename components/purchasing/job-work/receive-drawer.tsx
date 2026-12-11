"use client";

// JW-02 Receive: processed goods, scrap and returned material, each line settling material that was issued
import { useMemo, useState } from "react";
import { Button, Callout, DateInput, Drawer, NumberInput, Select, TextInput, Textarea, UnitPicker, unitLabel, useToast } from "@/components/ui";
import { qtyText } from "@/components/stock/common";
import { issuesByField, useLooseT, useToday } from "@/components/products/shared";
import { isConflictError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { checkReceiptLines, JOB_WORK_LINE_KINDS, type ReceiptLineDraft } from "@/lib/api/job-work/logic";
import { useReceiveJobWork } from "@/lib/api/job-work/hooks";
import type { JobWorkLineKind, JobWorkOrder } from "@/lib/api/job-work/types";
import { useJobWorkError, useJobWorkFieldErrors, useJobWorkProblemText } from "./common";

type LineForm = ReceiptLineDraft & { batch: string };

export function ReceiveDrawer({ order, onClose, onConflict }: { order: JobWorkOrder; onClose: () => void; onConflict: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const toast = useToast();
  const today = useToday();
  const problemText = useJobWorkProblemText();
  const errorText = useJobWorkError();
  const fieldErrorsOf = useJobWorkFieldErrors();
  const receive = useReceiveJobWork(order.id);
  const open = useMemo(() => order.issues.filter((i) => Number(i.open_quantity) > 0), [order.issues]);
  const blank = (): LineForm => ({ kind: "output", product_id: order.output_product_id, quantity: "", unit: order.output_unit, issue_id: open[0]?.id ?? "", used: "", loss: "", batch: "" });
  const [receivedOn, setReceivedOn] = useState(today);
  const [returnRef, setReturnRef] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineForm[]>(() => [blank()]);
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // Products a line can name: the ordered product for output, the material sent for returns, either for scrap.
  const products = useMemo(() => {
    const seen = new Map<string, string>([[order.output_product_id, order.output_product_name ?? ""]]);
    for (const i of order.issues) seen.set(i.product_id, i.product_name ?? "");
    return seen;
  }, [order]);
  const productOptions = (kind: JobWorkLineKind) => {
    const ids = kind === "output" ? [order.output_product_id] : kind === "returned_material" ? [...new Set(order.issues.map((i) => i.product_id))] : [...products.keys()];
    return ids.map((id) => ({ value: id, label: products.get(id) ?? id }));
  };
  const setLine = (n: number, patch: Partial<LineForm>) => setLines((ls) => ls.map((l, i) => (i === n ? { ...l, ...patch } : l)));
  const changeKind = (n: number, kind: JobWorkLineKind) => {
    const first = kind === "output" ? order.output_product_id : kind === "returned_material" ? (order.issues[0]?.product_id ?? order.output_product_id) : (order.issues[0]?.product_id ?? order.output_product_id);
    const issue = open.find((i) => i.product_id === first) ?? open[0];
    setLine(n, { kind, product_id: first, unit: kind === "output" ? order.output_unit : (issue?.unit ?? order.output_unit), issue_id: issue?.id ?? "" });
  };

  const problems = checkReceiptLines(lines, order.issues, receivedOn, today);
  const errs = { ...issuesByField(problems, problemText), ...server };
  const show = (k: string) => (submitted ? errs[k] : server[k]);

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (problems.length) return;
    try {
      const saved = await receive.mutateAsync({
        version: order.version,
        body: {
          received_on: receivedOn,
          return_ref: returnRef.trim() || null,
          notes: notes.trim() || null,
          lines: lines.map((l) => {
            const issue = order.issues.find((i) => i.id === l.issue_id)!;
            const used = l.kind === "returned_material" ? l.quantity : l.used || "0";
            return { kind: l.kind, product_id: l.product_id, quantity: l.quantity, unit: l.unit, batch_number: l.batch.trim() || null, consumptions: [{ issue_id: issue.id, quantity: used, unit: issue.unit, loss_quantity: l.loss || "0" }] };
          }),
        },
      });
      toast(t("jobWork.receive.done", { ref: saved.ref }), { tone: "ok" });
      onClose();
    } catch (err) {
      if (isConflictError(err)) {
        onConflict();
        onClose();
        return;
      }
      const fields = fieldErrorsOf(err);
      setServer(fields);
      setError(Object.keys(fields).length ? null : errorText(err));
    }
  };

  const issueOptions = open.map((i) => ({ value: i.id, label: t("jobWork.receive.issueOption", { product: i.product_name ?? "", date: i.issued_on, open: `${qtyText(i.open_quantity)} ${unitLabel(i.unit)}` }) }));

  return (
    <Drawer
      open
      onClose={onClose}
      size="md"
      autoFocusField
      title={t("jobWork.receive.title", { worker: order.job_worker_name ?? "" })}
      description={t("jobWork.receive.hint")}
      footer={
        <div className="flex w-full items-center justify-end gap-2 max-md:flex-col-reverse max-md:items-stretch">
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" loading={receive.isPending} disabled={open.length === 0} onClick={() => void submit()}>
            {t("jobWork.receive.submit")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 p-4 md:p-5">
        {error && <Callout tone="block">{error}</Callout>}
        {open.length === 0 && <Callout tone="info">{t("jobWork.receive.nothingOpen")}</Callout>}
        <div className="grid gap-3 sm:grid-cols-2">
          <DateInput label={t("jobWork.receive.receivedOn")} required value={receivedOn} onChange={(v) => setReceivedOn(v ?? today)} error={show("received_on")} />
          <TextInput label={t("jobWork.receive.returnRef")} mono optional value={returnRef} onChange={setReturnRef} />
        </div>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {lines.map((l, n) => {
            const at = (k: string) => show(`lines.${n}.${k}`);
            const issue = order.issues.find((i) => i.id === l.issue_id);
            return (
              <li key={n} className="rounded-card border border-line bg-panel px-3 py-3" data-testid={`receipt-line-${n + 1}`}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-ink">{t("jobWork.receive.line", { n: n + 1 })}</span>
                  {lines.length > 1 && (
                    <Button size="sm" variant="ghost" aria-label={t("jobWork.receive.removeLine", { n: n + 1 })} onClick={() => setLines((ls) => ls.filter((_, i) => i !== n))}>
                      ×
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Select label={t("jobWork.receive.kind")} value={l.kind} onChange={(v) => changeKind(n, v as JobWorkLineKind)} options={JOB_WORK_LINE_KINDS.map((k) => ({ value: k, label: lt(`jobWork.kinds.${k}`) }))} />
                  <Select label={t("jobWork.receive.product")} value={l.product_id} onChange={(v) => setLine(n, { product_id: v })} options={productOptions(l.kind)} disabled={l.kind === "output"} error={at("product_id")} />
                  <NumberInput
                    label={t("jobWork.receive.quantity")}
                    required
                    value={l.quantity}
                    onChange={(v) => setLine(n, { quantity: v, ...(l.kind === "returned_material" ? { used: v } : {}) })}
                    scale={3}
                    min="0"
                    error={at("quantity")}
                  />
                  <UnitPicker label={t("jobWork.receive.unit")} required value={l.unit} onChange={(v) => setLine(n, { unit: v })} error={at("unit")} />
                  <div className="col-span-2">
                    <Select label={t("jobWork.receive.issue")} required value={l.issue_id} onChange={(v) => setLine(n, { issue_id: v })} options={issueOptions} error={at("issue_id")} />
                  </div>
                  <NumberInput
                    label={t("jobWork.receive.used")}
                    hint={issue ? `${t("jobWork.receive.usedHint")}: ${unitLabel(issue.unit)}` : undefined}
                    value={l.kind === "returned_material" ? l.quantity : l.used}
                    onChange={(v) => setLine(n, { used: v })}
                    disabled={l.kind === "returned_material"}
                    scale={3}
                    min="0"
                    error={at("used")}
                  />
                  <NumberInput label={t("jobWork.receive.loss")} optional value={l.loss} onChange={(v) => setLine(n, { loss: v })} scale={3} min="0" error={at("loss")} />
                  <div className="col-span-2">
                    <TextInput label={t("jobWork.receive.batch")} mono optional value={l.batch} onChange={(v) => setLine(n, { batch: v })} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <div>
          <Button variant="secondary" size="sm" onClick={() => setLines((ls) => [...ls, blank()])}>
            {t("jobWork.receive.addLine")}
          </Button>
        </div>
        <Textarea label={t("jobWork.receive.notes")} optional rows={2} value={notes} onChange={setNotes} />
      </div>
    </Drawer>
  );
}
