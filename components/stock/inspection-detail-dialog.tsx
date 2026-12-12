"use client";

// QC-01 One inspection: results per parameter (judged by the backend), complete it, then record the decision on the goods.
import { useState } from "react";
import { ErrorPanel, StatusText } from "@/components/patterns";
import { Button, Dialog, Select, Skeleton, TextInput, Textarea, useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { concessionIssue, resultsBody } from "@/lib/api/stock";
import type { Disposition, Inspection, InspectionOutcome, ResultOutcome } from "@/lib/api/stock";
import { useInspection, useUpdateInspection } from "@/lib/api/stock/hooks";
import { useApiErrorText, useIssueText, useLooseT, usePermSet } from "@/components/products/shared";

const OUTCOME_TONE: Record<InspectionOutcome, "ok" | "block" | "warn"> = { pass: "ok", fail: "block", incomplete: "warn" };
const RESULT_TONE: Record<ResultOutcome, "ok" | "block" | "warn" | "info"> = { pass: "ok", fail: "block", reported: "info", not_evaluated: "warn" };
const DISPOSITIONS: readonly Disposition[] = ["accepted", "rejected", "on_hold"];

export function InspectionDetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT("purchasing");
  const q = useInspection(id);
  return q.data ? (
    <Body key={q.data.version} ins={q.data} onClose={onClose} />
  ) : (
    <Dialog open onClose={onClose} size="lg" title={t("inspect.open")}>
      <div className="px-5 py-4">{q.error ? <ErrorPanel error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton className="h-24 w-full" />}</div>
    </Dialog>
  );
}

function Body({ ins, onClose }: { ins: Inspection; onClose: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const errorText = useApiErrorText("purchasing");
  const issueText = useIssueText("purchasing");
  const toast = useToast();
  const { perms } = usePermSet();
  const update = useUpdateInspection(ins.id);
  const canWrite = perms.has("trade:write");
  const draft = ins.status === "draft";
  const [typed, setTyped] = useState<Record<string, { result: string; remarks: string }>>(() => Object.fromEntries(ins.results.map((r) => [r.spec_parameter_id, { result: r.result ?? "", remarks: r.remarks ?? "" }])));
  const [disposition, setDisposition] = useState<Disposition | null>(ins.disposition);
  const [reason, setReason] = useState(ins.disposition_reason ?? "");
  const [error, setError] = useState<string | null>(null);

  // Only what changed goes to the backend (a cleared result removes it).
  const changed = Object.fromEntries(ins.results.filter((r) => typed[r.spec_parameter_id].result.trim() !== (r.result ?? "") || typed[r.spec_parameter_id].remarks.trim() !== (r.remarks ?? "")).map((r) => [r.spec_parameter_id, typed[r.spec_parameter_id]]));
  const had = new Set(ins.results.filter((r) => r.result !== null).map((r) => r.spec_parameter_id));
  const issue = concessionIssue(ins.outcome, disposition, reason);

  const send = async (body: Parameters<typeof update.mutateAsync>[0]["body"], done: string) => {
    setError(null);
    try {
      await update.mutateAsync({ body, version: ins.version });
      toast(done, { tone: "ok" });
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };
  const decision = disposition ? { disposition, disposition_reason: reason.trim() || null } : null;

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={`${ins.ref} · ${ins.product_sku}`}
      description={`${ins.status_label} · ${t("inspect.specVersion", { grade: ins.spec_grade, revision: ins.spec_revision })}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("inspect.close")}
          </Button>
          {canWrite && draft && (
            <>
              <Button variant="secondary" loading={update.isPending} disabled={!Object.keys(changed).length} onClick={() => void send({ results: resultsBody(changed, had) }, t("inspect.resultsSaved"))}>
                {t("inspect.saveResults")}
              </Button>
              <Button variant="primary" loading={update.isPending} onClick={async () => void ((await send({ results: resultsBody(changed, had), status: "completed" }, t("inspect.completed", { ref: ins.ref }))) && onClose())}>
                {t("inspect.complete")}
              </Button>
            </>
          )}
          {canWrite && ins.status === "completed" && (
            <Button variant="primary" loading={update.isPending} disabled={!decision || !!issue} onClick={() => decision && void send(decision, t("inspect.dispositionSaved"))}>
              {t("inspect.saveDisposition")}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <p className="m-0 flex flex-wrap items-center gap-2 text-[13.5px] text-ink-2">
          <span>{t("inspect.outcome")}:</span>
          <StatusText tone={OUTCOME_TONE[ins.outcome]}>{ins.outcome_label}</StatusText>
          {draft && <span className="text-[12.5px] text-ink-4">{t("inspect.completeHint")}</span>}
        </p>
        <ul className="m-0 flex list-none flex-col p-0">
          {ins.results.map((r) => (
            <li key={r.spec_parameter_id} className="grid grid-cols-1 items-start gap-2 border-t border-line-soft py-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <span className="flex flex-col">
                <span className="text-[13.5px] text-ink">{r.parameter}</span>
                <span className="text-[12px] text-ink-4">
                  {t("inspect.limit")}: {r.specification}
                </span>
              </span>
              {draft && canWrite ? (
                <TextInput label={t("inspect.resultFor", { name: r.parameter })} labelHidden mono value={typed[r.spec_parameter_id].result} onChange={(v) => setTyped((p) => ({ ...p, [r.spec_parameter_id]: { ...p[r.spec_parameter_id], result: v } }))} />
              ) : (
                <span className="mono tabular text-[13.5px] text-ink">{r.result ? `${r.result}${r.result_unit ? ` ${r.result_unit}` : ""}` : "—"}</span>
              )}
              {draft && canWrite ? (
                <TextInput label={t("inspect.remarksFor", { name: r.parameter })} labelHidden value={typed[r.spec_parameter_id].remarks} onChange={(v) => setTyped((p) => ({ ...p, [r.spec_parameter_id]: { ...p[r.spec_parameter_id], remarks: v } }))} />
              ) : (
                <span className="text-[12.5px] text-ink-3">{r.remarks ?? ""}</span>
              )}
              <span className="flex flex-col">
                {r.outcome && r.outcome_label ? <StatusText tone={RESULT_TONE[r.outcome]}>{r.outcome_label}</StatusText> : <span className="text-[12.5px] text-ink-4">{t("inspect.notTested")}</span>}
                {r.reason_label && <span className="text-[12px] text-ink-4">{r.reason_label}</span>}
                {r.needs_review && <span className="text-[12px] text-warn-ink">{t("inspect.needsReview")}</span>}
              </span>
            </li>
          ))}
        </ul>
        {ins.status === "completed" && (
          <div className="flex flex-col gap-3 border-t border-line-soft pt-3">
            <h3 className="m-0 text-[14px] font-semibold text-ink">{t("inspect.disposition")}</h3>
            {canWrite ? (
              <>
                <Select
                  label={t("inspect.disposition")}
                  labelHidden
                  value={disposition ?? ""}
                  placeholder={t("inspect.disposition")}
                  onChange={(v) => setDisposition(v as Disposition)}
                  options={DISPOSITIONS.map((d) => ({ value: d, label: lt(`inspect.dispositions.${d}`) }))}
                />
                <Textarea label={t("inspect.dispositionReason")} optional={!(disposition === "accepted" && ins.outcome !== "pass")} value={reason} onChange={setReason} error={issue ? issueText(issue) : undefined} hint={ins.outcome !== "pass" ? t("inspect.concessionHint") : undefined} />
              </>
            ) : (
              <p className="m-0 text-[13.5px] text-ink-2">{ins.disposition ? lt(`inspect.dispositions.${ins.disposition}`) : "—"}</p>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
