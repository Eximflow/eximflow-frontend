"use client";

// SHP-03h Tracking — planned vs actual, ETA changes, and recovery when the schedule breaks. Milestones with planned
// and actual times in the place's zone, their source and revisions; carrier events (actual and estimated); the
// latest vessel position; free time at destination; tracking subscriptions. The exception planner (plan §6.10)
// shows AI-prepared recovery options with delay, new ETA, cost, the messages it would draft (they wait in
// Approvals) and the tasks it would create. With live tracking off: the manual path (record a revised ETA).
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { Button, Callout, Countdown, EmptyState, IconPlus, MoneyText, Pill, Select, TextInput, Tooltip, useToast } from "@/components/ui";
import { AiLabel, AiMark } from "@/components/ai";
import { formatDate, formatDateTime, formatInZones, formatRelative } from "@/lib/format";
import { useAiFeature } from "@/lib/api/me";
import { useErrorText } from "@/lib/i18n/errors";
import { isApiError } from "@/lib/api/core/errors";
import {
  relatedHref,
  useChooseRecoveryOption,
  usePlanException,
  useShipmentExceptions,
  useShipmentMilestones,
  useShipmentTracking,
  useSubscribeTracking,
  useTrackingSubscriptions,
  useUnsubscribeTracking,
  type ExceptionKind,
  type Milestone,
  type RecoveryOption,
  type ShipmentException,
  type TrackingSubscribe,
} from "@/lib/api/shipments";
import { etaHistory, milestoneState, portTimeZone, sortMilestones, type MilestoneState } from "@/lib/api/shipments/logic";
import { looseT, useShipLabels, useShipT } from "../i18n";
import { FreeTimeClocks } from "../parts/free-time-clocks";
import { useShipmentRecord } from "../record/context";
import { Section, SectionState, TabTitle } from "./section";

const ARRIVAL_SIDE = new Set(["ARRIVED", "DISCHARGED", "IMPORT_CLEARED", "DELIVERED", "TRANSHIPMENT"]);
const STATE_DOT: Record<MilestoneState, string> = { done: "bg-ok border-ok", late: "bg-block border-block", due: "bg-warn border-warn", planned: "bg-panel border-ink-5", unplanned: "bg-panel border-line border-dashed" };

function Time({ iso, zone }: { iso: string | null; zone?: string }) {
  const t = useShipT();
  if (!iso) return <span className="text-ink-4">—</span>;
  const z = zone ? formatInZones(iso, zone) : null;
  return (
    <Tooltip content={z && !z.same ? t("route.yourTime", { time: z.viewer }) : formatRelative(iso)}>
      <time suppressHydrationWarning dateTime={iso} tabIndex={0} className="rounded-sm tabular-nums">
        {z ? z.place : formatDateTime(iso, { zone: true })}
      </time>
    </Tooltip>
  );
}

function MilestoneRow({ m, last }: { m: Milestone; last: boolean }) {
  const t = useShipT();
  const L = useShipLabels();
  const l = looseT(t);
  const ctx = useShipmentRecord();
  const [open, setOpen] = useState(false);
  const state = milestoneState(m);
  const zone = portTimeZone(ARRIVAL_SIDE.has(m.code) ? ctx.detail.pod : ctx.detail.pol) ?? undefined;
  const revisions = m.code === "ARRIVED" ? etaHistory(m) : (m.revisions ?? []).map((r) => ({ at: r.revised_at, eta: r.planned_before, remark: r.remark, source: r.source }));
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      {!last && <span aria-hidden="true" className="absolute start-[7px] top-5 bottom-0 w-px bg-line" />}
      <span aria-hidden="true" className={cn("relative z-[1] mt-1 size-[15px] shrink-0 rounded-full border-2", STATE_DOT[state])} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span className={cn("text-[13.5px] font-medium", state === "done" ? "text-ink" : "text-ink-2")}>
            {L.milestone(m.code, m.label)}
            <span className="sr-only"> · {l(`tracking.state.${state}`, state)}</span>
          </span>
          <span className="flex items-center gap-2">
            {m.source !== "manual" && <span className="rounded-full bg-subtle px-1.5 text-[11px] text-ink-4">{l(`tracking.source.${m.source}`, m.source)}</span>}
            {ctx.canWrite && (
              <button type="button" onClick={() => ctx.open({ kind: "milestone", milestone: m })} className="-mx-1.5 rounded-sm px-1.5 text-[12px] text-action hover:underline touch:min-h-11">
                {t("plan.edit")}
              </button>
            )}
          </span>
        </div>
        <dl className="m-0 mt-0.5 grid grid-cols-[auto_1fr] gap-x-3 text-[12.5px] text-ink-3">
          <dt className="text-ink-4">{t("milestones.planned")}</dt>
          <dd className="m-0">
            <Time iso={m.planned_at} zone={zone} />
          </dd>
          {(m.actual_at || state === "late") && (
            <>
              <dt className="text-ink-4">{t("milestones.actual")}</dt>
              <dd className={cn("m-0", state === "late" && "font-medium text-block-ink")}>{m.actual_at ? <Time iso={m.actual_at} zone={zone} /> : t("tracking.notYet")}</dd>
            </>
          )}
        </dl>
        {m.location && <div className="mt-0.5 text-[12px] text-ink-4">{m.location}</div>}
        {revisions.length > 0 && (
          <div className="mt-1">
            <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="hit-y rounded-sm text-[12px] text-ink-4 underline decoration-dotted underline-offset-2 hover:text-ink">
              {t("tracking.revisions", { count: revisions.length })}
            </button>
            {open && (
              <ol className="m-0 mt-1.5 flex list-none flex-col gap-1 border-s border-line ps-3">
                {revisions.map((r, i) => (
                  <li key={`${r.at}-${i}`} className="text-[12px] text-ink-3">
                    <span suppressHydrationWarning className="tabular-nums text-ink-4">{formatDate(r.at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span> · {t("tracking.was", { time: r.eta ? formatDate(r.eta, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, zone) : "—" })}
                    {r.remark && <span className="text-ink-4"> · {r.remark}</span>}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function OptionCard({ ex, o, chosen, onChoose, busy, disabled }: { ex: ShipmentException; o: RecoveryOption; chosen: boolean; onChoose: () => void; busy: boolean; disabled: boolean }) {
  const t = useShipT();
  const l = looseT(t);
  const ctx = useShipmentRecord();
  const impactTone = o.buyer_impact === "major" ? "block" : o.buyer_impact === "minor" ? "warn" : "ok";
  return (
    <li className={cn("flex min-w-0 flex-col gap-2.5 rounded-card border bg-panel p-3.5", chosen ? "border-ok-line shadow-raise" : "border-line")}>
      <div className="flex flex-col items-start gap-1.5">
        <h4 className="m-0 text-[13.5px] font-semibold leading-5 text-ink">{o.title}</h4>
        <Pill tone={impactTone}>{o.buyer_impact_label}</Pill>
      </div>
      <p className="m-0 text-[12.5px] leading-5 text-ink-3">{o.detail}</p>
      <dl className="m-0 grid grid-cols-3 gap-2 text-[12px]">
        <div>
          <dt className="text-ink-4">{t("tracking.planner.delay")}</dt>
          <dd className="m-0 font-medium tabular-nums text-ink">{o.delay_days === null ? "—" : t("tracking.planner.days", { count: o.delay_days })}</dd>
        </div>
        <div>
          <dt className="text-ink-4">{t("tracking.planner.newEta")}</dt>
          <dd suppressHydrationWarning className="m-0 font-medium tabular-nums text-ink">{o.new_eta ? formatDate(o.new_eta, { day: "numeric", month: "short" }, portTimeZone(ctx.detail.pod) ?? undefined) : "—"}</dd>
        </div>
        <div>
          <dt className="text-ink-4">{t("tracking.planner.cost")}</dt>
          <dd className="m-0 font-medium text-ink">{o.cost ? <MoneyText amount={o.cost.amount} currency={o.cost.currency} size="sm" hidden={!ctx.canFinance} /> : t("tracking.planner.noCost")}</dd>
        </div>
      </dl>
      {o.cost_note && <p className="m-0 text-[11.5px] text-ink-4">{o.cost_note}</p>}
      {(o.messages.length > 0 || o.tasks.length > 0) && (
        <div className="flex flex-col gap-1 border-t border-hairline pt-2 text-[12px]">
          {o.messages.map((m, i) => (
            <div key={`m${i}`} className="flex gap-1.5 text-ink-3">
              <span className="shrink-0 text-ink-4">{t("tracking.planner.drafts")}</span>
              <span className="min-w-0 truncate">
                {l(`tracking.planner.recipient.${m.recipient}`, m.recipient)} · {m.subject}
              </span>
            </div>
          ))}
          {o.tasks.map((task, i) => (
            <div key={`t${i}`} className="flex gap-1.5 text-ink-3">
              <span className="shrink-0 text-ink-4">{t("tracking.planner.task")}</span>
              <span className="min-w-0 truncate">{task.title}</span>
            </div>
          ))}
        </div>
      )}
      {chosen ? (
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-ok-ink">
          <span>{t("tracking.planner.chosen")}</span>
          {o.messages.length > 0 && (
            <Link href={relatedHref.approvals()} className="font-normal text-action hover:underline">
              {t("tracking.planner.inApprovals")}
            </Link>
          )}
        </div>
      ) : ex.status === "open" && ctx.canWrite ? (
        <Button size="sm" variant="secondary" loading={busy} disabled={disabled} onClick={onChoose} className="self-start">
          {t("tracking.planner.choose")}
        </Button>
      ) : null}
    </li>
  );
}

function Planner() {
  const t = useShipT();
  const router = useRouter();
  const l = looseT(t);
  const toast = useToast();
  const errorText = useErrorText();
  const ctx = useShipmentRecord();
  const ai = useAiFeature("live_tracking");
  const exceptions = useShipmentExceptions(ctx.id);
  const plan = usePlanException(ctx.id);
  const choose = useChooseRecoveryOption(ctx.id);
  const [kind, setKind] = useState<ExceptionKind>("eta_slip");
  const [note, setNote] = useState("");
  const list = (exceptions.data ?? []).filter((e) => e.status === "open" || e.chosen_option);
  const kinds: ExceptionKind[] = ["eta_slip", "transshipment_delay", "rolled_container", "missed_cutoff"];

  if (!ai.loading && !ai.enabled)
    return (
      <Section title={t("tracking.planner.title")} description={ai.reason ?? undefined}>
        <Callout
          tone="info"
          title={t("tracking.planner.manualTitle")}
          action={
            ctx.canWrite ? (
              <Button size="sm" variant="secondary" onClick={() => ctx.open({ kind: "milestone", code: "ARRIVED", revision: true })}>
                {t("milestones.revisedEta")}
              </Button>
            ) : undefined
          }
        >
          {ai.manual ?? t("tracking.planner.manualBody")}
        </Callout>
      </Section>
    );

  return (
    <Section
      tone="ai"
      title={
        <span className="inline-flex items-center gap-2">
          <AiMark size={14} />
          {t("tracking.planner.title")}
        </span>
      }
      description={t("tracking.planner.description")}
    >
      <SectionState loading={exceptions.isLoading} error={exceptions.error} onRetry={() => exceptions.refetch()} rows={2} />
      {list.length === 0 && !exceptions.isLoading && <p className="m-0 text-[13px] text-ink-4">{t("tracking.planner.none")}</p>}
      <div className="flex flex-col gap-4">
        {list.map((ex) => (
          <article key={ex.id} className="flex flex-col gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13.5px] font-semibold text-ink">{l(`tracking.kind.${ex.kind}`, ex.kind)}</span>
                <AiLabel size="xs">{t("tracking.planner.prepared")}</AiLabel>
              </div>
              <p className="m-0 mt-1 text-[13px] leading-5 text-ink-2">{ex.wording || ex.summary}</p>
            </div>
            <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0">
              {ex.options.map((o) => (
                <OptionCard
                  key={o.key}
                  ex={ex}
                  o={o}
                  chosen={ex.chosen_option === o.key}
                  disabled={!!ex.chosen_option || choose.isPending}
                  busy={choose.isPending && choose.variables?.option === o.key}
                  onChoose={() =>
                    choose.mutate(
                      { exceptionId: ex.id, option: o.key, ifMatch: `W/"${ex.version}"` },
                      {
                        onSuccess: () => toast(o.messages.length ? t("tracking.planner.chosenToast", { count: o.messages.length }) : t("tracking.planner.chosenNoMessages"), { tone: "ok", action: o.messages.length ? { label: t("tracking.planner.openApprovals"), onClick: () => router.push(relatedHref.approvals()) } : undefined }),
                        onError: (e) => toast(errorText(e), { tone: "block" }),
                      },
                    )
                  }
                />
              ))}
            </ul>
          </article>
        ))}
      </div>
      {ctx.canWrite && (
        <form
          className="mt-4 flex flex-col gap-2 border-t border-hairline pt-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            plan.mutate({ kind, note: note || null }, { onSuccess: () => (setNote(""), toast(t("tracking.planner.planned"), { tone: "ok" })), onError: (err) => toast(isApiError(err, "ai_disabled") ? t("tracking.planner.manualBody") : errorText(err), { tone: "block" }) });
          }}
        >
          <Select label={t("tracking.planner.what")} value={kind} onChange={(k) => setKind(k as ExceptionKind)} options={kinds.map((k) => ({ value: k, label: l(`tracking.kind.${k}`, k) }))} className="sm:w-56" />
          <TextInput label={t("tracking.planner.note")} optional value={note} onChange={setNote} className="flex-1" maxLength={300} />
          <Button type="submit" variant="ai" loading={plan.isPending} icon={<AiMark size={13} />}>
            {t("tracking.planner.plan")}
          </Button>
        </form>
      )}
    </Section>
  );
}

function Subscriptions() {
  const t = useShipT();
  const l = looseT(t);
  const toast = useToast();
  const errorText = useErrorText();
  const ctx = useShipmentRecord();
  const ai = useAiFeature("live_tracking");
  const subs = useTrackingSubscriptions(ctx.id);
  const subscribe = useSubscribeTracking(ctx.id);
  const unsubscribe = useUnsubscribeTracking(ctx.id);
  const d = ctx.detail;
  const ref: TrackingSubscribe | null = d.containers.find((c) => c.container_number)?.container_number
    ? { ref_type: "container", ref_value: d.containers.find((c) => c.container_number)!.container_number! }
    : d.current_booking?.booking_number
      ? { ref_type: "booking", ref_value: d.current_booking.booking_number }
      : null;
  const list = subs.data ?? [];
  const active = list.filter((s) => s.status !== "stopped");
  return (
    <Section
      title={t("tracking.subs.title")}
      actions={
        ctx.canWrite && ai.enabled && ref && active.length === 0 ? (
          <Button size="sm" variant="secondary" loading={subscribe.isPending} onClick={() => subscribe.mutate(ref, { onSuccess: () => toast(t("tracking.subs.started"), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) })}>
            {t("tracking.subs.start")}
          </Button>
        ) : undefined
      }
    >
      <SectionState loading={subs.isLoading} error={subs.error} onRetry={() => subs.refetch()} rows={1} />
      {!ai.enabled && !ai.loading && <p className="m-0 text-[13px] text-ink-4">{t("tracking.subs.off")}</p>}
      {ai.enabled && list.length === 0 && !subs.isLoading && <p className="m-0 text-[13px] text-ink-4">{ref ? t("tracking.subs.none") : t("tracking.subs.needRef")}</p>}
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
        {list.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[13px]">
            <span className="mono text-ink">{s.ref_value}</span>
            <span className="text-[12px] text-ink-4">{l(`tracking.subs.refType.${s.ref_type}`, s.ref_type)}</span>
            <span className={cn("text-[12px] font-medium", s.status === "active" ? "text-ok-ink" : s.status === "failed" ? "text-block-ink" : "text-ink-3")}>{s.status_label}</span>
            {s.last_event_at && <span suppressHydrationWarning className="text-[12px] text-ink-4">{t("tracking.subs.lastEvent", { when: formatRelative(s.last_event_at) })}</span>}
            {s.failure_reason && <span className="w-full text-[12px] text-block-ink">{s.failure_reason}</span>}
            {ctx.canWrite && s.status !== "stopped" && s.status !== "stopping" && (
              <Button size="sm" variant="ghost" className="ms-auto" loading={unsubscribe.isPending && unsubscribe.variables === s.id} onClick={() => unsubscribe.mutate(s.id, { onSuccess: () => toast(t("tracking.subs.stopped"), { tone: "ok" }) })}>
                {t("tracking.subs.stop")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function TrackingTab() {
  const t = useShipT();
  const ctx = useShipmentRecord();
  const d = ctx.detail;
  const milestones = useShipmentMilestones(ctx.id);
  const tracking = useShipmentTracking(ctx.id);
  const ms = sortMilestones(milestones.data ?? d.milestones);
  const tr = tracking.data;
  const podZone = portTimeZone(d.pod) ?? undefined;
  const pos = tr?.latest_position;
  const free = tr?.free_time_ends;

  return (
    <div className="flex flex-col gap-4" data-screen="SHP-03h">
      <TabTitle screen="SHP-03h">{t("record.tabs.tracking")}</TabTitle>
      <section aria-label={t("tracking.summary")} className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-hairline bg-hairline shadow-raise md:grid-cols-4">
        {[
          { k: "eta", label: t("tracking.eta"), value: tr?.eta ? <Time iso={tr.eta} zone={podZone} /> : "—" },
          { k: "baseline", label: t("tracking.baseline"), value: tr?.baseline_eta ? <Time iso={tr.baseline_eta} zone={podZone} /> : "—" },
          { k: "delay", label: t("tracking.delay"), value: tr ? (tr.delay_hours > 0 ? <span className="font-semibold text-warn-ink">{t("tracking.hoursLate", { hours: Math.round(tr.delay_hours) })}</span> : <span className="text-ok-ink">{t("tracking.onTime")}</span>) : "—" },
          { k: "free", label: t("tracking.freeTime"), value: free ? <Countdown to={free.expires_at} placeTimeZone={podZone} placeLabel={d.pod ?? undefined} /> : <span className="text-ink-4">{t("tracking.freeTimeNone")}</span> },
        ].map((x) => (
          <div key={x.k} className="flex flex-col gap-1 bg-panel px-4 py-3">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{x.label}</span>
            <span className="text-[13.5px] text-ink">{tracking.isLoading ? "…" : x.value}</span>
          </div>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Section
          title={t("tracking.milestones")}
          count={`${ms.filter((m) => m.actual_at).length}/${ms.length}`}
          actions={
            ctx.canWrite ? (
              <>
                <Button size="sm" variant="ghost" onClick={() => ctx.open({ kind: "milestone", code: "ARRIVED", revision: true })}>
                  {t("milestones.revisedEta")}
                </Button>
                <Button size="sm" variant="secondary" icon={<IconPlus size={13} />} onClick={() => ctx.open({ kind: "milestone" })}>
                  {t("milestones.addTitle")}
                </Button>
              </>
            ) : undefined
          }
        >
          <SectionState loading={milestones.isLoading && ms.length === 0} error={milestones.error} onRetry={() => milestones.refetch()} rows={5} />
          {ms.length === 0 && !milestones.isLoading ? (
            <EmptyState compact drawing="ship" title={t("tracking.noMilestones")} />
          ) : (
            <ol className="m-0 list-none p-0">
              {ms.map((m, i) => (
                <MilestoneRow key={m.id} m={m} last={i === ms.length - 1} />
              ))}
            </ol>
          )}
        </Section>

        <div className="flex min-w-0 flex-col gap-4">
          <Planner />
          <Section title={t("tracking.events")} count={tr?.events.length || undefined} description={pos ? t("tracking.position", { vessel: pos.vessel_name ?? "", lat: pos.latitude.toFixed(2), lon: pos.longitude.toFixed(2), when: formatRelative(pos.position_at) }) : undefined}>
            <SectionState loading={tracking.isLoading} error={tracking.error} onRetry={() => tracking.refetch()} rows={3} />
            {tr && tr.events.length === 0 && <p className="m-0 text-[13px] text-ink-4">{t("tracking.noEvents")}</p>}
            <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
              {[...(tr?.events ?? [])]
                .sort((a, b) => Date.parse(b.event_at) - Date.parse(a.event_at))
                .slice(0, 12)
                .map((e) => (
                  <li key={e.id} className="flex items-start gap-3 py-2 text-[13px]">
                    <span className={cn("mt-0.5 w-9 shrink-0 rounded-[5px] text-center text-[10.5px] font-semibold leading-[18px]", e.classifier === "ACT" ? "bg-ok-tint text-ok-ink" : e.classifier === "EST" ? "bg-warn-tint text-warn-ink" : "bg-subtle text-ink-4")}>{e.classifier}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-ink">{e.label}</div>
                      <div className="text-[12px] text-ink-4">{[e.location_name, e.container_number, e.vessel_name].filter(Boolean).join(" · ")}</div>
                    </div>
                    <span suppressHydrationWarning className="shrink-0 text-[12px] tabular-nums text-ink-4">
                      {formatDate(e.event_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </li>
                ))}
            </ul>
            {tr && <FreeTimeClocks clocks={tr.free_time} total={tr.free_time_cost_total} hideAmounts={!ctx.canFinance} />}
          </Section>
          <Subscriptions />
        </div>
      </div>
    </div>
  );
}
