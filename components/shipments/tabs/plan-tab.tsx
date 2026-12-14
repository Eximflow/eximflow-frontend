"use client";

// SHP-03a Plan — what happens next and what could go wrong: a status digest (risk in plain words with the one thing
// to do), the route, cut-off clocks in the port's time and the viewer's, next steps (allowed moves, and what the
// blocked ones still need), inland transport (SHP-18), required documents progress and the next deadlines.
import { requiredProgress } from "@/lib/api/documents/logic/required-progress";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { Button, Countdown, IconArrowRight, IconCheck, IconPlus, Ring, Tooltip } from "@/components/ui";
import { AiMark } from "@/components/ai";
import { formatDateTime, formatInZones } from "@/lib/format";
import { getLocaleContext } from "@/lib/locale-context";
import { useNow } from "@/lib/use-now";
import { useAiFeature } from "@/lib/api/me";
import { useShipmentExceptions, useShipmentRequirements, useShipmentTrips, useShipmentTracking, useTransitionShipment, useUpdateTrip, type InlandTrip, type InlandTripStatus, type RiskReason, type TransitionOption } from "@/lib/api/shipments";
import { portTimeZone, sortedMoves, TRIP_FLOW } from "@/lib/api/shipments/logic";
import { useToast } from "@/components/ui";
import { useShipLabels, useShipT } from "../i18n";
import { DeadlineList } from "../parts/deadline-list";
import { RequirementChips } from "../parts/requirement-chips";
import { RiskDot } from "../parts/risk-chip";
import { RouteCard } from "../parts/route-card";
import { useShipmentRecord } from "../record/context";
import { Section, SectionState, TabTitle } from "./section";
import { NextStepsPanel } from "@/components/ai-ops/next-steps";

/** Where each risk reason is fixed. */
function reasonTab(code: string): "booking" | "tracking" | "money" | "tasks" | "documents" | null {
  if (code.startsWith("cutoff")) return "booking";
  if (code.startsWith("no_booking")) return "booking";
  if (code === "eta_delayed") return "tracking";
  if (code === "payment_overdue") return "money";
  if (code === "overdue_tasks") return "tasks";
  if (code === "blocking_discrepancies") return "documents";
  return null;
}

function Digest() {
  const t = useShipT();
  const ctx = useShipmentRecord();
  const d = ctx.detail;
  const planner = useAiFeature("live_tracking");
  const exceptions = useShipmentExceptions(ctx.id);
  const open = (exceptions.data ?? []).filter((e) => e.status === "open" && e.options.length > 0);
  const reasons = d.risk_reasons;
  const lead = reasons[0];
  const headline = d.risk_level === "blocking" ? t("plan.digest.blocked") : d.risk_level === "watch" ? t("plan.digest.watch", { count: reasons.length }) : t("plan.digest.onTrack");
  const fix = lead ? reasonTab(lead.code) : null;

  return (
    <div className="flex flex-col gap-3">
      <section aria-label={t("plan.digest.label")} className={cn("flex flex-col gap-3 rounded-card border px-4 py-3.5 md:flex-row md:items-center md:px-5", d.risk_level === "blocking" ? "border-block-line bg-block-tint/40" : d.risk_level === "watch" ? "border-warn-line bg-warn-tint/40" : "border-hairline bg-panel shadow-raise")}>
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <RiskDot level={d.risk_level} className="mt-[7px]" />
          <div className="min-w-0">
            <p className="m-0 text-[14px] leading-6 text-ink">
              <span className="font-semibold">{headline}</span> {lead && <span className="text-ink-2">{lead.message}</span>}
            </p>
            {reasons.length > 1 && (
              <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
                {reasons.slice(1, 4).map((r: RiskReason) => (
                  <li key={r.code + r.message} className="flex items-center gap-2 text-[12.5px] text-ink-3">
                    <RiskDot level={r.severity} />
                    {r.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {fix && (
          <Link href={ctx.href(fix)} className="press inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-control border border-control bg-panel px-3 text-[13px] font-medium text-ink-2 hover:bg-subtle hover:text-ink touch:h-11 md:self-center">
            {t(`plan.digest.fix.${fix}`)}
            <IconArrowRight size={13} className="rtl:-scale-x-100" />
          </Link>
        )}
      </section>
      {planner.enabled && open.length > 0 && (
        <Link href={ctx.href("tracking")} className="ring-ai group flex items-center gap-3 rounded-card bg-panel px-4 py-3 text-inherit shadow-raise hover:text-inherit md:px-5">
          <AiMark size={16} />
          <span className="min-w-0 flex-1 text-[13.5px] text-ink">
            <span className="font-semibold">{t("plan.digest.recoveryTitle")}</span> <span className="text-ink-3">{t("plan.digest.recoveryBody", { count: open[0].options.length, summary: open[0].summary })}</span>
          </span>
          <span className="shrink-0 text-[13px] font-medium text-action group-hover:underline">{t("plan.digest.recoveryAction")}</span>
        </Link>
      )}
    </div>
  );
}

function CutoffClocks() {
  const t = useShipT();
  const now = useNow(30_000);
  const L = useShipLabels();
  const { detail: d, href } = useShipmentRecord();
  const zone = portTimeZone(d.pol) ?? undefined;
  const cut = [...d.cutoffs].sort((a, b) => Number(a.done) - Number(b.done) || Date.parse(a.at) - Date.parse(b.at));
  return (
    <Section title={t("plan.cutoffs.title")} description={d.pol ? t("plan.cutoffs.where", { port: d.pol }) : undefined} actions={<Link href={href("booking")} className="hit-y text-[12.5px] font-medium text-action hover:underline">{t("plan.cutoffs.manage")}</Link>}>
      {cut.length === 0 ? (
        <p className="m-0 text-[13px] text-ink-4">{t("plan.cutoffs.none")}</p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2">
          {cut.map((c) => {
            const z = zone ? formatInZones(c.at, zone) : null;
            const passed = !c.done && Date.parse(c.at) < now;
            return (
              <li key={c.kind} className={cn("flex flex-col gap-1 rounded-control border px-3 py-2.5", c.done ? "border-hairline bg-subtle/60" : passed ? "border-block-line bg-block-tint/40" : "border-line bg-panel")}>
                <span className="flex items-center justify-between gap-2">
                  <span className={cn("min-w-0 break-words text-[12.5px] font-medium", c.done ? "text-ink-4" : "text-ink-2")}>{L.cutoff(c.kind, c.label)}</span>
                  {c.done ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-ok-ink">
                      <IconCheck size={12} />
                      {t("plan.cutoffs.done")}
                    </span>
                  ) : passed ? (
                    <span className="text-[12px] font-semibold text-block-ink">{t("plan.cutoffs.passed")}</span>
                  ) : null}
                </span>
                {!c.done && <Countdown to={c.at} placeTimeZone={zone} placeLabel={d.pol ?? undefined} variant="clock" className="text-[15px]" />}
                <Tooltip content={z && !z.same ? t("route.yourTime", { time: z.viewer }) : null}>
                  <span suppressHydrationWarning tabIndex={z && !z.same ? 0 : -1} className="w-fit rounded-sm text-[11.5px] tabular-nums text-ink-4">
                    {z ? z.place : new Date(c.at).toUTCString()}
                  </span>
                </Tooltip>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function NextSteps() {
  const t = useShipT();
  const L = useShipLabels();
  const toast = useToast();
  const ctx = useShipmentRecord();
  const move = useTransitionShipment(ctx.id);
  const forward = sortedMoves(ctx.detail.transitions).filter((o) => !o.backward && o.track !== "shipment" && !o.needs_reason);
  const allowed = forward.filter((o) => o.allowed).slice(0, 4);
  const blocked = forward.filter((o) => !o.allowed).slice(0, 4);
  const run = (o: TransitionOption) =>
    move.mutate({ track: o.track, to: o.to }, { onSuccess: () => toast(t("header.moved", { track: L.track(o.track), state: L.state(o.track, o.to, o.label) }), { tone: "ok" }), onError: () => ctx.open({ kind: "status", track: o.track, to: o.to }) });
  return (
    <Section title={t("plan.next.title")} actions={ctx.canWrite ? <Button size="sm" variant="secondary" onClick={() => ctx.open({ kind: "status" })}>{t("record.actions.changeStatus")}</Button> : undefined}>
      {allowed.length === 0 && blocked.length === 0 ? (
        <p className="m-0 text-[13px] text-ink-4">{t("plan.next.none")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
          {allowed.map((o) => (
            <li key={`${o.track}-${o.to}`} className="flex items-center gap-3 py-2.5 first:pt-0">
              <span className="w-24 shrink-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{L.track(o.track)}</span>
              <span className="min-w-0 flex-1 text-[13.5px] text-ink">{L.state(o.track, o.to, o.label)}</span>
              {ctx.canWrite && (
                <Button size="sm" variant="secondary" loading={move.isPending && move.variables?.to === o.to && move.variables?.track === o.track} onClick={() => run(o)}>
                  {t("header.next", { state: L.state(o.track, o.to, o.label) })}
                </Button>
              )}
            </li>
          ))}
          {blocked.map((o) => (
            <li key={`${o.track}-${o.to}`} className="flex flex-col gap-2 py-2.5 first:pt-0 sm:flex-row sm:items-start sm:gap-3">
              <span className="w-24 shrink-0 pt-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{L.track(o.track)}</span>
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 text-[13.5px] text-ink-3">
                  {L.state(o.track, o.to, o.label)} <span className="text-ink-4">· {t("plan.next.needs")}</span>
                </div>
                <RequirementChips missing={o.missing} labels={o.missing_labels} actions={{ shipmentKey: ctx.routeKey, onMilestone: ctx.canWrite ? (code) => ctx.open({ kind: "milestone", code }) : undefined, onTrack: ctx.canWrite ? (track) => ctx.open({ kind: "status", track }) : undefined }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** "to 361008, IN-GJ · 312 km": the destination inputs, only the ones that are set. */
function tripEnd(trip: InlandTrip, t: ReturnType<typeof useShipT>): string | null {
  const place = [trip.to_postal_code, trip.to_region].filter(Boolean).join(", ");
  const parts = [place ? t("trip.toPlace", { place }) : null, trip.distance_km == null ? null : new Intl.NumberFormat(getLocaleContext().formatLocale, { style: "unit", unit: "kilometer" }).format(trip.distance_km)].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function InlandTrips() {
  const t = useShipT();
  const toast = useToast();
  const ctx = useShipmentRecord();
  const trips = useShipmentTrips(ctx.id);
  const update = useUpdateTrip(ctx.id);
  const list = trips.data ?? [];
  const nextStatus = (s: InlandTripStatus) => TRIP_FLOW[s].find((x) => x !== "cancelled") ?? null;
  return (
    <Section
      title={t("trip.title")}
      count={list.length || undefined}
      actions={
        ctx.canWrite ? (
          <Button size="sm" variant="secondary" icon={<IconPlus size={13} />} onClick={() => ctx.open({ kind: "trip" })}>
            {t("trip.add")}
          </Button>
        ) : undefined
      }
    >
      <SectionState loading={trips.isLoading} error={trips.error} onRetry={() => trips.refetch()} rows={2} />
      {!trips.isLoading && !trips.error && list.length === 0 && <p className="m-0 text-[13px] text-ink-4">{t("trip.empty")}</p>}
      {list.length > 0 && (
        <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
          {list.map((trip) => {
            const next = nextStatus(trip.status);
            return (
              <li key={trip.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 first:pt-0">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] text-ink">
                    {trip.from_place} <span className="text-ink-4">→</span> {trip.to_place}
                  </div>
                  <div className="text-[12px] text-ink-4">{[t(`trip.legs.${trip.leg}`), trip.transporter_name, trip.vehicle_number, tripEnd(trip, t), t(`trip.statuses.${trip.status}`), trip.planned_departure_at ? formatDateTime(trip.planned_departure_at, { timeZone: portTimeZone(trip.leg === "pre_carriage" ? ctx.detail.pol : ctx.detail.pod) ?? undefined }) : null].filter(Boolean).join(" · ")}</div>
                </div>
                {ctx.canWrite && (
                  <div className="flex gap-1.5">
                    {next && (
                      <Button size="sm" variant="secondary" loading={update.isPending && update.variables?.trip.id === trip.id} onClick={() => update.mutate({ trip, body: { status: next } }, { onSuccess: () => toast(t("trip.saved"), { tone: "ok" }), onError: () => ctx.open({ kind: "trip", trip }) })}>
                        {t("trip.move", { status: t(`trip.statuses.${next}`) })}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => ctx.open({ kind: "trip", trip })}>
                      {t("plan.edit")}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function DocumentsProgress() {
  const t = useShipT();
  const L = useShipLabels();
  const ctx = useShipmentRecord();
  const req = useShipmentRequirements(ctx.id);
  const s = ctx.summary?.documents;
  const docs = req.data?.documents ?? [];
  const outstanding = docs
    .filter((x) => x.level === "mandatory" && x.status !== "approved" && x.status !== "waived")
    .sort((a, b) => Number(b.blocks_customs) - Number(a.blocks_customs) || Number(b.overdue) - Number(a.overdue));
  const progress = req.data ? requiredProgress(docs) : null;
  const pct = progress?.pct ?? s?.percent_complete ?? 0;
  return (
    <Section title={t("plan.docs.title")} count={progress ? `${progress.done}/${progress.total}` : s ? `${s.approved + s.waived}/${s.required}` : undefined} actions={<Link href={ctx.href("documents")} className="hit-y text-[12.5px] font-medium text-action hover:underline">{t("plan.docs.open")}</Link>}>
      <div className="flex items-center gap-4">
        <Ring pct={pct} label={t("plan.docs.percent", { pct })} size={64} tone={pct >= 100 ? "ok" : "info"}>
          <span className="text-[14px] font-semibold tabular-nums">{pct}%</span>
        </Ring>
        <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1 text-[12.5px] text-ink-3">
          <span>{t("plan.docs.approved", { count: s?.approved ?? 0 })}</span>
          <span>{t("plan.docs.inReview", { count: s?.in_review ?? 0 })}</span>
          <span>{t("plan.docs.missing", { count: s?.missing ?? 0 })}</span>
          <span className={cn((s?.overdue ?? 0) > 0 && "font-medium text-block-ink")}>{t("plan.docs.overdue", { count: s?.overdue ?? 0 })}</span>
        </div>
      </div>
      <SectionState loading={req.isLoading} error={req.error} onRetry={() => req.refetch()} rows={3} />
      {outstanding.length > 0 && (
        <ul className="m-0 mt-3 flex list-none flex-col divide-y divide-hairline border-t border-hairline p-0">
          {outstanding.slice(0, 6).map((x) => (
            <li key={x.document_type_code} className="flex items-center gap-2 py-2 text-[13px]">
              <Link href={`${ctx.href("documents")}#doc-${x.document_type_code}`} className="min-w-0 flex-1 truncate text-ink hover:text-action">
                {x.name}
              </Link>
              {x.blocks_customs && <span className="shrink-0 rounded-full bg-warn-tint px-1.5 text-[11px] font-medium text-warn-ink">{t("plan.docs.blocksCustoms")}</span>}
              <span className={cn("shrink-0 text-[12px]", x.overdue ? "font-medium text-block-ink" : "text-ink-4")}>{x.overdue ? t("deadline.overdue") : L.docStatus(x.status, x.status_label)}</span>
            </li>
          ))}
        </ul>
      )}
      {!req.isLoading && outstanding.length === 0 && docs.length > 0 && <p className="m-0 mt-3 text-[13px] text-ok-ink">{t("plan.docs.allSet")}</p>}
    </Section>
  );
}

export function PlanTab() {
  const t = useShipT();
  const ctx = useShipmentRecord();
  const d = ctx.detail;
  const s = ctx.summary;
  const tracking = useShipmentTracking(ctx.id);
  const sailed = ["sailed", "arrived", "delivered"].includes(d.tracks.ops.state);
  const arrived = ["arrived", "delivered"].includes(d.tracks.ops.state);
  return (
    <div className="flex flex-col gap-4" data-screen="SHP-03a">
      <TabTitle screen="SHP-03a">{t("record.tabs.plan")}</TabTitle>
      <Digest />
      <RouteCard pol={d.pol} pod={d.pod} polName={s?.pol_name} podName={s?.pod_name} etd={d.etd} eta={d.eta} sailed={sailed} arrived={arrived} vessel={d.current_booking ? [d.current_booking.vessel_name, d.current_booking.voyage_no].filter(Boolean).join(" ") : null} mode={d.mode} delayHours={tracking.data?.delay_hours} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {d.trade_direction === "export" || d.cutoffs.length > 0 ? <CutoffClocks /> : null}
          <NextSteps />
          <InlandTrips />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="rounded-card border border-hairline bg-panel px-4 py-3.5 shadow-raise md:px-5">
            <NextStepsPanel subjectType="shipment" subjectId={ctx.id} />
          </div>
          <DocumentsProgress />
          <Section title={t("deadline.title")} className={cn(ctx.railVisible && "hidden")}>
            <DeadlineList deadlines={s?.next_deadlines ?? []} placeZone={portTimeZone(d.pol) ?? undefined} placeLabel={d.pol ?? undefined} limit={8} />
          </Section>
        </div>
      </div>
    </div>
  );
}
