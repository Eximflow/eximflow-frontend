"use client";

// TLY-01 read-back: Tally ledgers and stock items EximFlow couldn't match on its own. A finance member links each to a
// party or product (or a renamed Tally name) or ignores it. Unique exact-name matches link on the server, so they never show.
import { useState } from "react";
import type { TallyReview } from "@/lib/api/tally";
import { useResolveTallyReview, useTallyMappings, useTallyReviews } from "@/lib/api/tally/hooks";
import { ErrorPanel } from "@/components/patterns";
import { Button, Switch, useToast } from "@/components/ui";
import { formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Panel, PanelHead, StatusLabel, type Tx } from "@/components/settings/kit";
import { ResolveDialog, useReviewErrorText } from "./resolve-dialog";

export function TallyReviewsPanel({ canWrite }: { canWrite: boolean }) {
  const t = useT("data");
  const [showResolved, setShowResolved] = useState(false);
  const { open, linked, ignored } = useTallyReviews(showResolved);
  const mappings = useTallyMappings();
  const resolve = useResolveTallyReview();
  const toast = useToast();
  const errorText = useReviewErrorText();
  const [linking, setLinking] = useState<TallyReview | null>(null);
  const resolved = [...linked.items, ...ignored.items].sort((a, b) => (b.resolved_at ?? b.created_at).localeCompare(a.resolved_at ?? a.created_at));
  const failed = open.query.error ?? (showResolved ? (linked.query.error ?? ignored.query.error) : null);
  const loading = open.query.isPending || (showResolved && (linked.query.isPending || ignored.query.isPending));
  const ledgerNames = mappings.data?.tally.ledgers ?? [];
  const ignore = async (r: TallyReview) => {
    try {
      await resolve.mutateAsync({ id: r.id, body: { action: "ignore" } });
      toast(t("tally.reviews.ignoredToast"), { tone: "ok" });
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    }
  };
  return (
    <Panel as="section" aria-labelledby="tally-reviews-h" className="min-w-0 overflow-hidden">
      <PanelHead
        title={<span id="tally-reviews-h">{open.query.isSuccess ? t("tally.reviews.title", { count: `${open.items.length}${open.hasMore ? "+" : ""}` }) : t("tally.reviews.heading")}</span>}
        meta={t("tally.reviews.meta")}
        actions={<Switch size="sm" checked={showResolved} onChange={setShowResolved} label={t("tally.reviews.showResolved")} />}
      />
      {failed ? (
        <ErrorPanel error={failed} onRetry={() => [open, linked, ignored].forEach((l) => l.query.error && l.query.refetch())} compact />
      ) : loading ? (
        <div aria-busy="true" className="skeleton m-4 h-24 rounded-control" />
      ) : open.items.length === 0 && (!showResolved || resolved.length === 0) ? (
        <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{t("tally.reviews.empty")}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-hairline p-0">
          {open.items.map((r) => (
            <ReviewRow key={r.id} r={r} canWrite={canWrite} ignoring={resolve.isPending && resolve.variables?.id === r.id} onLink={() => setLinking(r)} onIgnore={() => ignore(r)} />
          ))}
          {showResolved && resolved.map((r) => <ReviewRow key={r.id} r={r} canWrite={false} ignoring={false} onLink={() => undefined} onIgnore={() => undefined} />)}
        </ul>
      )}
      {open.hasMore && (
        <div className="border-t border-line-soft p-3 text-center">
          <Button size="sm" variant="ghost" loading={open.isLoadingMore} onClick={() => open.loadMore()}>
            {t("tally.reviews.more")}
          </Button>
        </div>
      )}
      <ResolveDialog review={linking} ledgerNames={ledgerNames} onClose={() => setLinking(null)} onDone={(message) => toast(message, { tone: "ok" })} />
    </Panel>
  );
}

function ReviewRow({ r, canWrite, ignoring, onLink, onIgnore }: { r: TallyReview; canWrite: boolean; ignoring: boolean; onLink: () => void; onIgnore: () => void }) {
  const t = useT("data");
  const tx = t as unknown as Tx;
  const isOpen = r.status === "open";
  // The latest names from Tally list ledgers only, so a vanished stock item can be ignored but not re-pointed.
  const canLink = !(r.kind === "stock_item" && r.reason === "missing");
  return (
    <li data-testid="tally-review-row" className="grid min-w-0 gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
          <span className="font-medium text-ink">{r.tally_name}</span>
          <StatusLabel tone="neutral">{tx(`tally.reviews.kind.${r.kind}`)}</StatusLabel>
          <StatusLabel tone={r.reason === "missing" ? "warn" : "info"}>{tx(`tally.reviews.reason.${r.reason}`)}</StatusLabel>
          {!isOpen && <StatusLabel tone={r.status === "linked" ? "ok" : "neutral"}>{tx(`tally.reviews.status.${r.status}`)}</StatusLabel>}
        </div>
        <div className="flex flex-wrap gap-x-3 text-[12px] text-ink-4">
          {r.tally_parent && <span>{t("tally.reviews.parent", { group: r.tally_parent })}</span>}
          {r.candidates.length > 0 && <span>{t("tally.reviews.candidateCount", { count: r.candidates.length })}</span>}
          <span>{formatRelative(r.created_at)}</span>
        </div>
        {r.candidates.length > 0 && <p className="m-0 mt-1 text-[12.5px] text-ink-2">{r.candidates.map((c) => c.name).join(" · ")}</p>}
        {isOpen && canWrite && !canLink && <p className="m-0 mt-1 text-[12.5px] text-ink-4">{t("tally.reviews.ignoreOnly")}</p>}
      </div>
      {isOpen && canWrite && (
        <div className="flex flex-wrap gap-2 max-md:[&>button]:flex-1 md:justify-end">
          {canLink && (
            <Button size="sm" variant="secondary" onClick={onLink}>
              {t("tally.reviews.link")}
            </Button>
          )}
          <Button size="sm" variant="ghost" loading={ignoring} onClick={onIgnore}>
            {t("tally.reviews.ignore")}
          </Button>
        </div>
      )}
    </li>
  );
}
