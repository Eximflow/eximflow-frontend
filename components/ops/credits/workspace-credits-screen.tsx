"use client";

// OPS-04 Workspace credits (platform console): balance, state, cycle, the latest ledger, and Add / Deduct credits.
/** Amounts as the API sends them. The `reviewer` role reads: no Add / Deduct buttons. Below 900 px the ledger becomes cards. */
import Link from "next/link";
import { useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { LEDGER_LIMIT, useWorkspaceCredits } from "@/lib/api/ops/credits";
import type { OpsCreditAccount, OpsCreditEntry } from "@/lib/api/ops/types";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Button, Card, countryName, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { ShellIcon } from "@/components/shell/nav-icons";
import { CREDIT_TONE, ToneLabel, browserTimeZone, formatCredits } from "../insights/shared";
import { useOperator } from "../operator-gate";
import { ChangeCreditsDialog } from "./dialogs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const when = (iso: string) => formatDateTime(iso, { timeZone: browserTimeZone() });
const signed = (amount: string) => (Number(amount) > 0 ? `+${formatCredits(amount)}` : formatCredits(amount));

export function WorkspaceCreditsScreen({ workspaceId }: { workspaceId: string }) {
  const t = useT("ops");
  const validId = UUID.test(workspaceId);
  const q = useWorkspaceCredits(workspaceId, { enabled: validId });

  return (
    <div data-screen="OPS-04" className="flex flex-col gap-5">
      <Link href="/ops/credits" className="inline-flex h-11 w-fit items-center gap-1 text-[13px] text-action-hover hover:underline shell:h-auto">
        <ShellIcon name="arrowLeft" size={14} aria-hidden="true" />
        {t("credits.workspace.back")}
      </Link>
      {!validId ? (
        <Card>
          <EmptyState title={t("credits.workspace.notFound")} drawing="search" />
        </Card>
      ) : q.isPending ? (
        <div className="flex flex-col gap-4" aria-busy="true" data-testid="ops-credits-loading">
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-[160px]" rounded="card" />
          <Skeleton className="h-[200px]" rounded="card" />
        </div>
      ) : q.isError && !q.data ? (
        <Card>
          {isApiError(q.error, "not_found") ? (
            <EmptyState title={t("credits.workspace.notFound")} drawing="search" />
          ) : (
            <ErrorState title={t("credits.workspace.error")} error={q.error} onRetry={() => q.refetch()} />
          )}
        </Card>
      ) : (
        <Account account={q.data} />
      )}
    </div>
  );
}

function Account({ account }: { account: OpsCreditAccount }) {
  const t = useT("ops");
  const me = useOperator();
  const canChange = me.role === "operator";
  const [changing, setChanging] = useState<"add" | "deduct" | null>(null);
  const { workspace } = account;
  const metered = account.state !== "not_metered" && account.balance !== null;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="m-0 break-words text-[22px] font-semibold tracking-[-0.015em] text-ink">{workspace.name}</h1>
          <p className="m-0 mt-1 text-[13.5px] text-ink-3">
            {t("credits.workspace.title")} · {countryName(workspace.country)}
          </p>
        </div>
        {canChange && (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setChanging("add")}>
              {t("credits.workspace.add")}
            </Button>
            <Button variant="secondary" onClick={() => setChanging("deduct")}>
              {t("credits.workspace.deduct")}
            </Button>
          </div>
        )}
      </div>

      <Card className="p-4" data-testid="ops-credits-summary">
        <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-4 shell:grid-cols-4">
          <Stat label={t("credits.workspace.balance")}>
            <span data-testid="ops-credits-balance" className="text-[22px] font-semibold tabular-nums text-ink">{formatCredits(account.balance)}</span>
          </Stat>
          <Stat label={t("credits.workspace.state")}>
            <ToneLabel tone={CREDIT_TONE[account.state]}>{t(`credits.state.${account.state}`)}</ToneLabel>
          </Stat>
          <Stat label={t("credits.workspace.cycle")}>
            <span className="text-[13.5px] text-ink-2">{account.cycle_started_at ? t("credits.workspace.cycleStarted", { date: when(account.cycle_started_at) }) : "—"}</span>
          </Stat>
          <Stat label={`${t("credits.workspace.credited")} / ${t("credits.workspace.used")}`}>
            <span className="text-[13.5px] tabular-nums text-ink-2">
              {formatCredits(account.cycle_credited)} / {formatCredits(account.used_this_cycle)}
            </span>
          </Stat>
        </dl>
      </Card>

      <section aria-labelledby="ops-credits-ledger" className="flex flex-col gap-2">
        <h2 id="ops-credits-ledger" className="m-0 text-[15px] font-semibold text-ink">
          {t("credits.workspace.ledger")}
        </h2>
        {!metered && account.entries.length === 0 ? (
          <Card>
            <EmptyState title={t("credits.workspace.notMetered")} drawing="chart" compact />
          </Card>
        ) : account.entries.length === 0 ? (
          <Card>
            <EmptyState title={t("credits.workspace.ledgerEmpty")} drawing="chart" compact />
          </Card>
        ) : (
          <Ledger entries={account.entries} />
        )}
      </section>

      {changing && <ChangeCreditsDialog mode={changing} tenantId={workspace.tenant_id} workspaceName={workspace.name} onClose={() => setChanging(null)} />}
    </>
  );
}

function Stat({ label, testId, children }: { label: string; testId?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <dt className="text-[12.5px] text-ink-3">{label}</dt>
      <dd className="m-0 mt-1">{children}</dd>
    </div>
  );
}

function Ledger({ entries }: { entries: OpsCreditEntry[] }) {
  const t = useT("ops");
  const detail = (e: OpsCreditEntry): string =>
    [e.meter ? t(`workspace.meterName.${e.meter}`) : null, e.reason, Number(e.unfunded) > 0 ? t("credits.workspace.unfunded", { amount: formatCredits(e.unfunded) }) : null].filter(Boolean).join(" · ") || "—";
  // the API writes "operator" or "system"; anything else is shown as sent
  const by = (e: OpsCreditEntry) => (e.actor_label === "operator" ? t("credits.workspace.byOperator") : e.actor_label === null || e.actor_label === "system" ? t("credits.workspace.system") : e.actor_label);
  return (
    <div>
      <Card className="overflow-x-auto max-shell:hidden">
        <table className="w-full border-collapse text-[13px]" aria-label={t("credits.workspace.table.label")}>
          <thead>
            <tr className="border-b border-hairline bg-subtle text-start">
              {(["when", "kind", "amount", "balanceAfter", "detail", "by"] as const).map((h) => (
                <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 text-start font-medium text-ink-3">
                  {t(`credits.workspace.table.${h}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id} data-entry={e.id} className="border-b border-hairline align-top last:border-b-0">
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-2">{when(e.created_at)}</td>
                <td className="px-3 py-2.5 text-ink">{t(`credits.workspace.kind.${e.kind}`)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink">{signed(e.amount)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-2">{formatCredits(e.balance_after)}</td>
                <td className="max-w-[320px] px-3 py-2.5 text-ink-2">{detail(e)}</td>
                <td className="px-3 py-2.5 text-ink-2">{by(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <ul className="m-0 flex list-none flex-col gap-3 p-0 shell:hidden" aria-label={t("credits.workspace.table.label")}>
        {entries.map((e) => (
          <li key={e.id} data-entry={e.id} className="rounded-card border border-hairline bg-panel p-4 shadow-raise">
            <div className="flex items-start justify-between gap-3">
              <span className="font-medium text-ink">{t(`credits.workspace.kind.${e.kind}`)}</span>
              <span className="tabular-nums text-ink">{signed(e.amount)}</span>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-y-1 text-[12.5px] text-ink-2">
              <div className="break-words">{detail(e)}</div>
              <div className="tabular-nums">
                {t("credits.workspace.table.balanceAfter")}: {formatCredits(e.balance_after)}
              </div>
              <div className="tabular-nums text-ink-3">
                {when(e.created_at)} · {by(e)}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {entries.length >= LEDGER_LIMIT && <p className="m-0 mt-2 text-[12.5px] text-ink-3">{t("credits.showingLatest", { count: entries.length })}</p>}
    </div>
  );
}
