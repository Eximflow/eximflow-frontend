"use client";

// QC-01 Inspection record
import { useState } from "react";
import { Button, DateInput, Dialog, FileDrop, MultiSelect, Segmented, TextInput, Textarea, useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { uploadForm, useUploadFile } from "@/lib/api/files";
import { qcChangeIssue, qcFromInspection, type InspectionResult, type Lot } from "@/lib/api/stock";
import { useCreateInspection, useLots } from "@/lib/api/stock/hooks";
import { useApiErrorText, useIssueText, useLooseT, useToday } from "@/components/products/shared";

export function InspectionDialog({ lotIds, onClose }: { lotIds?: string[]; onClose: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const issueText = useIssueText("purchasing");
  const errorText = useApiErrorText("purchasing");
  const toast = useToast();
  const today = useToday();
  const lots = useLots({ limit: 200 });
  const create = useCreateInspection();
  const upload = useUploadFile();
  const [agency, setAgency] = useState("");
  const [on, setOn] = useState(today);
  const [selected, setSelected] = useState<string[]>(lotIds ?? []);
  const [result, setResult] = useState<InspectionResult>("passed");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = lots.items.filter((l) => selected.includes(l.id));
  const blocked = chosen.map((l: Lot) => ({ l, issue: qcChangeIssue(l, qcFromInspection(result)) })).filter((x) => x.issue);
  const errs: Record<string, string> = {};
  if (!agency.trim()) errs.agency = lt("errors.agency_required");
  if (on > today) errs.inspected_on = lt("errors.date_future");
  if (!selected.length) errs.lots = lt("errors.lots_required");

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
          <Button
            variant="primary"
            loading={create.isPending || upload.isPending}
            onClick={async () => {
              setSubmitted(true);
              setError(null);
              if (Object.keys(errs).length || blocked.length) return;
              try {
                let reportId: string | null = null;
                if (file && chosen[0]) {
                  const f = (await upload.mutateAsync({ form: uploadForm({ type: "product", id: chosen[0].product_id }, file, t("inspect.reportLabel", { agency })) } as never)) as { document_id?: string };
                  reportId = f?.document_id ?? null;
                }
                const ins = await create.mutateAsync({ agency: agency.trim(), inspected_on: on, lot_ids: selected, result, report_document_id: reportId, notes: notes || null });
                toast(t("inspect.done", { ref: ins.ref, status: lt(`qc.${qcFromInspection(result)}`) }), { tone: "ok" });
                onClose();
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            {t("inspect.confirm")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
        <TextInput label={t("inspect.agency")} required value={agency} onChange={setAgency} placeholder={t("inspect.agencyPlaceholder")} error={submitted ? errs.agency : undefined} />
        <DateInput label={t("inspect.date")} required value={on} onChange={(v) => setOn(v ?? today)} error={errs.inspected_on} />
        <MultiSelect label={t("inspect.lots")} value={lots.query.isLoading ? [] : selected} disabled={lots.query.isLoading} onChange={setSelected} options={lots.items.filter((l) => Number(l.on_hand_qty) > 0).map((l) => ({ value: l.id, label: `${l.ref} · ${l.product_sku}` }))} error={submitted ? errs.lots : undefined} className="sm:col-span-2" />
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-[13px] font-medium text-ink-2">{t("inspect.result")}</span>
          <Segmented label={t("inspect.result")} value={result} onChange={setResult} items={(["passed", "failed", "conditional"] as const).map((r) => ({ key: r, label: lt(`inspection.${r}`) }))} />
          <span className="text-[12.5px] text-ink-4">{t("inspect.sets", { status: lt(`qc.${qcFromInspection(result)}`) })}</span>
        </div>
        {blocked.length > 0 && (
          <p role="alert" className="col-span-full m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {blocked.map((b) => `${b.l.ref}: ${issueText(b.issue!)}`).join(" · ")}
          </p>
        )}
        <div className="sm:col-span-2">
          <FileDrop onFiles={(fs) => setFile(fs[0] ?? null)} multiple={false} title={file ? file.name : t("inspect.report")} hint={t("inspect.reportHint")} compact />
        </div>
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
