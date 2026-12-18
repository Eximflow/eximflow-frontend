"use client";

// IMX-05 Review tab: what EximFlow proposes, kind by kind. Rows can be opened, accepted, linked, rejected or selected.
import Link from "next/link";
import { useOp } from "@/lib/api/core/hooks";
import { useMemo, useState } from "react";
import { ErrorPanel } from "@/components/patterns";
import { Button, Callout, Checkbox, EmptyState, Segmented, StatusLabel } from "@/components/ui";
import { cn } from "@/lib/cn";
import { formatNumber } from "@/lib/format";
import { useLocale } from "@/lib/i18n";
import {
  MAX_DECIDE,
  PROPOSAL_KINDS,
  proposalName,
  recordHref,
  useOnboardingProposals,
  type OnboardingImport,
  type OnboardingProposal,
  type ProposalKind,
  type ProposalStatus,
} from "@/lib/api/onboarding-import";
import { useOiT } from "../reasons";
import { BulkBar, type BulkOutcome } from "./bulk-bar";
import { ProposalActions, resultErrorText, SourceNote } from "./fields";
import { ProposalSheet } from "./proposal-sheet";

type StatusChoice = ProposalStatus | "all";
const STATUS_CHOICES: readonly StatusChoice[] = ["proposed", "all", "created", "linked", "rejected"];

/** The second line of a row: where the party is, the HS code, the bank, the number format. */
function subtitleOf(p: OnboardingProposal, country: (code: string | undefined) => string | undefined): string {
  const v = p.values;
  if (p.kind === "party") return [v.city, country(v.country)].filter(Boolean).join(", ");
  const parts = p.kind === "product" ? [v.sku, v.hs_code] : p.kind === "company_registration" ? [country(v.country), v.issuer] : p.kind === "company_bank_account" ? [v.bank_name, v.account_number] : [v.template];
  return parts.filter(Boolean).join(" · ");
}

/** A country code as the country's name in the current language (the code itself when it isn't one). */
function useCountryName() {
  const locale = useLocale();
  return useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([locale], { type: "region" });
    } catch {
      names = null;
    }
    return (code: string | undefined) => {
      if (!code) return undefined;
      try {
        return names?.of(code.toUpperCase()) ?? code;
      } catch {
        return code;
      }
    };
  }, [locale]);
}

export function ReviewList({ batch }: { batch: OnboardingImport }) {
  const { tx, has } = useOiT();
  const closed = batch.status === "closed";
  const kinds = useMemo(
    () =>
      PROPOSAL_KINDS.map((k) => {
        const c = batch.proposals_by_kind?.[k];
        return { kind: k, proposed: c?.proposed ?? 0, total: c ? c.proposed + c.created + c.linked + c.rejected : 0 };
      }).filter((k) => k.total > 0),
    [batch.proposals_by_kind],
  );
  const [chosen, setChosen] = useState<ProposalKind | null>(null);
  const kind: ProposalKind | null = kinds.find((k) => k.kind === chosen)?.kind ?? kinds[0]?.kind ?? null;
  const [status, setStatus] = useState<StatusChoice>("proposed");
  const [hasErrors, setHasErrors] = useState(false);
  const [duplicates, setDuplicates] = useState(false);
  const [picked, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState<BulkOutcome | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<OnboardingProposal | null>(null);
  const list = useOnboardingProposals(batch.id, { kind, status: status === "all" ? null : status, hasErrors, duplicates }, kind !== null);
  const items = list.items;
  const live = openId ? items.find((p) => p.id === openId) : null;
  // A concurrent decision removes the open row from the proposed-only list.
  // Reconcile from detail instead of leaving the stale snapshot editable.
  const detached = !!openId && !live && snapshot?.id === openId;
  const detail = useOp("get_onboarding_proposal", {
    path: { onboarding_import_id: batch.id, proposal_id: openId ?? "" },
  }, { enabled: detached, staleTime: 0 });
  const opened = live ?? (detached ? (detail.data ?? snapshot) : null);
  if (live && snapshot !== live) setSnapshot(live);
  // Selection only holds rows that are still waiting for a decision.
  const undecided = useMemo(() => new Set(items.filter((p) => p.status === "proposed").map((p) => p.id)), [items]);
  const selected = useMemo(() => picked.filter((id) => undecided.has(id)), [picked, undecided]);
  const changeFilter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setSelected([]);
    setBulk(null);
    setRowErrors({});
  };
  const selectable = items.filter((p) => p.status === "proposed").map((p) => p.id);
  const allSelected = selectable.length > 0 && selectable.slice(0, MAX_DECIDE).every((id) => selected.includes(id));
  const toggle = (id: string, on: boolean) => setSelected((s) => (on ? (s.includes(id) || s.length >= MAX_DECIDE ? s : [...s, id]) : s.filter((x) => x !== id)));
  const outcome = (o: BulkOutcome) => {
    const byId = new Map(items.map((p) => [p.id, p]));
    const errors: Record<string, string> = {};
    for (const r of o.results) if (r.error) errors[r.id] = resultErrorText(tx, has, r.error, byId.get(r.id)?.kind ?? "party");
    setRowErrors(errors);
    setBulk(o);
    setSelected(o.results.filter((r) => r.error).map((r) => r.id));
  };

  if (kinds.length === 0)
    return (
      <div className="flex flex-col gap-3">
        {closed && <Callout tone="info">{tx("review.errors.onboarding_import_closed")}</Callout>}
        <EmptyState title={tx(batch.reading ? "review.emptyReading" : "review.emptyDone")} drawing="doc" compact>
          {batch.reading ? tx("review.reading") : undefined}
        </EmptyState>
      </div>
    );

  return (
    <div className="flex flex-col gap-3.5">
      {closed && <Callout tone="info">{tx("review.errors.onboarding_import_closed")}</Callout>}
      <Segmented
        label={tx("review.kindsLabel")}
        value={kind ?? kinds[0]!.kind}
        onChange={changeFilter(setChosen)}
        className="self-start"
        items={kinds.map((k) => ({ key: k.kind, label: tx("review.line", { kind: tx(`review.kind.${k.kind}`), count: formatNumber(k.proposed) }) }))}
      />
      <div role="group" aria-label={tx("review.filter.label")} className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-[13px] text-ink-2">
          {tx("review.filter.status")}
          <select
            value={status}
            onChange={(e) => changeFilter(setStatus)(e.target.value as StatusChoice)}
            className="h-8 rounded-control border border-control bg-panel px-2 text-[13px] text-ink shadow-raise touch:h-11 max-md:min-h-11"
          >
            {STATUS_CHOICES.map((s) => (
              <option key={s} value={s}>
                {tx(`review.status.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <Checkbox checked={hasErrors} onChange={changeFilter(setHasErrors)} label={tx("review.filter.errors")} />
        <Checkbox checked={duplicates} onChange={changeFilter(setDuplicates)} label={tx("review.filter.duplicates")} />
      </div>
      {list.query.error ? (
        <ErrorPanel error={list.query.error} onRetry={() => list.query.refetch()} />
      ) : list.query.isPending ? (
        <div className="skeleton h-40 rounded-card" aria-busy="true" aria-label={tx("review.loading")} />
      ) : items.length === 0 ? (
        <EmptyState title={tx(status === "proposed" && !hasErrors && !duplicates ? (batch.reading ? "review.emptyReading" : "review.emptyDone") : "review.emptyFiltered")} drawing="doc" compact />
      ) : (
        <>
          {!closed && selectable.length > 0 && (
            <Checkbox
              checked={allSelected ? true : selected.length > 0 ? "indeterminate" : false}
              onChange={(on) => setSelected(on ? selectable.slice(0, MAX_DECIDE) : [])}
              label={tx("review.bulk.selectAll")}
              className="px-1"
            />
          )}
          <ul aria-label={tx("review.listLabel")} className="m-0 flex list-none flex-col divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-panel p-0 shadow-raise">
            {items.map((p) => (
              <ReviewRow
                key={p.id}
                proposal={p}
                closed={closed}
                selected={selected.includes(p.id)}
                limitReached={selected.length >= MAX_DECIDE}
                failure={rowErrors[p.id]}
                onSelect={(on) => toggle(p.id, on)}
                onOpen={() => {
                  setSnapshot(p);
                  setOpenId(p.id);
                }}
              />
            ))}
          </ul>
          {list.hasMore && (
            <div className="text-center">
              <Button size="sm" variant="ghost" loading={list.isLoadingMore} onClick={() => list.loadMore()}>
                {tx("list.more")}
              </Button>
            </div>
          )}
        </>
      )}
      {!closed && <BulkBar requiresReview={items.some((p) => selected.includes(p.id) && p.source === "ai")} importId={batch.id} ids={selected} summary={bulk} onClear={() => { setSelected([]); setBulk(null); setRowErrors({}); }} onOutcome={outcome} />}
      {opened && <ProposalSheet proposal={opened} closed={closed} refreshing={detached && (!detail.data || detail.isFetching)} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function ReviewRow({ proposal: p, closed, selected, limitReached, failure, onSelect, onOpen }: { proposal: OnboardingProposal; closed: boolean; selected: boolean; limitReached: boolean; failure?: string; onSelect: (on: boolean) => void; onOpen: () => void }) {
  const { tx } = useOiT();
  const [error, setError] = useState<string | null>(null);
  const name = proposalName(p) || tx("review.untitled");
  const country = useCountryName();
  const sub = subtitleOf(p, country);
  const decided = p.status !== "proposed";
  const href = recordHref(p.created_record ?? (p.status === "linked" ? p.duplicate_of : null));
  const blocked = !closed && !decided && !selected && limitReached;
  const shown = error ?? failure ?? null;
  return (
    <li data-testid="review-row" data-id={p.id} data-status={p.status} data-kind={p.kind} className="flex flex-col gap-2 px-4 py-3 md:grid md:grid-cols-[auto_minmax(0,1.6fr)_minmax(0,1fr)] md:items-start md:gap-x-4">
      <span className="flex items-start gap-3 md:contents">
        {!closed && !decided ? (
          <span className="flex min-h-5 items-center md:pt-0.5" title={blocked ? tx("review.bulk.limit") : undefined}>
            <Checkbox checked={selected} onChange={onSelect} disabled={blocked} ariaLabel={tx("review.named.select", { name })} describedBy={blocked ? `limit-${p.id}` : undefined} />
            {blocked && (
              <span id={`limit-${p.id}`} className="sr-only">
                {tx("review.bulk.limit")}
              </span>
            )}
          </span>
        ) : (
          <span className="hidden md:block md:w-4" aria-hidden="true" />
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <button type="button" onClick={onOpen} aria-label={tx("review.named.review", { name })} className="max-w-full self-start truncate text-start text-[14px] font-semibold text-ink hover:underline max-md:min-h-11">
            {name}
          </button>
          {sub && <span className="truncate text-[12.5px] text-ink-3">{sub}</span>}
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
            <span>{tx("review.seen", { count: p.occurrences })}</span>
            <SourceNote proposal={p} />
            {p.errors.length > 0 && <span className="font-medium text-block-ink">{tx("review.errorsCount", { count: p.errors.length })}</span>}
            {p.warnings.length > 0 && <span className="text-warn-ink">{tx("review.warningsCount", { count: p.warnings.length })}</span>}
          </span>
          {p.duplicate_of && !decided && (
            <span className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-2" data-testid="duplicate-note">
              <StatusLabel tone="warn">{tx("review.duplicate")}</StatusLabel>
              {p.duplicate_of.label ? tx("review.alreadyHave", { label: p.duplicate_of.label }) : tx("review.alreadyHaveShort")}
              {recordHref(p.duplicate_of) && (
                <Link href={recordHref(p.duplicate_of)!} className="font-medium text-action hover:underline">
                  {tx("review.openRecord")}
                </Link>
              )}
            </span>
          )}
        </span>
      </span>
      <span className={cn("flex flex-col gap-1.5 md:items-end", !closed && !decided ? "max-md:ps-8" : undefined)}>
        {decided ? (
          <span className="flex flex-wrap items-center gap-2">
            <StatusLabel tone={p.status === "rejected" ? "neutral" : "ok"}>{tx(`review.status.${p.status}`)}</StatusLabel>
            {href && (
              <Link href={href} className="hit-y text-[13px] font-medium text-action hover:underline">
                {tx("review.openRecord")}
              </Link>
            )}
          </span>
        ) : closed ? null : (
          <ProposalActions proposal={p} onError={setError} />
        )}
        {shown && (
          <span role="alert" className="text-[12.5px] text-block-ink">
            {shown}
          </span>
        )}
      </span>
    </li>
  );
}
