"use client";

// OPS-03 Credit requests (platform console): the top-up request queue across workspaces, with Grant and Decline.
/**
 * Open / Granted / Declined are tabs over `GET /ops/v1/credits/requests?status=`; open ones are oldest first. A decision
 * refetches every credits query, so the row moves tabs. The `reviewer` role reads: no Grant / Decline buttons.
 * Below 900 px the table becomes a card list.
 */
import Link from "next/link";
import { useState } from "react";
import { REQUESTS_LIMIT, useCreditRequests } from "@/lib/api/ops/credits";
import { CREDIT_REQUEST_STATUSES, type CreditRequestStatus, type OpsCreditRequest } from "@/lib/api/ops/types";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Button, Card, countryName, EmptyState, ErrorState, Segmented, Skeleton } from "@/components/ui";
import { browserTimeZone, formatCredits, formatOpsDate } from "../insights/shared";
import { useOperator } from "../operator-gate";
import { DeclineDialog, GrantDialog } from "./dialogs";

const when = (iso: string) => formatDateTime(iso, { timeZone: browserTimeZone() });
const workspaceHref = (r: OpsCreditRequest) => `/ops/workspaces/${r.workspace.tenant_id}/credits`;

export function RequestsScreen() {
  const t = useT("ops");
  const me = useOperator();
  const canDecide = me.role === "operator";
  const [status, setStatus] = useState<CreditRequestStatus>("open");
  const list = useCreditRequests(status);
  const open = useCreditRequests("open");
  const [deciding, setDeciding] = useState<{ kind: "grant" | "decline"; row: OpsCreditRequest } | null>(null);

  return (
    <div data-screen="OPS-03" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{t("credits.title")}</h1>
          <p className="m-0 mt-1 text-[13.5px] text-ink-3">{t("credits.intro")}</p>
        </div>
        <Link href="/ops/credits/rates" className="inline-flex h-11 items-center text-[13.5px] text-action-hover hover:underline shell:h-auto">
          {t("credits.ratesLink")}
        </Link>
      </div>

      <Segmented<CreditRequestStatus>
        label={t("credits.tabs.label")}
        value={status}
        onChange={setStatus}
        items={CREDIT_REQUEST_STATUSES.map((s) => ({ key: s, label: t(`credits.tabs.${s}`), count: s === "open" ? open.data?.length : undefined }))}
      />

      {list.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" data-testid="ops-credits-loading">
          <Skeleton className="h-[56px]" rounded="card" />
          <Skeleton className="h-[56px]" rounded="card" />
          <Skeleton className="h-[56px]" rounded="card" />
        </div>
      ) : list.isError && !list.data ? (
        <Card>
          <ErrorState title={t("credits.error")} error={list.error} onRetry={() => list.refetch()} />
        </Card>
      ) : list.data.length === 0 ? (
        <Card>
          <EmptyState title={t(`credits.empty.${status}`)} drawing="chart" compact />
        </Card>
      ) : (
        <RequestsList rows={list.data} status={status} canDecide={canDecide} onDecide={(kind, row) => setDeciding({ kind, row })} />
      )}

      {deciding?.kind === "grant" && <GrantDialog row={deciding.row} onClose={() => setDeciding(null)} />}
      {deciding?.kind === "decline" && <DeclineDialog row={deciding.row} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function RequestsList({ rows, status, canDecide, onDecide }: { rows: OpsCreditRequest[]; status: CreditRequestStatus; canDecide: boolean; onDecide: (kind: "grant" | "decline", row: OpsCreditRequest) => void }) {
  const t = useT("ops");
  const showActions = status === "open" && canDecide;
  const balances = (r: OpsCreditRequest) => t("credits.balances", { then: formatCredits(r.balance_at_request), now: formatCredits(r.balance_now) });
  const actions = (r: OpsCreditRequest) => (
    <span className="flex flex-wrap gap-2">
      <Button size="sm" variant="primary" onClick={() => onDecide("grant", r)} aria-label={t("credits.grant.open", { name: r.workspace.name })}>
        {t("credits.grant.button")}
      </Button>
      <Button size="sm" variant="danger" onClick={() => onDecide("decline", r)} aria-label={t("credits.decline.open", { name: r.workspace.name })}>
        {t("credits.decline.button")}
      </Button>
    </span>
  );
  /** What happened to an answered request. */
  const outcome = (r: OpsCreditRequest): string[] =>
    [
      r.resolved_at ? (r.status === "granted" ? t("credits.outcome.granted", { amount: formatCredits(r.granted_amount), date: formatOpsDate(r.resolved_at) }) : t("credits.outcome.declined", { date: formatOpsDate(r.resolved_at) })) : null,
      r.resolution_note ? t("credits.outcome.note", { note: r.resolution_note }) : null,
    ].filter((x): x is string => x !== null);
  const workspace = (r: OpsCreditRequest) => (
    <Link href={workspaceHref(r)} className="inline-flex min-h-11 items-center font-medium text-ink hover:underline shell:min-h-0">
      {r.workspace.name}
    </Link>
  );
  const country = (r: OpsCreditRequest) => (
    <span className="text-ink-3">{countryName(r.workspace.country)}</span>
  );

  return (
    <div>
      <Card className="overflow-x-auto max-shell:hidden">
        <table className="w-full border-collapse text-[13px]" aria-label={t("credits.table.label")}>
          <thead>
            <tr className="border-b border-hairline bg-subtle text-start">
              {[t("credits.table.reference"), t("credits.table.workspace"), t("credits.table.reason"), t("credits.table.balances"), t("credits.table.requestedBy"), t("credits.table.when"), status === "open" ? (showActions ? t("credits.table.actions") : null) : t("credits.table.resolution")].map(
                (h, i) => (h ? <th key={i} scope="col" className="whitespace-nowrap px-3 py-2 text-start font-medium text-ink-3">{h}</th> : null),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-request={r.id} className="border-b border-hairline align-top last:border-b-0">
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-2">{r.reference}</td>
                <td className="px-3 py-2.5">
                  {workspace(r)}
                  <span className="block text-[12px]">{country(r)}</span>
                </td>
                <td className="max-w-[320px] px-3 py-2.5 text-ink-2">{r.reason}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-2">{balances(r)}</td>
                <td className="px-3 py-2.5 text-ink-2">{r.requested_by_email ?? "—"}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-2">{when(r.created_at)}</td>
                {status !== "open" && (
                  <td className="px-3 py-2.5 text-ink-2">
                    {outcome(r).map((line, i) => (
                      <span key={i} className={i === 0 ? "block" : "block text-[12px] text-ink-3"}>
                        {line}
                      </span>
                    ))}
                  </td>
                )}
                {showActions && <td className="px-3 py-2.5">{actions(r)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <ul className="m-0 flex list-none flex-col gap-3 p-0 shell:hidden" aria-label={t("credits.table.label")}>
        {rows.map((r) => (
          <li key={r.id} data-request={r.id} className="rounded-card border border-hairline bg-panel p-4 shadow-raise">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 break-words">
                {workspace(r)}
                <span className="block text-[12.5px]">{country(r)}</span>
              </span>
              <span className="shrink-0 text-[12.5px] tabular-nums text-ink-3">{r.reference}</span>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-y-1 text-[12.5px] text-ink-2">
              <div className="break-words">{r.reason}</div>
              <div className="tabular-nums">{balances(r)}</div>
              <div className="break-all">{r.requested_by_email ?? "—"}</div>
              <div className="tabular-nums text-ink-3">{when(r.created_at)}</div>
              {status !== "open" && outcome(r).map((line, i) => <div key={i} className="break-words text-ink-3">{line}</div>)}
            </div>
            {showActions && <div className="mt-3">{actions(r)}</div>}
          </li>
        ))}
      </ul>
      {rows.length >= REQUESTS_LIMIT && <p className="m-0 mt-2 text-[12.5px] text-ink-3">{t("credits.showingLatest", { count: rows.length })}</p>}
    </div>
  );
}
