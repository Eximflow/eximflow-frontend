"use client";

// AI-11 Desk case view — a desk's plan over one record: steps and their state, what each waits for, turns, budget.
import Link from "next/link";
import { useMemo, useState } from "react";
import { ApiError, isApiError, isConflictError } from "@/lib/api/core/errors";
import { useAiEnabled } from "@/lib/api/me";
import { canPauseCase, canResumeCase, orderItems, planProgress, useCaseTurns, useDesk, useDeskCase, usePauseCase, useResumeCase, useWakeCase, wakeRefusal } from "@/lib/api/desks";
import { useApproval } from "@/lib/api/approvals";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { subjectHref } from "@/components/shell/subject-links";
import { ErrorPanel, RecordPageSkeleton } from "@/components/patterns";
import { AiMark } from "@/components/ai";
import { Button, ButtonLink, RefChip, useToast } from "@/components/ui";
import { IconBolt, IconChevronRight, IconPause, IconPlay } from "@/components/ui/icons";
import { AiOffState } from "../ai-off";
import { Chip, Panel, useActor, useAiT, useDeskName } from "../shared";
import { BudgetMeter, ModeChip, PlanItemRow, PlanMeter, RefusalTip, TurnRow } from "./parts";

/** The step's approval, inline (AI-03 mini card). */
function StepApproval({ id }: { id: string }) {
  const { t, tx } = useAiT();
  const q = useApproval(id);
  const a = q.data;
  if (!a) return q.isLoading ? <div className="skeleton mt-2 h-12 rounded-control" aria-hidden="true" /> : null;
  return (
    <Link href={`/approvals?id=${a.id}`} className="mt-2 flex items-center gap-2.5 rounded-control border border-hairline bg-subtle px-3 py-2 text-inherit transition-colors hover:border-line hover:text-inherit" data-step-approval={a.id}>
      <AiMark size={13} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block text-[12.5px] font-medium text-ink">{a.summary}</span>
        <span className="block text-[11.5px] text-ink-4">{tx(`statuses.${a.status}`)}</span>
      </span>
      <span className="shrink-0 text-[12px] font-medium text-action max-md:hidden">{a.status === "pending" ? t("approvals.openToDecide") : t("common.open")}</span>
      <IconChevronRight size={11} className="shrink-0 text-ink-5 rtl:-scale-x-100" />
    </Link>
  );
}

export function CaseScreen({ id }: { id: string }) {
  const { t, tx } = useAiT();
  const ai = useAiEnabled();
  const actor = useActor();
  const deskName = useDeskName();
  const c = useDeskCase(id);
  const desk = useDesk(c.data?.desk ?? null);
  const turns = useCaseTurns(id);
  const pause = usePauseCase();
  const resume = useResumeCase();
  const wake = useWakeCase();
  const toast = useToast();
  const errorText = useErrorText();
  const now = useNow(30_000);
  // A 409 ai_feature_disabled on wake: the desk is off whatever the (still mocked) desk list says; say so inline, no toast.
  const [aiOff, setAiOff] = useState(false);
  useBreadcrumb(c.data ? `${c.data.subject_ref || t("desks.linkHidden")} · ${deskName(c.data.desk)}` : null);
  const items = useMemo(() => orderItems(c.data?.open_items ?? []), [c.data]);

  if (c.isLoading) return <RecordPageSkeleton />;
  if (c.error || !c.data)
    return (
      <div data-screen="AI-11">
        <PageHeader title={t("desks.caseTitle")} />
        <PageBody>
          {isApiError(c.error, "not_found") ? (
            <div className="py-10 text-center">
              <p className="m-0 text-[15px] font-semibold">{t("desks.caseNotFound")}</p>
              <ButtonLink href="/ai/desks" variant="secondary" className="mt-3">
                {t("desks.title")}
              </ButtonLink>
            </div>
          ) : (
            <ErrorPanel error={c.error} onRetry={() => c.refetch()} />
          )}
        </PageBody>
      </div>
    );

  const k = c.data;
  const mode = aiOff ? "off" : (desk.data?.mode ?? "on");
  const refusal = wakeRefusal(k, mode);
  const p = planProgress(k.open_items);
  const canAct = actor.permissions.includes("trade:write");
  const href = subjectHref(k.subject_type, k.subject_id);
  // 412: someone changed the case first (the hook refetches it); the desk off: say how to turn it on, not an error.
  const onErr = (e: unknown) => {
    if (isConflictError(e) || (e instanceof ApiError && e.kind === "precondition_failed")) toast(t("desks.caseChanged"), { tone: "warn" });
    else if (e instanceof ApiError && e.kind === "ai_disabled") setAiOff(true);
    else toast(errorText(e), { tone: "block" });
  };

  if (!ai.loading && !ai.enabled)
    return (
      <div data-screen="AI-11">
        <PageHeader title={k.subject_ref || t("desks.linkHidden")} />
        <AiOffState feature={deskName(k.desk)} reason={ai.reason} manual={t("desks.manualWay")} links={href && k.subject_ref ? [{ href, label: k.subject_ref }] : []} />
      </div>
    );

  return (
    <div data-screen="AI-11">
      <PageHeader
        title={t("desks.caseHeading", { ref: k.subject_ref || t("desks.linkHidden"), desk: deskName(k.desk) })}
        crumbs={[{ label: t("desks.title"), href: "/ai/desks" }, { label: deskName(k.desk), href: `/ai/desks/${k.desk}` }, { label: k.subject_ref || t("desks.linkHidden"), mono: !!k.subject_ref }]}
        actions={
          canAct && (
            <>
              {canPauseCase(k) && (
                <Button variant="secondary" icon={<IconPause size={13} />} loading={pause.isPending} onClick={() => pause.mutate(k, { onSuccess: () => toast(t("desks.pausedToast"), { tone: "info" }), onError: onErr })}>
                  {t("desks.pause")}
                </Button>
              )}
              {canResumeCase(k) && (
                <Button variant="secondary" icon={<IconPlay size={13} />} loading={resume.isPending} onClick={() => resume.mutate(k, { onSuccess: () => toast(t("desks.resumedToast"), { tone: "ok" }), onError: onErr })}>
                  {t("desks.resume")}
                </Button>
              )}
              <RefusalTip text={refusal ? tx(`desks.wakeRefusals.${refusal}`) : null}>
                <Button variant="primary" icon={<IconBolt size={13} />} aria-disabled={!!refusal || undefined} loading={wake.isPending} onClick={() => (refusal ? toast(tx(`desks.wakeRefusals.${refusal}`), { tone: "warn" }) : wake.mutate(k.id, { onSuccess: () => toast(mode === "shadow" ? t("desks.ranShadow") : t("desks.ran"), { tone: "ok" }), onError: onErr }))} data-testid="run-now">
                  {t("desks.runNow")}
                </Button>
              </RefusalTip>
            </>
          )
        }
      />
      <PageBody>
        <section aria-label={t("desks.caseSummary")} className="flex flex-col gap-3 rounded-card border border-hairline bg-panel px-4 py-3.5 shadow-raise">
          <div className="flex flex-wrap items-center gap-2">
            {k.subject_ref ? (href ? <RefChip value={k.subject_ref} href={href} /> : <RefChip value={k.subject_ref} />) : <span className="text-[12.5px] text-ink-4" data-link-hidden>{t("desks.linkHidden")}</span>}
            {k.subject_label && <span className="min-w-0 text-[14px] font-medium text-ink max-md:order-last max-md:basis-full">{k.subject_label}</span>}
            <span className="ms-auto flex items-center gap-2">
              <ModeChip mode={mode} />
              <Chip tone={k.status === "active" ? "ok" : k.status === "paused" ? "warn" : "neutral"}>{tx(`desks.caseStatuses.${k.status}`)}</Chip>
            </span>
          </div>
          {k.links.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-4">
              <span>{t("desks.linked")}</span>
              {k.links.map((l) => {
                const lh = subjectHref(l.subject_type, l.subject_id);
                if (!l.ref) return <span key={l.subject_id} className="text-ink-4" data-link-hidden>{t("desks.linkHidden")}</span>;
                return lh ? <RefChip key={l.subject_id} value={l.ref} href={lh} size="sm" /> : <RefChip key={l.subject_id} value={l.ref} size="sm" />;
              })}
            </div>
          )}
          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px] md:grid-cols-4">
            <div>
              <dt className="text-[11.5px] text-ink-4">{t("desks.planDone")}</dt>
              <dd className="m-0 mt-1">
                <PlanMeter items={k.open_items} />
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-ink-4">{t("desks.nextWakeLabel")}</dt>
              <dd className="m-0 mt-0.5 text-ink-2">{k.status === "paused" ? (k.paused_by_name ? t("desks.paused", { name: k.paused_by_name }) : tx("desks.caseStatuses.paused")) : k.next_wake_at ? formatRelative(k.next_wake_at, now) : "—"}</dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-ink-4">{t("desks.turnsToday")}</dt>
              <dd className="m-0 mt-0.5 tabular-nums text-ink-2">{t("desks.turnsOf", { count: k.turns_today, cap: k.turns_per_day ?? 12 })}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11.5px] text-ink-4">{t("desks.budgetLabel")}</dt>
              <dd className="m-0 mt-1">
                <BudgetMeter c={k} />
              </dd>
            </div>
          </dl>
          {aiOff ? (
            <p className="m-0 text-[12.5px] text-ink-3" data-wake-ai-off>{t("desks.wakeAiOff")}</p>
          ) : (
            refusal && <p className="m-0 text-[12.5px] text-ink-3">{tx(`desks.wakeRefusals.${refusal}`)}</p>
          )}
        </section>
        <div className="grid items-start gap-5 wide:grid-cols-[minmax(0,1fr)_420px]">
          <Panel title={t("desks.plan")} count={p.total} id="plan" description={t("desks.oneWriterShort")}>
            <ol className="m-0 list-none divide-y divide-hairline px-4 py-1">
              {items.map((it) => (
                <PlanItemRow key={it.id} item={it} all={k.open_items} now={now} deskLabel={deskName(k.desk)}>
                  {it.approval_id && it.state === "waiting_for_you" && <StepApproval id={it.approval_id} />}
                </PlanItemRow>
              ))}
            </ol>
          </Panel>
          <Panel title={t("desks.turns")} id="turns" description={t("desks.created", { when: formatDateTime(k.created_at) })}>
            {turns.query.isLoading ? (
              <div className="skeleton m-4 h-32 rounded" aria-hidden="true" />
            ) : !turns.items.length ? (
              <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{t("desks.noTurns")}</p>
            ) : (
              <ul className="m-0 list-none divide-y divide-hairline p-0">
                {turns.items.map((x) => (
                  <TurnRow key={x.id} turn={x} />
                ))}
              </ul>
            )}
            {turns.hasMore && (
              <div className="border-t border-hairline p-2">
                <Button variant="ghost" className="w-full" onClick={() => turns.loadMore()} loading={turns.isLoadingMore}>
                  {t("common.loadMore")}
                </Button>
              </div>
            )}
          </Panel>
        </div>
      </PageBody>
    </div>
  );
}
