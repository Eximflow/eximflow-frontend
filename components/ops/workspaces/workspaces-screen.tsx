"use client";

// OPS-06 Workspaces (platform console): a searchable list of every workspace, filterable by hold; rows open the detail.
/**
 * Name search and the hold filter are query parameters of `GET /ops/v1/workspaces` (search waits for a pause in typing).
 * Names, plan, status, member counts and credits only: the API sends no business records and this screen adds no lookups.
 * One markup for every width: a grid row on desktop, a stacked card on a phone (no horizontal scroll).
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { useOpsWorkspaces } from "@/lib/api/ops/workspaces";
import { HOLD_FILTERS, type OpsWorkspaceRow, type WorkspaceHoldFilter } from "@/lib/api/ops/types";
import { Card, countryName, EmptyState, ErrorState, Segmented, Skeleton, TextInput } from "@/components/ui";
import { CREDIT_TONE, ToneLabel, formatCredits, formatOpsDate } from "../insights/shared";
import { HoldPill, planLabel } from "./controls";

const SEARCH_DELAY_MS = 250;
/** The API's maximum; at early-access scale the list is never cut off. */
const LIST_LIMIT = 500;
const grid = "grid grid-cols-1 gap-x-4 gap-y-1 shell:grid-cols-[minmax(0,2fr)_minmax(0,0.6fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,0.7fr)_minmax(0,1.2fr)] shell:items-center";

export function workspaceHref(id: string): string {
  return `/ops/workspaces/${id}`;
}

export function WorkspacesScreen() {
  const t = useT("ops");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [hold, setHold] = useState<WorkspaceHoldFilter>("any");
  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(id);
  }, [text]);
  const list = useOpsWorkspaces({ hold, limit: LIST_LIMIT, ...(q ? { q } : {}) });
  const filtered = q !== "" || hold !== "any";

  return (
    <div data-screen="OPS-06" className="flex flex-col gap-5">
      <div className="min-w-0">
        <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{t("workspaces.title")}</h1>
        <p className="m-0 mt-1 text-[13.5px] text-ink-3">{t("workspaces.intro")}</p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <TextInput label={t("workspaces.search")} labelHidden type="search" placeholder={t("workspaces.search")} value={text} onChange={setText} clearable maxLength={80} className="w-full sm:max-w-sm" />
        <Segmented<WorkspaceHoldFilter> label={t("workspaces.filter.label")} value={hold} onChange={setHold} items={HOLD_FILTERS.map((h) => ({ key: h, label: t(`workspaces.filter.${h}`) }))} />
      </div>

      {list.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" data-testid="ops-workspaces-loading">
          <Skeleton className="h-[56px]" rounded="card" />
          <Skeleton className="h-[56px]" rounded="card" />
          <Skeleton className="h-[56px]" rounded="card" />
        </div>
      ) : list.isError && !list.data ? (
        <Card>
          <ErrorState title={t("workspaces.error")} error={list.error} onRetry={() => list.refetch()} />
        </Card>
      ) : list.data.length === 0 ? (
        <Card>
          <EmptyState title={filtered ? t("workspaces.emptyFilter") : t("workspaces.empty")} drawing="search" compact />
        </Card>
      ) : (
        <WorkspaceList rows={list.data} refetching={list.isFetching} />
      )}
    </div>
  );
}

/** The column's name beside a value on a phone (the header row is hidden there). */
function Label({ children }: { children: string }) {
  return <span className="me-1.5 text-ink-3 shell:hidden">{children}:</span>;
}

function WorkspaceList({ rows, refetching }: { rows: OpsWorkspaceRow[]; refetching: boolean }) {
  const t = useT("ops");
  return (
    <Card className={cn("overflow-hidden", refetching && "opacity-70")}>
      <div className={cn(grid, "border-b border-hairline bg-subtle px-4 py-2 text-[12.5px] font-medium text-ink-3 max-shell:hidden")} aria-hidden="true">
        <span>{t("workspaces.table.workspace")}</span>
        <span>{t("workspaces.table.country")}</span>
        <span>{t("workspaces.table.plan")}</span>
        <span>{t("workspaces.table.status")}</span>
        <span>{t("workspaces.table.created")}</span>
        <span>{t("workspaces.table.members")}</span>
        <span>{t("workspaces.table.credits")}</span>
      </div>
      <ul className="m-0 list-none p-0" aria-label={t("workspaces.table.label")}>
        {rows.map((r) => (
          <li key={r.tenant_id} data-workspace={r.tenant_id} className="border-b border-hairline last:border-b-0">
            <div className={cn(grid, "px-4 py-3 text-[13px] text-ink-2")}>
              <Link href={workspaceHref(r.tenant_id)} aria-label={t("workspaces.table.open", { name: r.name })} className="inline-flex min-h-11 min-w-0 items-center truncate text-[13.5px] font-medium text-ink hover:text-action-hover hover:underline shell:min-h-0">
                {r.name}
              </Link>
              <span title={countryName(r.country)}>
                <Label>{t("workspaces.table.country")}</Label>
                {r.country}
              </span>
              <span>
                <Label>{t("workspaces.table.plan")}</Label>
                {planLabel(r.plan_code, t("workspaces.noPlan"))}
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                <Label>{t("workspaces.table.status")}</Label>
                <HoldPill hold={r.hold} />
              </span>
              <span className="tabular-nums text-ink-3">
                <Label>{t("workspaces.table.created")}</Label>
                {formatOpsDate(r.created_at)}
              </span>
              <span className="tabular-nums">
                <Label>{t("workspaces.table.members")}</Label>
                {r.members}
              </span>
              <span>
                <Label>{t("workspaces.table.credits")}</Label>
                {r.credits_balance !== null ? <span className="tabular-nums">{t("workspaces.credits.amount", { amount: formatCredits(r.credits_balance) })} · </span> : null}
                <ToneLabel tone={CREDIT_TONE[r.credit_state]}>{t(`insights.credit.state.${r.credit_state}`)}</ToneLabel>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
