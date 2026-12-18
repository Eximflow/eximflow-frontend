"use client";

// AI activity — every AI run: what it was for, what came of it, cost and timing. Filters by desk, job, outcome (plan §6.6).
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useAiEnabled } from "@/lib/api/me";
import { jobOptions, needsAttention, outcomeTone, RUN_OUTCOMES, runTotals, useAiRuns, type AiRun, type RunFilters, type RunJob, type RunOutcome } from "@/lib/api/ai-runs";
import { DESK_KEYS, type DeskKey } from "@/lib/api/autonomy/catalogue";
import { formatNumber, formatPercent, formatRelative, formatDateTime } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { ErrorPanel, useMediaQuery } from "@/components/patterns";
import { Button, Select } from "@/components/ui";
import { IconClose, IconFilter } from "@/components/ui/icons";
import { AiOffState } from "../ai-off";
import { Chip, Kpi, useAiT, useMs, usd } from "../shared";

const STATUSES = ["running", "succeeded", "needs_review", "deferred", "failed"] as const;

export function OutcomeChip({ outcome }: { outcome: RunOutcome }) {
  const { tx } = useAiT();
  return <Chip tone={outcomeTone(outcome)}>{tx(`runs.outcomes.${outcome}`)}</Chip>;
}

export function jobLabel(tx: (k: string) => string, job: RunJob): string {
  if (job.endsWith("_desk")) return tx(`runs.deskPlanner.${job.replace(/_desk$/, "")}`);
  return tx(`automationNames.${job}`);
}

export function RunsScreen() {
  const { t, tx } = useAiT();
  const ai = useAiEnabled();
  const params = useSearchParams();
  const router = useRouter();
  const phone = useMediaQuery("(max-width: 899px)");
  const now = useNow(60_000);
  const ms = useMs();
  const desk = (DESK_KEYS as readonly string[]).includes(params.get("desk") ?? "") ? (params.get("desk") as DeskKey) : null;
  const filters: RunFilters = {
    desk,
    job: (params.get("job") as RunJob | null) || null,
    outcome: (params.get("outcome") as RunOutcome | null) || null,
    status: (params.get("status") as RunFilters["status"]) || null,
    mode: (params.get("mode") as RunFilters["mode"]) || null,
    subject_type: params.get("subject_type"),
    subject_id: params.get("subject_id"),
  };
  const attention = params.get("attention") === "1";
  const runs = useAiRuns(filters, { enabled: ai.enabled });
  const items = useMemo(() => (attention ? runs.items.filter(needsAttention) : runs.items), [runs.items, attention]);
  const totals = useMemo(() => runTotals(items), [items]);
  const loading = ai.loading || runs.query.isLoading;
  // The API sends `cost_usd: null` to roles that cannot see costs, so the column and the total follow the data.
  const showCost = items.some((r) => r.cost_usd !== null);
  const set = (k: string, v: string | null) => {
    const url = new URLSearchParams(params.toString());
    if (v) url.set(k, v);
    else url.delete(k);
    if (k === "desk") url.delete("job");
    router.replace(`/ai/activity${url.toString() ? `?${url}` : ""}`, { scroll: false });
  };
  const filtered = Object.values(filters).some(Boolean) || attention;
  const activeSelects = [filters.desk, filters.job, filters.outcome, filters.status, filters.mode].filter(Boolean).length;
  const [filtersOpen, setFiltersOpen] = useState(false);

  if (!ai.loading && !ai.enabled)
    return (
      <div data-screen="AI-RUN">
        <PageHeader title={t("runs.title")} />
        <AiOffState feature={t("runs.title")} reason={ai.reason} />
      </div>
    );

  const any = { value: "", label: t("runs.filters.any") };
  return (
    <div data-screen="AI-RUN">
      <PageHeader title={t("runs.title")} meta={t("runs.subtitle")} />
      <PageBody>
        <div className="flex flex-wrap items-end gap-2" role="group" aria-label={t("runs.filters.label")}>
          <Button variant="secondary" icon={<IconFilter size={13} />} aria-expanded={filtersOpen} aria-controls="run-filters" onClick={() => setFiltersOpen((o) => !o)} className="h-11 md:hidden">
            {t("runs.filters.toggle", { count: activeSelects })}
          </Button>
          <div id="run-filters" className={cn("max-md:order-last max-md:grid max-md:basis-full max-md:grid-cols-2 max-md:gap-2 md:contents", !filtersOpen && "max-md:hidden")}>
            <Select label={t("runs.filters.desk")} size="sm" className="w-[180px] max-md:w-full" value={desk ?? ""} onChange={(v) => set("desk", v || null)} options={[any, ...DESK_KEYS.map((d) => ({ value: d, label: tx(`deskNames.${d}`) }))]} />
            <Select label={t("runs.filters.job")} size="sm" className="w-[200px] max-md:w-full" value={filters.job ?? ""} onChange={(v) => set("job", v || null)} options={[any, ...jobOptions(desk).map((j) => ({ value: j, label: jobLabel(tx, j) }))]} />
            <Select label={t("runs.filters.outcome")} size="sm" className="w-[180px] max-md:w-full" value={filters.outcome ?? ""} onChange={(v) => set("outcome", v || null)} options={[any, ...RUN_OUTCOMES.map((o) => ({ value: o, label: tx(`runs.outcomes.${o}`) }))]} />
            <Select label={t("runs.filters.status")} size="sm" className="w-[160px] max-md:w-full" value={filters.status ?? ""} onChange={(v) => set("status", v || null)} options={[any, ...STATUSES.map((s) => ({ value: s, label: tx(`runs.statuses.${s}`) }))]} />
            <Select label={t("runs.filters.mode")} size="sm" className="w-[150px] max-md:col-span-2 max-md:w-full" value={filters.mode ?? ""} onChange={(v) => set("mode", v || null)} options={[any, { value: "on", label: tx("modes.on") }, { value: "shadow", label: tx("modes.shadow") }]} />
          </div>
          <Button variant={attention ? "primary" : "secondary"} aria-pressed={attention} onClick={() => set("attention", attention ? null : "1")} className="max-md:h-11 pointer-coarse:h-11 md:h-9">
            {t("runs.filters.attention")}
          </Button>
          {filtered && (
            <Button variant="ghost" onClick={() => router.replace("/ai/activity", { scroll: false })} className="max-md:h-11 pointer-coarse:h-11 md:h-9">
              {t("runs.filters.clear")}
            </Button>
          )}
        </div>
        {filters.subject_id && (
          <div className="flex items-center gap-2 text-[13px] text-ink-3">
            {t("runs.forRecord")}
            <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-panel ps-2.5 text-[12.5px]">
              <span className="mono">{items[0]?.subject?.ref ?? filters.subject_id}</span>
              <button type="button" aria-label={t("runs.filters.clearRecord")} onClick={() => {
                const url = new URLSearchParams(params.toString());
                url.delete("subject_type");
                url.delete("subject_id");
                router.replace(`/ai/activity?${url}`, { scroll: false });
              }} className="flex h-full items-center px-2 text-ink-4 hover:text-ink max-md:min-w-11 max-md:justify-center">
                <IconClose size={11} />
              </button>
            </span>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label={t("runs.totals.runs")} value={loading ? "–" : formatNumber(totals.count)} sub={!loading && totals.byOutcome.waiting ? t("runs.totals.waiting", { count: totals.byOutcome.waiting }) : undefined} />
          <Kpi label={t("runs.totals.cost")} value={loading || !items.length ? "–" : totals.costUsd === null ? "—" : usd(totals.costUsd, 2)} sub={!loading && items.length && totals.costUsd === null ? t("runs.totals.costHidden") : t("runs.totals.costSub")} />
          <Kpi label={t("runs.totals.tokens")} value={loading ? "–" : formatNumber(totals.inputTokens + totals.outputTokens)} sub={loading ? undefined : t("runs.totals.tokensSub", { input: formatNumber(totals.inputTokens), output: formatNumber(totals.outputTokens) })} />
          <Kpi label={t("runs.totals.cache")} value={loading ? "–" : formatPercent(totals.cacheShare)} sub={t("runs.totals.cacheSub")} />
        </div>
        <section aria-label={t("runs.title")} className="overflow-hidden rounded-card border border-hairline bg-panel shadow-raise">
          {loading ? (
            <div className="flex flex-col" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex gap-3 border-b border-hairline px-4 py-3.5">
                  <div className="skeleton h-4 w-20 rounded" />
                  <div className="skeleton h-4 flex-1 rounded" />
                </div>
              ))}
            </div>
          ) : runs.query.error ? (
            <ErrorPanel error={runs.query.error} onRetry={() => runs.query.refetch()} />
          ) : !items.length ? (
            <p className="m-0 px-4 py-12 text-center text-[13px] text-ink-4">{filtered ? t("runs.noMatches") : t("runs.empty")}</p>
          ) : phone ? (
            <ul className="m-0 list-none divide-y divide-hairline p-0">
              {items.map((r) => (
                <li key={r.id}>
                  <Link href={`/ai/activity/${r.id}`} className="flex flex-col gap-1.5 px-4 py-3 text-inherit hover:bg-subtle hover:text-inherit" data-run={r.id}>
                    <span className="flex items-center gap-2 text-[12px] text-ink-4">
                      <span className="font-medium text-ink-3">{jobLabel(tx, r.job)}</span>
                      <span className="ms-auto">{formatRelative(r.created_at, now)}</span>
                    </span>
                    <span className="text-[13.5px] leading-5 text-ink">{r.summary}</span>
                    <span className="flex flex-wrap items-center gap-2 text-[12px] text-ink-4">
                      <OutcomeChip outcome={r.outcome} />
                      {r.subject && <span className="mono whitespace-nowrap">{r.subject.ref ?? r.subject.id.slice(-6)}</span>}
                      <span className="ms-auto tabular-nums">{ms(r.latency_ms)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-action" tabIndex={0} role="region" aria-label={t("runs.title")}>
              <table className="w-full border-collapse text-[13px]">
                <thead className="bg-subtle text-[11.5px] text-ink-4">
                  <tr>
                    <th scope="col" className="w-[120px] px-4 py-2 text-start font-medium">{t("runs.cols.when")}</th>
                    <th scope="col" className="w-[190px] px-3 py-2 text-start font-medium">{t("runs.cols.job")}</th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">{t("runs.cols.summary")}</th>
                    <th scope="col" className="w-[150px] px-3 py-2 text-start font-medium">{t("runs.cols.outcome")}</th>
                    {showCost && <th scope="col" className="w-[100px] px-3 py-2 text-end font-medium">{t("runs.cost")}</th>}
                    <th scope="col" className="w-[90px] px-4 py-2 text-end font-medium">{t("runs.cols.duration")}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => (
                    <RunRow key={r.id} r={r} now={now} showCost={showCost} ms={ms} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {runs.hasMore && (
            <div className="border-t border-hairline p-2">
              <Button variant="ghost" className="w-full" onClick={() => runs.loadMore()} loading={runs.isLoadingMore}>
                {t("common.loadMore")}
              </Button>
            </div>
          )}
        </section>
      </PageBody>
    </div>
  );
}

function RunRow({ r, now, showCost, ms }: { r: AiRun; now: number; showCost: boolean; ms: (n: number) => string }) {
  const { tx } = useAiT();
  const router = useRouter();
  const href = `/ai/activity/${r.id}`;
  return (
    <tr className="cursor-pointer border-t border-hairline transition-colors hover:bg-subtle" onClick={() => router.push(href)} data-run={r.id}>
      <td className="px-4 py-2.5 align-top text-[12.5px] tabular-nums text-ink-4" title={formatDateTime(r.created_at)}>
        {formatRelative(r.created_at, now)}
      </td>
      <td className="px-3 py-2.5 align-top">
        <span className="block text-ink-2">{jobLabel(tx, r.job)}</span>
        {r.mode === "shadow" && <span className="text-[11.5px] text-ink-4">{tx("modes.shadow")}</span>}
      </td>
      <td className="px-3 py-2.5 align-top">
        {/* Flex, not inline: the summary and its reference stay apart in either direction, whatever the text's script. */}
        <div className="flex flex-wrap items-baseline gap-x-2">
          <Link href={href} className="hit text-ink hover:text-action" onClick={(e) => e.stopPropagation()}>
            {r.summary}
          </Link>
          {r.subject && <span className="mono whitespace-nowrap text-[11.5px] text-ink-4">{r.subject.ref ?? r.subject.id.slice(-6)}</span>}
        </div>
      </td>
      <td className="px-3 py-2.5 align-top">
        <OutcomeChip outcome={r.outcome} />
        {r.status !== "succeeded" && r.status !== "running" && <span className={cn("ms-1.5 text-[11.5px]", r.status === "failed" ? "text-block-ink" : "text-warn-ink")}>{tx(`runs.statuses.${r.status}`)}</span>}
        {r.status === "running" && <span className="ms-1.5 text-[11.5px] text-action">{tx("runs.statuses.running")}</span>}
      </td>
      {showCost && <td className="px-3 py-2.5 text-end align-top tabular-nums text-ink-3">{r.cost_usd === null ? "—" : usd(r.cost_usd, 4)}</td>}
      <td className="px-4 py-2.5 text-end align-top tabular-nums text-ink-3">{ms(r.latency_ms)}</td>
    </tr>
  );
}
