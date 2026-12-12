"use client";

// Words and small pieces shared by the review list, the proposal sheet and the bulk bar (IMX-05 Review tab).
import { useCallback, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { AiMark, Confidence } from "@/components/ai";
import { usePermissions } from "@/lib/permissions";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { missingAcceptPermission, onboardingImportKeys, proposalName, refreshAfterDecision, SUGGESTION_CODES, useDecideProposal, type OnboardingProposal, type ProposalFieldIssue, type ProposalKind } from "@/lib/api/onboarding-import";
import { useOiT, type OiTx } from "../reasons";

/** The label of a proposal field (the backend sends field names, never words). */
export function useFieldLabel() {
  const { tx, has } = useOiT();
  return useCallback((field: string) => (has(`review.fields.${field}`) ? tx(`review.fields.${field}`) : field), [tx, has]);
}

/** One issue as a sentence: ours for the codes we know, otherwise the backend's own `message`. */
export function useIssueText() {
  const { tx, has } = useOiT();
  return useCallback((i: ProposalFieldIssue) => (has(`review.issue.${i.code}`) ? tx(`review.issue.${i.code}`) : i.message), [tx, has]);
}

/** The sentence for a refused accept/reject/edit/decide: the person's words for each code in the ticket, else the backend's. */
export function useProposalErrorText() {
  const { tx, has } = useOiT();
  const fallback = useErrorText();
  return useCallback(
    (err: unknown): string => {
      if (!isApiError(err)) return fallback(err);
      const code = err.code ?? "";
      if (err.status === 412) return tx("review.errors.changed");
      if (code === "kind_forbidden") {
        const kind = String(err.problem.details?.kind ?? "");
        return has(`review.needs.${kind}`) ? tx(`review.needs.${kind}`) : fallback(err);
      }
      if (code === "proposal_invalid") {
        const list = errorsOf(err);
        return [tx("review.errors.proposal_invalid", { count: list.length || 1 }), list.map((e) => e.message).join(" ")].filter(Boolean).join(": ");
      }
      return has(`review.errors.${code}`) ? tx(`review.errors.${code}`) : fallback(err);
    },
    [tx, has, fallback],
  );
}

/** After a refused write: a finished import or a decided/changed record means the screen is out of date, so reload what the server has. */
export function reconcileAfterError(client: QueryClient, importId: string, err: unknown): void {
  const code = isApiError(err) ? err.code : undefined;
  if (code === "onboarding_import_closed") void client.invalidateQueries({ queryKey: onboardingImportKeys.detail(importId) });
  else if (code === "proposal_decided" || (isApiError(err) && err.status === 412)) void refreshAfterDecision(client, importId, true);
}

/** The `errors[]` of a 422 `proposal_invalid` (or of a bulk result message, which carries only text). */
export function errorsOf(err: unknown): ProposalFieldIssue[] {
  if (!isApiError(err)) return [];
  const list = err.problem.details?.errors;
  return Array.isArray(list) ? (list as ProposalFieldIssue[]) : [];
}

/** The error of one `decide` result as a sentence. */
export function resultErrorText(tx: OiTx, has: (k: string) => boolean, e: { code: string; message: string }, kind: ProposalKind): string {
  if (e.code === "kind_forbidden" && has(`review.needs.${kind}`)) return tx(`review.needs.${kind}`);
  if (e.code !== "proposal_invalid" && has(`review.errors.${e.code}`)) return tx(`review.errors.${e.code}`);
  return e.message;
}

export const isSuggestion = (w: ProposalFieldIssue) => SUGGESTION_CODES.has(w.code);

/** How the record was found: AiMark + confidence for AI readings, a plain line otherwise. */
export function SourceNote({ proposal }: { proposal: Pick<OnboardingProposal, "source" | "confidence"> }) {
  const { tx } = useOiT();
  if (proposal.source === "ai")
    return (
      <span className="inline-flex items-center gap-1.5" data-testid="proposal-source" data-source="ai">
        <AiMark size={13} />
        {proposal.confidence != null && <Confidence value={proposal.confidence} />}
      </span>
    );
  return (
    <span className="text-[12px] text-ink-3" data-testid="proposal-source" data-source={proposal.source}>
      {tx(proposal.source === "tally" ? "review.source.tally" : "review.source.rules")}
    </span>
  );
}

/**
 * Accept / Link / Add as new / Reject for one proposal, with the same words in the row and in the sheet. Accept is
 * disabled with its reason when the person lacks the kind's permission; every refusal is reported through `onError`.
 */
export function ProposalActions({ proposal, onError, onDone, blocked, className, size = "sm" }: { proposal: OnboardingProposal; onError: (message: string | null) => void; onDone?: (next: OnboardingProposal) => void; blocked?: string | null; className?: string; size?: "sm" | "md" }) {
  const { tx } = useOiT();
  const { permissions } = usePermissions();
  const client = useQueryClient();
  const errorText = useProposalErrorText();
  const decide = useDecideProposal();
  const [busy, setBusy] = useState<"accept" | "new" | "reject" | null>(null);
  const missing = missingAcceptPermission(proposal.kind, permissions);
  const name = proposalName(proposal) || tx("review.untitled");
  const reason = blocked ?? (missing ? tx(`review.needs.${proposal.kind}`) : null);
  const run = async (what: "accept" | "new" | "reject") => {
    onError(null);
    setBusy(what);
    try {
      const next = what === "reject" ? await decide.reject(proposal) : await decide.accept(proposal, what === "new");
      onDone?.(next);
    } catch (err) {
      onError(errorText(err));
      reconcileAfterError(client, proposal.onboarding_import_id, err);
    } finally {
      setBusy(null);
    }
  };
  const touch = "max-md:min-h-11";
  const dup = !!proposal.duplicate_of;
  const reasonId = `reason-${proposal.id}`;
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {dup ? (
          <>
            <Button size={size} variant="primary" className={touch} loading={busy === "accept"} disabled={!!reason || busy !== null} aria-describedby={reason ? reasonId : undefined} aria-label={tx("review.named.link", { name })} onClick={() => void run("accept")}>
              {tx("review.action.linkExisting")}
            </Button>
            <Button size={size} variant="secondary" className={touch} loading={busy === "new"} disabled={!!reason || busy !== null} aria-describedby={reason ? reasonId : undefined} aria-label={tx("review.named.addNew", { name })} onClick={() => void run("new")}>
              {tx("review.action.addNew")}
            </Button>
          </>
        ) : (
          <Button size={size} variant="primary" className={touch} loading={busy === "accept"} disabled={!!reason || busy !== null} aria-describedby={reason ? reasonId : undefined} aria-label={tx("review.named.accept", { name })} onClick={() => void run("accept")}>
            {tx("review.action.accept")}
          </Button>
        )}
        <Button size={size} variant="ghost" className={touch} loading={busy === "reject"} disabled={busy !== null} aria-label={tx("review.named.reject", { name })} onClick={() => void run("reject")}>
          {tx("review.action.reject")}
        </Button>
      </div>
      {reason && (
        <span id={reasonId} className="text-[12px] text-ink-3">
          {reason}
        </span>
      )}
    </div>
  );
}
