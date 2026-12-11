"use client";

// SHP-03 Shipment file — the record frame every tab renders inside (SHP-03a–03m, SHP-19, and ship-ops' 03d/03e):
// header (reference, direction, DG, phase pill + four status tracks, risk, key facts, the next step as the primary
// action, Change status, Share, more menu), banners (on hold, closed, view only), the tab bar (routes, with
// counts), the right rail (deadlines, AI on this record, related records, comments) and the dialogs.
// SHP-23 Import shipment is the same frame for `trade_direction: import` (Import badge, supplier as the party,
// no Realisation tab).
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Badge, Button, DropdownMenu, EmptyState, IconButton, IconMore, IconRail, MoneyText, PartyChip, Skeleton, Tooltip, useToast, type MenuEntry } from "@/components/ui";
import { AiMark } from "@/components/ai";
import { CommentsPanel, ErrorPanel, RecordRail, useLocalState, useMediaQuery, isTyping, type Deadline, type RelatedRecord } from "@/components/patterns";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useShortcut } from "@/components/shell/shortcuts";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { useAssistTab } from "@/components/shell/assist-panel";
import { formatDate, formatRelative } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { useAiEnabled } from "@/lib/api/me";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useStreamEvent } from "@/lib/api/stream";
import {
  relatedHref,
  useShipment,
  useShipmentCustomsDeclarations,
  useShipmentInvoices,
  useShipmentKey,
  useShipmentPeople,
  useShipmentSummary,
  useShipmentTasks,
  useShipmentTimeline,
  useTransitionShipment,
  type ParallelTrack,
  type ShipmentDetail,
  type ShipmentSummary,
  type TransitionOption,
} from "@/lib/api/shipments";
import { useDestinationRequirementOpen } from "@/lib/api/shipments/requirements-reference";
import { headerVM, portTimeZone, tabCounts, tabHref, tabOfPath, tabsFor, type ShipmentTab } from "@/lib/api/shipments/logic";
import { useShipLabels, useShipT } from "../i18n";
import { PhasePill, TrackLanes } from "../parts/track-lanes";
import { RiskChip } from "../parts/risk-chip";
import { ShipmentDialogs } from "../dialogs/host";
import { ReturnGoodsDrawer, useReturnGoodsLabel } from "@/components/returns/return-drawer"; // #147
import { ShipmentRecordContext, type ShipmentDialog, type ShipmentRecordCtx } from "./context";

/* ------------------------------------------------------------------ helpers */

function cargoSummary(d: ShipmentDetail, t: ReturnType<typeof useShipT>): string {
  if (d.lines.length === 0) return t("record.noCargo");
  const first = d.lines[0];
  const qty = first.packages_count && first.package_type ? `${first.packages_count} ${first.package_type.toLowerCase()}` : `${first.quantity} ${first.quantity_unit}`;
  const head = `${first.description}, ${qty}`;
  return d.lines.length > 1 ? t("record.cargoMore", { first: head, count: d.lines.length - 1 }) : head;
}

function Fact({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{label}</dt>
      <dd className="m-0 min-w-0 truncate text-[13.5px] text-ink">{children}</dd>
    </div>
  );
}

/* ------------------------------------------------------------------ skeleton, not found */

function RecordSkeleton() {
  const t = useShipT();
  return (
    <div role="status" aria-label={t("record.loading")} className="flex flex-col">
      <div className="flex flex-col gap-4 border-b border-line-soft px-4 pb-3 pt-5 md:px-6">
        <div className="flex items-center gap-3">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-6 w-24" rounded="full" />
          <Skeleton className="h-6 w-20" rounded="full" />
        </div>
        <Skeleton className="h-4 w-80 max-w-full" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-2 px-2 py-1.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-1.5 w-full" rounded="full" />
            </div>
          ))}
        </div>
        <div className="flex gap-5 pt-2">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-4 w-16" />
          ))}
        </div>
      </div>
      <div className="grid gap-4 px-4 py-5 md:px-6 wide:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-[140px] w-full" rounded="card" />
        <Skeleton className="h-[140px] w-full max-wide:hidden" rounded="card" />
        <Skeleton className="h-[320px] w-full" rounded="card" />
      </div>
    </div>
  );
}

function NotFound() {
  const t = useShipT();
  return (
    <div className="px-4 py-10 md:px-6">
      <EmptyState drawing="ship" title={t("record.notFound.title")} action={<Link href="/shipments" className="press inline-flex h-9 items-center rounded-control bg-ink px-4 text-[13px] font-medium text-on-ink hover:bg-ink-2 hover:text-on-ink touch:h-11">{t("record.notFound.action")}</Link>}>
        {t("record.notFound.body")}
      </EmptyState>
      <h1 className="sr-only">{t("record.notFound.title")}</h1>
    </div>
  );
}

/* ------------------------------------------------------------------ tab bar */

function TabBar({ routeKey, detail, summary, active }: { routeKey: string; detail: ShipmentDetail; summary: ShipmentSummary | undefined; active: ShipmentTab }) {
  const t = useShipT();
  // Open tasks from the task list itself once it's loaded (the same query the Tasks tab reads), so the badge and
  // the tab always agree; the summary's count until then.
  const taskList = useShipmentTasks(detail.id);
  const openTasks = taskList.items?.filter((x) => x.status !== "done" && x.status !== "cancelled").length;
  const counts = { ...tabCounts(detail, summary), ...(openTasks === undefined ? {} : { tasks: openTasks }) };
  const tabs = tabsFor(detail.trade_direction);
  const refs = useRef<(HTMLAnchorElement | null)[]>([]);
  const count = (tab: ShipmentTab): string | number | null => (tab === "cargo" ? counts.cargo : tab === "containers" ? counts.containers || null : tab === "documents" ? counts.documents || null : tab === "tasks" ? counts.tasks || null : null);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const rtl = document.documentElement.dir === "rtl";
    const n = tabs.length;
    const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (rtl ? -d : d) + n) % n;
    refs.current[next]?.focus();
  };
  useEffect(() => {
    // Keep the current tab in view on narrow screens.
    const i = tabs.indexOf(active);
    refs.current[i]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs]);
  return (
    <nav aria-label={t("record.tabs.label")} className="-mx-4 -mb-px flex gap-0.5 overflow-x-auto px-4 [scrollbar-width:none] md:-mx-6 md:px-6 [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab, i) => {
        const on = tab === active;
        const c = count(tab);
        return (
          <Link
            key={tab}
            ref={(el) => {
              refs.current[i] = el;
            }}
            href={tabHref(routeKey, tab)}
            scroll={false}
            aria-current={on ? "page" : undefined}
            onKeyDown={(e) => onKey(e, i)}
            data-tab={tab}
            className={cn(
              "relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-control px-2.5 text-[13.5px] transition-colors touch:h-11",
              on ? "font-medium text-ink after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ink" : "text-ink-4 hover:text-ink",
            )}
          >
            {t(`record.tabs.${tab}`)}
            {c !== null && <span className={cn("mono rounded-full px-1.5 text-[11px] leading-[18px] tabular-nums", on ? "bg-ink text-on-ink" : "bg-subtle text-ink-4")}>{c}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/* ------------------------------------------------------------------ header */

function Header({ ctx, onRail, railOpen, showRailToggle }: { ctx: ShipmentRecordCtx; onRail: () => void; railOpen: boolean; showRailToggle: boolean }) {
  const t = useShipT();
  const L = useShipLabels();
  const { detail: d, summary: s } = ctx;
  const vm = headerVM(d, s);
  const people = useShipmentPeople();
  const toast = useToast();
  const errorText = useErrorText();
  const move = useTransitionShipment(ctx.id);
  const phone = !useMediaQuery("(min-width: 768px)");
  // The Share button shows from 1280 px; below that it lives in the More menu.
  const shareInMenu = !useMediaQuery("(min-width: 1280px)");
  const isImport = d.trade_direction === "import";
  const dg = d.cutoffs.some((c) => c.kind === "dg");
  const next = ctx.canWrite ? vm.nextMove : null;

  const runNext = useCallback(
    (o: TransitionOption) => {
      move.mutate(
        { track: o.track, to: o.to },
        {
          onSuccess: () => toast(t("header.moved", { track: L.track(o.track), state: L.state(o.track, o.to, o.label) }), { tone: "ok" }),
          onError: (err) => {
            if (isApiError(err) && err.status === 409) ctx.open({ kind: "status", track: o.track, to: o.to });
            else toast(errorText(err), { tone: "block" });
          },
        },
      );
    },
    [move, toast, t, L, ctx, errorText],
  );

  const status = d.status;
  const [returning, setReturning] = useState(false); // #147
  const returnGoodsLabel = useReturnGoodsLabel(); // #147
  const canReturn = usePermission("trade:write") && !isImport && d.status !== "cancelled"; // #147
  const more: MenuEntry[] = [
    ctx.canWrite && { key: "terms", label: t("record.actions.editTerms"), onSelect: () => ctx.open({ kind: "terms" }) },
    ctx.canWrite && { key: "milestone", label: t("record.actions.addMilestone"), shortcut: "m", onSelect: () => ctx.open({ kind: "milestone" }) },
    shareInMenu && { key: "share", label: t("record.actions.share"), onSelect: () => ctx.open({ kind: "share" }) },
    ctx.canWrite && { kind: "separator" as const, key: "s1" },
    ctx.canWrite && { key: "duplicate", label: t("record.actions.duplicate"), onSelect: () => ctx.open({ kind: "duplicate" }) },
    canReturn && { key: "return-goods", label: returnGoodsLabel, onSelect: () => setReturning(true) }, // #147
    ctx.canWrite && { key: "split", label: t("record.actions.split"), onSelect: () => ctx.open({ kind: "split" }) },
    ctx.canWrite && { key: "merge", label: t("record.actions.merge"), onSelect: () => ctx.open({ kind: "merge" }) },
    { kind: "separator" as const, key: "s2" },
    {
      key: "copy",
      label: t("record.actions.copyLink"),
      onSelect: async () => {
        try {
          await navigator.clipboard.writeText(`${window.location.origin}/shipments/${d.ref}`);
        } catch {
          /* clipboard blocked: the link is in the address bar */
        }
        toast(t("record.actions.linkCopied"), { tone: "info", duration: 2000 });
      },
    },
    { key: "print", label: t("record.actions.print"), onSelect: () => window.print() },
    ctx.canWrite && { kind: "separator" as const, key: "s3" },
    ctx.canWrite && status === "open" && { key: "hold", label: t("record.actions.hold"), onSelect: () => ctx.open({ kind: "status", track: "shipment", to: "on_hold" }) },
    ctx.canWrite && status === "on_hold" && { key: "resume", label: t("record.actions.resume"), onSelect: () => ctx.open({ kind: "status", track: "shipment", to: "open" }) },
    ctx.canWrite && { key: "close", label: t("record.actions.close"), onSelect: () => ctx.open({ kind: "status", track: "shipment", to: "closed" }) },
    ctx.canWrite && { key: "cancel", label: t("record.actions.cancel"), tone: "danger" as const, onSelect: () => ctx.open({ kind: "status", track: "shipment", to: "cancelled" }) },
  ].filter(Boolean) as MenuEntry[];

  const party = d.customer_name;
  const pathname = usePathname();

  return (
    <header className="flex flex-col gap-3 border-b border-line-soft px-4 pt-4 md:px-6 md:pt-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <h1 className="m-0 mono text-[22px] font-semibold leading-8 tracking-[-0.02em] text-ink md:text-[26px]">{d.ref}</h1>
          {isImport && <Badge tone="info">{t("direction.import")}</Badge>}
          {dg && <Badge tone="block">{t("record.dg")}</Badge>}
          <PhasePill phase={d.phase} label={d.phase_label} />
          <RiskChip level={d.risk_level} reasons={d.risk_reasons} refLabel={d.ref} computedAt={d.risk_computed_at} />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {ctx.canWrite && !phone && (
            <Button variant="secondary" onClick={() => ctx.open({ kind: "status" })} aria-keyshortcuts="s">
              {t("record.actions.changeStatus")}
            </Button>
          )}
          {!phone && (
            <Button variant="secondary" onClick={() => ctx.open({ kind: "share" })} className="max-wide:hidden">
              {t("record.actions.share")}
            </Button>
          )}
          {next && !phone && (
            <Tooltip content={t("record.actions.nextHint", { track: L.track(next.track), state: L.state(next.track, next.to, next.label) })} shortcut="mod+enter">
              <Button variant="primary" loading={move.isPending} onClick={() => runNext(next)}>
                {t("header.next", { state: L.state(next.track, next.to, next.label) })}
              </Button>
            </Tooltip>
          )}
          {showRailToggle && <IconButton label={railOpen ? t("record.rail.hide") : t("record.rail.show")} icon={<IconRail size={16} />} onClick={onRail} aria-pressed={railOpen} className="max-wide:hidden" shortcut="]" />}
          <DropdownMenu label={t("record.actions.more")} items={more} trigger={<IconButton label={t("record.actions.more")} icon={<IconMore size={16} />} variant="secondary" />} />
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-3">
        {party && <PartyChip name={party} href={relatedHref.party(d.customer_id)} role={isImport ? t("header.supplier") : t("header.buyer")} outside />}
        <span aria-hidden="true" className="text-ink-4">·</span>
        <span className="min-w-0 truncate">{cargoSummary(d, t)}</span>
        <span aria-hidden="true" className="text-ink-4 max-sm:hidden">·</span>
        <span className="max-sm:hidden">{[d.incoterm, d.incoterm_place].filter(Boolean).join(" ")}</span>
        <span aria-hidden="true" className="text-ink-4 max-md:hidden">·</span>
        <span className="max-md:hidden">{d.payment_terms_days ? t("paymentDays", { method: t(`payment.${d.payment_method}`), days: d.payment_terms_days }) : t(`payment.${d.payment_method}`)}</span>
      </div>

      <div className="-mx-2">
        <TrackLanes tracks={d.tracks} size={phone ? "phone" : "header"} onHold={status === "on_hold"} onOpen={ctx.canWrite ? (track: ParallelTrack) => ctx.open({ kind: "status", track }) : undefined} />
      </div>

      <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-hairline pt-3 sm:grid-cols-3 md:flex md:flex-wrap md:gap-x-8">
        <Fact label={t("record.facts.route")}>
          <span className="mono">{[d.pol ?? "—", d.pod ?? "—"].join(" → ")}</span>
        </Fact>
        <Fact label={t("record.facts.vessel")} className="max-sm:hidden">
          {vm.vessel ?? <span className="text-ink-4">{t("record.facts.notBooked")}</span>}
        </Fact>
        <Fact label={t("record.facts.etd")}>
          <span suppressHydrationWarning className="tabular-nums" title={d.etd ? formatRelative(d.etd) : undefined}>
            {d.etd ? formatDate(d.etd, { day: "numeric", month: "short" }, portTimeZone(d.pol) ?? undefined) : "—"}
          </span>
        </Fact>
        <Fact label={t("record.facts.eta")}>
          <span suppressHydrationWarning className="tabular-nums" title={d.eta ? formatRelative(d.eta) : undefined}>
            {d.eta ? formatDate(d.eta, { day: "numeric", month: "short" }, portTimeZone(d.pod) ?? undefined) : "—"}
          </span>
        </Fact>
        <Fact label={t("record.facts.value")}>{vm.facts.value ? <MoneyText amount={vm.facts.value.amount} currency={vm.facts.value.currency} hidden={!ctx.canFinance} /> : <span className="text-ink-4">—</span>}</Fact>
        <Fact label={t("record.facts.owner")} className="max-sm:hidden">
          {people.nameOf(d.owner_user_id) ?? <span className="text-ink-4">{t("record.facts.unassigned")}</span>}
        </Fact>
        {vm.facts.rollovers > 0 && (
          <Fact label={t("record.facts.rolled")}>
            <span className="text-warn-ink">{t("record.facts.rolledTimes", { count: vm.facts.rollovers })}</span>
          </Fact>
        )}
      </dl>

      <TabBar routeKey={ctx.routeKey} detail={d} summary={s} active={tabOfPath(pathname)} />

      {/* Phone: the next step and Change status stick to the bottom, above the tab bar. */}
      {phone && ctx.canWrite && (
        <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-[60] flex gap-2 border-t border-line bg-panel/95 px-4 py-2 backdrop-blur">
          <Button variant="secondary" size="lg" className="flex-1" onClick={() => ctx.open({ kind: "status" })}>
            {t("record.actions.changeStatus")}
          </Button>
          {next && (
            <Button variant="primary" size="lg" className="flex-1" loading={move.isPending} onClick={() => runNext(next)}>
              {t("header.next", { state: L.state(next.track, next.to, next.label) })}
            </Button>
          )}
        </div>
      )}
      <NextMoveShortcut next={next} run={runNext} />
      {returning && <ReturnGoodsDrawer shipment={d} open onClose={() => setReturning(false)} />} {/* #147 */}
    </header>
  );
}

/** ⌘Enter runs the next step (outside fields and dialogs). */
function NextMoveShortcut({ next, run }: { next: TransitionOption | null; run: (o: TransitionOption) => void }) {
  const ref = useRef({ next, run });
  useEffect(() => {
    ref.current = { next, run };
  });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const { next: n, run: r } = ref.current;
      if (!n || e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || isTyping(e) || document.querySelector("dialog[open], [role=dialog]")) return;
      e.preventDefault();
      r(n);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}

/* ------------------------------------------------------------------ banners */

function Banners({ ctx }: { ctx: ShipmentRecordCtx }) {
  const t = useShipT();
  const d = ctx.detail;
  const canTrade = usePermission("trade:write");
  const base = "flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5 text-[13px] md:px-6";
  if (d.status === "on_hold")
    return (
      <div role="status" className={cn(base, "border-warn-line bg-warn-tint text-ink-2")}>
        <span className="size-2 shrink-0 rounded-full bg-warn" aria-hidden="true" />
        <span className="min-w-0 flex-1">{d.hold_reason ? t("record.banner.onHold", { reason: d.hold_reason }) : t("record.banner.onHoldNoReason")}</span>
        {canTrade && (
          <Button size="sm" variant="secondary" onClick={() => ctx.open({ kind: "status", track: "shipment", to: "open" })}>
            {t("record.actions.resume")}
          </Button>
        )}
      </div>
    );
  if (d.status === "closed") return <div role="status" className={cn(base, "border-hairline bg-subtle text-ink-3")}>{t("record.banner.closed")}</div>;
  if (d.status === "cancelled") return <div role="status" className={cn(base, "border-hairline bg-subtle text-ink-3")}>{d.cancel_reason ? t("record.banner.cancelled", { reason: d.cancel_reason }) : t("record.banner.cancelledNoReason")}</div>;
  if (!canTrade) return <div role="status" className={cn(base, "border-hairline bg-subtle text-ink-3")}>{t("record.banner.viewOnly")}</div>;
  return null;
}

/* ------------------------------------------------------------------ rail */

function Rail({ ctx }: { ctx: ShipmentRecordCtx }) {
  const t = useShipT();
  const L = useShipLabels();
  const ai = useAiEnabled();
  const timeline = useShipmentTimeline(ctx.id, { enabled: ai.enabled });
  const invoices = useShipmentInvoices(ctx.id, { enabled: ctx.canFinance });
  const declarations = useShipmentCustomsDeclarations(ctx.id);
  const d = ctx.detail;

  const deadlines: Deadline[] = (ctx.summary?.next_deadlines ?? []).slice(0, 6).map((x, i) => ({ id: `${x.kind}-${i}`, label: x.label, at: x.at, place: x.kind === "cutoff" && d.pol ? `${L.deadline(x.kind)} · ${d.pol}` : L.deadline(x.kind) }));
  const related: RelatedRecord[] = [
    ...(invoices.data?.items ?? []).slice(0, 4).map((inv) => ({ id: inv.id, ref: inv.ref ?? t("record.rail.invoice"), label: t("record.rail.invoice"), href: relatedHref.invoice(inv.id), type: "invoice" })),
    ...(declarations.data?.items ?? []).slice(0, 3).map((dec) => ({ id: dec.id, ref: dec.number ?? dec.type_code, label: dec.type_name, href: relatedHref.declaration(dec.id), type: "customs_declaration" })),
  ].filter(Boolean) as RelatedRecord[];

  const aiItems = (timeline.data?.items ?? []).filter((i) => i.actor_type === "ai").slice(0, 5);
  const aiNode = ai.enabled ? (
    aiItems.length === 0 ? (
      <p className="m-0 text-[13px] text-ink-4">{t("record.rail.aiEmpty")}</p>
    ) : (
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {aiItems.map((i, n) => (
          <li key={`${i.at}-${n}`} className="flex items-start gap-2 text-[13px] leading-5">
            <AiMark size={13} className="mt-[3px]" />
            <span className="min-w-0 flex-1 text-ink-2">{i.label}</span>
            <span suppressHydrationWarning className="shrink-0 text-[11.5px] tabular-nums text-ink-4">
              {formatRelative(i.at)}
            </span>
          </li>
        ))}
      </ul>
    )
  ) : undefined;

  return (
    <aside aria-label={t("record.rail.label")} className="flex flex-col">
      <RecordRail
        rail={{
          deadlines,
          ai: aiNode,
          related,
          comments: <CommentsPanel subject={{ type: "shipment", id: ctx.id }} compact readOnly={ctx.readOnly} />,
        }}
      />
      {(d.sales_order_id || d.lc_id) && (
        <div className="-mt-px flex flex-wrap gap-x-4 gap-y-1 border-t border-line-soft px-4 py-3 text-[12.5px]">
          {d.sales_order_id && (
            <Link href={relatedHref.salesOrder(d.sales_order_id)} className="hit-y text-action hover:underline">
              {t("record.rail.openSalesOrder")}
            </Link>
          )}
          {d.lc_id && (
            <Link href={relatedHref.letterOfCredit(d.lc_id)} className="hit-y text-action hover:underline">
              {t("record.rail.openLc")}
            </Link>
          )}
        </div>
      )}
    </aside>
  );
}

/* ------------------------------------------------------------------ the frame */

export function ShipmentRecord({ routeKey, children }: { routeKey: string; children: ReactNode }) {
  const t = useShipT();
  const router = useRouter();
  const pathname = usePathname();
  const key = useShipmentKey(routeKey);
  const detail = useShipment(key.id);
  const summary = useShipmentSummary(key.id);
  const canTrade = usePermission("trade:write");
  const canFinance = usePermission("finance:read");
  const [dialog, setDialog] = useState<ShipmentDialog | null>(null);
  const [railOpen, setRailOpen] = useLocalState<boolean>("eximflow:shipment-rail", true);
  const wide = useMediaQuery("(min-width: 1280px)");
  const [pulse, setPulse] = useState(0);
  const d = detail.data;

  useBreadcrumb(d ? `${d.ref}${d.customer_name ? ` · ${d.customer_name}` : ""}` : null);

  // Opened by id (a subject link): show the reference in the address bar, the URL people share.
  useEffect(() => {
    if (d && routeKey === d.id) router.replace(pathname.replace(`/shipments/${routeKey}`, `/shipments/${d.ref}`), { scroll: false });
  }, [d, routeKey, pathname, router]);

  // BM-117: a stage move refused for an open destination requirement points at the compliance tab.
  const toast = useToast();
  const toComplianceTab = useCallback(() => {
    if (dialog) return; // the Change status dialog is already showing the refusal
    toast(t("compliance.dest.openToast"), { tone: "block", action: { label: t("compliance.dest.openToastAction"), onClick: () => router.push(tabHref(routeKey, "compliance")) } });
  }, [toast, t, router, routeKey, dialog]);
  useDestinationRequirementOpen(toComplianceTab);

  useStreamEvent("shipment.", (e) => {
    if (d && e.subject_id === d.id) setPulse((n) => n + 1);
  });

  const ctx = useMemo<ShipmentRecordCtx | null>(() => {
    if (!d) return null;
    const readOnly = d.status === "closed" || d.status === "cancelled";
    return {
      routeKey: d.ref,
      id: d.id,
      detail: d,
      summary: summary.data,
      canWrite: canTrade && !readOnly,
      canFinance,
      readOnly,
      href: (tab) => tabHref(d.ref, tab),
      open: setDialog,
      railVisible: wide && railOpen,
    };
  }, [d, summary.data, canTrade, canFinance, wide, railOpen]);

  useShortcut(ctx?.canWrite ? { id: "shipment-status", keys: "s", group: "records", label: t("record.shortcuts.status"), run: () => setDialog({ kind: "status" }) } : null);
  useShortcut(ctx?.canWrite ? { id: "shipment-milestone", keys: "m", group: "records", label: t("record.shortcuts.milestone"), run: () => setDialog({ kind: "milestone" }) } : null);
  useShortcut(ctx && !wide ? null : ctx ? { id: "shipment-rail", keys: "]", group: "records", label: t("record.shortcuts.rail"), run: () => setRailOpen((o) => !o) } : null);
  usePaletteAction(ctx?.canWrite ? { id: "shipment-status", label: t("record.palette.status", { ref: ctx.detail.ref }), keywords: t("record.palette.keywords"), icon: "ship", run: () => setDialog({ kind: "status" }) } : null);
  usePaletteAction(ctx?.canWrite ? { id: "shipment-milestone", label: t("record.palette.milestone", { ref: ctx.detail.ref }), icon: "ship", run: () => setDialog({ kind: "milestone" }) } : null);
  usePaletteAction(ctx ? { id: "shipment-share", label: t("record.palette.share", { ref: ctx.detail.ref }), icon: "ship", run: () => setDialog({ kind: "share" }) } : null);
  useAssistTab(ctx ? { id: "comments", order: 40, label: t("record.rail.comments"), render: () => <CommentsPanel subject={{ type: "shipment", id: ctx.id }} readOnly={ctx.readOnly} /> } : null);

  if (key.notFound || (detail.error && isApiError(detail.error, "not_found"))) return <NotFound />;
  if (key.error || detail.error)
    return (
      <div className="px-4 py-6 md:px-6">
        <h1 className="sr-only">{t("record.loading")}</h1>
        <ErrorPanel error={key.error ?? detail.error} onRetry={() => detail.refetch()} />
      </div>
    );
  if (!ctx) return <RecordSkeleton />;

  const showRail = wide && railOpen;
  return (
    <ShipmentRecordContext.Provider value={ctx}>
      <article data-screen={ctx.detail.trade_direction === "import" ? "SHP-23" : "SHP-03"} data-shipment={ctx.detail.ref} className="flex min-w-0 flex-col pb-[calc(72px+env(safe-area-inset-bottom))] md:pb-0">
        <div key={pulse} className={cn(pulse > 0 && "animate-live-once")}>
          <Header ctx={ctx} railOpen={railOpen} onRail={() => setRailOpen((o) => !o)} showRailToggle={wide} />
        </div>
        <Banners ctx={ctx} />
        <div className={cn("grid min-w-0 flex-1", showRail && "grid-cols-[minmax(0,1fr)_340px]")}>
          <div className="min-w-0 px-4 py-5 md:px-6">{children}</div>
          {showRail && (
            <div className="min-w-0 border-s border-line-soft">
              <div className="sticky top-14 max-h-[calc(100dvh-56px)] overflow-y-auto">
                <Rail ctx={ctx} />
              </div>
            </div>
          )}
        </div>
      </article>
      <ShipmentDialogs ctx={ctx} dialog={dialog} onClose={() => setDialog(null)} onOpen={setDialog} />
    </ShipmentRecordContext.Provider>
  );
}

