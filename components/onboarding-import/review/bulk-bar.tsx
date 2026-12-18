"use client";

// Accept or reject the selected proposals in one request (at most 200). The answer lists every id with its new status
// or the error that kept it undecided; failed rows stay selected with their error (the list shows them).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui";
import { useToastOffset } from "@/components/ui/toast";
import { formatNumber } from "@/lib/format";
import { MAX_DECIDE, useDecideMany, type DecideResult, type ProposalDecision } from "@/lib/api/onboarding-import";
import { useOiT } from "../reasons";
import { reconcileAfterError, useProposalErrorText } from "./fields";

export interface BulkOutcome {
  decision: ProposalDecision;
  results: DecideResult[];
}

/** Lifts the toast stack above the sticky bar while the bar is on screen, so toasts never cover its buttons. */
function LiftToasts() {
  useToastOffset("9rem");
  return null;
}

export function BulkBar({ requiresReview, importId, ids, summary, onClear, onOutcome }: { requiresReview?: boolean; importId: string; ids: readonly string[]; summary: BulkOutcome | null; onClear: () => void; onOutcome: (o: BulkOutcome) => void }) {
  const { tx } = useOiT();
  const client = useQueryClient();
  const many = useDecideMany(importId);
  const errorText = useProposalErrorText();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<ProposalDecision | null>(null);
  if (ids.length === 0 && !summary) return null;
  const run = async (decision: ProposalDecision) => {
    setError(null);
    setPending(decision);
    try {
      const res = await many.decide(decision, ids);
      onOutcome({ decision, results: res.results });
    } catch (err) {
      setError(errorText(err));
      reconcileAfterError(client, importId, err);
    } finally {
      setPending(null);
    }
  };
  const failed = summary?.results.filter((r) => r.error).length ?? 0;
  const text = !summary
    ? null
    : summary.decision === "accept"
      ? tx("review.bulk.summaryAccept", {
          created: formatNumber(summary.results.filter((r) => !r.error && r.status === "created").length),
          linked: formatNumber(summary.results.filter((r) => !r.error && r.status === "linked").length),
          failed: formatNumber(failed),
        })
      : tx("review.bulk.summaryReject", { rejected: formatNumber(summary.results.filter((r) => !r.error && r.status === "rejected").length), failed: formatNumber(failed) });
  return (
    <div role="region" aria-label={tx("review.bulk.label")} data-testid="bulk-bar" className="sticky bottom-0 z-[70] -mx-4 flex flex-col gap-2 border-t border-hairline bg-panel px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 shadow-lift md:mx-0 md:rounded-card md:border">
      <LiftToasts />
      {text && (
        <p role="status" data-testid="bulk-summary" className="m-0 text-[13px] font-medium text-ink">
          {text}
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 text-[13px] text-block-ink">
          {error}
        </p>
      )}
      {ids.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-ink-2">{tx("review.bulk.selected", { count: ids.length })}</span>
          {ids.length >= MAX_DECIDE && <span className="text-[12px] text-ink-3">{tx("review.bulk.limit")}</span>}
          <span className="flex-1" />
          {requiresReview && <span role="status">{tx("review.bulk.reviewAI")}</span>}
          <Button size="sm" variant="primary" className="max-md:min-h-11" loading={pending === "accept"} disabled={pending !== null || requiresReview} onClick={() => void run("accept")}>
            {tx("review.bulk.accept")}
          </Button>
          <Button size="sm" variant="secondary" className="max-md:min-h-11" loading={pending === "reject"} disabled={pending !== null} onClick={() => void run("reject")}>
            {tx("review.bulk.reject")}
          </Button>
          <Button size="sm" variant="ghost" className="max-md:min-h-11" disabled={pending !== null} onClick={onClear}>
            {tx("review.bulk.clear")}
          </Button>
        </div>
      )}
    </div>
  );
}
