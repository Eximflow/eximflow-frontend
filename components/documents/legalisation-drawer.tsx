"use client";

// DOC-15 Legalisation
// One legalisation job of a shipment: start it for chosen documents, see the ordered steps the server filled in from
// the buyer's rules (chamber → foreign ministry → embassy), change the list while nothing has started, and record
// each step in order: submitted, done (date, reference, optional fee) or rejected (reason). The job's version goes
// out as If-Match on every write; a 412 offers a reload.
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { formatDate, formatMoney } from "@/lib/format";
import { ErrorPanel } from "@/components/patterns";
import { Button, Checkbox, DateInput, Drawer, IconButton, MoneyInput, Pill, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { IconArrowDown, IconArrowUp, IconClose, IconPlus } from "@/components/ui/icons";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useMe } from "@/lib/api/me";
import { useShipmentDocuments } from "@/lib/api/shipments";
import {
  JOB_STATUS_TONE,
  STEP_KINDS,
  STEP_STATUS_TONE,
  actionableStepId,
  canEditSteps,
  legalisationErrorCode,
  moveStep,
  neededByInfo,
  stepsChanged,
  todayIso,
  useCreateLegalisation,
  useLegalisations,
  useUpdateLegalisation,
  useUpdateLegalisationStep,
  stepActions,
  validateDone,
  validateReason,
  type LegalisationJob,
  type LegalisationStepIn,
  type LegalisationStepRow,
} from "@/lib/api/legalisations";
import { useDocT, type DocT } from "./shared";

/** 412: someone saved the job after it was loaded. */
const isStale = (err: unknown) => isApiError(err) && err.status === 412;

const dayText = (d: string) => formatDate(`${d}T12:00:00Z`, { day: "numeric", month: "short" }, "UTC");

/** "Needed by 20 Dec · in 3 days": warn within 3 days, block once past, plain once the job is done. */
export function NeededByLabel({ job, className }: { job: Pick<LegalisationJob, "needed_by" | "status">; className?: string }) {
  const t = useDocT();
  const info = neededByInfo(job.needed_by, job.status, todayIso());
  if (!info || !job.needed_by) return null;
  const when = info.days < 0 ? t("legalisation.overdue", { days: -info.days }) : t("legalisation.neededIn", { days: info.days });
  return (
    <span data-tone={info.tone} className={cn("tabular", info.tone === "warn" ? "font-medium text-warn-ink" : info.tone === "block" ? "font-medium text-block-ink" : "text-ink-3", className)}>
      {t("legalisation.neededBy", { date: dayText(job.needed_by) })}
      {job.status !== "done" && <> · {when}</>}
    </span>
  );
}

export function useLegalisationErrorText() {
  const t = useDocT();
  const generic = useErrorText();
  return (err: unknown): string => {
    if (isStale(err)) return t("legalisation.errors.conflict");
    const code = legalisationErrorCode(err);
    return code ? t(`legalisation.errors.${code}`) : generic(err);
  };
}

export interface LegalisationDrawerProps {
  open: boolean;
  onClose: () => void;
  shipmentId: string;
  /** The job to show; null starts a new one. */
  jobId: string | null;
  canWrite: boolean;
  /** After a new job is saved: switch the drawer to it. */
  onCreated?: (jobId: string) => void;
}

export function LegalisationDrawer({ open, onClose, shipmentId, jobId, canWrite, onCreated }: LegalisationDrawerProps) {
  const t = useDocT();
  const list = useLegalisations(shipmentId, { enabled: open });
  const job = jobId ? list.data?.find((j) => j.id === jobId) : undefined;
  const title = jobId ? (job ? (job.destination_country ? t("legalisation.jobTitle", { country: job.destination_country }) : t("legalisation.jobTitleNone")) : t("legalisation.title")) : t("legalisation.drawer.createTitle");
  return (
    <Drawer open={open} onClose={onClose} size="md" title={title} description={jobId ? undefined : t("legalisation.drawer.createDescription")} autoFocusField={!jobId}>
      <div className="p-4 md:p-5" data-screen="DOC-15">
        {!jobId ? (
          <CreateForm shipmentId={shipmentId} canWrite={canWrite} onClose={onClose} onCreated={onCreated} />
        ) : list.error ? (
          <ErrorPanel error={list.error} onRetry={() => list.refetch()} compact />
        ) : list.data && !job ? (
          <p role="alert" className="m-0 text-[13px] text-ink-3">
            {t("legalisation.notFound")}
          </p>
        ) : !job ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <span key={i} className="skeleton h-14 rounded-card" />
            ))}
          </div>
        ) : (
          <JobView key={`${job.id}:${job.version}`} job={job} shipmentId={shipmentId} canWrite={canWrite} onReload={() => list.refetch()} />
        )}
      </div>
    </Drawer>
  );
}

/* ------------------------------------------------------------------ create */

function CreateForm({ shipmentId, canWrite, onClose, onCreated }: { shipmentId: string; canWrite: boolean; onClose: () => void; onCreated?: (id: string) => void }) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useLegalisationErrorText();
  const docs = useShipmentDocuments(shipmentId);
  const create = useCreateLegalisation(shipmentId);
  const [picked, setPicked] = useState<string[]>([]);
  const [country, setCountry] = useState("");
  const [neededBy, setNeededBy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  // No buyer rule for these documents (422 legalisation_steps_required): the person adds the steps.
  const [steps, setSteps] = useState<LegalisationStepIn[] | null>(null);
  const items = (docs.data?.items ?? []).filter((d) => d.is_current && !d.archived_at);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (picked.length === 0 || (steps && steps.length === 0)) return;
    create.mutate(
      { document_ids: picked, ...(steps ? { steps } : {}), destination_country: country.trim().toUpperCase() || null, needed_by: neededBy, note: note.trim() || null },
      {
        onError: (e) => {
          if (legalisationErrorCode(e) === "legalisation_steps_required") setSteps((s) => s ?? [{ kind: "chamber_of_commerce" }]);
        },
        onSuccess: (job) => {
          toast(t("legalisation.started"), { tone: "ok" });
          onCreated?.(job.id);
        },
      },
    );
  };

  if (docs.error) return <ErrorPanel error={docs.error} onRetry={() => docs.refetch()} compact />;
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
        <legend className="mb-1 p-0 text-[12.5px] font-medium text-ink-2">{t("legalisation.fields.documents")}</legend>
        {docs.isLoading ? (
          <span className="skeleton h-24 rounded-card" aria-hidden="true" />
        ) : items.length === 0 ? (
          <p className="m-0 text-[13px] text-ink-4">{t("legalisation.fields.documentsEmpty")}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-card border border-hairline p-0 px-3">
            {items.map((d) => (
              <li key={d.id} className="py-1.5">
                <Checkbox
                  checked={picked.includes(d.id)}
                  onChange={(on) => setPicked((p) => (on ? [...p, d.id] : p.filter((x) => x !== d.id)))}
                  label={
                    <span className="flex items-baseline gap-2">
                      <span className="mono text-[11.5px] text-ink-4">{d.document_type_code}</span>
                      <span className="text-[13px] text-ink">{d.doc_number ?? d.original_filename}</span>
                    </span>
                  }
                />
              </li>
            ))}
          </ul>
        )}
        {tried && picked.length === 0 && (
          <p role="alert" className="m-0 text-[12.5px] text-block-ink">
            {t("legalisation.validation.pickDocuments")}
          </p>
        )}
      </fieldset>
      <TextInput label={t("legalisation.fields.destination")} hint={t("legalisation.fields.destinationHint")} value={country} onChange={(v) => setCountry(v.toUpperCase())} maxLength={2} optional className="max-w-40" />
      <DateInput label={t("legalisation.fields.neededBy")} value={neededBy} onChange={setNeededBy} optional />
      <Textarea label={t("legalisation.fields.note")} value={note} onChange={setNote} rows={2} maxLength={500} optional />
      {steps && (
        <section aria-labelledby="leg-new-steps" className="flex flex-col gap-2">
          <h3 id="leg-new-steps" className="m-0 text-[13px] font-semibold text-ink">
            {t("legalisation.steps.title")}
          </h3>
          <p className="m-0 text-[12.5px] text-ink-4">{t("legalisation.steps.required")}</p>
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {steps.map((st, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="mono w-5 text-[12px] text-ink-4">{i + 1}</span>
                <Select label={t("legalisation.steps.kindLabel", { number: i + 1 })} labelHidden value={st.kind} onChange={(v) => setSteps((d) => (d ?? []).map((x, j) => (j === i ? { ...x, kind: v as LegalisationStepIn["kind"] } : x)))} options={STEP_KINDS.map((k) => ({ value: k, label: t(`legalisation.kind.${k}`) }))} className="min-w-0 flex-1" />
                <IconButton label={t("legalisation.steps.remove", { name: t(`legalisation.kind.${st.kind}`) })} icon={<IconClose size={14} />} size="sm" disabled={steps.length <= 1} onClick={() => setSteps((d) => (d ?? []).filter((_, j) => j !== i))} />
              </li>
            ))}
          </ol>
          <Button size="sm" variant="ghost" icon={<IconPlus size={13} />} className="self-start" onClick={() => setSteps((d) => [...(d ?? []), { kind: "other" }])}>
            {t("legalisation.steps.add")}
          </Button>
        </section>
      )}
      {create.error && (
        <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
          {errorText(create.error)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t("legalisation.drawer.cancel")}
        </Button>
        <Button type="submit" variant="action" loading={create.isPending} disabled={!canWrite}>
          {t("legalisation.drawer.create")}
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ one job */

/** Keyed by the job's version at the call site: a saved or reloaded job starts from its own values. */
function JobView({ job, shipmentId, canWrite, onReload }: { job: LegalisationJob; shipmentId: string; canWrite: boolean; onReload: () => void }) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useLegalisationErrorText();
  const update = useUpdateLegalisation(shipmentId);
  const stepMut = useUpdateLegalisationStep(shipmentId);
  const [error, setError] = useState<unknown>(null);
  const editable = canWrite && canEditSteps(job);
  const original = useMemo<LegalisationStepIn[]>(() => job.steps.map((s) => ({ kind: s.kind, authority_name: s.authority_name })), [job.steps]);
  const [draft, setDraft] = useState<LegalisationStepIn[]>(original);
  const [neededBy, setNeededBy] = useState<string | null>(job.needed_by);
  const [note, setNote] = useState(job.note ?? "");
  const nextId = canWrite ? actionableStepId(job) : null;
  const dirty = editable && stepsChanged(draft, original);
  const detailsDirty = neededBy !== job.needed_by || note.trim() !== (job.note ?? "");

  const fail = (e: unknown) => setError(e);
  const saveSteps = () =>
    update.mutate({ job, patch: { steps: draft } }, { onSuccess: () => (setError(null), toast(t("legalisation.steps.saved"), { tone: "ok" })), onError: fail });
  const saveDetails = () =>
    update.mutate({ job, patch: { needed_by: neededBy, note: note.trim() || null } }, { onSuccess: () => (setError(null), toast(t("legalisation.details.saved"), { tone: "ok" })), onError: fail });
  const record = (step: LegalisationStepRow, patch: Parameters<typeof stepMut.mutate>[0]["patch"], done: () => void) =>
    stepMut.mutate({ job, stepId: step.id, patch }, { onSuccess: () => (setError(null), toast(t("legalisation.step.recorded"), { tone: "ok" }), done()), onError: fail });

  const conflict = isStale(error);
  const doneCount = job.steps.filter((s) => s.status === "done").length;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={JOB_STATUS_TONE[job.status]}>{t(`legalisation.status.${job.status}`)}</Pill>
          <NeededByLabel job={job} className="text-[12.5px]" />
          <span className="text-[12.5px] text-ink-4">{t("legalisation.stepsProgress", { done: doneCount, total: job.steps.length })}</span>
        </div>
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={t("legalisation.fields.documents")}>
          {job.documents.map((d) => (
            <li key={d.document_id} className="rounded-control border border-hairline bg-subtle px-2 py-0.5 text-[12px] text-ink-2">
              <span className="mono text-ink-4">{d.document_type_code}</span> {d.doc_number}
            </li>
          ))}
        </ul>
        {job.fees_total && <p className="m-0 text-[12.5px] text-ink-3">{t("legalisation.feesTotal", { amount: formatMoney(job.fees_total) })}</p>}
        {!canWrite && <p className="m-0 text-[12.5px] text-ink-4">{t("legalisation.drawer.readOnly")}</p>}
      </header>

      {error != null && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
          <span className="min-w-0 flex-1">{errorText(error)}</span>
          {conflict && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setError(null);
                onReload();
              }}
            >
              {t("legalisation.errors.reload")}
            </Button>
          )}
        </div>
      )}

      <section aria-labelledby="leg-steps" className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 id="leg-steps" className="m-0 text-[13px] font-semibold text-ink">
            {t("legalisation.steps.title")}
          </h3>
          {editable && (
            <Button
              size="sm"
              variant="ghost"
              icon={<IconPlus size={13} />}
              onClick={() => setDraft((d) => [...d, { kind: "other" }])}
            >
              {t("legalisation.steps.add")}
            </Button>
          )}
        </div>
        <p className="m-0 text-[12.5px] text-ink-4">{editable ? t("legalisation.steps.hint") : canWrite ? t("legalisation.steps.locked") : t("legalisation.steps.hint")}</p>
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {(editable ? draft : job.steps).map((s, i) => {
            const row = job.steps[i] as LegalisationStepRow | undefined;
            const kind = s.kind;
            const name = t(`legalisation.kind.${kind}`);
            return (
              <li key={editable ? `${i}-${row?.id ?? "new"}` : (s as LegalisationStepRow).id} className="rounded-card border border-hairline bg-panel p-3" data-step-status={row?.status ?? "pending"}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mono w-5 text-[12px] text-ink-4">{i + 1}</span>
                  {editable ? (
                    <Select
                      label={t("legalisation.steps.kindLabel", { number: i + 1 })}
                      labelHidden
                      value={kind}
                      onChange={(v) => setDraft((d) => d.map((x, j) => (j === i ? { ...x, kind: v as LegalisationStepIn["kind"] } : x)))}
                      options={STEP_KINDS.map((k) => ({ value: k, label: t(`legalisation.kind.${k}`) }))}
                      className="min-w-0 flex-1 basis-44"
                    />
                  ) : (
                    <span className="min-w-0 flex-1 basis-44 text-[13.5px] font-medium text-ink">{name}</span>
                  )}
                  {row && <Pill tone={STEP_STATUS_TONE[row.status]}>{t(`legalisation.stepStatus.${row.status}`)}</Pill>}
                  {editable && (
                    <span className="flex items-center">
                      <IconButton label={t("legalisation.steps.moveUp", { name })} icon={<IconArrowUp size={14} />} size="sm" disabled={i === 0} onClick={() => setDraft((d) => moveStep(d, i, i - 1))} />
                      <IconButton label={t("legalisation.steps.moveDown", { name })} icon={<IconArrowDown size={14} />} size="sm" disabled={i === draft.length - 1} onClick={() => setDraft((d) => moveStep(d, i, i + 1))} />
                      <IconButton label={t("legalisation.steps.remove", { name })} icon={<IconClose size={14} />} size="sm" disabled={draft.length <= 1} onClick={() => setDraft((d) => d.filter((_, j) => j !== i))} />
                    </span>
                  )}
                </div>
                {row && <StepFacts step={row} t={t} />}
                {row && nextId === row.id && <StepActions step={row} blocked={dirty} busy={stepMut.isPending} onRecord={record} />}
              </li>
            );
          })}
          {(editable ? draft : job.steps).length === 0 && <li className="text-[13px] text-ink-4">{t("legalisation.steps.none")}</li>}
        </ol>
        {dirty && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setDraft(original)}>
              {t("legalisation.steps.reset")}
            </Button>
            <Button variant="action" loading={update.isPending} onClick={saveSteps}>
              {t("legalisation.steps.save")}
            </Button>
          </div>
        )}
      </section>

      {canWrite && (
        <section aria-labelledby="leg-details" className="flex flex-col gap-3">
          <h3 id="leg-details" className="m-0 text-[13px] font-semibold text-ink">
            {t("legalisation.details.title")}
          </h3>
          <DateInput label={t("legalisation.fields.neededBy")} value={neededBy} onChange={setNeededBy} optional />
          <Textarea label={t("legalisation.fields.note")} value={note} onChange={setNote} rows={2} maxLength={500} optional />
          {detailsDirty && (
            <div className="flex justify-end">
              <Button variant="secondary" loading={update.isPending} onClick={saveDetails}>
                {t("legalisation.details.save")}
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function StepFacts({ step, t }: { step: LegalisationStepRow; t: DocT }) {
  const parts = [
    step.authority_name,
    step.status === "submitted" && step.submitted_on ? t("legalisation.step.submittedOn", { date: dayText(step.submitted_on) }) : null,
    step.status === "done" && step.done_on ? t("legalisation.step.doneOnText", { date: dayText(step.done_on) }) : null,
    step.status === "done" ? step.reference : null,
    step.status === "done" && step.fee ? formatMoney(step.fee) : null,
    step.status === "rejected" && step.reason ? t("legalisation.step.rejectedBecause", { reason: step.reason }) : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="m-0 mt-1.5 ps-7 text-[12.5px] text-ink-3">{parts.join(" · ")}</p>;
}

/** The buttons (and the small form behind "Mark done" / "Reject") for the one step that can move. */
function StepActions({ step, blocked, busy, onRecord }: { step: LegalisationStepRow; blocked: boolean; busy: boolean; onRecord: (step: LegalisationStepRow, patch: { status: LegalisationStepRow["status"]; done_on?: string; submitted_on?: string; reference?: string | null; fee?: { amount: string; currency: string } | null; reason?: string }, done: () => void) => void }) {
  const t = useDocT();
  const baseCurrency = useMe().data?.tenant.base_currency || "USD";
  const [mode, setMode] = useState<"done" | "reject" | null>(null);
  const [doneOn, setDoneOn] = useState<string | null>(todayIso());
  const [reference, setReference] = useState("");
  const [fee, setFee] = useState({ amount: "", currency: baseCurrency });
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const today = todayIso();
  const doneErrors = validateDone({ done_on: doneOn, reference, fee_amount: fee.amount, fee_currency: fee.currency }, today);
  const reasonError = validateReason(reason);
  const close = () => {
    setMode(null);
    setTried(false);
  };

  if (mode === "done") {
    return (
      <form
        className="mt-3 flex flex-col gap-3 border-t border-hairline pt-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (Object.keys(doneErrors).length) return;
          const amount = fee.amount.trim();
          onRecord(step, { status: "done", done_on: doneOn!, reference: reference.trim() || null, fee: amount ? { amount, currency: fee.currency } : null }, close);
        }}
      >
        <DateInput label={t("legalisation.step.doneOn")} value={doneOn} onChange={setDoneOn} min={step.submitted_on ?? undefined} max={today} required error={tried && doneErrors.done_on ? t(doneErrors.done_on === "future" ? "legalisation.validation.doneOnFuture" : "legalisation.validation.doneOnRequired") : undefined} />
        <TextInput label={t("legalisation.step.reference")} value={reference} onChange={setReference} optional />
        <MoneyInput label={t("legalisation.step.fee")} hint={t("legalisation.step.feeHint")} value={fee} onChange={setFee} error={tried && doneErrors.fee_amount ? t("legalisation.validation.feeNumber") : undefined} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            {t("legalisation.step.cancel")}
          </Button>
          <Button type="submit" variant="action" loading={busy}>
            {t("legalisation.step.confirmDone")}
          </Button>
        </div>
      </form>
    );
  }
  if (mode === "reject") {
    return (
      <form
        className="mt-3 flex flex-col gap-3 border-t border-hairline pt-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (reasonError) return;
          onRecord(step, { status: "rejected", reason: reason.trim() }, close);
        }}
      >
        <Textarea label={t("legalisation.step.reason")} value={reason} onChange={setReason} rows={2} maxLength={500} required error={tried && reasonError ? t("legalisation.validation.reasonRequired") : undefined} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            {t("legalisation.step.cancel")}
          </Button>
          <Button type="submit" variant="dangerSolid" loading={busy}>
            {t("legalisation.step.confirmReject")}
          </Button>
        </div>
      </form>
    );
  }
  const can = stepActions(step.status);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
      {can.submit && (
        <Button size="sm" variant="secondary" disabled={blocked} loading={busy} onClick={() => onRecord(step, { status: "submitted", submitted_on: today }, () => {})}>
          {step.status === "rejected" ? t("legalisation.step.resubmit") : t("legalisation.step.submit")}
        </Button>
      )}
      {can.done && (
        <Button size="sm" variant="action" disabled={blocked} onClick={() => setMode("done")}>
          {t("legalisation.step.done")}
        </Button>
      )}
      {can.reject && (
        <Button size="sm" variant="danger" disabled={blocked} onClick={() => setMode("reject")}>
          {t("legalisation.step.reject")}
        </Button>
      )}
      {blocked && <span className="text-[12px] text-ink-4">{t("legalisation.steps.saveFirst")}</span>}
    </div>
  );
}
