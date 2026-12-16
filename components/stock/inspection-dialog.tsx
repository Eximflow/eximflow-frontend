"use client";

// QC-01 Record an inspection: the person enters what was found; the backend judges each result and the inspection.
import { useState } from "react";
import { Button, DateInput, Dialog, PartyPicker, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { defaultSpec, limitText, REPORT_ONLY, needsInspectionResult, resultsBody } from "@/lib/api/stock";
import type { InspectionCreate, InspectionType } from "@/lib/api/stock";
import { useCreateInspection, useLot } from "@/lib/api/stock/hooks";
import { useProduct, useSpecRevisions } from "@/lib/api/products/hooks";
import { useApiErrorText, useLooseT, useToday } from "@/components/products/shared";

const TYPES: readonly InspectionType[] = ["incoming", "pre_shipment", "production", "retest"];

export function InspectionDialog({ lotId, onClose }: { lotId: string; onClose: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const errorText = useApiErrorText("purchasing");
  const toast = useToast();
  const today = useToday();
  const lot = useLot(lotId).data;
  const revisions = useSpecRevisions(lot?.product_id).data;
  const grade = useProduct(lot?.product_id).data?.grade;
  const create = useCreateInspection();
  const [type, setType] = useState<InspectionType>("incoming");
  const [on, setOn] = useState(today);
  const [specId, setSpecId] = useState("");
  const [agency, setAgency] = useState("");
  const [inspector, setInspector] = useState("");
  const [sample, setSample] = useState("");
  const [qty, setQty] = useState("");
  const [notes, setNotes] = useState("");
  const [typed, setTyped] = useState<Record<string, { result: string; remarks: string }>>({});
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const usable = (revisions ?? []).filter((r) => r.status !== "draft" && !r.archived_at);
  const picked = specId ? usable.find((r) => r.id === specId) : undefined;
  const fallback = defaultSpec(revisions ?? [], on, grade);
  const spec = picked ?? fallback.spec;
  const parameters = [...(spec?.parameters ?? [])].sort((a, b) => a.position - b.position);
  const errs: Record<string, string> = {};
  if (on > today) errs.inspected_on = lt("errors.date_future");
  if (!spec && revisions) errs.spec = fallback.choose && !specId ? t("inspect.chooseSpec") : t("inspect.noSpec");
  const setResult = (id: string, patch: Partial<{ result: string; remarks: string }>) => setTyped((p) => ({ ...p, [id]: { ...{ result: "", remarks: "" }, ...p[id], ...patch } }));

  // Hidden parameters from other specification versions must not block this inspection.
  const results = resultsBody(Object.fromEntries(parameters.flatMap((p) => (typed[p.id] ? [[p.id, typed[p.id]]] : []))));
  const save = async () => {
    setSubmitted(true);
    setError(null);
    if (!lot || !results || Object.keys(errs).length) return;
    const body: InspectionCreate = {
      product_id: lot.product_id,
      inspection_type: type,
      // Someone outside the company tested it when an agency is named; otherwise our own lab.
      results_source: agency ? "third_party" : "internal_lab",
      lot_id: lot.id,
      goods_receipt_id: lot.goods_receipt_id,
      batch_number: lot.batch_number,
      manufactured_on: lot.manufactured_on,
      expires_on: lot.expires_on,
      inspected_on: on,
      // The version whose parameters are on screen (the one in force on the date unless another was picked).
      spec_id: spec?.id ?? null,
      agency_party_id: agency || null,
      inspector_name: inspector.trim() || null,
      sample_reference: sample.trim() || null,
      quantity: qty.trim() || null,
      quantity_unit: qty.trim() ? lot.unit : null,
      notes: notes.trim() || null,
      results,
    };
    try {
      const ins = await create.mutateAsync(body);
      toast(t("inspect.saved", { ref: ins.ref, outcome: ins.outcome_label }), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t("inspect.title")}
      description={t("inspect.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" loading={create.isPending} disabled={!lot || !results} onClick={() => void save()}>
            {t("inspect.confirm")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-[13px] font-medium text-ink-2">{t("inspect.lot")}</span>
          <span className="text-[14px] text-ink">{lot ? `${lot.ref} · ${lot.product_sku}` : "…"}</span>
          {lot?.batch_number && <span className="text-[12.5px] text-ink-4">{t("lot.batch", { batch: lot.batch_number })}</span>}
        </div>
        <Select label={t("inspect.type")} value={type} onChange={(v) => setType(v as InspectionType)} options={TYPES.map((k) => ({ value: k, label: lt(`inspect.types.${k}`) }))} />
        <DateInput label={t("inspect.date")} required value={on} onChange={(v) => setOn(v ?? today)} error={errs.inspected_on} />
        <Select
          label={t("inspect.spec")}
          value={specId}
          onChange={setSpecId}
          options={[{ value: "", label: t("inspect.specInForce") }, ...usable.map((r) => ({ value: r.id, label: t("inspect.specVersion", { grade: r.grade, revision: r.revision }) }))]}
          error={submitted ? errs.spec : undefined}
          className="sm:col-span-2"
        />
        <PartyPicker label={t("inspect.agency")} optional role="inspection_agency" allowCreate={false} value={agency} onChange={setAgency} placeholder={t("inspect.agencyPlaceholder")} />
        <TextInput label={t("inspect.inspector")} optional value={inspector} onChange={setInspector} />
        <TextInput label={t("inspect.sample")} optional value={sample} onChange={setSample} />
        <TextInput label={t("inspect.quantity")} optional value={qty} onChange={setQty} inputMode="decimal" mono placeholder={lot?.unit ?? ""} />
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0 sm:col-span-2">
          <legend className="mb-1 text-[13px] font-medium text-ink-2">{t("inspect.results")}</legend>
          <p className="m-0 text-[12.5px] text-ink-4">{t("inspect.resultsHint")}</p>
          {parameters.map((p) => (
            <div key={p.id} className="grid grid-cols-1 items-start gap-2 border-t border-line-soft pt-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <span className="flex flex-col">
                <span className="text-[13.5px] text-ink">{p.name}</span>
                <span className="text-[12px] text-ink-4">
                  {t("inspect.limit")}: {limitText(p) === REPORT_ONLY ? t("inspect.reportOnly") : limitText(p)}
                </span>
              </span>
              <TextInput error={needsInspectionResult(typed[p.id]) ? t("inspect.resultNeeded") : undefined} label={t("inspect.resultFor", { name: p.name })} labelHidden value={typed[p.id]?.result ?? ""} onChange={(v) => setResult(p.id, { result: v })} mono={p.kind === "numeric"} />
              <TextInput label={t("inspect.remarksFor", { name: p.name })} labelHidden value={typed[p.id]?.remarks ?? ""} onChange={(v) => setResult(p.id, { remarks: v })} />
            </div>
          ))}
        </fieldset>
        <Textarea label={t("inspect.notes")} value={notes} onChange={setNotes} maxLength={1000} optional className="sm:col-span-2" />
        {error && (
          <p role="alert" className="col-span-full m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
