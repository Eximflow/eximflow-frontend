"use client";

// AI-03 Approval detail — what will happen, to whom, why, evidence, risk flags and the policy that routed it here.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { Approval, ApprovalLimits } from "@/lib/api/approvals";
import { allowSimilarPossible, approveBlock, approveLabelKey, limitRefusal, messageOf, reasoningOf, risksOf, routedLevel, scanMessage, undoSecondsFor, undoState } from "@/lib/api/approvals/logic";
import { ratioToPercent } from "@/lib/api/autonomy/logic/decimal";
import { deskOf, type RejectReasonCode } from "@/lib/api/autonomy/catalogue";
import { useAiRun } from "@/lib/api/ai-runs";
import { useReportWrong } from "@/lib/api/approvals/hooks";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { canSeeCosts, type Permission } from "@/lib/permissions";
import { formatDateTime, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { subjectHref } from "@/components/shell/subject-links";
import { AiMark, Confidence, EvidenceLink } from "@/components/ai";
import { Button, Callout, Checkbox, Countdown, Flag, Kbd, MoneyText, RefChip, Tooltip, useToast } from "@/components/ui";
import { IconAlert, IconCheck, IconChevronRight, IconClose, IconEdit, IconFlag, IconLock, IconUndo } from "@/components/ui/icons";
import { ReportWrongDialog } from "./dialogs";
import { Chip, LevelChip, clock, isOwnerOrAdmin, useAiT, useDeskName } from "../shared";
import { DecisionFields, EditDiff, MessagePreview, QuotesTable, type MessageDraft } from "./preview";

export interface Actor {
  id: string | null;
  role: string;
  permissions: readonly string[];
  limit: { amount: string; currency: string } | null;
}

export interface ApprovalDetailProps {
  approval: Approval;
  actor: Actor;
  limits: ApprovalLimits | null;
  aiOn: boolean;
  now: number;
  editing: boolean;
  draft: MessageDraft | null;
  onDraft: (d: MessageDraft) => void;
  onToggleEdit: () => void;
  allowSimilar: boolean;
  onAllowSimilar: (v: boolean) => void;
  onApprove: () => void;
  onReject: () => void;
  onSkip?: () => void;
  onUndo?: () => void;
  approving?: boolean;
  personName: (id: string | null | undefined) => string | null;
  /** Inside the phone drawer: the action bar sticks to the bottom. */
  sheet?: boolean;
  /** Title heading level (h2 in the pane). */
  headingId?: string;
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[140px_1fr] sm:gap-4">
      <div className="text-[12px] font-medium text-ink-4 sm:pt-px">{label}</div>
      <div className="min-w-0 text-[13px] leading-5 text-ink-2">{children}</div>
    </div>
  );
}

export function ApprovalDetail(p: ApprovalDetailProps) {
  const { approval: a, actor, limits, aiOn, now } = p;
  const { t, tx, txOr } = useAiT();
  const deskName = useDeskName();
  const run = useAiRun(aiOn ? a.ai_run_id : null);
  const r = reasoningOf(a.reasoning);
  const msg = messageOf(a.payload);
  const desk = deskOf({ desk: a.desk, automation: a.automation, subject_type: a.subject_type, action_type: a.action_type });
  const limit = limitRefusal(a, { role: actor.role, limit: actor.limit }, limits);
  const rawBlock = approveBlock(a, { now, permissions: actor.permissions, limit });
  // The outbound check's findings block approving until the edit removes them (the server re-scans on approve).
  const editedClean = p.editing && !!p.draft && scanMessage(p.draft.body, { recipientIsBank: a.recipient.effective_class === "bank" }).length === 0 && p.draft.body.trim() !== "";
  const block = rawBlock === "scan_findings" && editedClean ? null : rawBlock;
  const risks = risksOf(a, { limit });
  const pending = a.status === "pending";
  const expired = a.status === "expired" || (pending && !!a.expires_at && Date.parse(a.expires_at) <= now);
  const canDecide = actor.permissions.includes("approvals:decide");
  const conf = ratioToPercent(a.confidence, 2);
  const level = routedLevel(a.route_reason);
  const href = subjectHref(a.subject_type, a.subject_id);
  const showAllowSimilar = aiOn && pending && allowSimilarPossible(a) && isOwnerOrAdmin(actor.role) && !!msg;
  const costsVisible = canSeeCosts(actor.permissions as Permission[]);
  const undo = undoState(a, now);
  const decidedBy = a.decided_by_policy ? t("approvals.byPolicy") : p.personName(a.decided_by);
  const editedBody = a.status === "edited_and_approved" && msg && typeof a.final_payload?.body === "string" ? (a.final_payload.body as string) : null;
  const evidence = r.evidence.map((e) => ({ source_label: e.source_label, document_id: e.document_id ?? (e.message_id ? `msg_${e.message_id}` : undefined), page: e.page, quote: e.quote }));
  const source = desk ? deskName(desk) : a.automation_name;
  const recipient = a.recipient.party_name ?? a.target_system;
  const contacts = a.recipient.contacts.map((c) => c.name).filter(Boolean).join(", ");

  return (
    <article aria-labelledby={p.headingId} className="flex min-h-full flex-col" data-approval={a.id}>
      <div className="flex flex-col gap-4 px-5 pb-5 pt-4 max-md:px-4">
        <header className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-4">
            {aiOn && !a.sent_by_person ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-ink-3">
                <AiMark size={13} />
                {t("approvals.suggestedBy", { source })}
              </span>
            ) : (
              <span className="font-medium text-ink-3">{a.sent_by_person ? t("approvals.draftedByPerson") : source}</span>
            )}
            {aiOn && (
              <Tooltip content={tx(`levelHints.${level}`)}>
                <span tabIndex={0} className="rounded-full">
                  <LevelChip level={level} />
                </span>
              </Tooltip>
            )}
            {aiOn && conf !== null && <Confidence value={conf / 100} />}
          </div>
          <div className="flex items-start gap-3">
            <h2 id={p.headingId} className="m-0 min-w-0 flex-1 text-[17px] font-semibold leading-6 tracking-[-0.01em] text-ink">
              {a.summary}
            </h2>
            {a.money && (
              <span className="shrink-0 pt-0.5">
                {a.action_type === "select_freight_quote" && !costsVisible ? <span className="text-[12px] text-ink-4">{t("approvals.hiddenAmount")}</span> : <MoneyText amount={a.money.amount} currency={a.money.currency} size="lg" />}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] text-ink-3">
            {recipient && (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span className="text-ink-4">{t("approvals.to")}</span>
                {a.recipient_country && <Flag country={a.recipient_country} size={14} />}
                <span className="font-medium text-ink-2">{recipient}</span>
                {contacts && <span className="truncate text-ink-4">· {contacts}</span>}
                {a.channel && <span className="text-ink-4">· {tx(`channels.${a.channel}`)}</span>}
              </span>
            )}
            {a.subject_ref && (href ? <RefChip value={a.subject_ref} href={href} size="sm" /> : <RefChip value={a.subject_ref} size="sm" />)}
            {pending && a.expires_at && !expired && <Countdown to={a.expires_at} className="text-[12px]" />}
          </div>
          {risks.length > 0 && (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={t("approvals.risksLabel")}>
              {risks.map((x) => (
                <li key={x.key}>
                  <Chip tone={x.severity === "block" ? "block" : "warn"} icon={<IconAlert size={11} />}>
                    {txOr(`risks.${x.key}`, x.label)}
                  </Chip>
                </li>
              ))}
            </ul>
          )}
        </header>

        {!pending && <DecidedBanner a={a} decidedBy={decidedBy} undoOpen={undo.open} remaining={undo.remainingMs} onUndo={p.onUndo} canUndo={canDecide} />}
        {!pending && canDecide && isAutomatic(a) && <ReportWrong a={a} />}
        {pending && block && block !== "permission" && (
          <Callout tone={block === "scan_findings" ? "block" : "warn"} title={tx(`approvals.blocks.${block}`)}>
            {tx(`approvals.blockHints.${block}`)}
          </Callout>
        )}

        <div className="flex flex-col gap-3.5">
          {r.trigger && <Section label={t("approvals.trigger")}>{r.trigger}</Section>}
          <Section label={t("approvals.routedBy")}>
            <span className="font-medium text-ink">{txOr(`routeReasons.${a.route_reason}`, a.route_reason_label)}</span>
            {r.reasoning && <span className="block text-ink-3">{r.reasoning}</span>}
          </Section>
          {r.if_approved && <Section label={t("approvals.ifApproved")}>{r.if_approved}</Section>}
        </div>

        {msg && <MessagePreview approval={a} message={msg} editing={p.editing && pending} draft={p.draft} onDraft={p.onDraft} channelLabel={a.channel ? tx(`channels.${a.channel}`) : null} />}
        {a.action_type === "select_freight_quote" && <QuotesTable payload={a.payload} canSeeCosts={costsVisible} />}
        {!msg && a.action_type !== "select_freight_quote" && <DecisionFields payload={a.payload} />}
        {editedBody && msg && <EditDiff before={msg.body} after={editedBody} />}
        {a.status === "rejected" && a.reject_reason && (
          <Section label={t("approvals.rejectedBecause")}>
            <span className="text-ink">{a.reject_reason}</span>
            {a.reject_reason_code && <span className="ms-1.5 text-ink-4">· {tx(`approvals.reasonCodes.${a.reject_reason_code}`)}</span>}
          </Section>
        )}

        {evidence.length > 0 && (
          <div data-evidence>
            <div className="mb-1 text-[12px] font-medium text-ink-4">{t("approvals.evidence")}</div>
            <div className="-mx-2 flex flex-col">
              {evidence.map((e, i) => (
                <EvidenceLink key={i} evidence={e} />
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px]">
          {aiOn && a.ai_run_id && (
            <Link href={`/ai/activity/${a.ai_run_id}`} className="hit inline-flex items-center gap-1">
              {t("approvals.openRun")}
              <IconChevronRight size={11} className="rtl:-scale-x-100" />
            </Link>
          )}
          {aiOn && a.desk_case_id && (
            <Link href={`/ai/desks/cases/${a.desk_case_id}`} className="hit inline-flex items-center gap-1">
              {t("approvals.openPlan")}
              <IconChevronRight size={11} className="rtl:-scale-x-100" />
            </Link>
          )}
        </div>

        {aiOn && a.ai_run_id && (
          <details className="group rounded-control border border-hairline px-3 py-2 text-[12.5px] text-ink-3">
            <summary className="cursor-pointer select-none font-medium text-ink-3 outline-none max-md:py-3 pointer-coarse:py-3 marker:text-ink-5 focus-visible:text-ink">{t("runs.provenance")}</summary>
            <dl className="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-ink-4">{t("runs.model")}</dt>
              <dd className="m-0 mono">{run.data?.model ?? "—"}</dd>
              <dt className="text-ink-4">{t("runs.prompt")}</dt>
              <dd className="m-0 mono">{run.data ? `${run.data.prompt_id} · ${run.data.prompt_version}` : "—"}</dd>
              <dt className="text-ink-4">{t("runs.runId")}</dt>
              <dd className="m-0 mono break-all">{a.ai_run_id}</dd>
            </dl>
          </details>
        )}
      </div>

      {pending && canDecide && (
        <footer className={cn("mt-auto border-t border-hairline bg-panel px-5 py-3 max-md:px-4", p.sheet ? "sticky bottom-0 pb-[max(12px,env(safe-area-inset-bottom))]" : "sticky bottom-0")}>
          {showAllowSimilar && (
            <div className="mb-2.5">
              <Checkbox checked={p.allowSimilar} onChange={p.onAllowSimilar} label={t("approvals.allowSimilar")} description={t("approvals.allowSimilarHint", { name: a.recipient.party_name ?? "" })} />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {block ? (
              <span className="inline-flex min-h-8 items-center gap-1.5 text-[12.5px] font-medium text-ink-3 max-md:w-full">
                <IconLock size={12} />
                {tx(`approvals.blocks.${block}`)}
              </span>
            ) : (
              <Button variant="primary" size={p.sheet ? "lg" : "md"} onClick={p.onApprove} loading={p.approving} icon={<IconCheck size={13} />} className="max-shell:h-11 pointer-coarse:h-11 max-shell:flex-1" data-testid="approve">
                {tx(p.editing ? "approvals.approve.editedSend" : approveLabelKey(a))}
                <Kbd keys="mod+enter" tone="inverse" className="ms-1 max-md:hidden" />
              </Button>
            )}
            {msg && (
              <Button variant="secondary" onClick={p.onToggleEdit} icon={<IconEdit size={13} />} className="max-shell:h-11 pointer-coarse:h-11" aria-pressed={p.editing}>
                {p.editing ? t("approvals.doneEditing") : t("approvals.edit")}
                <Kbd className="ms-1 max-md:hidden">E</Kbd>
              </Button>
            )}
            {p.onSkip && (
              <Button variant="ghost" onClick={p.onSkip} className="max-md:hidden">
                {t("approvals.skip")}
                <Kbd className="ms-1">J</Kbd>
              </Button>
            )}
            <Button variant="ghost" onClick={p.onReject} icon={<IconClose size={12} />} className="ms-auto max-shell:h-11 pointer-coarse:h-11">
              {t("approvals.reject")}
              <Kbd className="ms-1 max-md:hidden">R</Kbd>
            </Button>
          </div>
          {!block && undoSecondsFor(a) > 0 && <p className="m-0 mt-2 text-[12px] text-ink-4">{t("approvals.undoHint")}</p>}
        </footer>
      )}
      {pending && !canDecide && (
        <footer className="mt-auto border-t border-hairline px-5 py-3 text-[12.5px] text-ink-4 max-md:px-4">
          <span className="inline-flex items-center gap-1.5">
            <IconLock size={12} />
            {t("approvals.blocks.permission")}
          </span>
        </footer>
      )}
    </article>
  );
}

/** Sent by a policy with no person involved, and not yet reported (the API refuses anything else with 409 `not_automatic`). */
export function isAutomatic(a: Approval): boolean {
  return a.decided_by_policy && !a.decided_by && !!a.outbox_item_id && !a.reject_reason_code && (a.status === "approved" || a.status === "cancelled");
}

/** "This was wrong" on an automatic item: reason + note; a critical reason lowers the policy to Always ask. */
function ReportWrong({ a }: { a: Approval }) {
  const { t } = useAiT();
  const toast = useToast();
  const errorText = useErrorText();
  const report = useReportWrong();
  const [open, setOpen] = useState(false);
  // 409 not_automatic (or already reported): the action goes away; nothing is shown as an error.
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (gone) return null;
  const submit = async (code: RejectReasonCode, note: string | null) => {
    setError(null);
    try {
      const who = a.recipient.class_label ?? a.recipient.party_name;
      const res = await report.mutateAsync({ outboxItemId: a.outbox_item_id!, reasonCode: code, note });
      setOpen(false);
      setGone(true);
      toast(res.demoted ? (who ? t("approvals.reportWrong.demotedToastTo", { automation: a.automation_name, action: a.action_label, recipient: who }) : t("approvals.reportWrong.demotedToast", { automation: a.automation_name, action: a.action_label })) : t("approvals.reportWrong.reported"), { tone: res.demoted ? "warn" : "ok" });
    } catch (err) {
      if (isApiError(err, "conflict") && err.code === "not_automatic") {
        setOpen(false);
        setGone(true);
      } else if (isApiError(err, "conflict") && err.code === "already_reported") {
        setOpen(false);
        setGone(true);
        toast(errorText(err), { tone: "info" });
      } else if (isApiError(err, "validation")) {
        setError(errorText(err));
      } else {
        toast(errorText(err), { tone: "block" });
      }
    }
  };
  return (
    <div className="flex">
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)} icon={<IconFlag size={12} />} className="max-md:min-h-11">
        {t("approvals.reportWrong.action")}
      </Button>
      <ReportWrongDialog approval={a} open={open} onClose={() => setOpen(false)} onReport={(c, n) => void submit(c, n)} busy={report.isPending} error={error} />
    </div>
  );
}

function DecidedBanner({ a, decidedBy, undoOpen, remaining, onUndo, canUndo }: { a: Approval; decidedBy: string | null; undoOpen: boolean; remaining: number; onUndo?: () => void; canUndo: boolean }) {
  const { t, tx } = useAiT();
  const tone = a.status === "approved" || a.status === "edited_and_approved" ? "ok" : a.status === "rejected" ? "block" : "warn";
  return (
    <div role="status" className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-control border px-3 py-2.5 text-[13px]", tone === "ok" ? "border-ok-line bg-ok-tint" : tone === "block" ? "border-block-line bg-block-tint" : "border-line bg-subtle")}>
      <span className={cn("font-semibold", tone === "ok" ? "text-ok-ink" : tone === "block" ? "text-block-ink" : "text-ink-2")}>{tx(`statuses.${a.status}`)}</span>
      {a.decided_at && (
        <span className="text-ink-3">
          {decidedBy ? t("approvals.decidedByAt", { name: decidedBy, time: formatTime(a.decided_at) }) : formatDateTime(a.decided_at)}
        </span>
      )}
      {undoOpen && (
        <span className="ms-auto inline-flex items-center gap-2">
          <span className="tabular-nums text-ink-2">{t("approvals.undo.sending", { time: clock(remaining) })}</span>
          {canUndo && onUndo && (
            <Button size="sm" variant="secondary" onClick={onUndo} icon={<IconUndo size={12} />}>
              {t("approvals.undo.undo")}
            </Button>
          )}
        </span>
      )}
      {!undoOpen && (a.status === "approved" || a.status === "edited_and_approved") && a.outbox_item_id && <span className="ms-auto text-ok-ink">{t("approvals.undo.sent")}</span>}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-5" aria-hidden="true">
      <div className="skeleton h-4 w-40 rounded" />
      <div className="skeleton h-6 w-4/5 rounded" />
      <div className="skeleton h-4 w-2/3 rounded" />
      <div className="skeleton mt-2 h-24 w-full rounded-control" />
      <div className="skeleton h-40 w-full rounded-control" />
    </div>
  );
}
