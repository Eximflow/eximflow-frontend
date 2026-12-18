"use client";

// PRD-14 Export control: the product's classification under each control list of the countries the workspace trades with.
import { useMemo, useState } from "react";
import { ErrorPanel } from "@/components/patterns";
import { Button, Checkbox, ConfirmDialog, DateInput, Dialog, FileDrop, IconAlert, IconEdit, IconPlus, IconShield, IconTrash, Pill, Select, Skeleton, Textarea, TextInput, useToast } from "@/components/ui";
import { ACCEPTED_TYPES, MAX_FILE_BYTES, uploadForm, useUploadFile } from "@/lib/api/files";
import { etagOf } from "@/lib/api/core/etag";
import {
  METHODS,
  codeMatchesHint,
  reviewState,
  shownCode,
  useCreateExportClassification,
  useDeleteExportClassification,
  useExportRegimes,
  useProductExportControls,
  useUpdateExportClassification,
  type Classification,
  type ClassificationMethod,
  type ExportRegime,
} from "@/lib/api/export-controls";
import type { ProductDetail } from "@/lib/api/products";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { usePermission } from "@/lib/permissions";
import { Section, apiFieldErrors, useApiErrorText, useToday } from "../shared";

const dayText = (d: string) => formatDate(`${d}T00:00:00Z`, { day: "numeric", month: "short", year: "numeric" }, "UTC");

export function ExportControlTab({ product: p, readOnly }: { product: ProductDetail; readOnly: boolean }) {
  const t = useT("products");
  const today = useToday();
  const canWrite = usePermission("master:write") && !readOnly;
  const regimes = useExportRegimes({ origin: p.origin_country });
  const rows = useProductExportControls(p.id);
  const [dialog, setDialog] = useState<{ regime: ExportRegime; existing: Classification | null } | null>(null);
  const [removing, setRemoving] = useState<{ regime: ExportRegime | null; row: Classification } | null>(null);
  const remove = useDeleteExportClassification();
  const toast = useToast();
  const errorText = useApiErrorText("products");

  const byRegime = useMemo(() => new Map((rows.data?.items ?? []).map((c) => [c.regime, c])), [rows.data]);
  // Regimes the workspace trades under, then any classification under a regime that is no longer offered.
  const known = regimes.data ?? [];
  const orphans = (rows.data?.items ?? []).filter((c) => !known.some((r) => r.code === c.regime));
  const dueCount = (rows.data?.items ?? []).filter((c) => reviewState(c.review_on, today).due).length;

  const error = rows.error ?? regimes.error;
  const loading = rows.isLoading || regimes.isLoading;

  return (
    <Section id="prd-export-control" title={t("exportControl.title")} description={t("exportControl.subtitle")}>
      {error ? (
        <div className="p-4">
          <ErrorPanel error={error} onRetry={() => void (rows.error ? rows.refetch() : regimes.refetch())} />
        </div>
      ) : loading ? (
        <div className="flex flex-col gap-2 p-4">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : known.length === 0 && orphans.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-5 py-8">
          <IconShield size={20} className="text-ink-4" />
          <p className="m-0 text-[14px] font-medium text-ink">{t("exportControl.emptyTitle")}</p>
          <p className="m-0 max-w-prose text-[13px] text-ink-4">{t("exportControl.emptyBody")}</p>
        </div>
      ) : (
        <>
          {dueCount > 0 && (
            <p role="status" className="m-0 flex items-center gap-2 border-b border-line-soft bg-warn-soft px-4 py-2 text-[13px] font-medium text-warn-ink md:px-5">
              <IconAlert size={14} />
              {t("exportControl.reviewSummary", { count: dueCount })}
            </p>
          )}
          <ul className="m-0 grid list-none gap-3 p-4 md:grid-cols-2 md:p-5">
            {known.map((r) => (
              <RegimeCard key={r.code} regime={r} row={byRegime.get(r.code) ?? null} today={today} canWrite={canWrite} onEdit={(row) => setDialog({ regime: r, existing: row })} onRemove={(row) => setRemoving({ regime: r, row })} />
            ))}
            {orphans.map((c) => (
              <RegimeCard key={c.id} regime={null} row={c} today={today} canWrite={canWrite} onEdit={() => undefined} onRemove={(row) => setRemoving({ regime: null, row })} />
            ))}
          </ul>
        </>
      )}
      {dialog && <ClassifyDialog product={p} regime={dialog.regime} existing={dialog.existing} onClose={() => setDialog(null)} />}
      {removing && (
        <ConfirmDialog
          open
          onClose={() => setRemoving(null)}
          title={t("exportControl.removeTitle", { regime: removing.regime?.name ?? removing.row.regime_name ?? removing.row.regime })}
          confirmLabel={t("exportControl.removeConfirm")}
          tone="danger"
          busy={remove.isPending}
          onConfirm={async () => {
            try {
              await remove.mutateAsync({ path: { product_id: p.id, classification_id: removing.row.id }, ifMatch: etagOf(removing.row) });
              toast(t("exportControl.removed"), { tone: "ok" });
              setRemoving(null);
            } catch (err) {
              toast(errorText(err), { tone: "block" });
            }
          }}
        >
          {t("exportControl.removeBody")}
        </ConfirmDialog>
      )}
    </Section>
  );
}

function RegimeCard({ regime, row, today, canWrite, onEdit, onRemove }: { regime: ExportRegime | null; row: Classification | null; today: string; canWrite: boolean; onEdit: (row: Classification | null) => void; onRemove: (row: Classification) => void }) {
  const t = useT("products");
  const name = regime?.name ?? row?.regime_name ?? row?.regime ?? "";
  if (!row) {
    return (
      <li data-regime={regime?.code} className="flex flex-col gap-3 rounded-card border border-line-soft p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="m-0 text-[13.5px] font-semibold text-ink">{name}</h3>
          <Pill tone="warn">{t("exportControl.notClassified")}</Pill>
        </div>
        <p className="m-0 text-[13px] text-ink-4">{t("exportControl.notClassifiedBody", { regime: name })}</p>
        {canWrite && (
          <div>
            <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => onEdit(null)}>
              {t("exportControl.classify")}
            </Button>
          </div>
        )}
      </li>
    );
  }
  const review = reviewState(row.review_on, today);
  const code = shownCode(row, regime);
  const methodText = t(`exportControl.methods.${row.method}`);
  return (
    <li data-regime={row.regime} data-review-due={review.due || undefined} className={`flex flex-col gap-3 rounded-card border p-4 ${review.due ? "border-warn bg-warn-soft/40" : "border-line-soft"}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="m-0 text-[13.5px] font-semibold text-ink">{name}</h3>
        {review.due && <Pill tone={review.overdue ? "block" : "warn"}>{t("exportControl.reviewDue")}</Pill>}
      </div>
      <p className="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {row.not_listed && <Pill>{t("exportControl.notListed")}</Pill>}
        <span className="mono text-[20px] font-semibold tracking-tight text-ink" data-testid="export-code">
          {code ?? "-"}
        </span>
      </p>
      <p className="m-0 text-[12.5px] text-ink-3">
        {[regime ? t("exportControl.listLine", { list: regime.list_name, version: row.list_version || regime.list_version }) : row.list_version, methodText, row.review_on ? t("exportControl.reviewBy", { date: dayText(row.review_on) }) : null].filter(Boolean).join(" · ")}
      </p>
      {review.overdue && row.review_on && <p className="m-0 text-[12.5px] font-medium text-block-ink">{t("exportControl.reviewOverdue", { date: dayText(row.review_on) })}</p>}
      {row.evidence_document_id && <p className="m-0 text-[12px] text-ink-4">{t("exportControl.evidence")}</p>}
      {row.notes && <p className="m-0 text-[12.5px] text-ink-4">{row.notes}</p>}
      {canWrite && (
        <div className="flex flex-wrap gap-1.5">
          {regime && (
            <Button size="sm" variant="secondary" icon={<IconEdit size={14} />} onClick={() => onEdit(row)}>
              {t("exportControl.edit")}
            </Button>
          )}
          <Button size="sm" variant="ghost" icon={<IconTrash size={14} />} onClick={() => onRemove(row)}>
            {t("exportControl.remove")}
          </Button>
        </div>
      )}
    </li>
  );
}

function ClassifyDialog({ product: p, regime, existing, onClose }: { product: ProductDetail; regime: ExportRegime; existing: Classification | null; onClose: () => void }) {
  const t = useT("products");
  const toast = useToast();
  const errorText = useApiErrorText("products");
  const create = useCreateExportClassification();
  const update = useUpdateExportClassification();
  const upload = useUploadFile();
  const [code, setCode] = useState(existing?.code ?? "");
  const [notListed, setNotListed] = useState(existing?.not_listed ?? false);
  const [method, setMethod] = useState<ClassificationMethod>(existing?.method ?? "self");
  const [reviewOn, setReviewOn] = useState(existing?.review_on ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const busy = create.isPending || update.isPending || upload.isPending;
  const looksOff = !notListed && code.trim() !== "" && !codeMatchesHint(regime.code_pattern, code);

  const save = async () => {
    setError(null);
    setFieldErrors({});
    if (!notListed && !code.trim()) {
      setFieldErrors({ code: t("exportControl.dialog.codeRequired") });
      return;
    }
    try {
      let evidence: string | null | undefined = existing?.evidence_document_id;
      if (file) {
        const up = (await upload.mutateAsync({ form: uploadForm({ type: "product", id: p.id }, file, t("exportControl.dialog.evidenceLabel", { regime: regime.name })) } as never)) as { document_id: string };
        evidence = up.document_id;
      }
      const body = { code: notListed ? null : code.trim(), not_listed: notListed, method, review_on: reviewOn || null, notes: notes.trim() || null, evidence_document_id: evidence ?? null };
      if (existing) await update.mutateAsync({ path: { product_id: p.id, classification_id: existing.id }, body, ifMatch: etagOf(existing) });
      else await create.mutateAsync({ path: { product_id: p.id }, body: { ...body, regime: regime.code, list_version: regime.list_version } });
      toast(t("exportControl.saved"), { tone: "ok" });
      onClose();
    } catch (err) {
      const fields = apiFieldErrors(err);
      const shown = ["code", "review_on"];
      if (Object.keys(fields).length) setFieldErrors(fields);
      // A 422 on a field this dialog does not show still gets said.
      if (Object.keys(fields).length === 0 || Object.keys(fields).some((k) => !shown.includes(k))) setError(errorText(err));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!busy}
      title={t(existing ? "exportControl.dialog.editTitle" : "exportControl.dialog.classifyTitle", { regime: regime.name })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("exportControl.dialog.cancel")}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            {t("exportControl.dialog.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <Checkbox checked={notListed} onChange={setNotListed} label={t("exportControl.dialog.notListedLabel")} description={regime.not_listed_code ? t("exportControl.dialog.notListedHint", { code: regime.not_listed_code }) : undefined} />
        {!notListed && (
          <TextInput
            label={t("exportControl.dialog.code")}
            value={code}
            onChange={setCode}
            error={fieldErrors.code}
            hint={looksOff ? t("exportControl.dialog.codeLooksOff", { list: regime.list_name }) : t("exportControl.dialog.codeHint", { example: "5A002" })}
            mono
          />
        )}
        <Select label={t("exportControl.methodLabel")} value={method} onChange={(v) => setMethod(v as ClassificationMethod)} options={METHODS.map((m) => ({ value: m, label: t(`exportControl.methodOptions.${m}`) }))} />
        <DateInput label={t("exportControl.dialog.reviewOn")} value={reviewOn || null} onChange={(v) => setReviewOn(v ?? "")} optional error={fieldErrors.review_on} />
        <Textarea label={t("exportControl.dialog.notes")} value={notes} onChange={setNotes} optional rows={2} />
        <FileDrop onFiles={(fs) => setFile(fs[0] ?? null)} accept={ACCEPTED_TYPES.join(",")} multiple={false} maxSize={MAX_FILE_BYTES} title={file ? file.name : t("exportControl.dialog.evidenceDrop")} hint={t("exportControl.dialog.evidenceHint")} compact />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
