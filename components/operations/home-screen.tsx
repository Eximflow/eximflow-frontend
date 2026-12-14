// HOM-01 Operations home · HOM-02 Phone operations (same screen, stacked below 900 px)
"use client";

import { useConfirmCompletion } from "@/components/tasks/confirm-completion";
import Link from "next/link";
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { useShipLabels } from "@/components/shipments/i18n";
import { useT } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";
import { formatClock, formatDateTime, formatDuration, formatLongDate, greeting } from "@/lib/format";
import { getLocaleContext } from "@/lib/locale-context";
import { usePermission } from "@/lib/permissions";
import { useAiEnabled, useMe } from "@/lib/api/me";
import { useShortcut } from "@/components/shell/shortcuts";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { GettingStartedPanel } from "@/components/onboarding/getting-started-panel";
import { useOnboarding } from "@/lib/api/onboarding/hooks";
import { ButtonLink, EmptyState, ErrorState, MoneyText, Ring, Tooltip, useToast } from "@/components/ui";
import { TrackLanes } from "@/components/ui/display";
import { AiMark } from "@/components/ai";
import { IconAlert, IconArrowRight, IconClock, IconLock, IconPlus, IconUpload } from "@/components/ui/icons";
import {
  RISK_TONE,
  cutoffViews,
  documentsReadyPct,
  groupByDue,
  isAiEvent,
  moneyLines,
  nextCutoff,
  receivablesState,
  sortAtRisk,
  taskQuery,
  type OperationsSummary,
} from "@/lib/api/operations";
import { useActivity, useOperationsSummary, useTasks, useToggleTaskDone, useWorkspacePeople } from "@/lib/api/operations/hooks";
import { TaskRow } from "@/components/tasks/task-row";
import { ActivityRow } from "./activity-row";
import { useHomeAttention } from "./attention";
import { HOME_TILE_MIN_H, Tile, TileSkeleton, When, tracksToLanes } from "./shared";

export function HomeScreen() {
  const t = useT("home");
  const qc = useQueryClient();
  const router = useRouter();
  const summary = useOperationsSummary();
  useHomeAttention();
  const ai = useAiEnabled();
  const me = useMe();
  // The getting-started panel and the tiles commit in one frame (#425): hold the tiles until the checklist query has answered too.
  const onboarding = useOnboarding();
  const s = onboarding.isPending ? undefined : summary.data;
  const firstName = (me.data?.full_name ?? "").split(/\s+/)[0];
  const tz = (getLocaleContext().workspaceTimeZone ?? getLocaleContext().timeZone);

  const refresh = () => qc.invalidateQueries({ queryKey: ["operations"] }).then(() => qc.invalidateQueries({ queryKey: ["tasks"] }));
  useShortcut({ id: "home-refresh", keys: "r", group: "general", label: t("shortcuts.refresh"), run: () => void refresh() });
  const canCreate = usePermission("trade:write");
  usePaletteAction(canCreate ? { id: "home-new-shipment", label: t("actions.newShipment"), keywords: t("actions.newShipmentKw"), icon: "plus", run: () => router.push("/shipments?new=1") } : null);

  const empty = s && s.phases.every((p) => p.count === 0) && s.at_risk.count === 0 && s.next_cutoffs.length === 0;

  return (
    <div data-screen="HOM-01" className="flex min-w-0 flex-col">
      <PageHeader
        title={t("title")}
        actions={
          canCreate ? (
            <>
              <ButtonLink href="/settings/data/import?kind=open_shipments&return=/" variant="secondary" icon={<IconUpload size={14} />} className="max-md:hidden">
                {t("actions.import")}
              </ButtonLink>
              <ButtonLink href="/shipments?new=1" variant="primary">
                {t("actions.newShipment")}
              </ButtonLink>
            </>
          ) : null
        }
      />
      <PageBody className="gap-4 md:gap-5">
        <div className="flex animate-up flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <p className="m-0 text-[13px] text-ink-4" suppressHydrationWarning>
              {formatLongDate(new Date(), tz)}
            </p>
            <p className="m-0 mt-1 text-[24px] font-semibold leading-8 tracking-[-0.02em] text-ink md:text-display" suppressHydrationWarning>
              {firstName ? t("greeting", { greeting: greeting(new Date(), tz), name: firstName }) : greeting(new Date(), tz)}
            </p>
          </div>
          {s ? <DecisionsStrip s={s} aiOn={ai.enabled} /> : <div className="h-[52px] w-[min(560px,100%)] max-shell:hidden" aria-hidden="true" />}
        </div>

        {/* #29 ONB-08 */}
        <GettingStartedPanel />

        {summary.isError ? (
          <ErrorState error={summary.error} onRetry={() => summary.refetch()} title={t("errors.summary")} />
        ) : empty ? (
          <FirstRun />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3.5 max-md:contents md:grid-cols-2 wide:grid-cols-3">
              {s ? (
                <>
                  <CutoffTile s={s} />
                  <DocumentsTile s={s} className="max-md:order-4" />
                  <MoneyTile s={s} className="max-md:order-5 md:col-span-2 wide:col-span-1" />
                </>
              ) : (
                <>
                  <TileSkeleton className={HOME_TILE_MIN_H.hero} />
                  <TileSkeleton className={cn(HOME_TILE_MIN_H.hero, "max-md:order-4")} />
                  <TileSkeleton className={cn(HOME_TILE_MIN_H.hero, "max-md:order-5 md:col-span-2 wide:col-span-1")} />
                </>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3.5 max-md:contents wide:grid-cols-3">
              {s ? <AtRiskTile s={s} className="max-md:order-2 wide:col-span-2" /> : <TileSkeleton className={cn(HOME_TILE_MIN_H.risk, "max-md:order-2 wide:col-span-2")} lines={5} />}
              <TasksDueTile className="max-md:order-3" />
            </div>
            <div className="grid grid-cols-1 gap-3.5 max-md:order-6 md:grid-cols-2 wide:grid-cols-3">
              {s ? <PhasesTile s={s} /> : <TileSkeleton className={HOME_TILE_MIN_H.lower} />}
              {ai.enabled && (s ? <AiTile s={s} /> : <TileSkeleton className={HOME_TILE_MIN_H.lower} />)}
              <ActivityTile className={cn(!ai.enabled && "wide:col-span-2")} />
            </div>
          </>
        )}
      </PageBody>
      {s && s.decisions.count > 0 && (
        // HOM-02: the decisions call-to-action stays in reach above the bottom tabs.
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-20 flex justify-center px-4 shell:hidden">
          <Link
            href="/approvals"
            className="press pointer-events-auto flex h-12 w-full max-w-[420px] items-center justify-between gap-3 rounded-full bg-ink px-5 text-[14px] font-medium text-on-ink shadow-overlay hover:text-on-ink"
          >
            <span>{t("decisions.cta", { count: s.decisions.count })}</span>
            <span className="inline-flex items-center gap-1 text-[13px] opacity-80">
              {t("decisions.review")}
              <IconArrowRight size={14} className="rtl:-scale-x-100" />
            </span>
          </Link>
        </div>
      )}
      {s && s.decisions.count > 0 && <div className="h-16 shell:hidden" aria-hidden="true" />}
    </div>
  );
}

/* ------------------------------------------------------------------ hero strip */

function DecisionsStrip({ s, aiOn }: { s: OperationsSummary; aiOn: boolean }) {
  const t = useT("home");
  const showOvernight = aiOn && s.overnight.total > 0;
  return (
    <div className={cn("flex max-w-full items-center gap-3.5 rounded-card py-2.5 pe-2.5 ps-3.5 max-shell:hidden", showOvernight ? "ring-ai shadow-raise" : "border border-hairline bg-panel shadow-raise")}>
      {showOvernight && <AiMark size={20} />}
      <p className="m-0 min-w-0 text-[13.5px] leading-5">
        {showOvernight && (
          <Tooltip content={s.overnight.by_automation.map((a) => t("overnight.by", { name: a.name, count: a.count })).join(" · ")}>
            <strong className="font-semibold text-ink">{t("overnight.done", { count: s.overnight.total })}</strong>
          </Tooltip>
        )}{" "}
        <span className="text-ink-3">
          {s.decisions.count > 0 ? t("decisions.line", { count: s.decisions.count }) : t("decisions.none")}
          {s.decisions.oldest_at && s.decisions.count > 0 && (
            <>
              {" · "}
              <span className="text-ink-4">
                {t("decisions.oldest")} <When at={s.decisions.oldest_at} />
              </span>
            </>
          )}
        </span>
      </p>
      {s.decisions.count > 0 && (
        <ButtonLink href="/approvals" variant="primary" size="sm">
          {t("decisions.review")}
        </ButtonLink>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ cut-offs */

function CutoffTile({ s }: { s: OperationsSummary }) {
  const t = useT("home");
  const labels = useShipLabels();
  const now = useNow(1000);
  const next = nextCutoff(s.next_cutoffs, now);
  const rest = cutoffViews(s.next_cutoffs, now)
    .filter((c) => !c.passed && c !== next && !(next && c.at === next.at && c.ref === next.ref && c.kind === next.kind))
    .slice(0, 2);
  return (
    <Tile title={t("cutoff.title")} aria-label={t("cutoff.title")} delay={1} className={HOME_TILE_MIN_H.hero} aside={next && next.tone === "block" ? <span className="size-2 animate-live rounded-full bg-block" aria-hidden="true" /> : null}>
      {next ? (
        <>
          <div className={cn("mono text-[34px] font-medium leading-[40px] tracking-[-0.02em]", next.tone === "block" ? "text-block-ink" : next.tone === "warn" ? "text-warn-ink" : "text-ink")} suppressHydrationWarning role="timer" aria-label={t("cutoff.left", { label: labels.cutoff(next.kind, next.label), time: formatDuration(next.msLeft) })}>
            {formatClock(next.msLeft)}
          </div>
          <p className="m-0 mt-1 flex flex-wrap items-center gap-x-1.5 text-[13px] text-ink-3">
            <span>{labels.cutoff(next.kind, next.label)}</span>
            <span aria-hidden="true">·</span>
            <Link href={`/shipments/${encodeURIComponent(next.shipment_id)}`} className="mono hit text-[12.5px]">
              {next.ref}
            </Link>
            <span aria-hidden="true">·</span>
            <span className="tabular text-ink-4" suppressHydrationWarning>
              {formatDateTime(next.at, { zone: true })}
            </span>
          </p>
          {rest.length > 0 && (
            <ul className="m-0 mt-3 flex list-none flex-col gap-1.5 border-t border-line-soft p-0 pt-3">
              {rest.map((c) => (
                <li key={`${c.kind}-${c.ref}-${c.at}`} className="flex items-center justify-between gap-3 text-[12.5px]">
                  <Link href={`/shipments/${encodeURIComponent(c.shipment_id)}`} className="inline-flex min-h-6 min-w-0 items-center gap-1.5 flex-wrap break-words text-ink-2 hover:text-action max-md:min-h-11 pointer-coarse:min-h-11">
                    {labels.cutoff(c.kind, c.label)} <span className="mono text-ink-4">{c.ref}</span>
                  </Link>
                  <Tooltip content={formatDateTime(c.at, { zone: true })}>
                    <span className={cn("mono shrink-0", c.tone === "block" ? "text-block-ink" : c.tone === "warn" ? "text-warn-ink" : "text-ink-4")} suppressHydrationWarning>
                      {formatDuration(c.msLeft)}
                    </span>
                  </Tooltip>
                </li>
              ))}
            </ul>
          )}
          <Link href="/calendar?kind=cutoff" className="mt-auto inline-flex items-center gap-1 pt-3 text-[12.5px] font-medium max-md:min-h-11 pointer-coarse:min-h-11">
            {t("cutoff.calendar")}
            <IconArrowRight size={12} className="rtl:-scale-x-100" />
          </Link>
        </>
      ) : (
        <EmptyState compact title={t("cutoff.none")}>{t("cutoff.noneBody")}</EmptyState>
      )}
    </Tile>
  );
}

/* ------------------------------------------------------------------ documents */

function DocumentsTile({ s, className }: { s: OperationsSummary; className?: string }) {
  const t = useT("home");
  const d = s.documents;
  const pct = documentsReadyPct(d);
  const rows: { key: "mismatches" | "awaited" | "inReview" | "ready"; tone: "block" | "warn" | "info" | "ok"; count: number; href: string }[] = [
    { key: "mismatches", tone: "block", count: d.mismatches, href: "/documents?filter=mismatch" },
    { key: "awaited", tone: "warn", count: d.awaited, href: "/documents?filter=awaited" },
    { key: "inReview", tone: "info", count: d.in_review, href: "/documents?filter=in_review" },
    { key: "ready", tone: "ok", count: d.ready, href: "/documents?filter=ready" },
  ];
  const dot = { block: "bg-block", warn: "bg-warn", info: "bg-action", ok: "bg-ok" };
  return (
    <Tile title={t("documents.title")} delay={2} className={cn(HOME_TILE_MIN_H.hero, className)} href="/documents" hrefLabel={t("documents.all")}>
      <div className="flex items-center gap-5">
        <Ring pct={pct} label={t("documents.ringLabel", { pct })} size={84} tone={d.mismatches > 0 ? "warn" : "ok"} />
        <ul className="m-0 flex min-w-0 flex-1 list-none flex-col gap-1 p-0">
          {rows.map((r) => (
            <li key={r.key}>
              <Link href={r.href} className="flex min-h-7 items-center gap-2.5 rounded-chip text-[13px] text-ink-2 hover:text-action max-md:min-h-11 pointer-coarse:min-h-11">
                <span className={cn("size-2 shrink-0 rounded-full", dot[r.tone])} aria-hidden="true" />
                <span className="tabular w-9 shrink-0 font-medium text-ink">{r.count}</span>
                <span className="min-w-0 break-words">{t(`documents.${r.key}`)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {d.mismatches > 0 && (
        <Link href="/documents?filter=mismatch" className="mt-auto inline-flex items-center gap-1 pt-3 text-[12.5px] font-medium max-md:min-h-11 pointer-coarse:min-h-11">
          {t("documents.reviewMismatches", { count: d.mismatches })}
          <IconArrowRight size={12} className="rtl:-scale-x-100" />
        </Link>
      )}
    </Tile>
  );
}

/* ------------------------------------------------------------------ money */

function MoneyTile({ s, className }: { s: OperationsSummary; className?: string }) {
  const t = useT("home");
  const r = s.receivables;
  const state = receivablesState(r);
  const canFinance = usePermission("finance:read");
  const outstanding = moneyLines(r.outstanding);
  const overdue = moneyLines(r.overdue);
  return (
    <Tile title={t("money.title")} delay={3} className={cn(HOME_TILE_MIN_H.hero, className)} href={canFinance ? "/payments" : null} hrefLabel={t("money.all")}>
      {state === "unavailable" ? (
        <p className="m-0 text-[13px] text-ink-3">{r.message || t("money.unavailable")}</p>
      ) : (
        <>
          <p className="eyebrow m-0">{t("money.outstanding")}</p>
          {outstanding.length === 0 ? (
            <p className="m-0 mt-1 text-[13px] text-ink-3">{t("money.nothingOutstanding")}</p>
          ) : (
            <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">
              {outstanding.map((m, i) => (
                <li key={m.currency} className="flex items-baseline justify-between gap-3">
                  {state === "amounts" && m.amount !== null ? (
                    <MoneyText amount={m.amount} currency={m.currency} compact className={cn(i === 0 ? "text-[26px] font-medium leading-8 tracking-[-0.02em]" : "text-[15px]")} />
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-3">
                      <IconLock size={12} />
                      <span className="mono">{m.currency}</span> · {t("money.hidden")}
                    </span>
                  )}
                  <span className="tabular shrink-0 text-[12px] text-ink-4">{t("money.invoices", { count: m.count })}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line-soft pt-3 text-[12.5px]">
            <Link href="/payments/invoices?filter=overdue" className="flex flex-col gap-0.5 rounded-control text-ink-3 hover:text-action max-md:min-h-11 pointer-coarse:min-h-11">
              <span className={cn("font-medium", r.overdue_invoices > 0 ? "text-block-ink" : "text-ink-2")}>{t("money.overdue", { count: r.overdue_invoices })}</span>
              <span className="mono text-[12px] text-ink-4">
                {state === "amounts" ? overdue.map((m) => (m.amount !== null ? <MoneyText key={m.currency} amount={m.amount} currency={m.currency} compact className="me-2 text-[12px]" /> : null)) : t("money.hidden")}
              </span>
            </Link>
            <Link href="/approvals?kind=payment_reminder" className="flex flex-col gap-0.5 rounded-control text-ink-3 hover:text-action max-md:min-h-11 pointer-coarse:min-h-11">
              <span className="font-medium text-ink-2">{t("money.reminders", { count: r.reminders_waiting })}</span>
              <span className="text-[12px] text-ink-4">{t("money.remindersHint")}</span>
            </Link>
            {r.realisation_open > 0 && (
              <Link href="/payments/realisation" className="col-span-2 flex items-center justify-between gap-2 rounded-control text-ink-3 hover:text-action max-md:min-h-11 pointer-coarse:min-h-11">
                <span>{t("money.realisation", { count: r.realisation_open })}</span>
                <IconArrowRight size={12} className="rtl:-scale-x-100" />
              </Link>
            )}
          </div>
        </>
      )}
    </Tile>
  );
}

/* ------------------------------------------------------------------ at risk */

function AtRiskTile({ s, className }: { s: OperationsSummary; className?: string }) {
  const t = useT("home");
  const rows = sortAtRisk(s.at_risk.shipments).slice(0, 4); // the badge and "See all" cover the rest (#425)
  return (
    <Tile
      title={t("atRisk.title")}
      className={cn(HOME_TILE_MIN_H.risk, className)}
      delay={4}
      aside={s.at_risk.count > 0 ? <span className="mono rounded-full bg-canvas px-2 py-0.5 text-[11.5px] text-ink-3">{s.at_risk.count}</span> : null}
      href="/shipments?f=risk:in:blocking,watch&f=status:in:open,on_hold"
      hrefLabel={t("atRisk.all")}
    >
      {rows.length === 0 ? (
        <EmptyState compact drawing="ship" title={t("atRisk.none")}>{t("atRisk.noneBody")}</EmptyState>
      ) : (
        <ul className="-mx-4 m-0 flex list-none flex-col p-0 md:-mx-[18px]">
          {rows.map((r, i) => {
            const tone = RISK_TONE[r.risk_level];
            return (
              <li key={r.id} className="stagger border-t border-line-soft first:border-t-0" style={{ ["--i" as string]: i }}>
                <Link href={`/shipments/${encodeURIComponent(r.id)}`} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 px-4 py-3 text-ink hover:bg-subtle hover:text-ink md:grid-cols-[110px_1fr_220px] md:px-[18px]">
                  <span className="flex items-center gap-2">
                    <span className={cn("size-2 rounded-full", tone === "block" ? "bg-block" : tone === "warn" ? "bg-warn" : "bg-ok")} aria-hidden="true" />
                    <span className="mono text-[13px] font-medium">{r.ref}</span>
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className={cn("text-[12px] font-medium", tone === "block" ? "text-block-ink" : tone === "warn" ? "text-warn-ink" : "text-ok-ink")}>{r.risk_label}</span>
                    <span className="line-clamp-2 text-[13px] text-ink-2 md:truncate">{r.reason ?? t("atRisk.noReason")}</span>
                  </span>
                  <span className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
                    <TrackLanes lanes={tracksToLanes(r.tracks, tone)} compact className="min-w-0 flex-1" />
                    <span className="tabular w-16 shrink-0 text-end text-[12px] text-ink-4" suppressHydrationWarning>
                      {r.etd ? t("atRisk.etd", { date: formatDateTime(r.etd).split(",")[0] }) : t("atRisk.noEtd")}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}

/* ------------------------------------------------------------------ my tasks due */

function TasksDueTile({ className }: { className?: string }) {
  const t = useT("home");
  const now = useNow(30_000);
  const router = useRouter();
  const tz = (getLocaleContext().workspaceTimeZone ?? getLocaleContext().timeZone);
  const canWrite = usePermission("trade:write");
  const toast = useToast();
  const people = useWorkspacePeople();
  // Open tasks assigned to me; the tile shows overdue, today and tomorrow.
  const q = useMemo(() => taskQuery("mine"), []);
  const list = useTasks(q);
  const toggle = useToggleTaskDone();
  const groups = useMemo(() => groupByDue(list.items, now, tz).filter((g) => g.key === "overdue" || g.key === "today" || g.key === "tomorrow"), [list.items, now, tz]);
  const shown = groups.flatMap((g) => g.tasks).slice(0, 4); // capped to fit the tile reserve (#425)
  const total = groups.reduce((n, g) => n + g.tasks.length, 0);

  const confirmCompletion = useConfirmCompletion();
  const complete = (task: (typeof shown)[number]) => {
    if (!confirmCompletion([task])) return;
    toggle.mutate(
      { id: task.id, version: task.version, patch: { status: "done" } },
      {
        onSuccess: (saved) =>
          toast(t("tasks.completed", { title: task.title }), {
            tone: "ok",
            undo: () => toggle.mutate({ id: saved.id, version: saved.version, patch: { status: "open" } }),
          }),
        onError: () => toast(t("tasks.failed"), { tone: "block" }),
      },
    );
  };

  return (
    <Tile
      title={t("tasks.title")}
      delay={5}
      className={cn(HOME_TILE_MIN_H.risk, className)}
      aside={total > 0 ? <span className="mono rounded-full bg-canvas px-2 py-0.5 text-[11.5px] text-ink-3">{total}</span> : null}
      href="/tasks"
      hrefLabel={t("tasks.all")}
    >
      {list.query.isLoading ? (
        <div className="flex flex-col gap-2.5" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="skeleton h-9 w-full" />
          ))}
        </div>
      ) : list.query.isError ? (
        <ErrorState error={list.query.error} onRetry={() => list.query.refetch()} />
      ) : shown.length === 0 ? (
        <EmptyState compact drawing="check" title={t("tasks.none")}>{t("tasks.noneBody")}</EmptyState>
      ) : (
        <div className="-mx-4 flex flex-col md:-mx-[18px]">
          {groups.map((g) => {
            const inGroup = g.tasks.filter((task) => shown.includes(task));
            if (inGroup.length === 0) return null;
            return (
              <section key={g.key} aria-label={t(`tasks.group.${g.key as "overdue" | "today" | "tomorrow"}`)} className="flex flex-col">
                <h3 className={cn("m-0 px-4 pb-1 pt-2.5 text-[11px] font-medium uppercase tracking-[0.06em] md:px-[18px]", g.key === "overdue" ? "text-block-ink" : "text-ink-4")}>
                  {t(`tasks.group.${g.key as "overdue" | "today" | "tomorrow"}`)}
                  <span className="tabular ms-1.5 text-ink-4">{inGroup.length}</span>
                </h3>
                {inGroup.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    people={people.data}
                    now={now}
                    compact
                    swipe
                    readOnly={!canWrite}
                    onToggle={() => complete(task)}
                    onOpen={() => router.push(`/tasks?task=${encodeURIComponent(task.id)}`)}
                  />
                ))}
              </section>
            );
          })}
        </div>
      )}
      {(total > shown.length || canWrite) && (
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-line-soft pt-3 max-md:mt-3">
          {total > shown.length ? (
            <Link href="/tasks" className="text-[12.5px] text-ink-4 hover:text-action max-md:inline-flex max-md:min-h-11 pointer-coarse:min-h-11 max-md:items-center">
              {t("tasks.more", { count: total - shown.length })}
            </Link>
          ) : (
            <span />
          )}
          {canWrite && (
            <Link href="/tasks?new=1" className="inline-flex items-center gap-1.5 rounded-control px-2 py-1 text-[12.5px] font-medium text-ink-3 hover:bg-subtle hover:text-ink max-md:min-h-11 pointer-coarse:min-h-11">
              <IconPlus size={13} />
              {t("tasks.new")}
            </Link>
          )}
        </div>
      )}
    </Tile>
  );
}

/* ------------------------------------------------------------------ phases */

function PhasesTile({ s }: { s: OperationsSummary }) {
  const t = useT("home");
  const labels = useShipLabels();
  const total = s.phases.reduce((n, p) => n + p.count, 0);
  const max = Math.max(1, ...s.phases.map((p) => p.count));
  return (
    <Tile title={t("phases.title")} delay={6} className={HOME_TILE_MIN_H.lower} href="/shipments" hrefLabel={t("phases.all", { count: total })}>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {s.phases.map((p) => (
          <li key={p.phase}>
            <Link href={`/shipments?f=phase:in:${p.phase}&f=status:in:open,on_hold`} className="group/ph grid min-h-7 grid-cols-[110px_1fr_32px] items-center gap-3 rounded-chip text-[12.5px] text-ink-2 hover:text-action max-md:min-h-11 pointer-coarse:min-h-11">
              <span className="min-w-0 break-words">{labels.phase(p.phase, p.label)}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-line-soft" aria-hidden="true">
                <span className={cn("block h-full rounded-full transition-[width] duration-500", p.phase === "on_hold" ? "bg-warn" : "bg-action/70 group-hover/ph:bg-action")} style={{ width: `${(p.count / max) * 100}%` }} />
              </span>
              <span className="tabular text-end font-medium text-ink">{p.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Tile>
  );
}

/* ------------------------------------------------------------------ AI at work */

function AiTile({ s }: { s: OperationsSummary }) {
  const t = useT("home");
  return (
    <Tile
      title={
        <span className="inline-flex items-center gap-1.5">
          <AiMark size={13} />
          {t("ai.title")}
        </span>
      }
      delay={7}
      className={HOME_TILE_MIN_H.lower}
      href="/ai/activity"
      hrefLabel={t("ai.all")}
    >
      {s.ai_feed.length === 0 ? (
        <p className="m-0 text-[13px] text-ink-3">{t("ai.none")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {s.ai_feed.slice(0, 5).map((e) => (
            <li key={e.id} className="flex items-start gap-2 text-[12.5px] leading-[18px]">
              <span className="mt-[5px] size-1.5 shrink-0 rounded-full bg-ok" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-ink-2">{e.line}</span>
              <When at={e.created_at} className="shrink-0 text-[11.5px] text-ink-4" />
            </li>
          ))}
        </ul>
      )}
      {s.overnight.by_automation.length > 0 && (
        <ul aria-label={t("ai.byAutomation")} className="m-0 mt-auto flex list-none flex-wrap gap-1.5 p-0 pt-4">
          {s.overnight.by_automation.map((a) => (
            <li key={a.automation} className="inline-flex items-center gap-1.5 rounded-full border border-line-soft bg-canvas py-0.5 pe-1 ps-2.5 text-[11.5px] text-ink-3">
              {a.name}
              <span className="tabular rounded-full bg-panel px-1.5 text-[11px] font-medium text-ink-2">{a.count}</span>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

/* ------------------------------------------------------------------ recent activity */

function ActivityTile({ className }: { className?: string }) {
  const t = useT("home");
  const ai = useAiEnabled();
  const list = useActivity({}, 12);
  const people = useWorkspacePeople();
  const now = useNow(30_000);
  const items = list.items.filter((e) => ai.enabled || !isAiEvent(e)).slice(0, 6);
  return (
    <Tile title={t("activity.title")} delay={8} className={cn(HOME_TILE_MIN_H.lower, className)} href="/activity" hrefLabel={t("activity.all")}>
      {list.query.isLoading ? (
        <div className="flex flex-col gap-3" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="skeleton h-5 w-full" />
          ))}
        </div>
      ) : list.query.isError ? (
        <ErrorState error={list.query.error} onRetry={() => list.query.refetch()} />
      ) : items.length === 0 ? (
        <p className="m-0 text-[13px] text-ink-3">{t("activity.none")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {items.map((e) => (
            <ActivityRow key={e.id} event={e} people={people.data} now={now} dense />
          ))}
        </ul>
      )}
    </Tile>
  );
}

/* ------------------------------------------------------------------ first run */

function FirstRun() {
  const t = useT("home");
  const canCreate = usePermission("trade:write");
  return (
    <div className="flex flex-col items-center gap-4 rounded-panel border border-hairline bg-panel px-6 py-14 text-center shadow-raise">
      <span className="flex size-12 items-center justify-center rounded-full bg-action-tint text-action">
        <IconClock size={22} />
      </span>
      <div className="flex max-w-[460px] flex-col gap-1.5">
        <h2 className="m-0 text-heading">{t("firstRun.title")}</h2>
        <p className="m-0 text-[13.5px] text-ink-3">{t("firstRun.body")}</p>
      </div>
      {canCreate && (
        <div className="flex flex-wrap justify-center gap-2">
          <ButtonLink href="/shipments?new=1" variant="primary">{t("actions.newShipment")}</ButtonLink>
          <ButtonLink href="/settings/data/import?kind=open_shipments&return=/" variant="secondary" icon={<IconUpload size={14} />}>{t("actions.import")}</ButtonLink>
        </div>
      )}
      <p className="m-0 inline-flex items-center gap-1.5 text-[12px] text-ink-4">
        <IconAlert size={12} />
        {t("firstRun.hint")}
      </p>
    </div>
  );
}
