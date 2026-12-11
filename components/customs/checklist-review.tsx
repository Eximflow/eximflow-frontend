"use client";

// CUS-03 Review broker checklist: the broker's draft beside our records, field by field, checked by the backend
// (deterministic, no AI call). The person decides each difference, then approves the checklist or returns it with
// the corrections asked of the broker. Approve waits while a blocking difference is open.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { useAiFeature } from "@/lib/api/me";
import { usePermission } from "@/lib/permissions";
import { Button, Callout, ErrorState, Skeleton, Textarea, useToast } from "@/components/ui";
import { PdfViewer } from "@/components/ui/documents";
import { useDocumentFileUrl } from "@/components/patterns";
import { decisionRefusal, useChecklistComparison, useCompareChecklist, useDecideCustomsChecklist, type Checklist, type CustomsJob } from "@/lib/api/customs";
import type { ShipmentOption } from "@/lib/api/customs/lookup";
import { ChecklistFindings, type FindingFilter } from "./checklist-findings";
import { PaddedDialog, errorCode } from "./shared";

const MOCK_CHECKLISTS = new Set(["EXP-0412", "EXP-0418"]);

export function ChecklistReview({ open, onClose, checklist, job, shipment }: { open: boolean; onClose: () => void; checklist: Checklist; job: CustomsJob; shipment: ShipmentOption }) {
  const t = useT("customs");
  const errorText = useErrorText();
  const toast = useToast();
  const ai = useAiFeature("document_reading");
  const canWrite = usePermission("trade:write");
  // Mock mode: the seeded checklists have synthetic broker PDFs; any other upload shows the generic sample.
  const file = useDocumentFileUrl(checklist.document_id, MOCK_CHECKLISTS.has(shipment.ref) ? `/customs/checklist-${shipment.ref}.pdf` : undefined);
  const decide = useDecideCustomsChecklist(shipment.id);
  const refusal = decisionRefusal(job.checklists, checklist.version_no);
  const readOnly = !!refusal || !canWrite;
  const read = useChecklistComparison(shipment.id, checklist.version_no);
  const compare = useCompareChecklist(shipment.id, checklist.version_no);
  const comparison = read.data;
  const [filter, setFilter] = useState<FindingFilter | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<ReadonlySet<string>>(new Set());
  const asked = useRef(false);

  // Compare once when the version was never compared (a person who can write); "Compare again" is the button.
  useEffect(() => {
    if (!comparison || comparison.compared_at !== null || readOnly || asked.current) return;
    asked.current = true;
    compare.mutate();
  }, [comparison, readOnly, compare]);

  const reading = errorCode(compare.error) === "checklist_reading";
  const needs = comparison ? comparison.findings.filter((f) => (f.result === "blocking" || f.result === "check") && f.decision === null).length : 0;
  const activeFilter: FindingFilter = filter ?? (needs > 0 ? "needs" : "all");
  const openBlocking = comparison?.summary.open_blocking ?? 0;
  const corrections = comparison?.suggested_corrections ?? [];
  const loading = read.isPending || (compare.isPending && !comparison?.compared_at);
  const blockedReason = openBlocking > 0 ? t("checklist.check.blocked", { count: openBlocking }) : null;
  const canApprove = !readOnly && !decide.isPending && !loading && !blockedReason;
  const canReturn = !readOnly && !decide.isPending && !loading && corrections.length > 0;

  const send = async (decision: "approve" | "return") => {
    setError(null);
    setHighlight(new Set());
    if (decision === "approve" ? !canApprove : !canReturn) return;
    try {
      await decide.mutateAsync({
        versionNo: checklist.version_no,
        body: { decision, corrections: decision === "return" ? corrections.map((c) => ({ field: c.field, expected: c.expected ?? null, found: c.found ?? null, note: c.note ?? null })) : [], note: note.trim() || null },
      });
      toast(decision === "approve" ? t("checklist.approved", { n: checklist.version_no }) : t("checklist.returned", { n: checklist.version_no, count: corrections.length }), { tone: "ok" });
      onClose();
    } catch (err) {
      const code = errorCode(err);
      if (code === "checklist_blocking_differences") {
        const details = (err as { problem?: { details?: { count?: unknown; finding_ids?: unknown } | null } }).problem?.details;
        const ids = Array.isArray(details?.finding_ids) ? details.finding_ids.filter((x): x is string => typeof x === "string") : [];
        setHighlight(new Set(ids));
        setFilter("blocking");
        setError(t("checklist.check.blocked", { count: typeof details?.count === "number" ? details.count : ids.length || openBlocking || 1 }));
        void read.refetch();
      } else {
        setError(code === "checklist_not_latest" ? t("checklist.notLatest") : code === "checklist_decided" ? t("checklist.alreadyDecided") : errorText(err));
      }
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void send(corrections.length ? "return" : "approve");
    }
  };

  const body = (() => {
    if (read.isError) return <ErrorState error={read.error} onRetry={() => void read.refetch()} />;
    if (reading)
      return (
        <div role="status" className="flex flex-col items-start gap-2 rounded-card border border-hairline px-4 py-5">
          <p className="m-0 text-[13.5px] font-medium text-ink">{t("checklist.check.reading.title")}</p>
          <p className="m-0 text-[12.5px] text-ink-4">{t("checklist.check.reading.body")}</p>
          <Button size="sm" variant="secondary" onClick={() => compare.mutate()} loading={compare.isPending}>
            {t("checklist.check.retry")}
          </Button>
        </div>
      );
    if (compare.isError && !comparison?.compared_at) return <ErrorState error={compare.error} onRetry={() => compare.mutate()} />;
    if (loading)
      return (
        <div aria-busy="true" aria-label={t("checklist.check.loading")} className="flex flex-col gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      );
    if (!comparison) return null;
    if (comparison.compared_at === null) return <p className="m-0 rounded-card border border-hairline px-3 py-4 text-[13px] text-ink-4">{t("checklist.check.notCompared")}</p>;
    return <ChecklistFindings comparison={comparison} shipmentId={shipment.id} filter={activeFilter} onFilter={setFilter} readOnly={readOnly} aiOn={ai.enabled} highlight={highlight} busy={compare.isPending} onTyped={() => compare.mutate()} />;
  })();

  return (
    <PaddedDialog
      open={open}
      onClose={onClose}
      size="xl"
      title={t("checklist.title")}
      description={`${shipment.ref} · ${t("checklist.version", { n: checklist.version_no })}${checklist.file_name ? ` · ${checklist.file_name}` : ""}`}
      dismissible={!decide.isPending}
      footer={
        readOnly ? (
          <Button variant="secondary" onClick={onClose}>
            {t("form.close")}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={decide.isPending}>
              {t("form.cancel")}
            </Button>
            <Button variant="danger" onClick={() => void send("return")} disabled={!canReturn} aria-describedby={corrections.length === 0 ? "checklist-return-reason" : undefined} title={corrections.length === 0 ? t("checklist.check.returnNone") : undefined}>
              {t("checklist.return", { count: corrections.length })}
            </Button>
            <Button variant="primary" onClick={() => void send("approve")} loading={decide.isPending} disabled={!canApprove} aria-describedby={blockedReason ? "checklist-approve-reason" : undefined} title={blockedReason ?? "⌘↵"}>
              {t("checklist.approve")}
            </Button>
          </>
        )
      }
    >
      <div className="grid min-h-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]" onKeyDown={onKey}>
        <div className="h-[min(62vh,640px)] min-h-[320px] overflow-hidden rounded-card border border-hairline bg-sunken max-lg:h-[46vh]">
          {file.data ? <PdfViewer src={file.data} title={checklist.file_name ?? t("checklist.file")} /> : <div className="skeleton h-full w-full" />}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {refusal && <Callout tone="warn">{refusal === "checklist_not_latest" ? t("checklist.notLatest") : t("checklist.alreadyDecided")}</Callout>}
          {!refusal && !canWrite && <Callout tone="info">{t("checklist.check.viewOnly")}</Callout>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-[12.5px] text-ink-4">{!ai.enabled && !readOnly ? t("checklist.check.manualHint") : t("checklist.compare")}</p>
            {!readOnly && comparison?.compared_at && (
              <Button size="sm" variant="secondary" onClick={() => compare.mutate()} loading={compare.isPending} className="touch:h-11">
                {t("checklist.check.compareAgain")}
              </Button>
            )}
          </div>
          {body}
          {compare.isError && comparison?.compared_at && !reading && (
            <Callout tone="block">{errorCode(compare.error) === "checklist_not_latest" ? t("checklist.notLatest") : errorCode(compare.error) === "checklist_decided" ? t("checklist.alreadyDecided") : errorText(compare.error)}</Callout>
          )}
          {!readOnly && (
            <>
              {blockedReason && (
                <p id="checklist-approve-reason" role="status" className="m-0 text-[12.5px] text-block-ink">
                  {blockedReason}
                </p>
              )}
              {corrections.length === 0 && comparison?.compared_at && (
                <p id="checklist-return-reason" className="m-0 text-[12.5px] text-ink-4">
                  {t("checklist.check.returnNone")}
                </p>
              )}
              <Textarea label={t("checklist.note")} value={note} onChange={setNote} rows={2} optional />
            </>
          )}
          {error && <Callout tone="block">{error}</Callout>}
        </div>
      </div>
    </PaddedDialog>
  );
}
