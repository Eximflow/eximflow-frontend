"use client";

// OPS-07 Workspace detail (platform console): plan and status, members, credits and AI usage, with suspend / resume, the AI override and the monthly limits.
/**
 * One workspace without its business records (the API sends none). The hold shows with its internal reason; operators
 * get the controls, `reviewer` reads. "Manage credits" opens the credits page of the same workspace (#265).
 * Sections stack on a phone; the members list is a grid on desktop and cards on a phone (no horizontal scroll).
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatDate, formatDecimal } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { isApiError } from "@/lib/api/core/errors";
import { useOpsWorkspace } from "@/lib/api/ops/workspaces";
import type { OpsMember, OpsWorkspaceDetail } from "@/lib/api/ops/types";
import { ButtonLink, Card, countryName, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { ShellIcon } from "@/components/shell/nav-icons";
import { useOperator } from "../operator-gate";
import { CREDIT_TONE, ToneLabel, formatCredits, formatOpsDate, formatUsd } from "../insights/shared";
import { AiOverrideCard, HoldActions, HoldPill, LimitsCard, planLabel } from "./controls";

/** "2026-12" → "December 2026" in the UI language. */
function monthLabel(period: string): string {
  return /^\d{4}-\d{2}$/.test(period) ? formatDate(`${period}-01T00:00:00Z`, { month: "long", year: "numeric" }, "UTC") : period;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function WorkspaceDetailScreen({ workspaceId }: { workspaceId: string }) {
  const t = useT("ops");
  // Workspace ids are UUIDs: anything else is not found (and never sent to the API).
  const validId = UUID.test(workspaceId);
  const q = useOpsWorkspace(workspaceId, { enabled: validId });

  return (
    <div data-screen="OPS-07" className="flex flex-col gap-5">
      <Link href="/ops/workspaces" className="inline-flex h-11 w-fit items-center gap-1 text-[13px] text-action-hover hover:underline shell:h-auto">
        <ShellIcon name="arrowLeft" size={14} aria-hidden="true" />
        {t("workspaces.back")}
      </Link>
      {!validId ? (
        <Card>
          <EmptyState title={t("workspaces.notFound")} drawing="search" />
        </Card>
      ) : q.isPending ? (
        <div className="flex flex-col gap-4" aria-busy="true" data-testid="ops-workspace-detail-loading">
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-[180px]" rounded="card" />
          <Skeleton className="h-[180px]" rounded="card" />
        </div>
      ) : q.isError && !q.data ? (
        <Card>
          {isApiError(q.error, "not_found") ? (
            <EmptyState title={t("workspaces.notFound")} drawing="search" />
          ) : (
            <ErrorState title={t("workspaces.detailError")} error={q.error} onRetry={() => q.refetch()} />
          )}
        </Card>
      ) : (
        <Detail w={q.data} />
      )}
    </div>
  );
}

function Section({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <Card className="flex flex-col gap-3 p-4" data-testid={testId}>
      <h2 className="m-0 text-[15px] font-semibold text-ink">{title}</h2>
      {children}
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12.5px] text-ink-3">{label}</dt>
      <dd className="m-0 mt-0.5 text-[13.5px] text-ink">{children}</dd>
    </div>
  );
}

function Detail({ w }: { w: OpsWorkspaceDetail }) {
  const t = useT("ops");
  const me = useOperator();
  const canEdit = me.role === "operator";
  const plan = planLabel(w.plan_code, t("workspaces.noPlan"));
  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{w.name}</h1>
            <span className="text-[13px] text-ink-3" title={countryName(w.country)}>
              {w.country}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-3" data-testid="ops-workspace-summary">
            <span>{plan}</span>
            <HoldPill hold={w.hold} />
            {w.hold && w.hold_since && <span>{t(`workspaces.holdSince.${w.hold}`, { date: formatOpsDate(w.hold_since) })}</span>}
          </div>
          {w.hold_reason && <p className="m-0 text-[13px] text-ink-2">{t("workspaces.holdReason", { reason: w.hold_reason })}</p>}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <HoldActions workspace={w} />
          </div>
        )}
      </header>

      <Section title={t("workspaces.section.status")} testId="ops-workspace-status">
        <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2 shell:grid-cols-4">
          <Fact label={t("workspaces.status.plan")}>{plan}</Fact>
          <Fact label={t("workspaces.status.state")}>
            <HoldPill hold={w.hold} />
          </Fact>
          <Fact label={t("workspaces.status.country")}>{countryName(w.country)}</Fact>
          <Fact label={t("workspaces.status.created")}>{formatOpsDate(w.created_at)}</Fact>
        </dl>
      </Section>

      <Section title={t("workspaces.section.members")} testId="ops-workspace-members">
        <Members members={w.members_list} />
      </Section>

      <Section title={t("workspaces.section.credits")} testId="ops-workspace-credits">
        <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2 shell:grid-cols-4">
          <Fact label={t("workspaces.credits.balance")}>
            {w.credits_balance !== null ? `${t("workspaces.credits.amount", { amount: formatCredits(w.credits_balance) })} · ` : ""}
            <ToneLabel tone={CREDIT_TONE[w.credit_state]}>{t(`insights.credit.state.${w.credit_state}`)}</ToneLabel>
          </Fact>
          <Fact label={t("workspaces.credits.usedCycle")}>{formatCredits(w.credits_used_cycle)}</Fact>
          {w.open_credit_request_reference && <Fact label={t("workspaces.credits.request")}>{w.open_credit_request_reference}</Fact>}
        </dl>
        <div>
          <ButtonLink href={`/ops/workspaces/${w.tenant_id}/credits`} variant="secondary">
            {t("workspaces.credits.manage")}
          </ButtonLink>
        </div>
      </Section>

      <Section title={t("workspaces.section.usage")} testId="ops-workspace-usage">
        <Usage w={w} />
      </Section>

      <AiOverrideCard tenantId={w.tenant_id} current={w.ai_override} canEdit={canEdit} />
      <LimitsCard tenantId={w.tenant_id} canEdit={canEdit} />
    </>
  );
}

const memberGrid = "grid grid-cols-1 gap-x-4 gap-y-0.5 shell:grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_minmax(0,0.8fr)_minmax(0,1fr)] shell:items-center";

function Members({ members }: { members: OpsMember[] }) {
  const t = useT("ops");
  if (members.length === 0) return <p className="m-0 text-[13.5px] text-ink-3">{t("workspaces.members.none")}</p>;
  return (
    <div>
      <div className={cn(memberGrid, "border-b border-hairline pb-2 text-[12.5px] font-medium text-ink-3 max-shell:hidden")} aria-hidden="true">
        <span>{t("workspaces.members.name")}</span>
        <span>{t("workspaces.members.email")}</span>
        <span>{t("workspaces.members.role")}</span>
        <span>{t("workspaces.members.lastActive")}</span>
      </div>
      <ul className="m-0 flex list-none flex-col p-0" aria-label={t("workspaces.members.label")}>
        {members.map((m) => (
          <li key={m.user_id} data-member={m.user_id} className={cn(memberGrid, "border-b border-hairline py-2.5 text-[13px] text-ink-2 last:border-b-0")}>
            <span className="min-w-0 truncate text-[13.5px] font-medium text-ink">{m.full_name}</span>
            <span className="min-w-0 break-all">{m.email}</span>
            <span>{t(`workspaces.role.${m.role}`)}</span>
            <span className="text-ink-3">
              <span className="shell:hidden">{t("workspaces.members.lastActive")}: </span>
              {m.last_active_at ? formatOpsDate(m.last_active_at) : t("workspaces.members.never")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Usage({ w }: { w: OpsWorkspaceDetail }) {
  const t = useT("ops");
  return (
    <>
      <p className="m-0 text-[12.5px] text-ink-3">{t("workspaces.usage.period", { period: monthLabel(w.usage_period) })}</p>
      {w.usage.length === 0 ? (
        <p className="m-0 text-[13.5px] text-ink-3">{t("workspaces.usage.none")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0" aria-label={t("workspaces.section.usage")}>
          {w.usage.map((u) => (
            <li key={u.meter} data-meter={u.meter} className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-hairline py-2 text-[13px] last:border-b-0">
              <span className="text-ink">{t(`workspace.meterName.${u.meter}`)}</span>
              <span className="tabular-nums text-ink-2">
                {formatDecimal(u.quantity)} · {t("workspaces.credits.amount", { amount: formatCredits(u.credits) })}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-[13.5px]" data-testid="ops-workspace-cost">
        <span className="text-ink-3">{t("workspaces.usage.cost")}</span>
        <span className="font-medium tabular-nums text-ink">{formatUsd(w.cost_usd_mtd)}</span>
      </div>
    </>
  );
}
