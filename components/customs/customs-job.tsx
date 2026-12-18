"use client";

// CUS-02 Customs broker job: one place per shipment for the broker — who it is, which documents went to them and
// when, their charges, the checklist versions and their decision, and the shipment's declarations.
import Link from "next/link";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isConflictError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { useAiFeature } from "@/lib/api/me";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Banner, Button, ButtonLink, Callout, Combobox, DateInput, DropdownMenu, FileDrop, IconButton, RefChip, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { AiLabel } from "@/components/ai";
import { IconPlus, IconTrash } from "@/components/ui/icons";
import { DateText, GridEditor, HistoryList, MoneyText, NotStated, RecordPage, StatusText, isBlankRow, type GridColumn, type GridRow } from "@/components/patterns";
import {
  CHECKLIST_DOCUMENT_TYPE,
  chargeIssues,
  chargeTotals,
  customsKeys,
  jobPutBody,
  jobStage,
  latestChecklist,
  progress,
  useAddCustomsChecklist,
  useCustomsJob,
  useSaveCustomsJob,
  type Checklist,
  type CustomsJob,
  type DocumentSentVia,
} from "@/lib/api/customs";
import { usePartySearch, useShipmentDocuments, useShipmentInfo } from "@/lib/api/customs/lookup";
import type { Tone } from "@/lib/api/core/types";
import { ChecklistReview } from "./checklist-review";
import { CorrectionNoteButton } from "./correction-note-button";
import { ShippingBillImport } from "./shipping-bill-import";
import { formatMoney } from "@/lib/format";
import { Panel, currencyChoices, errorCode, useBaseCurrency, useToday } from "./shared";

const VIA: DocumentSentVia[] = ["email", "courier", "hand", "portal", "other"];
const STAGE_TONE: Record<ReturnType<typeof jobStage>, Tone> = {
  no_job: "neutral",
  no_broker: "warn",
  documents_pending: "warn",
  awaiting_checklist: "info",
  checklist_review: "warn",
  checklist_returned: "block",
  approved: "info",
  filed: "info",
  cleared: "ok",
};
const CHECKLIST_TONE: Record<Checklist["status"], Tone> = { pending: "warn", approved: "ok", returned: "block", superseded: "neutral" };

type Draft = Pick<CustomsJob, "broker_id" | "broker_job_ref" | "notes" | "documents_sent"> & { charges: ChargeRow[] };
type ChargeRow = GridRow & { description: string; currency: string; amount: string; tax_amount: string; invoice_ref: string };

let seq = 0;
const nextId = () => `c${++seq}`;
const toDraft = (j: CustomsJob): Draft => ({
  broker_id: j.broker_id,
  broker_job_ref: j.broker_job_ref,
  notes: j.notes,
  documents_sent: j.documents_sent,
  charges: j.charges.length
    ? j.charges.map((c) => ({ id: nextId(), description: c.description, currency: c.currency, amount: c.amount, tax_amount: c.tax_amount ?? "", invoice_ref: c.invoice_ref ?? "" }))
    : [{ id: nextId(), description: "", currency: "", amount: "", tax_amount: "", invoice_ref: "" }],
});

export function CustomsJobScreen({ shipmentId }: { shipmentId: string }) {
  const t = useT("customs");
  const canWrite = usePermission("trade:write");
  const job = useCustomsJob(shipmentId);
  const shipment = useShipmentInfo(shipmentId);
  const [reviewing, setReviewing] = useState<Checklist | null>(null);
  const j = job.data;
  const ref = shipment.data?.ref ?? null;
  useBreadcrumb(ref ? `${t("job.title")} · ${ref}` : null);
  const stage = j ? jobStage(j) : "no_job";
  const { latest, decidable } = latestChecklist(j?.checklists ?? []);
  const readOnly = !canWrite || !!shipment.data?.closed;

  return (
    <>
      <RecordPage
        screen="CUS-02"
        noun={t("job.title")}
        loading={job.isLoading}
        error={job.error}
        onRetry={() => void job.refetch()}
        back={{ label: t("register.title"), href: "/customs" }}
        header={
          j
            ? {
                ref: ref ?? shipmentId.slice(0, 8),
                refHref: ref ? `/shipments/${ref}` : undefined,
                title: t("job.title"),
                party: j.broker_name ? { name: j.broker_name, role: t("job.broker") } : null,
                status: <StatusText tone={STAGE_TONE[stage]}>{t(`job.stage.${stage}`)}</StatusText>,
                facts: [
                  { label: t("job.brokerRef"), value: j.broker_job_ref ? <span className="mono">{j.broker_job_ref}</span> : <NotStated /> },
                  { label: t("job.documentsSent"), value: String(j.documents_sent.length) },
                  { label: t("job.checklistLabel"), value: latest ? <StatusText tone={CHECKLIST_TONE[latest.status]}>{`${t("checklist.version", { n: latest.version_no })} · ${t(`checklist.status.${latest.status}`)}`}</StatusText> : <NotStated /> },
                  {
                    label: t("job.totals"),
                    value: j.charge_totals.length ? (
                      <span className="flex flex-col">
                        {j.charge_totals.map((c) => (
                          <MoneyText key={c.currency} value={{ amount: c.amount, currency: c.currency }} />
                        ))}
                      </span>
                    ) : (
                      <NotStated />
                    ),
                  },
                ],
                primary:
                  readOnly || !latest || !decidable
                    ? stage === "approved" && canWrite
                      ? { label: t("register.new"), href: `/customs?new=1&shipment=${shipmentId}` }
                      : null
                    : { label: t("job.review", { n: latest.version_no }), onClick: () => setReviewing(latest) },
                secondary: ref ? [{ label: t("register.openShipment"), href: `/shipments/${ref}` }] : [],
              }
            : { ref: "", title: "" }
        }
        banners={shipment.data?.closed ? <Banner tone="info">{t("guards.shipment_closed")}</Banner> : !canWrite ? <Banner tone="info">{t("record.readOnly")}</Banner> : undefined}
        tabs={
          j
            ? [
                { id: "job", label: t("job.tabs.job"), content: <JobEditor key={shipmentId} job={j} shipmentId={shipmentId} readOnly={readOnly} /> },
                { id: "checklist", label: t("job.tabs.checklist"), count: j.checklists.length, content: <ChecklistTab job={j} shipmentId={shipmentId} readOnly={readOnly} onReview={setReviewing} /> },
                { id: "declarations", label: t("job.tabs.declarations"), count: j.declarations.length, content: <DeclarationsTab job={j} shipmentId={shipmentId} canWrite={canWrite && !readOnly} /> },
                ...(j.id ? [{ id: "history", label: t("record.tabs.history"), content: <HistoryList subject={{ type: "shipment", id: shipmentId }} /> }] : []),
              ]
            : []
        }
      />
      {j && reviewing && shipment.data && <ChecklistReview open checklist={reviewing} job={j} shipment={shipment.data} onClose={() => setReviewing(null)} />}
    </>
  );
}

function JobEditor({ job: latest, shipmentId, readOnly }: { job: CustomsJob; shipmentId: string; readOnly: boolean }) {
  const t = useT("customs");
  const errorText = useErrorText();
  const toast = useToast();
  const client = useQueryClient();
  const today = useToday();
  const save = useSaveCustomsJob(shipmentId);
  const [job, setJob] = useState(latest);
  const [draft, setDraft] = useState<Draft>(() => toDraft(job));
  const [brokerQ, setBrokerQ] = useState("");
  const brokers = usePartySearch("customs_broker", brokerQ);
  const docs = useShipmentDocuments([shipmentId]);
  const [conflict, setConflict] = useState(false);
  const [brokerError, setBrokerError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);

  const base = useBaseCurrency();
  const inUse = draft.charges.map((c) => c.currency).join(",");
  const currencyOptions = useMemo(() => currencyChoices(base, inUse.split(",")), [base, inUse]);
  const columns = useMemo<GridColumn<ChargeRow>[]>(
    () => [
      { key: "description", header: t("job.charge.description"), type: "text", width: 220, required: true },
      { key: "currency", header: t("form.currency"), type: "select", width: 96, options: currencyOptions.map((c) => ({ value: c, label: c })), required: true },
      { key: "amount", header: t("job.charge.amount"), type: "decimal", scale: 2, width: 130, required: true, min: "0" },
      { key: "tax_amount", header: t("job.charge.tax"), type: "decimal", scale: 2, width: 120, min: "0" },
      { key: "invoice_ref", header: t("job.charge.invoice"), type: "text", width: 140 },
    ],
    [t, currencyOptions],
  );
  const charges = draft.charges.filter((r) => !isBlankRow(r, columns));
  const chargesIn = charges.map((c) => ({ description: c.description, currency: c.currency, amount: c.amount, tax_amount: c.tax_amount || null, invoice_ref: c.invoice_ref || null }));
  const issues = chargeIssues(chargesIn);
  const totals = chargeTotals(issues.length ? [] : chargesIn);
  const original = JSON.stringify(jobPutBody(job));
  const current = JSON.stringify(jobPutBody({ ...draft, charges: chargesIn.map((c) => ({ ...c, tax_amount: c.tax_amount, invoice_ref: c.invoice_ref })) }));
  const dirty = original !== current;
  const newer = latest.version > job.version;
  const stale = conflict || (newer && !save.isPending);
  const reset = (record: CustomsJob) => {
    setJob(record);
    setDraft(toDraft(record));
    setConflict(false);
    setAttempted(false);
    setError(null);
    setBrokerError(null);
  };
  if (newer && !dirty && !save.isPending) reset(latest);
  const sentIds = new Set(draft.documents_sent.map((d) => d.document_id));
  const unsent = (docs.data ?? []).filter((d) => !sentIds.has(d.id) && d.documentTypeCode !== CHECKLIST_DOCUMENT_TYPE);
  const brokerOptions = (brokers.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country }));
  const selectedBroker = draft.broker_id ? (brokerOptions.find((o) => o.value === draft.broker_id) ?? (job.broker_id === draft.broker_id && job.broker_name ? { value: job.broker_id, label: job.broker_name } : undefined)) : undefined;

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const submit = async () => {
    setAttempted(true);
    setError(null);
    setBrokerError(null);
    if (stale || issues.length) return;
    try {
      const saved = await save.mutateAsync({ body: jobPutBody({ ...draft, charges: chargesIn as CustomsJob["charges"] }), version: job.version });
      reset(saved);
      toast(t("job.saved"), { tone: "ok" });
      setAttempted(false);
    } catch (err) {
      if (isConflictError(err)) setConflict(true);
      else if (errorCode(err) === "broker_role") setBrokerError(t("errors.broker_role"));
      else setError(errorText(err));
    }
  };

  return (
    <div className="flex flex-col gap-5 pb-20">
      {!job.exists && <Callout tone="info">{t("job.empty")}</Callout>}
      {stale && (
        <Callout
          tone="warn"
          title={t("job.conflictTitle")}
          action={
            <Button size="sm" onClick={() => newer ? reset(latest) : void client.invalidateQueries({ queryKey: customsKeys.job(shipmentId) })}>
              {t("form.reload")}
            </Button>
          }
        >
          {t("job.conflictBody")}
        </Callout>
      )}
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title={t("job.broker")} id="job-broker">
          <div className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Combobox
              label={t("job.broker")}
              value={draft.broker_id ?? ""}
              options={brokerOptions}
              selectedOption={selectedBroker}
              serverFiltered
              loading={brokers.isFetching}
              onQueryChange={setBrokerQ}
              onChange={(v) => set("broker_id", v || null)}
              disabled={readOnly}
              clearable
              error={brokerError ?? undefined}
              hint={t("job.brokerHint")}
            />
            <TextInput label={t("job.brokerRef")} value={draft.broker_job_ref ?? ""} onChange={(v) => set("broker_job_ref", v || null)} disabled={readOnly} />
            <Textarea label={t("job.notes")} value={draft.notes ?? ""} onChange={(v) => set("notes", v || null)} rows={2} disabled={readOnly} className="md:col-span-2" />
          </div>
        </Panel>
        <Panel
          title={t("job.documentsSent")}
          id="job-docs"
          actions={
            !readOnly && unsent.length > 0 ? (
              <DropdownMenu
                label={t("job.sendDocument")}
                trigger={
                  <Button size="sm" variant="secondary" icon={<IconPlus size={14} />}>
                    {t("job.sendDocument")}
                  </Button>
                }
                items={unsent.map((d) => ({
                  key: d.id,
                  label: d.fileName,
                  hint: d.documentTypeCode,
                  onSelect: () => set("documents_sent", [...draft.documents_sent, { document_id: d.id, file_name: d.fileName, sent_on: today, via: "email", note: null }]),
                }))}
              />
            ) : undefined
          }
          bodyClassName="px-0 py-0 md:px-0"
        >
          {draft.documents_sent.length === 0 ? (
            <p className="m-0 px-4 py-4 text-[13px] text-ink-4 md:px-5">{t("job.noDocuments")}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
              <li aria-hidden="true" className="grid grid-cols-[minmax(0,1fr)_148px_116px_40px] gap-3 px-4 py-2 text-[12px] text-ink-4 max-md:hidden md:px-5">
                <span>{t("job.document")}</span>
                <span>{t("job.sentOn")}</span>
                <span>{t("job.via")}</span>
                <span />
              </li>
              {draft.documents_sent.map((d, i) => (
                <li key={d.document_id} className="grid grid-cols-[minmax(0,1fr)_148px_116px_40px] items-center gap-3 px-4 py-2.5 max-md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_40px] max-md:gap-x-2 max-md:gap-y-2 md:px-5">
                  <div className="min-w-0 max-md:col-span-3">
                    <span className="line-clamp-2 break-words text-[13.5px] font-medium leading-[1.35] text-ink" title={d.file_name ?? d.document_id}>
                      {d.file_name ?? d.document_id}
                    </span>
                    {d.note && (
                      <span className="mt-0.5 block truncate text-[12px] text-ink-4" title={d.note}>
                        {d.note}
                      </span>
                    )}
                  </div>
                  <DateInput label={t("job.sentOnFor", { name: d.file_name ?? "" })} labelHidden value={d.sent_on} onChange={(v) => set("documents_sent", draft.documents_sent.map((x, k) => (k === i ? { ...x, sent_on: v ?? today } : x)))} max={today} disabled={readOnly} />
                  <Select label={t("job.viaFor", { name: d.file_name ?? "" })} labelHidden value={d.via} onChange={(v) => set("documents_sent", draft.documents_sent.map((x, k) => (k === i ? { ...x, via: v as DocumentSentVia } : x)))} options={VIA.map((v) => ({ value: v, label: t(`via.${v}`) }))} disabled={readOnly} />
                  {!readOnly ? <IconButton label={t("job.removeDocument", { name: d.file_name ?? "" })} icon={<IconTrash size={15} />} onClick={() => set("documents_sent", draft.documents_sent.filter((_, k) => k !== i))} /> : <span />}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title={t("job.charges")} id="job-charges" description={t("job.chargesHint")}>
        <GridEditor
          label={t("job.charges")}
          columns={columns}
          rows={draft.charges}
          onChange={(rows) => set("charges", rows)}
          newRow={() => ({ id: nextId(), description: "", currency: draft.charges.at(-1)?.currency || base, amount: "", tax_amount: "", invoice_ref: "" })}
          readOnly={readOnly}
          rowNoun={t("job.chargeNoun")}
          minRows={2}
          totals={() =>
            totals.map((c) => ({
              label: t("job.totalIn", { currency: c.currency }),
              value: (
                <span className="mono">
                  {formatMoney({ amount: c.amount, currency: c.currency }, { display: "none" })}{" "}
                  <span className="text-ink-4">
                    + {t("job.charge.tax")} {formatMoney({ amount: c.tax_amount, currency: c.currency }, { display: "none" })}
                  </span>
                </span>
              ),
              emphasis: true,
            }))
          }
        />
        {attempted && issues.length > 0 && (
          <ul role="alert" className="m-0 mt-2 flex list-none flex-col gap-1 p-0 text-[12.5px] text-block-ink">
            {issues.map((i) => (
              <li key={`${i.index}-${i.field}`}>{t("job.chargeIssue", { n: i.index + 1, field: t(`job.charge.${i.field === "tax_amount" ? "tax" : i.field === "currency" ? "amount" : i.field}`), problem: t(`job.chargeIssues.${i.code}`) })}</li>
            ))}
          </ul>
        )}
      </Panel>
      {error && <Callout tone="block">{error}</Callout>}
      {!readOnly && (dirty || !job.exists) && (
        <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-3 border-t border-hairline bg-panel/90 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
          <span className="text-[12.5px] text-ink-4">{dirty ? t("job.unsaved") : t("job.firstSave")}</span>
          <div className="flex gap-2">
            {dirty && (
              <Button variant="ghost" onClick={() => reset(latest)} disabled={save.isPending}>
                {t("job.discard")}
              </Button>
            )}
            <Button variant="primary" onClick={() => void submit()} disabled={stale} loading={save.isPending}>
              {t("job.save")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ChecklistTab({ job, shipmentId, readOnly, onReview }: { job: CustomsJob; shipmentId: string; readOnly: boolean; onReview: (c: Checklist) => void }) {
  const t = useT("customs");
  const errorText = useErrorText();
  const toast = useToast();
  const ai = useAiFeature("document_reading");
  const add = useAddCustomsChecklist(shipmentId);
  const docs = useShipmentDocuments([shipmentId]);
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [docId, setDocId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const used = new Set(job.checklists.map((c) => c.document_id));
  const held = (docs.data ?? []).filter((d) => d.documentTypeCode === CHECKLIST_DOCUMENT_TYPE && !used.has(d.id));
  const { latest, decidable } = latestChecklist(job.checklists);
  const versions = [...job.checklists].sort((a, b) => b.version_no - a.version_no);

  const upload = async () => {
    setError(null);
    if (!file && !docId) {
      setError(t("checklist.chooseSource"));
      return;
    }
    try {
      const c = await add.mutateAsync({ file, fileName: file?.name, document_id: file ? null : docId, note: note.trim() || null });
      toast(t("checklist.uploaded", { n: c.version_no }), { tone: "ok" });
      setFile(null);
      setDocId("");
      setNote("");
    } catch (err) {
      const code = errorCode(err);
      setError(code === "checklist_duplicate" || code === "checklist_source" ? t(`errors.${code}`) : errorText(err));
    }
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Panel title={t("checklist.versions")} bodyClassName="px-0 py-0 md:px-0">
        {versions.length === 0 ? (
          <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("checklist.none")}</p>
        ) : (
          <ol className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
            {versions.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 px-4 py-3.5 md:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="mono rounded-chip bg-subtle px-1.5 py-0.5 text-[12px] text-ink-2">{t("checklist.version", { n: c.version_no })}</span>
                    <span className="truncate text-[13.5px] font-medium text-ink">{c.file_name ?? t("checklist.file")}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusText tone={CHECKLIST_TONE[c.status]}>{t(`checklist.status.${c.status}`)}</StatusText>
                    {!readOnly && latest?.id === c.id && decidable && (
                      <Button size="sm" variant="primary" onClick={() => onReview(c)}>
                        {t("checklist.review")}
                      </Button>
                    )}
                  </div>
                </div>
                <p className="m-0 text-[12px] text-ink-4">
                  {t("checklist.received")} <DateText value={c.created_at} />
                  {c.decided_at && (
                    <>
                      {" · "}
                      {t("checklist.decided")} <DateText value={c.decided_at} />
                    </>
                  )}
                </p>
                {c.note && <p className="m-0 text-[13px] text-ink-3">{c.note}</p>}
                {c.decision_note && <p className="m-0 text-[13px] text-ink-2">{c.decision_note}</p>}
                {c.corrections.length > 0 && (
                  <ul className="m-0 flex list-none flex-col gap-1 rounded-control border border-hairline bg-subtle p-2.5 text-[12.5px]">
                    {c.corrections.map((x) => (
                      <li key={x.field} className="flex flex-wrap gap-x-2">
                        <span className="font-medium text-ink-2">{x.field}:</span>
                        <span className="mono text-block-ink line-through">{x.found ?? "—"}</span>
                        <span aria-hidden="true">→</span>
                        <span className="mono text-ok-ink">{x.expected ?? "—"}</span>
                        {x.note && <span className="text-ink-4">({x.note})</span>}
                      </li>
                    ))}
                  </ul>
                )}
                <CorrectionNoteButton shipmentId={shipmentId} checklist={c} isLatest={latest?.id === c.id} readOnly={readOnly} brokerId={job.broker_id} />
              </li>
            ))}
          </ol>
        )}
      </Panel>
      {!readOnly && (
        <Panel title={t("checklist.upload")} description={ai.enabled ? undefined : t("checklist.manualHint")}>
          <div className="flex flex-col gap-4">
            {ai.enabled && (
              <p className="m-0 flex items-center gap-2 text-[12.5px] text-ink-3">
                <AiLabel size="xs">{t("checklist.aiCompare")}</AiLabel>
                {t("checklist.aiHint")}
              </p>
            )}
            <FileDrop
              onFiles={(f) => {
                setFile(f[0] ?? null);
                setDocId("");
                setError(null);
              }}
              accept=".pdf,image/*"
              multiple={false}
              maxSize={25 * 1024 * 1024}
              compact
              title={file ? file.name : t("checklist.drop")}
              hint={t("checklist.dropHint")}
            />
            {held.length > 0 && (
              <Select
                label={t("checklist.fromDocument")}
                value={docId}
                placeholder={t("checklist.pickDocument")}
                options={held.map((d) => ({ value: d.id, label: d.fileName }))}
                onChange={(v) => {
                  setDocId(v);
                  setFile(null);
                  setError(null);
                }}
              />
            )}
            <TextInput label={t("checklist.noteLabel")} value={note} onChange={setNote} optional />
            {error && <Callout tone="block">{error}</Callout>}
            <div className="flex justify-end">
              <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => void upload()} loading={add.isPending}>
                {t("checklist.add")}
              </Button>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}

function DeclarationsTab({ job, shipmentId, canWrite }: { job: CustomsJob; shipmentId: string; canWrite: boolean }) {
  const t = useT("customs");
  return (
    <Panel
      title={t("job.declarations")}
      bodyClassName="px-0 py-0 md:px-0"
      actions={
        canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            <ShippingBillImport shipmentId={shipmentId} />
            <ButtonLink size="sm" variant="secondary" href={`/customs?new=1&shipment=${shipmentId}`} icon={<IconPlus size={14} />}>
              {t("register.new")}
            </ButtonLink>
          </div>
        ) : undefined
      }
    >
      {job.declarations.length === 0 ? (
        <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("job.noDeclarations")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
          {job.declarations.map((d) => {
            const p = progress({ ...d, trade_direction: "export" });
            return (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-5">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-2">
                    {d.number ? <RefChip value={d.number} href={`/customs/${d.id}`} size="sm" /> : <Link href={`/customs/${d.id}`} className="text-[13px] font-medium text-action hover:underline">{t("register.noNumber")}</Link>}
                    <span className="truncate text-[13.5px] text-ink">{d.type_name}</span>
                  </span>
                  <span className="text-[12px] text-ink-4">
                    <DateText value={d.declaration_date} />
                    {d.cleared_on && (
                      <>
                        {" · "}
                        {t("register.columns.cleared")} <DateText value={d.cleared_on} />
                      </>
                    )}
                  </span>
                </div>
                <StatusText tone={p.tone}>{t(`status.${d.status}`)}</StatusText>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
