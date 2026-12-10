"use client";

// AI run detail — provider calls as a waterfall with timings and cost, links to the approval, desk case and documents,
// provenance (plan §6.6). The API sends no raw prompts, outputs, confidence or per-step evidence.
import Link from "next/link";
import { isApiError } from "@/lib/api/core/errors";
import { useAiEnabled } from "@/lib/api/me";
import { isUuid, timeline, useAiRun, type LlmCall } from "@/lib/api/ai-runs";
import { formatDateTime, formatNumber } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { subjectHref } from "@/components/shell/subject-links";
import { ErrorPanel, RecordPageSkeleton } from "@/components/patterns";
import { ButtonLink, RefChip } from "@/components/ui";
import { IconCheckCircle, IconXCircle } from "@/components/ui/icons";
import { AiOffState } from "../ai-off";
import { Chip, Kpi, Panel, useAiT, useDeskName, useMs, usd } from "../shared";
import { OutcomeChip, jobLabel } from "./runs-screen";

const CALL_BAR: Record<LlmCall["status"], string> = { succeeded: "bg-action", failed: "bg-block", refused: "bg-block", invalid: "bg-warn" };

function CallIcon({ s }: { s: LlmCall["status"] }) {
  if (s === "succeeded") return <IconCheckCircle size={13} className="text-ok-ink" />;
  return <IconXCircle size={13} className="text-block-ink" />;
}

export function RunScreen({ id }: { id: string }) {
  const { t, tx } = useAiT();
  const ai = useAiEnabled();
  const deskName = useDeskName();
  const invalidId = !isUuid(id); // the API takes UUIDs only: anything else is not a run
  const run = useAiRun(invalidId ? null : id);
  const ms = useMs();
  const r = run.data;
  useBreadcrumb(r ? jobLabel(tx, r.job) : null);
  if (!ai.loading && !ai.enabled)
    return (
      <div data-screen="AI-RUN-D">
        <PageHeader title={t("runs.detail")} />
        <AiOffState feature={t("runs.title")} reason={ai.reason} />
      </div>
    );
  if (run.isLoading) return <RecordPageSkeleton />;
  if (!r)
    return (
      <div data-screen="AI-RUN-D">
        <PageHeader title={t("runs.detail")} />
        <PageBody>
          {invalidId || isApiError(run.error, "not_found") ? (
            <div className="py-10 text-center">
              <p className="m-0 text-[15px] font-semibold">{t("runs.notFound")}</p>
              <ButtonLink href="/ai/activity" variant="secondary" className="mt-3">
                {t("runs.title")}
              </ButtonLink>
            </div>
          ) : (
            <ErrorPanel error={run.error} onRetry={() => run.refetch()} />
          )}
        </PageBody>
      </div>
    );

  const bars = timeline(r);
  const subjectRef = r.subject ? (r.subject.ref ?? r.subject.id.slice(-6)) : "";
  const costHidden = r.cost_usd === null;
  const subject = r.subject ? subjectHref(r.subject.type, r.subject.id) : null;
  return (
    <div data-screen="AI-RUN-D">
      <PageHeader title={r.summary} crumbs={[{ label: t("runs.title"), href: "/ai/activity" }, { label: jobLabel(tx, r.job) }]} />
      <PageBody width="narrow">
        <section aria-label={t("runs.overview")} className="flex flex-wrap items-center gap-2">
          <OutcomeChip outcome={r.outcome} />
          <Chip tone={r.status === "failed" ? "block" : r.status === "deferred" || r.status === "needs_review" ? "warn" : r.status === "running" ? "info" : "neutral"}>{tx(`runs.statuses.${r.status}`)}</Chip>
          {r.mode === "shadow" && <Chip tone="ai">{tx("modes.shadow")}</Chip>}
          <span className="text-[12.5px] text-ink-4">
            {jobLabel(tx, r.job)}
            {r.desk && ` · ${deskName(r.desk)}`} · {formatDateTime(r.created_at)}
          </span>
          {r.subject && (subject ? <RefChip value={subjectRef} href={subject} size="sm" /> : <RefChip value={subjectRef} size="sm" />)}
          {r.approval_id && (
            <Link href={`/approvals?id=${r.approval_id}`} className="text-[12.5px] font-medium">
              {t("runs.openApproval")}
            </Link>
          )}
          {r.desk_case_id && (
            <Link href={`/ai/desks/cases/${r.desk_case_id}`} className="text-[12.5px] font-medium">
              {t("approvals.openPlan")}
            </Link>
          )}
        </section>
        {(r.reason || r.error) && (
          <p className={cn("m-0 rounded-control border px-3 py-2.5 text-[13px]", r.error ? "border-block-line bg-block-tint text-block-ink" : "border-line bg-subtle text-ink-2")}>{r.error ?? r.reason}</p>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label={t("runs.timing")} value={ms(r.latency_ms)} sub={t("runs.attempts", { count: r.attempts })} />
          <Kpi label={t("runs.cost")} value={r.cost_usd === null ? "—" : usd(r.cost_usd, 4)} sub={costHidden ? t("runs.totals.costHidden") : undefined} />
          <Kpi label={t("runs.tokens")} value={formatNumber(r.input_tokens + r.output_tokens)} sub={t("runs.cached", { pct: r.input_tokens ? Math.round((r.cached_input_tokens / r.input_tokens) * 100) : 0 })} />
          <Kpi label={t("runs.model")} value={r.model ?? "—"} sub={tx(`runs.tiers.${r.tier}`)} />
        </div>
        <Panel title={t("runs.calls")} count={r.calls.length}>
          {bars.length ? (
            <ol className="m-0 list-none divide-y divide-hairline p-0">
              {bars.map((b) => (
                <li key={b.call.id} className="grid gap-x-4 gap-y-1.5 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(160px,280px)]" data-call={b.call.purpose}>
                  <div className="min-w-0">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 shrink-0">
                        <CallIcon s={b.call.status} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mono text-[13px] font-medium text-ink">{b.call.model}</span>
                          <span className="text-[11.5px] text-ink-4">{b.call.provider}</span>
                          <span className="text-[11.5px] text-ink-4">{tx(`runs.purposes.${b.call.purpose}`)}</span>
                          <Chip tone={b.call.status === "succeeded" ? "ok" : "block"} className="h-5">
                            {tx(`runs.callStatuses.${b.call.status}`)}
                          </Chip>
                        </div>
                        <p className="m-0 mt-0.5 text-[12.5px] tabular-nums text-ink-3">
                          {formatNumber(b.call.input_tokens)} / {formatNumber(b.call.output_tokens)} {t("runs.tokens").toLowerCase()}
                          {" · "}
                          {b.call.cost_usd === null ? t("runs.totals.costHidden") : usd(b.call.cost_usd, 4)}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2" aria-label={t("runs.stepTiming", { time: ms(b.durationMs) })}>
                    <div className="relative h-2 flex-1 rounded-full bg-subtle">
                      <span className={cn("absolute inset-y-0 rounded-full", CALL_BAR[b.call.status])} style={{ insetInlineStart: `${b.start * 100}%`, width: `${Math.max(1.5, b.width * 100)}%` }} />
                    </div>
                    <span className="w-16 shrink-0 text-end text-[11.5px] tabular-nums text-ink-4">{ms(b.durationMs)}</span>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="m-0 px-4 py-4 text-[13px] text-ink-4">{t("runs.noCalls")}</p>
          )}
        </Panel>
        {(r.links.documents.length > 0 || r.links.audit_count > 0) && (
          <Panel title={t("runs.links.title")}>
            <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1.5 px-4 py-3 text-[13px]">
              {r.links.documents.map((d, i) => (
                <li key={d}>
                  <Link href={`/documents/${d}`} className="inline-flex min-h-11 items-center font-medium">
                    {t("runs.links.document", { n: i + 1 })}
                  </Link>
                </li>
              ))}
              {r.links.audit_count > 0 && <li className="text-ink-3">{t("runs.links.audit", { count: r.links.audit_count })}</li>}
            </ul>
          </Panel>
        )}
        <details className="rounded-card border border-hairline bg-panel px-4 py-3 text-[12.5px] shadow-raise">
          <summary className="cursor-pointer select-none font-medium text-ink-3 max-md:py-3 pointer-coarse:py-3">{t("runs.provenance")}</summary>
          <dl className="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            <dt className="text-ink-4">{t("runs.model")}</dt>
            <dd className="m-0 mono">{r.model ? `${r.model} (${r.provider})` : "—"}</dd>
            <dt className="text-ink-4">{t("runs.prompt")}</dt>
            <dd className="m-0 mono">{`${r.prompt_id} · ${r.prompt_version}`}</dd>
            <dt className="text-ink-4">{t("runs.task")}</dt>
            <dd className="m-0 mono">{r.task}</dd>
            <dt className="text-ink-4">{t("runs.runId")}</dt>
            <dd className="m-0 mono break-all">{r.id}</dd>
          </dl>
          <p className="m-0 mt-2 text-ink-4">{t("runs.noPrompts")}</p>
        </details>
      </PageBody>
    </div>
  );
}
