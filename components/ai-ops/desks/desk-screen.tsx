"use client";

// Desk page (plan §6.5) — working on, waiting for you, what it did recently, its autonomy, its accuracy, pause/resume.
import Link from "next/link";
import { useMemo } from "react";
import { useAiEnabled } from "@/lib/api/me";
import { useDesk, useDeskAccuracy, useDeskCases, useDeskTurns, type DeskKey } from "@/lib/api/desks";
import { useApprovalQueue } from "@/lib/api/approvals";
import { deskGroupOf, urgencyOf } from "@/lib/api/approvals/logic";
import { useAutomations } from "@/lib/api/automations";
import { buildMatrix } from "@/lib/api/autonomy/logic/matrix";
import { DESK_ACTIONS, DESK_JOBS, RECIPIENT_CLASSES } from "@/lib/api/autonomy/catalogue";
import { formatCountdown } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Button } from "@/components/ui";
import { ErrorPanel } from "@/components/patterns";
import { IconChevronRight, IconLock } from "@/components/ui/icons";
import { AiOffState } from "../ai-off";
import { LevelChip, Panel, RateText, useActor, useAiT, useDeskName } from "../shared";
import { CaseRow, ModeChip, ModeControl, TurnRow } from "./parts";

export function DeskScreen({ desk }: { desk: DeskKey }) {
  const { t, tx } = useAiT();
  const ai = useAiEnabled();
  const actor = useActor();
  const deskName = useDeskName();
  const d = useDesk(ai.enabled ? desk : null);
  const cases = useDeskCases({ desk }, { enabled: ai.enabled });
  const turns = useDeskTurns(ai.enabled ? desk : null);
  const queue = useApprovalQueue({}, { enabled: ai.enabled });
  const automations = useAutomations(ai.enabled);
  const accuracy = useDeskAccuracy(ai.enabled);
  const now = useNow(60_000);
  useBreadcrumb(deskName(desk));
  const waiting = useMemo(() => queue.items.filter((a) => deskGroupOf(a) === desk), [queue.items, desk]);
  const matrix = useMemo(() => buildMatrix(automations.data ?? [], [], { actions: DESK_ACTIONS[desk], columns: RECIPIENT_CLASSES }), [automations.data, desk]);
  const jobs = (accuracy.data?.jobs ?? []).filter((j) => j.job === `${desk}_desk` || (DESK_JOBS[desk] as readonly string[]).includes(j.job));
  const active = cases.items.filter((c) => c.status !== "closed");
  const caseRefs = useMemo(() => new Map(cases.items.map((c) => [c.id, c.subject_ref])), [cases.items]);

  if (!ai.loading && !ai.enabled)
    return (
      <div data-screen="AI-DSK-D">
        <PageHeader title={deskName(desk)} />
        <AiOffState feature={deskName(desk)} reason={ai.reason} manual={t("desks.manualWay")} />
      </div>
    );

  return (
    <div data-screen="AI-DSK-D">
      <PageHeader
        title={deskName(desk)}
        meta={d.data ? (d.data.available ? tx(`modeHints.${d.data.mode}`) : t("desks.notAvailable")) : undefined}
        crumbs={[{ label: t("desks.title"), href: "/ai/desks" }, { label: deskName(desk) }]}
        actions={d.data && (actor.permissions.includes("settings:manage") ? <ModeControl desk={desk} mode={d.data.mode} disabled={!d.data.available} /> : <ModeChip mode={d.data.mode} />)}
      />
      <PageBody>
        {d.data?.mode === "off" && d.data.available && <p className="m-0 rounded-control border border-line bg-subtle px-3 py-2.5 text-[13px] text-ink-3">{t("desks.offNote")}</p>}
        {d.data?.mode === "shadow" && <p className="m-0 rounded-control border border-transparent px-3 py-2.5 text-[13px] text-ink-2 ring-ai">{t("desks.shadowNote")}</p>}
        <div className="grid items-start gap-5 wide:grid-cols-[minmax(0,1fr)_400px]">
          <div className="flex min-w-0 flex-col gap-5">
            <Panel title={t("desks.workingOn")} count={cases.query.isSuccess ? active.length : null} id="working">
              {cases.query.isLoading ? (
                <div className="flex flex-col gap-2 p-4" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="skeleton h-12 rounded" />
                  ))}
                </div>
              ) : cases.query.error && !cases.query.isFetchNextPageError ? (
                <ErrorPanel error={cases.query.error} onRetry={() => cases.query.refetch()} compact />
              ) : !active.length && !cases.hasMore ? (
                <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4" data-empty-cases={d.data?.mode === "off" ? "off" : !d.data ? "none" : "idle"}>
                  {d.data?.mode === "off" ? t("desks.noCasesOff") : !d.data ? t("desks.noCasesNone") : t("desks.noCases")}
                </p>
              ) : (
                <ul className="m-0 list-none divide-y divide-hairline p-0">
                  {active.map((c) => (
                    <CaseRow key={c.id} c={c} />
                  ))}
                </ul>
              )}
              {cases.query.isFetchNextPageError && (
                <ErrorPanel error={cases.query.error} onRetry={() => cases.loadMore()} compact />
              )}
              {cases.hasMore && !cases.query.isFetchNextPageError && (
                <Button variant="ghost" onClick={() => cases.loadMore()} loading={cases.isLoadingMore} className="h-11 w-full">
                  {t("common.loadMore")}
                </Button>
              )}
            </Panel>
            <Panel title={t("desks.recent")} id="recent">
              {turns.query.isLoading ? (
                <div className="skeleton m-4 h-32 rounded" aria-hidden="true" />
              ) : turns.query.error ? (
                <ErrorPanel error={turns.query.error} onRetry={() => turns.query.refetch()} compact />
              ) : !turns.items.length ? (
                <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{t("desks.noTurns")}</p>
              ) : (
                <ul className="m-0 list-none divide-y divide-hairline p-0">
                  {turns.items.slice(0, 12).map((x) => (
                    <TurnRow key={x.id} turn={caseRefs.has(x.case_id) ? { ...x, subject_ref: caseRefs.get(x.case_id) ?? "" } : x} showCase />
                  ))}
                </ul>
              )}
            </Panel>
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            <Panel title={t("desks.waiting")} count={queue.query.isSuccess ? waiting.length : null} id="waiting">
              {!waiting.length ? (
                <p className="m-0 px-4 py-6 text-center text-[13px] text-ink-4">{queue.query.isLoading ? t("common.loading") : t("approvals.empty")}</p>
              ) : (
                <ul className="m-0 list-none divide-y divide-hairline p-0">
                  {waiting.map((a) => {
                    const cd = a.expires_at ? formatCountdown(a.expires_at, now) : null;
                    return (
                      <li key={a.id}>
                        <Link href={`/approvals?id=${a.id}`} className="flex items-start gap-2 px-4 py-2.5 text-inherit hover:bg-subtle hover:text-inherit pointer-coarse:min-h-11">
                          <span className="min-w-0 flex-1 text-[13px] leading-5 text-ink">{a.summary}</span>
                          {cd && <span className={cn("shrink-0 text-[12px] tabular-nums", urgencyOf(a, now) === "now" ? "font-medium text-block-ink" : "text-ink-4")}>{cd.text}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
            <Panel
              title={t("desks.autonomy")}
              id="autonomy"
              actions={
                <Link href="/ai/autonomy" className="hit inline-flex items-center gap-1 text-[12.5px]">
                  {t("desks.changeAutonomy")}
                  <IconChevronRight size={10} className="rtl:-scale-x-100" />
                </Link>
              }
            >
              <ul className="m-0 list-none divide-y divide-hairline p-0">
                {matrix.rows.map((r) => {
                  const used = r.cells.filter((c) => c.policies.length);
                  return (
                    <li key={r.action_type} className="px-4 py-2.5">
                      <div className="text-[13px] font-medium text-ink">{tx(`actions.${r.action_type}`)}</div>
                      {r.never ? (
                        <span className="mt-1 inline-flex items-center gap-1 text-[12px] text-ink-4">
                          <IconLock size={10} />
                          {t("autonomy.locks.never_automatic")}
                        </span>
                      ) : !used.length ? (
                        <span className="mt-1 block text-[12px] text-ink-4">{t("autonomy.notUsed")}</span>
                      ) : (
                        <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-1.5 p-0">
                          {used.map((c) => (
                            <li key={c.recipient_class} className="inline-flex items-center gap-1.5 text-[12px] text-ink-3">
                              {tx(`recipientClasses.${c.recipient_class}`)}
                              <LevelChip level={c.level} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Panel>
            <Panel
              title={t("desks.accuracy")}
              id="accuracy"
              actions={
                <Link href="/ai/accuracy" className="hit inline-flex items-center gap-1 text-[12.5px]">
                  {t("accuracy.open")}
                  <IconChevronRight size={10} className="rtl:-scale-x-100" />
                </Link>
              }
            >
              {accuracy.isLoading ? (
                <div className="skeleton m-4 h-20 rounded" aria-hidden="true" />
              ) : (
                <ul className="m-0 list-none divide-y divide-hairline p-0">
                  {jobs.map((j) => {
                    const metric = j.metrics.approve_as_is ?? j.metrics.shadow_match ?? j.metrics.field_accuracy ?? null;
                    return (
                      <li key={j.job} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                        <span className="min-w-0 flex-1 text-ink-2">{j.job.endsWith("_desk") ? t("accuracy.planner") : tx(`automationNames.${j.job}`)}</span>
                        <ModeChip mode={j.mode} />
                        <RateText rate={metric} compact />
                      </li>
                    );
                  })}
                  {!jobs.length && <li className="px-4 py-6 text-center text-[13px] text-ink-4">{t("common.noData")}</li>}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      </PageBody>
    </div>
  );
}
