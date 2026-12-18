"use client";

// QC-01 One inspection: results per parameter (judged by the backend), complete it, then record the decision on the goods.
import { useState } from "react";
import { ErrorPanel, StatusText } from "@/components/patterns";
import { Button, Dialog, Select, Skeleton, TextInput, Textarea, useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { concessionIssue, needsInspectionResult, resultsBody } from "@/lib/api/stock";
import type { Disposition, Inspection, InspectionOutcome, InspectionUpdate, ResultOutcome } from "@/lib/api/stock";
import { useInspection, useLot, useUpdateInspection, useUpdateLot } from "@/lib/api/stock/hooks";
import { useApiErrorText, useIssueText, useLooseT, usePermSet } from "@/components/products/shared";

const OUTCOME_TONE: Record<InspectionOutcome, "ok" | "block" | "warn"> = { pass: "ok", fail: "block", incomplete: "warn" };
const RESULT_TONE: Record<ResultOutcome, "ok" | "block" | "warn" | "info"> = { pass: "ok", fail: "block", reported: "info", not_evaluated: "warn" };
const DISPOSITIONS: readonly Disposition[] = ["accepted", "rejected", "on_hold"];

type Typed = Record<string, { result: string; remarks: string }>;
const typedFrom = (ins: Inspection): Typed => Object.fromEntries(ins.results.map((r) => [r.spec_parameter_id, { result: r.result ?? "", remarks: r.remarks ?? "" }]));

/**
 * One dialog for the whole life of the record: loading, results, completed, decision. It is never remounted when the
 * record is refetched, so what the person typed and a refused save's message (412, 409, 422) stay on screen.
 */
export function InspectionDetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const errorText = useApiErrorText("purchasing");
  const issueText = useIssueText("purchasing");
  const toast = useToast();
  const { perms } = usePermSet();
  const q = useInspection(id);
  const common = useT("common");
  // Compare edits and submit If-Match against the same snapshot, even after background refresh.
  const [snapshot, setSnapshot] = useState<Inspection | null>(null);
  const update = useUpdateInspection(id);
  const base = snapshot?.id === id ? snapshot : q.data;
  // Show returned verdicts while input is locked during post-save invalidation.
  const ins = update.isPending && q.data?.status === base?.status ? q.data ?? base : base;
  const canWrite = perms.has("trade:write");
  const [typed, setTyped] = useState<Typed>({});
  const [disposition, setDisposition] = useState<Disposition | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const holding = disposition === "on_hold" && !!ins?.lot_id;
  const lot = useLot(holding ? ins?.lot_id : null);
  const updateLot = useUpdateLot(ins?.lot_id ?? "");
  const missingReason = holding && !reason.trim();
  // The lot endpoint caps hold reasons at 500 characters, while inspection notes allow 2,000.
  const reasonLimit = holding ? 500 : 2000;
  const tooLong = reason.trim().length > reasonLimit;
  const [checkingLot, setCheckingLot] = useState(false);
  const [holdSaved, setHoldSaved] = useState(false);
  // Seed the form once, when the record first arrives; later refetches don't overwrite what is typed.
  if (ins && snapshot?.id !== ins.id) {
    setSnapshot(ins);
    setTyped(typedFrom(ins));
    setDisposition(ins.disposition);
    setReason(ins.disposition_reason ?? "");
  }

  if (!ins) {
    return (
      <Dialog open onClose={onClose} size="lg" title={t("lot.inspections")}>
        <div className="px-5 py-4">{q.error ? <ErrorPanel error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton className="h-24 w-full" />}</div>
      </Dialog>
    );
  }
  const draft = ins.status === "draft";
  // Only what changed goes to the backend (a cleared result removes it).
  const row = (pid: string) => typed[pid] ?? { result: "", remarks: "" };
  const changed = Object.fromEntries(ins.results.filter((r) => row(r.spec_parameter_id).result.trim() !== (r.result ?? "") || row(r.spec_parameter_id).remarks.trim() !== (r.remarks ?? "")).map((r) => [r.spec_parameter_id, row(r.spec_parameter_id)]));
  const had = new Set(ins.results.filter((r) => r.result !== null).map((r) => r.spec_parameter_id));
  const results = resultsBody(changed, had);
  const issue = concessionIssue(ins.outcome, disposition, reason);

  /** Place a requested hold first. A refused inspection edit must never release held stock. */
  const send = async (body: InspectionUpdate, done: string) => {
    setError(null);
    setHoldSaved(false);
    if (body.disposition && tooLong) return;
    try {
      if (body.disposition === "on_hold" && ins.lot_id) {
        if (missingReason || !lot.data || lot.error) return;
        const current = await q.refetch({ throwOnError: true });
        if (current.data?.version !== ins.version) {
          setError(common("errors.precondition_failed"));
          return;
        }
        // A cached hold may have been released in another tab since the drawer opened.
        setCheckingLot(true);
        const latest = await lot.refetch({ throwOnError: true });
        if (!latest.data) return;
        if (latest.data.status !== "on_hold") {
          await updateLot.mutateAsync({ body: { status: "on_hold", hold_reason: reason.trim() }, version: latest.data.version });
        }
        setHoldSaved(true);
      }
      const next = await update.mutateAsync({ body, version: snapshot?.version ?? ins.version });
      setHoldSaved(false);
      setSnapshot(next);
      setTyped(typedFrom(next));
      setDisposition(next.disposition);
      setReason(next.disposition_reason ?? "");
      toast(done, { tone: "ok" });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setCheckingLot(false);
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
              <Button variant="secondary" loading={update.isPending} disabled={!results?.length} onClick={() => results && void send({ results }, t("inspect.resultsSaved"))}>
                {t("inspect.saveResults")}
              </Button>
              <Button variant="primary" loading={update.isPending} disabled={!results} onClick={() => results && void send({ results, status: "completed" }, t("inspect.completed", { ref: ins.ref }))}>
                {t("inspect.complete")}
              </Button>
            </>
          )}
          {canWrite && ins.status === "completed" && (
            <Button variant="primary" loading={checkingLot || update.isPending || updateLot.isPending} disabled={!decision || !!issue || missingReason || tooLong || (holding && (!lot.data || !!lot.error))} onClick={() => decision && void send(decision, t("inspect.dispositionSaved"))}>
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
                <TextInput disabled={update.isPending} error={needsInspectionResult(row(r.spec_parameter_id)) ? t("inspect.resultNeeded") : undefined} label={t("inspect.resultFor", { name: r.parameter })} labelHidden mono value={row(r.spec_parameter_id).result} onChange={(v) => setTyped((p) => ({ ...p, [r.spec_parameter_id]: { ...(p[r.spec_parameter_id] ?? { result: "", remarks: "" }), result: v } }))} />
              ) : (
                <span className="mono tabular text-[13.5px] text-ink">{r.result ? `${r.result}${r.result_unit ? ` ${r.result_unit}` : ""}` : "—"}</span>
              )}
              {draft && canWrite ? (
                <TextInput disabled={update.isPending} label={t("inspect.remarksFor", { name: r.parameter })} labelHidden value={row(r.spec_parameter_id).remarks} onChange={(v) => setTyped((p) => ({ ...p, [r.spec_parameter_id]: { ...(p[r.spec_parameter_id] ?? { result: "", remarks: "" }), remarks: v } }))} />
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
                  disabled={checkingLot || update.isPending}
                  value={disposition ?? ""}
                  placeholder={t("inspect.disposition")}
                  onChange={(v) => setDisposition(v as Disposition)}
                  options={DISPOSITIONS.map((d) => ({ value: d, label: lt(`inspect.dispositions.${d}`) }))}
                />
                <Textarea maxLength={reasonLimit} disabled={checkingLot || update.isPending} label={holding ? t("lot.holdReason") : t("inspect.dispositionReason")} required={holding} optional={!holding && !(disposition === "accepted" && ins.outcome !== "pass")} value={reason} onChange={setReason} error={tooLong ? `${reason.trim().length} / ${reasonLimit}` : missingReason ? t("lot.holdReasonRequired") : issue ? issueText(issue) : undefined} hint={holding ? t("lot.qcBody") : ins.outcome !== "pass" ? t("inspect.concessionHint") : undefined} />
                {holding && lot.error && <ErrorPanel error={lot.error} onRetry={() => void lot.refetch()} />}
              </>
            ) : (
              <p className="m-0 text-[13.5px] text-ink-2">{ins.disposition ? lt(`inspect.dispositions.${ins.disposition}`) : "—"}</p>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {holdSaved && <strong className="block">{t("lot.qcChanged", { status: lt("lotStatus.on_hold") })}</strong>}
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
