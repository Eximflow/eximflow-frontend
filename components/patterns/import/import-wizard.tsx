"use client";

// IMX-02 Import wizard (plan §5.9, focus layout): template → upload → match columns (by hand or Suggested by AI)
// → fix invalid rows in a grid → confirm. Nothing is created until the last step; confirming twice creates nothing.
import Link from "next/link";
import { skippedRows } from "./result";
import { useMemo, useRef, useState, type DragEvent } from "react";
import { etagFor } from "@/lib/api/core/etag";
import { errorMessage } from "@/lib/api/core/errors";
import { cn } from "@/lib/cn";
import { useAiFeature } from "@/lib/api/me";
import { AiMark, EmptyState } from "@/components/ui/primitives";
import { IconCheck, IconUpload } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import {
  TEMPLATES,
  downloadImportTemplate,
  isImportKind,
  useConfirmImport,
  useConfirmMapping,
  useImport,
  useImportRows,
  useImportTemplate,
  useUpdateImportRow,
  useUploadImport,
  type ImportField,
  type ImportJob,
  type ImportKind,
  type ImportRow,
} from "@/lib/api/imports";
import { GridEditor } from "../grid/grid-editor";
import type { GridColumn, GridRow } from "../grid/model";
import { usePatternsT } from "../i18n";
import { IconDownload, IconSpreadsheet } from "@/components/ui/icons";
import { ErrorPanel } from "../states/states";

export interface ImportWizardProps {
  /** Fixed kind, or let the person choose among `kinds`. */
  kind?: ImportKind;
  kinds?: ImportKind[];
  /** Where Close / Done go. */
  closeHref: string;
  /** Where to see the created records, per kind. */
  resultHref?: (kind: ImportKind) => string;
  onDone?: (job: ImportJob) => void;
  /** Reopen an existing import where it stopped (match columns, fix rows, confirm, or its result). */
  resume?: ImportJob | null;
  className?: string;
}

type Step = "template" | "upload" | "map" | "fix" | "confirm" | "done";
const STEPS: Exclude<Step, "done">[] = ["template", "upload", "map", "fix", "confirm"];

/** The step an existing import reopens on. */
function resumeStep(job: Pick<ImportJob, "status" | "summary">): Step {
  if (job.status === "mapping_proposed") return "map";
  if (job.status === "validated") return (job.summary.invalid ?? 0) > 0 ? "fix" : "confirm";
  if (job.status === "completed") return "done";
  return "upload";
}

function resumeMapping(job: ImportJob): Record<number, ImportField> {
  if (job.mapping) return Object.fromEntries(Object.entries(job.mapping).map(([c, f]) => [Number(c), f]));
  return Object.fromEntries(job.proposal.filter((p) => p.field).map((p) => [p.column, p.field!]));
}

interface FixRow extends GridRow {
  __row: number;
  __version: number;
  __errors: Record<string, string>;
}

/** The sample file the demo offers (synthetic; also a realistic test of synonyms, AI suggestions and errors). */
async function sampleFile(): Promise<File> {
  const text = `Company,Nation,UST-IdNr,Kontakt E-Mail,Phone,City,Currency,Zahlungsziel,Notes
Rhein Chemie GmbH,DE,DE123456789,orders@rhein.example,+49 40 1234567,Hamburg,EUR,30,
Gulf Polymers LLC,AE,100234567800003,buy@gulfpoly.example,+971 4 555 0101,Dubai,AED,45,
Química São Paulo Ltda,Brasil,12.345.678/0001-95,compras@qsp.example,+55 11 4004 1234,São Paulo,BRL,60,
Nairobi Agro Supplies,KE,P051234567X,procure@nas.example,0722 123 456,Nairobi,USD,thirty,
,VN,0101234567,info@hanoidyes.example,+84 24 3936 1234,Hanoi,USD,30,
Lakeside Coatings Inc.,US,12-3456789,ap@lakeside.example,+1 216 555 0142,Cleveland,USD,30,
Maas Trading B.V.,NL,NL123456789B01,inkoop@maas.example,+31 10 555 0199,Rotterdam,EURO,30,
Ege Kimya A.Ş.,TR,1234567890,satin@egekimya.example,+90 232 555 0100,Izmir,EUR,30,`;
  return new File([text], "buyers-from-crm.csv", { type: "text/csv" });
}

export function ImportWizard(props: ImportWizardProps) {
  // An import of a kind this wizard doesn't offer yet (created through the API) can't be resumed here.
  if (props.resume && !isImportKind(props.resume.kind)) return <ImportUnavailable job={props.resume} closeHref={props.closeHref} className={props.className} />;
  return <ImportWizardSteps {...props} />;
}

function ImportUnavailable({ job, closeHref, className }: { job: ImportJob; closeHref: string; className?: string }) {
  const t = usePatternsT();
  return (
    <div data-screen="IMX-02" className={cn("flex min-h-[var(--dvh)] flex-col bg-canvas", className)}>
      <header className="glass sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line px-4 md:px-6">
        <IconSpreadsheet size={18} className="text-ink-4" />
        <h1 className="m-0 min-w-0 flex-1 truncate text-[15px] font-semibold">{t("import.unavailable.title")}</h1>
        <Link href={closeHref} className="flex h-8 items-center rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover hover:text-ink touch:h-11">
          {t("common.close")}
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-[1080px] flex-1 flex-col gap-5 px-4 py-6 md:px-6">
        <EmptyState title={t("import.unavailable.title")}>{t("import.unavailable.body", { file: job.filename })}</EmptyState>
      </main>
    </div>
  );
}

function ImportWizardSteps({ kind: fixedKind, kinds = ["parties", "products", "contacts"], closeHref, resultHref, onDone, resume, className }: ImportWizardProps) {
  const t = usePatternsT();
  const toast = useToast();
  const [kind, setKind] = useState<ImportKind>(resume && isImportKind(resume.kind) ? resume.kind : (fixedKind ?? kinds[0]));
  const [step, setStep] = useState<Step>(() => (resume ? resumeStep(resume) : "template"));
  const [job, setJob] = useState<ImportJob | null>(resume ?? null);
  const [mapping, setMapping] = useState<Record<number, ImportField>>(() => (resume ? resumeMapping(resume) : {}));
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const template = useImportTemplate(kind);
  const ai = useAiFeature("import_mapping");
  const upload = useUploadImport();
  const confirmMapping = useConfirmMapping();
  const updateRow = useUpdateImportRow();
  const confirm = useConfirmImport();
  const reviewId = step === "fix" || step === "confirm" ? (job?.id ?? null) : null;
  const review = useImport(reviewId);
  const invalid = useImportRows(reviewId, ["invalid"]);
  const duplicates = useImportRows(reviewId, ["duplicate"]);
  const [fixRows, setFixRows] = useState<FixRow[] | null>(null);
  const tpl = template.data ?? TEMPLATES[kind];
  const fieldLabel = (fld: ImportField) => tpl.fields.find((x) => x.field === fld)?.header ?? fld;
  const noun = t(`import.kinds.${kind}`);
  const recordNoun = (count: number) => count === 1 && (kind === "parties" || kind === "products" || kind === "contacts") ? t(`import.singular.${kind}`) : noun;

  const send = async (file: File, nextKind = kind) => {
    setError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("kind", nextKind);
    try {
      const res = await upload.mutateAsync({ form } as never);
      setKind(nextKind);
      setJob(res);
      const useAi = ai.enabled || ai.loading;
      const proposal = Object.fromEntries(res.proposal.filter((p) => p.field && (p.source !== "ai" || useAi)).map((p) => [p.column, p.field!]));
      if (job && job.headers.length === res.headers.length && job.headers.every((h, i) => h === res.headers[i])) {
        for (const [i, field] of Object.entries(mapping)) {
          if (TEMPLATES[nextKind].fields.some((f) => f.field === field) && !Object.values(proposal).includes(field)) proposal[i] = field;
        }
      }
      setMapping(proposal);
      setStep("map");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const mappedFields = Object.values(mapping).filter((f): f is Exclude<ImportField, "ignore"> => f !== "ignore");
  const mappedSet = new Set<string>(mappedFields);
  const missing = tpl.mapping_required.filter((r) => !mappedSet.has(r));
  const missingOneOf = tpl.mapping_one_of.filter((group) => !group.some((g) => mappedSet.has(g)));

  const check = async () => {
    if (!job) return;
    setError(null);
    try {
      const res = await confirmMapping.mutateAsync({ path: { import_id: job.id }, body: { columns: job.headers.map((_, column) => ({ column, field: mapping[column] ?? "ignore" })) } });
      setJob(res);
      setFixRows(null);
      setStep((res.summary.invalid ?? 0) > 0 ? "fix" : "confirm");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  // Grid of invalid rows: one column per mapped field; errors from the server per cell.
  const mappedKey = mappedFields.join("|");
  const fixColumns = useMemo<GridColumn<FixRow>[]>(
    () => [
      { key: "__row", header: t("import.row"), type: "computed", width: 64, compute: (r) => String(r.__row) },
      ...[...new Set(mappedFields)].map<GridColumn<FixRow>>((fld) => ({
        key: fld,
        header: fieldLabel(fld),
        type: "text",
        width: 160,
        validate: (_v, row) => row.__errors[fld] ?? null,
      })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mappedKey, t],
  );
  const toFix = (r: ImportRow): FixRow => ({ id: String(r.row_number), __row: r.row_number, __version: r.version, __errors: Object.fromEntries(r.errors.filter((e) => e.field).map((e) => [e.field!, e.message])), ...(r.values as Record<string, string>) });
  const rows = fixRows ?? invalid.items.map(toFix);


  const onFixChange = async (next: FixRow[]) => {
    const prev = rows;
    setFixRows(next);
    for (const row of next) {
      const before = prev.find((p) => p.id === row.id);
      if (!before) continue;
      const changed = Object.fromEntries(mappedFields.filter((fld) => (row[fld] ?? "") !== (before[fld] ?? "")).map((fld) => [fld, String(row[fld] ?? "")]));
      if (!Object.keys(changed).length || !job) continue;
      try {
        const saved = await updateRow.mutateAsync({ path: { import_id: job.id, row_number: row.__row }, body: { values: changed }, ifMatch: etagFor(row.__version) });
        setFixRows((cur) => (cur ?? next).map((r) => (r.id === row.id ? toFix(saved) : r)));
      } catch (err) {
        toast(errorMessage(err), { tone: "block" });
      }
    }
  };

  const finish = async () => {
    if (!job) return;
    try {
      const res = await confirm.mutateAsync({ path: { import_id: job.id } });
      setJob(res);
      setStep("done");
      onDone?.(res);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const current = step === "done" ? STEPS.length : STEPS.indexOf(step);
  const summary: Partial<ImportJob["summary"]> = review.data?.id === reviewId ? review.data.summary : (job?.summary ?? {});
  // Row saves invalidate get_import. The server counts all pages, including errors without a field.
  const stillInvalid = summary.invalid ?? 0;
  const waiting = review.isPending || (step === "fix" && invalid.query.isPending);
  const blocked = review.error || (step === "fix" && invalid.query.error);

  return (
    <div data-screen="IMX-02" className={cn("flex min-h-[var(--dvh)] flex-col bg-canvas", className)}>
      <header className="glass sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line px-4 md:px-6">
        <IconSpreadsheet size={18} className="text-ink-4" />
        <h1 className="m-0 min-w-0 flex-1 truncate text-[15px] font-semibold">{t("import.title", { noun })}</h1>
        <ol aria-label={t("import.steps")} className="m-0 hidden list-none items-center gap-1 p-0 md:flex">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === current ? "step" : undefined} className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px]", i === current ? "bg-ink font-medium text-on-ink" : i < current ? "text-ok-ink" : "text-ink-3")}>
              <span className={cn("flex size-4 items-center justify-center rounded-full text-[10px]", i < current ? "bg-ok-tint" : i === current ? "bg-on-ink/15" : "bg-hover")}>{i < current ? <IconCheck size={10} /> : i + 1}</span>
              {t(`import.step.${s}`)}
            </li>
          ))}
        </ol>
        <span className="text-[12px] text-ink-3 md:hidden">{t("import.stepOf", { n: Math.min(current + 1, STEPS.length), count: STEPS.length })}</span>
        <Link href={closeHref} className="flex h-8 items-center rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover hover:text-ink touch:h-11">
          {step === "done" ? t("import.done") : t("common.close")}
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-[1080px] flex-1 flex-col gap-5 px-4 py-6 md:px-6">
        {error && (
          <div role="alert" className="rounded-card border border-block-line bg-block-tint px-3.5 py-2.5 text-[13px] text-block-ink">
            {error}
          </div>
        )}

        {step === "template" && (
          <section className="flex flex-col gap-5 rounded-panel border border-hairline bg-panel p-5 md:p-6">
            <div className="flex flex-col gap-1">
              <h2 className="m-0 text-[18px] font-semibold">{t("import.templateTitle", { noun })}</h2>
              <p className="m-0 text-[13.5px] text-ink-3">{t("import.templateBody")}</p>
            </div>
            {!fixedKind && (
              <div role="radiogroup" aria-label={t("import.what")} className="flex flex-wrap gap-2">
                {kinds.map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cn("h-9 rounded-full border px-3.5 text-[13px] touch:h-11", kind === k ? "border-ink bg-ink text-on-ink" : "border-control bg-panel text-ink-2 hover:bg-subtle")}>
                    {t(`import.kindLabels.${k}`)}
                  </button>
                ))}
              </div>
            )}
            <div role="region" tabIndex={0} aria-label={t("import.templateTitle", { noun })} className="overflow-x-auto rounded-card border border-line focus-visible:outline-2 focus-visible:outline-action">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="bg-subtle text-start text-[12px] text-ink-4">
                    <th className="px-3 py-2 font-medium">{t("import.column")}</th>
                    <th className="px-3 py-2 font-medium">{t("import.example")}</th>
                    <th className="px-3 py-2 font-medium max-md:hidden">{t("import.note")}</th>
                  </tr>
                </thead>
                <tbody>
                  {tpl.fields.map((x) => (
                    <tr key={x.field} className="border-t border-line-soft">
                      <td className="px-3 py-2 font-medium">
                        {x.header}
                        {x.required && <span className="ms-1 text-[11px] font-normal text-block-ink">{t("common.required")}</span>}
                      </td>
                      <td className="mono px-3 py-2 text-[12.5px] text-ink-3">{x.example}</td>
                      <td className="px-3 py-2 text-[12.5px] text-ink-4 max-md:hidden">{x.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void downloadImportTemplate(kind, "xlsx")} className="inline-flex h-9 items-center gap-2 rounded-control border border-control bg-panel px-3 text-[13px] text-ink-2 hover:bg-subtle touch:h-11">
                <IconDownload size={14} />
                {t("import.downloadXlsx")}
              </button>
              <button type="button" onClick={() => void downloadImportTemplate(kind, "csv")} className="h-9 rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
                {t("import.downloadCsv")}
              </button>
              <button type="button" onClick={() => setStep("upload")} className="ms-auto h-9 rounded-control bg-ink px-4 text-[13px] font-medium text-on-ink touch:h-11 max-md:w-full">
                {t("import.haveFile")}
              </button>
            </div>
          </section>
        )}

        {step === "upload" && (
          <section className="flex flex-col gap-4 rounded-panel border border-hairline bg-panel p-5 md:p-6">
            <h2 className="m-0 text-[18px] font-semibold">{t("import.uploadTitle")}</h2>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e: DragEvent) => (e.preventDefault(), setOver(true))}
              onDragLeave={() => setOver(false)}
              onDrop={(e: DragEvent) => {
                e.preventDefault();
                setOver(false);
                const file = e.dataTransfer.files[0];
                if (file) void send(file);
              }}
              disabled={upload.isPending}
              className={cn("flex min-h-56 flex-col items-center justify-center gap-2 rounded-card border border-dashed px-6 text-center transition-colors", over ? "border-action bg-action-tint" : "border-ink-6 bg-subtle hover:bg-panel")}
            >
              <IconUpload size={22} className="text-ink-4" />
              <span className="text-[14px] font-medium">{upload.isPending ? t("import.reading") : t("import.drop")}</span>
              <span className="text-[12.5px] text-ink-4">{t("import.formats")}</span>
              <input ref={fileRef} type="file" hidden accept=".xlsx,.xls,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => e.target.files?.[0] && void send(e.target.files[0])} />
            </button>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setStep("template")} className="h-9 rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
                {t("import.back")}
              </button>
              <button type="button" onClick={async () => void send(await sampleFile())} className="h-9 rounded-control px-3 text-[13px] text-action hover:bg-action-tint touch:h-11">
                {t("import.trySample")}
              </button>
            </div>
          </section>
        )}

        {step === "map" && job && (
          <section className="flex flex-col gap-4 rounded-panel border border-hairline bg-panel p-5 md:p-6">
            <div className="flex flex-col gap-1">
              <h2 className="m-0 text-[18px] font-semibold">{t("import.mapTitle")}</h2>
              {!fixedKind && kinds.length > 1 && (
                <div className="flex flex-wrap items-center gap-3">
                  <span>{t("import.what")}</span>
                  {kinds.filter((k) => k !== kind).map((k) => (
                    <label key={k} className="cursor-pointer rounded-control border border-control px-3 py-2 focus-within:ring-2">
                      {t("import.step.upload")} · {t(`import.kindLabels.${k}`)}
                      <input className="sr-only" type="file" accept=".xlsx,.xls,.csv,.tsv" disabled={upload.isPending}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = "";
                          if (file) void send(file, k);
                        }} />
                    </label>
                  ))}
                </div>
              )}
              <p className="m-0 text-[13.5px] text-ink-3">{t("import.mapBody", { file: job.filename, count: job.row_count })}</p>
              {!ai.enabled && !ai.loading && <p className="m-0 text-[12.5px] text-ink-4">{t("import.aiOff")}</p>}
            </div>
            <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line p-0">
              {job.headers.map((h, column) => {
                const p = job.proposal.find((x) => x.column === column);
                const chosen = mapping[column];
                const fromAi = p?.source === "ai" && p.field === chosen && (ai.enabled || ai.loading);
                const byName = p?.source === "synonym" && p.field === chosen;
                return (
                  <li key={column} className="grid items-center gap-3 px-3.5 py-3 md:grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)]">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-[13.5px] font-medium">{h}</span>
                      <span className="truncate text-[12px] text-ink-4">{(p?.examples ?? []).filter(Boolean).join(" · ") || t("import.emptyColumn")}</span>
                    </div>
                    <span aria-hidden="true" className="text-ink-4 max-md:hidden">
                      →
                    </span>
                    <div className="flex min-w-0 flex-col gap-1">
                      <select
                        value={chosen ?? "ignore"}
                        onChange={(e) => setMapping((m) => ({ ...Object.fromEntries(Object.entries(m).filter(([, v]) => v !== e.target.value)), [column]: e.target.value as ImportField }))}
                        aria-label={t("import.fieldFor", { column: h })}
                        className={cn("h-9 w-full rounded-control border bg-panel px-2.5 text-[13.5px] outline-none focus:border-action touch:h-11", chosen && chosen !== "ignore" ? "border-control text-ink" : "border-dashed border-ink-6 text-ink-4")}
                      >
                        <option value="ignore">{t("import.dontImport")}</option>
                        {tpl.fields.map((x) => (
                          <option key={x.field} value={x.field}>
                            {x.header}
                            {x.required ? " *" : ""}
                          </option>
                        ))}
                      </select>
                      {fromAi && (
                        <span className={cn("inline-flex items-center gap-1.5 text-[12px]", p.ambiguous ? "text-warn-ink" : "text-ink-3")}>
                          <AiMark size={11} />
                          {t("import.suggested", { pct: Math.round(p.confidence * 100) })}
                          {p.ambiguous && ` · ${t("import.checkThis")}`}
                        </span>
                      )}
                      {byName && <span className="text-[12px] text-ink-4">{t("import.byName")}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap items-center gap-2">
              {[...tpl.mapping_required].map((r) => (
                <span key={r} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px]", missing.includes(r) ? "bg-block-tint text-block-ink" : "bg-ok-tint text-ok-ink")}>
                  {missing.includes(r) ? "○" : <IconCheck size={11} />} {fieldLabel(r)}
                </span>
              ))}
              {missingOneOf.map((g) => (
                <span key={g.join()} className="rounded-full bg-block-tint px-2 py-0.5 text-[12px] text-block-ink">
                  {t("import.oneOf", { fields: g.map(fieldLabel).join(" / ") })}
                </span>
              ))}
              <span className="ms-auto flex gap-2 max-md:w-full">
                <button type="button" onClick={() => setStep("upload")} className="h-9 rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
                  {t("import.back")}
                </button>
                <button type="button" disabled={missing.length > 0 || missingOneOf.length > 0 || confirmMapping.isPending} onClick={() => void check()} className="h-9 rounded-control bg-ink px-4 text-[13px] font-medium text-on-ink disabled:opacity-40 touch:h-11 max-md:flex-1">
                  {confirmMapping.isPending ? t("import.checking") : t("import.checkRows", { count: job.row_count })}
                </button>
              </span>
            </div>
          </section>
        )}

        {(step === "fix" || step === "confirm") && job && (
          <section className="flex flex-col gap-4 rounded-panel border border-hairline bg-panel p-5 md:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="m-0 text-[18px] font-semibold">{step === "fix" ? t("import.fixTitle") : t("import.confirmTitle", { noun })}</h2>
              <span className="flex flex-wrap gap-3 text-[12.5px]">
                <span className="text-ok-ink">{t("import.validCount", { count: summary.valid ?? 0 })}</span>
                {(summary.invalid ?? 0) > 0 && <span className="text-block-ink">{t("import.invalidCount", { count: summary.invalid ?? 0 })}</span>}
                {(summary.duplicate ?? 0) > 0 && <span className="text-ink-4">{t("import.duplicateCount", { count: summary.duplicate ?? 0 })}</span>}
              </span>
            </div>
            {step === "fix" && (
              <>
                <p className="m-0 text-[13.5px] text-ink-3">{t("import.fixBody")}</p>
                {invalid.query.error ? (
                  <ErrorPanel error={invalid.query.error} onRetry={() => invalid.query.refetch()} compact />
                ) : waiting ? (
                  <span role="status">{t("common.loading")}</span>
                ) : (
                  <GridEditor label={t("import.fixTitle")} columns={fixColumns} rows={rows} onChange={(n) => void onFixChange(n)} newRow={() => ({ id: "", __row: 0, __version: 0, __errors: {} })} rowNoun={t("import.rowNoun")} minRows={0} />
                )}
              </>
            )}
            {(duplicates.items.length > 0 || step === "confirm") && (
              <details className="rounded-card border border-line-soft bg-subtle px-3.5 py-2.5 text-[13px]" open={step === "confirm"}>
                <summary className="cursor-pointer text-ink-2">{t("import.skippedTitle", { count: (summary.duplicate ?? 0) + (step === "confirm" ? (summary.invalid ?? 0) : 0) })}</summary>
                <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0 text-[12.5px] text-ink-3">
                  {duplicates.items.map((r) => (
                    <li key={r.row_number}>
                      {t("import.rowN", { n: r.row_number })} · {String((r.values as Record<string, string>).legal_name ?? (r.values as Record<string, string>).name ?? "")} — {r.duplicate_reason}
                    </li>
                  ))}
                  {step === "confirm" && (summary.invalid ?? 0) > 0 && <li>{t("import.invalidSkipped", { count: summary.invalid ?? 0 })}</li>}
                </ul>
              </details>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {review.error ? (
                <ErrorPanel error={review.error} onRetry={() => review.refetch()} compact />
              ) : blocked || waiting ? null : step === "fix" ? (
                <>
                  <span className="me-auto text-[12.5px] text-ink-4">{stillInvalid ? t("import.stillInvalid", { count: stillInvalid }) : t("import.allFixed")}</span>
                  <button type="button" disabled={updateRow.isPending || review.isFetching} onClick={() => setStep("confirm")} className="h-9 rounded-control bg-ink px-4 text-[13px] font-medium text-on-ink touch:h-11 max-md:w-full">
                    {stillInvalid ? t("import.skipRest") : t("import.continue")}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => setStep((summary.invalid ?? 0) > 0 ? "fix" : "map")} className="h-9 rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
                    {t("import.back")}
                  </button>
                  <button type="button" disabled={confirm.isPending || review.isFetching || review.data?.status !== "validated" || (summary.valid ?? 0) === 0} onClick={() => void finish()} className="h-9 rounded-control bg-ink px-4 text-[13px] font-medium text-on-ink disabled:opacity-40 touch:h-11 max-md:flex-1">
                    {confirm.isPending ? t("create.creating") : t("import.create", { count: summary.valid ?? 0, noun: recordNoun(summary.valid ?? 0) })}
                  </button>
                </>
              )}
            </div>
          </section>
        )}

        {step === "done" && job && (
          <section className="flex flex-col items-center gap-3 rounded-panel border border-hairline bg-panel px-6 py-12 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-ok-tint text-ok-ink">
              <IconCheck size={22} />
            </span>
            <h2 className="m-0 text-[18px] font-semibold">{t("import.created", { count: job.summary.created ?? 0, noun: recordNoun(job.summary.created ?? 0) })}</h2>
            <p className="m-0 max-w-md text-[13.5px] text-ink-3">{t("import.createdBody", { skipped: skippedRows(job) })}</p>
            {job.summary.invalid > 0 && <p className="m-0 text-[13px] text-block-ink">{t("import.invalidSkipped", { count: job.summary.invalid })}</p>}
            {job.summary.duplicate > 0 && <p className="m-0 text-[13px] text-ink-3">{t("import.duplicateCount", { count: job.summary.duplicate })}</p>}
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {resultHref && (
                <Link href={resultHref(kind)} className="flex h-9 items-center rounded-control bg-ink px-4 text-[13px] font-medium text-on-ink hover:text-on-ink touch:h-11">
                  {t("import.open", { noun })}
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  setJob(null);
                  setMapping({});
                  setFixRows(null);
                  setStep("upload");
                }}
                className="h-9 rounded-control border border-control bg-panel px-3.5 text-[13px] text-ink-2 hover:bg-subtle touch:h-11"
              >
                {t("import.another")}
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
