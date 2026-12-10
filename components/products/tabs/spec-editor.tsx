"use client";

// PRD-06 Specification parameters editor: edits a draft revision's dates and parameters in one save.
import { useState } from "react";
import { Button, Checkbox, DateInput, Dialog, IconPlus, IconTrash, NumberInput, Segmented, Textarea, TextInput } from "@/components/ui";
import { useT } from "@/lib/i18n";
import type { SpecParameter, SpecParameterIn, SpecRevision } from "@/lib/api/products";
import { useUpdateSpec } from "@/lib/api/products/hooks";
import { useApiErrorText, useApiFieldErrors, useIssueText, type IssueLike } from "../shared";
import { checkSpecDraft } from "./spec-checks";

/** One editable row: the limits as text, the accepted answers one per line. */
interface Row {
  key: string;
  base: SpecParameter | null;
  name: string;
  method: string;
  unit: string;
  kind: "numeric" | "text";
  min: string;
  max: string;
  accepted: string;
  required: boolean;
}

let rowSeq = 0;
const blankRow = (): Row => ({ key: `n${++rowSeq}`, base: null, name: "", method: "", unit: "", kind: "numeric", min: "", max: "", accepted: "", required: true });
const rowOf = (p: SpecParameter): Row => ({
  key: p.id,
  base: p,
  name: p.name,
  method: p.method ?? "",
  unit: p.unit ?? "",
  kind: p.kind,
  min: p.min_value ?? "",
  max: p.max_value ?? "",
  accepted: p.accepted_values.join("\n"),
  required: p.required,
});

/** The row's checks: a name and limits in order (a parameter with no limit is allowed: it is only reported). */
export function checkRow(r: Row): IssueLike[] {
  return checkSpecDraft({ parameter: r.name, min_value: r.kind === "numeric" ? r.min : "", max_value: r.kind === "numeric" ? r.max : "", text_limit: "x" });
}

/** The API shape of a row; the flags and figures the editor doesn't show travel unchanged. */
function toIn(r: Row): SpecParameterIn {
  const numeric = r.kind === "numeric";
  return {
    min_inclusive: r.base?.min_inclusive ?? true,
    max_inclusive: r.base?.max_inclusive ?? true,
    target_value: r.base?.target_value ?? null,
    typical_value: r.base?.typical_value ?? null,
    round_to: r.base?.round_to ?? null,
    notes: r.base?.notes ?? null,
    name: r.name.trim(),
    method: r.method.trim() || null,
    unit: r.unit.trim() || null,
    kind: r.kind,
    min_value: numeric ? r.min || null : null,
    max_value: numeric ? r.max || null : null,
    accepted_values: numeric ? [] : r.accepted.split("\n").map((x) => x.trim()).filter(Boolean),
    required: r.required,
  };
}

export function SpecEditor({ productId, spec, onClose }: { productId: string; spec: SpecRevision; onClose: () => void }) {
  const t = useT("products");
  const issueText = useIssueText("products");
  const errorText = useApiErrorText("products");
  const fieldErrorsOf = useApiFieldErrors("products");
  const update = useUpdateSpec(productId);
  const [meta, setMeta] = useState({ title: spec.title ?? "", from: spec.effective_from ?? "", to: spec.effective_to ?? "", notes: spec.notes ?? "" });
  const [rows, setRows] = useState<Row[]>(() => [...spec.parameters].sort((a, b) => a.position - b.position).map(rowOf));
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const setRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const rowErrors = (r: Row) => Object.fromEntries(checkRow(r).map((i) => [i.field ?? "_", issueText(i)]));
  const datesBad = !!meta.from && !!meta.to && meta.to < meta.from;
  const invalid = rows.some((r) => checkRow(r).length > 0) || datesBad;

  const submit = async () => {
    setSubmitted(true);
    setFormError(null);
    if (invalid) return;
    try {
      await update.mutateAsync({
        specId: spec.id,
        version: spec.version,
        body: { title: meta.title.trim() || null, effective_from: meta.from || null, effective_to: meta.to || null, notes: meta.notes.trim() || null, parameters: rows.map(toIn) },
      });
      onClose();
    } catch (err) {
      const fields = fieldErrorsOf(err);
      setServer(fields);
      if (!Object.keys(fields).length) setFormError(errorText(err));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t("specs.editorTitle", { n: spec.revision, grade: spec.grade })}
      description={t("specs.editorHint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" loading={update.isPending} onClick={() => void submit()}>
            {t("specs.saveDraft")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="flex flex-col gap-4 px-5 py-4"
      >
        {formError && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {formError}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <TextInput label={t("specs.titleField")} value={meta.title} onChange={(v) => setMeta((m) => ({ ...m, title: v }))} optional className="sm:col-span-3" />
          <DateInput label={t("specs.effectiveFrom")} value={meta.from} onChange={(v) => setMeta((m) => ({ ...m, from: v ?? "" }))} error={server.effective_from} optional />
          <DateInput label={t("specs.effectiveTo")} value={meta.to} onChange={(v) => setMeta((m) => ({ ...m, to: v ?? "" }))} error={(submitted && datesBad ? issueText({ code: "dates_order" }) : undefined) ?? server.effective_to} optional />
          <Textarea label={t("specs.notes")} value={meta.notes} onChange={(v) => setMeta((m) => ({ ...m, notes: v }))} maxLength={500} optional className="sm:col-span-3" />
        </div>
        <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label={t("specs.parameters")}>
          {rows.map((r, i) => {
            const errs = submitted ? rowErrors(r) : {};
            return (
              <li key={r.key} className="grid gap-3 rounded-card border border-line-soft p-3 sm:grid-cols-4">
                <TextInput label={t("specs.parameter")} required value={r.name} onChange={(v) => setRow(r.key, { name: v })} error={errs.parameter ?? server[`parameters.${i}.name`]} placeholder={t("specs.parameterPlaceholder")} className="sm:col-span-2" />
                <TextInput label={t("specs.method")} value={r.method} onChange={(v) => setRow(r.key, { method: v })} placeholder={t("specs.methodPlaceholder")} optional />
                <TextInput label={t("specs.unit")} value={r.unit} onChange={(v) => setRow(r.key, { unit: v })} placeholder="%" optional />
                <div className="flex flex-col gap-1 sm:col-span-4">
                  <Segmented
                    label={t("specs.kind")}
                    size="sm"
                    value={r.kind}
                    onChange={(k) => setRow(r.key, { kind: k })}
                    items={[
                      { key: "numeric", label: t("specs.kindNumeric") },
                      { key: "text", label: t("specs.kindText") },
                    ]}
                  />
                </div>
                {r.kind === "numeric" ? (
                  <>
                    <NumberInput label={t("specs.min")} value={r.min} onChange={(v) => setRow(r.key, { min: v })} scale={6} optional />
                    <NumberInput label={t("specs.max")} value={r.max} onChange={(v) => setRow(r.key, { max: v })} scale={6} error={errs.max_value} optional />
                  </>
                ) : (
                  <Textarea label={t("specs.accepted")} hint={t("specs.acceptedHint")} value={r.accepted} onChange={(v) => setRow(r.key, { accepted: v })} rows={2} optional className="sm:col-span-2" />
                )}
                <div className="flex items-end justify-between gap-2 sm:col-span-2 sm:col-start-3">
                  <Checkbox checked={r.required} onChange={(v) => setRow(r.key, { required: v })} label={t("specs.required")} />
                  <button type="button" aria-label={t("specs.removeParam", { name: r.name || String(i + 1) })} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="flex size-8 items-center justify-center rounded-control text-ink-4 hover:bg-subtle hover:text-block-ink max-md:size-11">
                    <IconTrash size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
        <div>
          <Button variant="secondary" size="sm" icon={<IconPlus size={14} />} onClick={() => setRows((rs) => [...rs, blankRow()])}>
            {t("specs.add")}
          </Button>
        </div>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Dialog>
  );
}
