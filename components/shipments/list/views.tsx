"use client";

// SHP-01 layouts other than the table: the shipment card (board and phone), Board (columns by grouping; drag only
// when grouping by one track, refused moves snap back with what's missing), Timeline (Gantt: ETD→ETA bars with
// cut-off ticks and the today line), Calendar (cut-offs, sailings, arrivals, tasks due in the workspace's time) and
// Map (lanes POL→POD with counts and vessel positions).
import { useRouter } from "next/navigation";
import Link from "next/link";
import { addDays, dayKey } from "@/lib/dates";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { Flag, MoneyText, Skeleton, useToast } from "@/components/ui";
import { WorldMap } from "@/components/ui/map";
import { Board, Calendar, Timeline, type BoardColumn, type CalendarEvent, type TimelineRow } from "@/components/views";
import { ErrorPanel } from "@/components/patterns";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useNow } from "@/lib/use-now";
import { isoWeekOf, useShipmentsCalendar, useShipmentsGantt, useShipmentsMap, useTransitionAnyShipment, type ParallelTrack, type ShipmentRow } from "@/lib/api/shipments";
import { requirementLabel, routeLabel, TRACK_STATES, toCard } from "@/lib/api/shipments/logic";
import { useShipLabels, useShipT } from "../i18n";
import { PhasePill, TrackLanes } from "../parts/track-lanes";
import { RiskChip } from "../parts/risk-chip";
import type { ShipmentGroupDef } from "./groups";

const DAY = 86_400_000;

/* ------------------------------------------------------------------ card */

export function ShipmentCard({ row, canSeeValue, showLanes = true, link = true }: { row: ShipmentRow; canSeeValue: boolean; showLanes?: boolean; link?: boolean }) {
  const t = useShipT();
  const c = toCard(row);
  const country = row.destination_country;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        {link ? (
          <Link href={c.href} className="mono text-[13px] font-semibold text-ink hover:text-action">
            {c.ref}
          </Link>
        ) : (
          <span className="mono text-[13px] font-semibold text-ink">{c.ref}</span>
        )}
        <span className="flex items-center gap-1.5">
          {c.direction === "import" && <span className="rounded-full border border-line bg-subtle px-1.5 text-[10.5px] font-semibold text-ink-2">{t("direction.import")}</span>}
          <PhasePill phase={row.phase} size="sm" />
        </span>
      </div>
      <div className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink-2">
        {country && <Flag country={country} size={14} />}
        <span className="truncate">{c.customer}</span>
      </div>
      <div className="mono truncate text-[12px] text-ink-4">{[row.pol ?? "—", row.pod ?? "—"].join(" → ")}{c.vessel ? ` · ${c.vessel}` : ""}</div>
      {showLanes && <TrackLanes tracks={row.tracks} onHold={row.status === "on_hold"} />}
      <div className="flex items-center justify-between gap-2">
        <RiskChip level={row.risk_level} reasons={row.risk_reasons} variant="inline" refLabel={row.ref} />
        {c.value && <MoneyText amount={c.value.amount} currency={c.value.currency} size="sm" hidden={!canSeeValue} compact />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ board */

export function BoardView({ rows, group, canWrite, canSeeValue, loading }: { rows: ShipmentRow[]; group: ShipmentGroupDef; canWrite: boolean; canSeeValue: boolean; loading: boolean }) {
  const t = useShipT();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const move = useTransitionAnyShipment();
  const track = (["ops", "documents", "money", "regulatory"] as const).find((k) => k === group.id) as ParallelTrack | undefined;
  const columns: BoardColumn<ShipmentRow>[] = useMemo(() => {
    const keys = [...(group.order ?? [])];
    for (const r of rows) {
      const k = group.value(r) ?? "";
      if (!keys.includes(k)) keys.push(k);
    }
    return keys
      .filter((k) => group.showEmpty || rows.some((r) => (group.value(r) ?? "") === k))
      .map((k) => {
        const items = rows.filter((r) => (group.value(r) ?? "") === k);
        return { key: k, label: group.labelOf ? group.labelOf(k, items[0]) : k, items };
      });
  }, [rows, group]);

  if (loading) return <BoardSkeleton />;
  return (
    <Board
      label={t("list.title")}
      columns={columns}
      getId={(r) => r.id}
      getLabel={(r) => `${r.ref} ${r.customer_name ?? ""}`}
      href={(r) => toCard(r).href}
      renderCard={(r) => <ShipmentCard row={r} canSeeValue={canSeeValue} link={false} />}
      lockedReason={!canWrite ? t("list.board.viewOnly") : !track ? t("list.board.computed") : undefined}
      move={
        canWrite && track
          ? {
              check: (_r, _from, to) => (TRACK_STATES[track].includes(to) ? null : t("list.board.notAState")),
              onMove: async (r, _from, to) => {
                try {
                  await move.mutateAsync({ id: r.id, version: r.version, track, to });
                } catch (err) {
                  const missing = isApiError(err) ? ((err.problem.details?.missing as string[] | undefined) ?? []) : [];
                  toast(errorText(err), { tone: "block", description: missing.length ? missing.map((m) => requirementLabel(m)).join("; ") : undefined, action: { label: t("list.board.open", { ref: r.ref }), onClick: () => router.push(`${toCard(r).href}`) } });
                  throw err;
                }
              },
            }
          : undefined
      }
      emptyText={t("list.board.empty")}
    />
  );
}

function BoardSkeleton() {
  return (
    <div className="flex gap-3 overflow-hidden p-4 md:px-6">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex w-72 shrink-0 flex-col gap-2 rounded-card bg-subtle p-2">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-28 w-full" rounded="card" />
          <Skeleton className="h-28 w-full" rounded="card" />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ timeline (Gantt) */

export function TimelineView({ filter }: { filter: (id: string) => boolean }) {
  const t = useShipT();
  const L = useShipLabels();
  const now = useNow(60_000);
  const from = new Date(now - 16 * DAY).toISOString().slice(0, 10);
  const to = new Date(now + 45 * DAY).toISOString().slice(0, 10);
  const gantt = useShipmentsGantt(from, to);
  if (gantt.error) return <ErrorPanel error={gantt.error} onRetry={() => gantt.refetch()} />;
  if (gantt.isLoading) return <div className="p-4 md:px-6"><Skeleton className="h-[420px] w-full" rounded="card" /></div>;
  const rows: TimelineRow[] = (gantt.data?.bars ?? [])
    .filter((b) => filter(b.shipment_id))
    .map((b) => ({
      id: b.shipment_id,
      title: <span className="mono">{b.ref}</span>,
      subtitle: b.customer_name ?? undefined,
      ariaLabel: t("list.timeline.row", { ref: b.ref, phase: L.phase(b.phase) }),
      href: `/shipments/${b.ref}`,
      bars: [{ start: b.start, end: b.end, tone: b.risk_level === "blocking" ? "block" : b.risk_level === "watch" ? "warn" : b.phase === "in_transit" ? "action" : "soft", label: L.phase(b.phase) }],
      marks: b.cutoffs.filter((c) => !c.done).map((c) => ({ at: c.at, tone: Date.parse(c.at) < now ? "block" : "warn", label: L.cutoff(c.kind, c.label) })),
    }));
  return (
    <div className="p-4 md:px-6">
      <Timeline
        label={t("list.title")}
        rows={rows}
        now={now}
        rowLabel={t("list.timeline.shipment")}
        legend={[
          { tone: "soft", label: t("list.timeline.preparing") },
          { tone: "action", label: t("list.timeline.atSea") },
          { tone: "warn", label: t("list.timeline.watch") },
          { tone: "block", label: t("list.timeline.blocked") },
          { tone: "warn", label: t("list.timeline.cutoff"), mark: true },
        ]}
        empty={{ title: t("list.timeline.empty") }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ calendar */

export function CalendarView({ filter }: { filter: (id: string) => boolean }) {
  const t = useShipT();
  const L = useShipLabels();
  const now = useNow(60_000);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  // The first visible day can be mid-week. Include the preceding week for spillover days.
  const anchor = range?.from ?? dayKey(now);
  const weeks = [-1, 0, 1, 2, 3, 4, 5].map((n) => isoWeekOf(addDays(anchor, n * 7)));
  const w0 = useShipmentsCalendar(weeks[0]);
  const w1 = useShipmentsCalendar(weeks[1]);
  const w2 = useShipmentsCalendar(weeks[2]);
  const w3 = useShipmentsCalendar(weeks[3]);
  const w4 = useShipmentsCalendar(weeks[4]);
  const w5 = useShipmentsCalendar(weeks[5]);
  const w6 = useShipmentsCalendar(weeks[6]);
  const all = [w0, w1, w2, w3, w4, w5, w6];
  const err = all.find((w) => w.error)?.error;
  if (err) return <ErrorPanel error={err} onRetry={() => all.forEach((w) => w.refetch())} />;
  const seen = new Set<string>();
  const events: CalendarEvent[] = all
    .flatMap((w) => w.data?.days ?? [])
    .flatMap((d) => d.items)
    .filter((i) => filter(i.shipment_id))
    .filter((i) => {
      const k = `${i.shipment_id}-${i.kind}-${i.at}-${i.label}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((i, n) => ({
      id: `${i.shipment_id}-${n}`,
      at: i.at,
      title: `${i.ref} · ${i.kind === "cutoff" && i.cutoff_kind ? L.cutoff(i.cutoff_kind) : i.label}`,
      meta: t(`list.calendar.kind.${i.kind}`),
      tone: i.kind === "cutoff" ? (Date.parse(i.at) < now ? "block" : "warn") : i.kind === "sailing" ? "info" : i.kind === "arrival" ? "ok" : "neutral",
      href: i.task_id ? `/tasks?id=${i.task_id}` : `/shipments/${i.ref}`,
    }));
  return (
    <div className="p-4 md:px-6">
      <Calendar onRangeChange={setRange} label={t("list.title")} events={events} now={now} caption={w1.data?.timezone ? t("list.calendar.zone", { zone: w1.data.timezone }) : undefined} />
    </div>
  );
}

/* ------------------------------------------------------------------ map */

export function MapView({ filter, onOpen }: { filter: (id: string) => boolean; onOpen: (ref: string) => void }) {
  const t = useShipT();
  const L = useShipLabels();
  const map = useShipmentsMap();
  const data = map.data;
  const lanes = (data?.lanes ?? []).map((l) => ({ ...l, shipments: l.shipments.filter((s) => filter(s.id)) })).filter((l) => l.shipments.length > 0);
  const ports = new Map<string, { code: string; name: string; lat: number; lon: number; tone?: "warn" | "block" | "ok" }>();
  for (const l of lanes) {
    for (const p of [l.pol, l.pod]) {
      if (p.latitude === null || p.longitude === null) continue;
      const worst = l.shipments.some((s) => s.risk_level === "blocking") ? "block" : l.shipments.some((s) => s.risk_level === "watch") ? "warn" : undefined;
      const prev = ports.get(p.unlocode);
      ports.set(p.unlocode, { code: p.unlocode, name: p.name ?? p.unlocode, lat: p.latitude, lon: p.longitude, tone: prev?.tone === "block" ? "block" : worst ?? prev?.tone });
    }
  }
  const vessels = lanes.flatMap((l) =>
    l.shipments
      .filter((s) => s.phase === "in_transit" && s.etd && s.eta)
      .map((s) => ({ id: s.ref, name: s.ref, from: l.pol.unlocode, to: l.pod.unlocode, progress: Math.min(0.97, Math.max(0.03, (Date.now() - Date.parse(s.etd!)) / (Date.parse(s.eta!) - Date.parse(s.etd!)))), label: s.ref, tone: s.risk_level === "blocking" ? ("block" as const) : s.risk_level === "watch" ? ("warn" as const) : undefined })),
  );
  if (map.error) return <ErrorPanel error={map.error} onRetry={() => map.refetch()} />;
  return (
    <div className="flex flex-col gap-4 p-4 md:px-6">
      {map.isLoading ? <Skeleton className="h-[420px] w-full" rounded="card" /> : <WorldMap title={t("list.map.title")} ports={[...ports.values()]} vessels={vessels} lanes={lanes.map((l) => ({ from: l.pol.unlocode, to: l.pod.unlocode }))} onSelectVessel={onOpen} height={440} className="rounded-card border border-hairline bg-panel" />}
      {data && data.unplaced_count > 0 && <p className="m-0 text-[12.5px] text-ink-4">{t("list.map.unplaced", { count: data.unplaced_count })}</p>}
      <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 xl:grid-cols-3">
        {lanes.map((l) => (
          <li key={`${l.pol.unlocode}-${l.pod.unlocode}`} className="rounded-card border border-hairline bg-panel p-3 shadow-raise">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[13px] font-medium text-ink">{routeLabel({ pol: l.pol.unlocode, pod: l.pod.unlocode, pol_name: l.pol.name, pod_name: l.pod.name })}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-ink-4">{t("list.map.count", { count: l.shipments.length })}</span>
            </div>
            <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-1.5 p-0">
              {l.shipments.map((s) => (
                <li key={s.id}>
                  <Link href={`/shipments/${s.ref}`} className={cn("mono inline-flex h-6 items-center gap-1 rounded-[6px] border px-1.5 text-[11.5px] hover:border-ink-6", s.risk_level === "blocking" ? "border-block-line text-block-ink" : s.risk_level === "watch" ? "border-warn-line text-warn-ink" : "border-line text-ink-2")} title={s.latest_event ? `${L.phase(s.phase)} · ${(s.latest_event as { label?: string }).label ?? ""}` : L.phase(s.phase)}>
                    {s.ref}
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
