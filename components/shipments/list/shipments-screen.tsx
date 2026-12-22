"use client";

// SHP-01 Shipments — every active shipment at a glance, and what needs action today. Layouts: List · Board ·
// Timeline · Calendar · Map. Quick views: Needs attention, At sea, Imports, Mine. Filters per phase and per status
// track, risk, buyer, cargo and direction (all in the URL; the layout and grouping are remembered per person).
// Group by phase, any one track, risk or buyer; the board lets you drag only when grouped by a track.
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { useCountryOptions } from "@/components/ui/pickers";
import { useUiT } from "@/components/ui/i18n";
import { addDays, addMonths, monthStart, dayKey } from "@/lib/dates";
import { useNow } from "@/lib/use-now";
import { Flag, MoneyText } from "@/components/ui";
import { AiMark } from "@/components/ai";
import { BulkEditDialog, DataTable, ListPage, matchAll, useListState, useMediaQuery, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { useShortcut } from "@/components/shell/shortcuts";
import { useShell } from "@/components/shell/shell-context";
import { formatDate, formatRelative } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { useAiFeature, useMe } from "@/lib/api/me";
import { useStreamEvent } from "@/lib/api/stream";
import { useShipmentBoard, useShipmentList, useShipmentPeople, useUpdateAnyShipment, type ShipmentRow } from "@/lib/api/shipments";
import { PHASES, RISK_ORDER, TRACK_PATHS, toCard } from "@/lib/api/shipments/logic";
import { useShipLabels, useShipT } from "../i18n";
import { TrackLanes } from "../parts/track-lanes";
import { RiskChip } from "../parts/risk-chip";
import dynamic from "next/dynamic";
import { GROUP_IDS, useShipmentGroups } from "./groups";
import { ShipmentPreviewRail, useActiveRowStore } from "./preview-rail";

const NewShipmentDialog = dynamic(() => import("../new-shipment-dialog").then((m) => m.NewShipmentDialog));
const BoardView = dynamic(() => import("./views").then((m) => m.BoardView));
const CalendarView = dynamic(() => import("./views").then((m) => m.CalendarView));
const MapView = dynamic(() => import("./views").then((m) => m.MapView));
const ShipmentCard = dynamic(() => import("./views").then((m) => m.ShipmentCard));
const TimelineView = dynamic(() => import("./views").then((m) => m.TimelineView));

const CATEGORIES = ["chemicals", "pharma", "textiles", "agri", "food", "engineering", "ceramics", "electronics", "other"] as const;
const VIEWS = ["list", "board", "timeline", "calendar", "map"] as const;

export function ShipmentsScreen() {
  const t = useShipT();
  const L = useShipLabels();
  const router = useRouter();
  const params = useSearchParams();
  const shell = useShell();
  const canWrite = usePermission("trade:write");
  const canSeeValue = usePermission("finance:read");
  const purser = useAiFeature("purser");
  const me = useMe();
  const people = useShipmentPeople();
  const [creating, setCreating] = useState(false);
  // Capture focus before loading the dialog chunk, including for keyboard shortcuts.
  const opener = useRef<HTMLElement | null>(null);
  const openNew = () => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setCreating(true);
  };
  // Right rail: a preview of the row being looked at, where there's room for it beside the full table.
  const roomy = useMediaQuery("(min-width: 1860px)");
  const active = useActiveRowStore();
  const onRowActive = useCallback((r: ShipmentRow) => active.set(r.id), [active]);
  // Live: a shipment that changed elsewhere gets a short pulse beside its reference.
  const [live, setLive] = useState<Record<string, number>>({});
  useStreamEvent("shipment.", (e) => {
    const id = e.subject_id;
    if (!id) return;
    setLive((m) => ({ ...m, [id]: (m[id] ?? 0) + 1 }));
    setTimeout(() => {
      setLive((m) => {
        const next = { ...m };
        delete next[id];
        return next;
      });
    }, 6000);
  });
  const newOpen = canWrite && (creating || params.get("new") === "1");
  const closeNew = () => {
    setCreating(false);
    const target = opener.current;
    opener.current = null;
    if (target) requestAnimationFrame(() => target.focus({ preventScroll: true }));
    if (params.get("new") === "1" && params.get("return") === "/") {
      router.replace("/");
    } else if (params.get("new")) {
      const next = new URLSearchParams(params.toString());
      next.delete("new");
      router.replace(`/shipments${next.toString() ? `?${next}` : ""}`, { scroll: false });
    }
  };

  // Buyers and suppliers for the customer filter (the API filters by one customer id), from a grouped read.
  const byCustomer = useShipmentBoard({ group_by: "customer" });
  const customers = useMemo(() => (byCustomer.data?.groups ?? []).filter((g) => g.key).map((g) => ({ value: g.key!, label: g.label, hint: String(g.count) })), [byCustomer.data]);

  const { options: countries } = useCountryOptions();
  const ui = useUiT();
  const month = monthStart(dayKey(useNow(60_000)));
  const fields = useMemo<FilterField<ShipmentRow>[]>(
    () => [
      { id: "status", label: t("trip.status"), type: "enum", options: (["open", "on_hold", "closed", "cancelled"] as const).map((value) => ({ value, label: t(`tracks.state.shipment.${value}`) })), value: (r) => r.status, toQuery: () => ({}) },
      { id: "phase", label: t("list.filter.phase"), type: "enum", options: PHASES.map((p) => ({ value: p, label: L.phase(p) })), value: (r) => r.phase },
      ...(["ops", "documents", "money", "regulatory"] as const).map((track) => ({
        id: track,
        label: L.track(track),
        type: "enum" as const,
        group: t("list.filter.tracks"),
        options: [...TRACK_PATHS[track], ...(track === "regulatory" ? ["not_applicable"] : [])].map((s) => ({ value: s, label: L.state(track, s) })),
        value: (r: ShipmentRow) => r.tracks[track].state,
      })),
      { id: "risk", label: t("list.filter.risk"), type: "enum", options: RISK_ORDER.map((r) => ({ value: r, label: L.risk(r), tone: r === "blocking" ? "block" : r === "watch" ? "warn" : "ok" })), value: (r) => r.risk_level },
      { id: "customer", label: t("list.filter.customer"), type: "enum", options: customers, value: (r) => r.customer_id, operators: ["in"], toQuery: (c) => ({ customer: c.values[0] }) },
      { id: "destination_country", label: t("create.destinationCountry"), type: "enum", options: countries, operators: ["in"], value: (r) => r.destination_country, toQuery: (c) => ({ destination_country: c.values }) },
      { id: "etd", label: t("list.col.etd"), type: "date", operators: ["between"], value: (r) => r.etd },
      { id: "cargo", label: t("list.filter.cargo"), type: "enum", options: CATEGORIES.map((c) => ({ value: c, label: t(`list.cargo.${c}`) })), operators: ["in"], toQuery: (c) => ({ cargo: c.values[0] }) },
      { id: "trade_direction", label: t("list.filter.direction"), type: "enum", options: [{ value: "export", label: t("direction.export") }, { value: "import", label: t("direction.import") }], operators: ["in"], value: (r) => r.trade_direction, toQuery: (c) => (c.values.length === 1 ? { trade_direction: c.values[0] } : {}) },
      { id: "owner", label: t("list.filter.owner"), type: "user", options: people.people.map((p) => ({ value: p.id, label: p.name })), value: (r) => r.owner_user_id, toQuery: () => ({}) },
    ],
    [t, L, customers, people.people, countries],
  );

  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "etd_month", label: `${t("list.col.etd")} · ${ui("date.thisMonth")}`, clauses: [{ field: "etd", op: "between", values: [month, addDays(addMonths(month, 1), -1)] }] },
      { id: "attention", label: t("list.quick.attention"), clauses: [{ field: "risk", op: "in", values: ["blocking", "watch"] }] },
      { id: "at_sea", label: t("list.quick.atSea"), clauses: [{ field: "phase", op: "in", values: ["in_transit"] }] },
      { id: "imports", label: t("list.quick.imports"), clauses: [{ field: "trade_direction", op: "in", values: ["import"] }] },
      { id: "mine", label: t("list.quick.mine"), clauses: [{ field: "owner", op: "in", values: ["me"] }] },
    ],
    [t, ui, month],
  );

  const list = useListState<ShipmentRow>({ page: "shipments", fields, quickFilters: quick, defaults: { view: "list", group: null }, sortToQuery: () => ({}) });
  const query = useMemo(() => {
    const q = { ...list.apiQuery } as Record<string, unknown>;
    delete q.sort;
    delete q.group_by;
    delete q.include_archived;
    return q;
  }, [list.apiQuery]);
  const shipments = useShipmentList(query, { limit: 100 });

  // The shipment list API does not accept owner or lifecycle status.
  const localClauses = list.clauses.filter((c) => c.field === "owner" || c.field === "status");
  const rows = useMemo(() => {
    const all = shipments.items ?? [];
    return localClauses.length ? all.filter((r) => matchAll(r, localClauses, fields, { me: me.data?.user_id ?? "" })) : all;
  }, [shipments.items, localClauses, fields, me.data?.user_id]);

  const [bulk, setBulk] = useState<ShipmentRow[] | null>(null);
  const updateAny = useUpdateAnyShipment();

  const groups = useShipmentGroups();
  const group = groups.find((g) => g.id === list.group) ?? null;
  const boardGroup = group ?? groups[0];
  const ids = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const inView = useCallback((id: string) => ids.has(id), [ids]);

  const attention = rows.filter((r) => r.risk_level !== "on_track").length;
  const atSea = rows.filter((r) => r.phase === "in_transit").length;

  const switchView = (i: number) => list.set({ view: VIEWS[i] });
  useShortcut({ id: "shipments-view-1", keys: "1", group: "lists", label: t("list.shortcuts.view", { view: t("list.views.list") }), run: () => switchView(0) });
  useShortcut({ id: "shipments-view-2", keys: "2", group: "lists", label: t("list.shortcuts.view", { view: t("list.views.board") }), run: () => switchView(1) });
  useShortcut({ id: "shipments-view-3", keys: "3", group: "lists", label: t("list.shortcuts.view", { view: t("list.views.timeline") }), run: () => switchView(2) });
  useShortcut({ id: "shipments-view-4", keys: "4", group: "lists", label: t("list.shortcuts.view", { view: t("list.views.calendar") }), run: () => switchView(3) });
  useShortcut({ id: "shipments-view-5", keys: "5", group: "lists", label: t("list.shortcuts.view", { view: t("list.views.map") }), run: () => switchView(4) });

  const columns: TableColumn<ShipmentRow>[] = [
    {
      id: "ref",
      header: t("list.col.ref"),
      kind: "ref",
      value: (r) => r.ref,
      width: 112,
      card: "title",
      hideable: false,
      cell: (r) => (
        <span className="flex items-center gap-2">
          <span className="mono font-medium text-ink">{r.ref}</span>
          {live[r.id] ? <span key={live[r.id]} role="status" aria-label={t("list.live")} title={t("list.live")} className="size-1.5 shrink-0 animate-live-once rounded-full bg-action" /> : null}
        </span>
      ),
    },
    {
      id: "customer",
      header: t("list.col.customer"),
      kind: "party",
      value: (r) => r.customer_name ?? "",
      width: roomy ? 196 : 168,
      minWidth: 150,
      card: "subtitle",
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-1.5">
          <Flag country={r.destination_country} size={14} />
          <span className="truncate">{r.customer_name ?? t("list.notStated")}</span>
          {r.trade_direction === "import" && <span className="shrink-0 rounded-full border border-line bg-subtle px-1.5 text-[10.5px] font-semibold text-ink-2">{t("direction.import")}</span>}
        </span>
      ),
    },
    { id: "route", header: t("list.col.route"), value: (r) => `${r.pol ?? ""}${r.pod ?? ""}`, width: 136, card: "meta", cell: (r) => <span className="mono whitespace-nowrap text-[12.5px] text-ink-3">{[r.pol ?? "—", r.pod ?? "—"].join(" → ")}</span> },
    { id: "tracks", header: t("list.col.tracks"), value: (r) => r.phase, width: 164, sortable: false, card: "hidden", cell: (r) => <TrackLanes tracks={r.tracks} onHold={r.status === "on_hold"} /> },
    { id: "risk", header: t("list.col.risk"), kind: "status", value: (r) => RISK_ORDER.indexOf(r.risk_level), width: 172, card: "hidden", cell: (r) => <RiskChip level={r.risk_level} reasons={r.risk_reasons} variant="inline" refLabel={r.ref} /> },
    { id: "etd", header: t("list.col.etd"), kind: "date", value: (r) => r.etd ?? "", width: 84, card: "hidden", cell: (r) => (r.etd ? <span suppressHydrationWarning title={formatRelative(r.etd)} className="tabular-nums">{formatDate(r.etd)}</span> : <span className="text-ink-4">—</span>) },
    { id: "eta", header: t("list.col.eta"), kind: "date", value: (r) => r.eta ?? "", width: 84, card: "hidden", cell: (r) => (r.eta ? <span suppressHydrationWarning title={formatRelative(r.eta)} className="tabular-nums">{formatDate(r.eta)}</span> : <span className="text-ink-4">—</span>) },
    { id: "value", header: t("list.col.value"), kind: "money", align: "end", value: (r) => r.value_amount ?? "", width: 128, card: "hidden", money: (r) => (canSeeValue && r.value_amount && r.value_currency ? { amount: r.value_amount, currency: r.value_currency } : null), sum: canSeeValue, cell: (r) => (r.value_amount && r.value_currency ? <MoneyText amount={r.value_amount} currency={r.value_currency} size="sm" hidden={!canSeeValue} /> : <span className="text-ink-4">—</span>) },
    { id: "owner", header: t("list.col.owner"), value: (r) => people.nameOf(r.owner_user_id) ?? "", width: 130, hidden: true, card: "hidden", cell: (r) => <span className="truncate text-ink-3">{people.nameOf(r.owner_user_id) ?? "—"}</span> },
  ];

  const meta = (
    <span className="flex flex-wrap items-center gap-x-2">
      <span>{t("list.meta.active", { count: rows.length })}</span>
      {attention > 0 && <span className="text-warn-ink">· {t("list.meta.attention", { count: attention })}</span>}
      {atSea > 0 && <span>· {t("list.meta.atSea", { count: atSea })}</span>}
      {purser.enabled && (
        <button type="button" onClick={() => shell.openAssist("purser")} className="hit-y ms-2 inline-flex items-center gap-1.5 rounded-full text-[12.5px] text-ink-3 hover:text-ink max-md:hidden">
          <AiMark size={12} />
          {t("list.askPurser")}
        </button>
      )}
    </span>
  );

  return (
    <>
      <ListPage
        list={list}
        screen="SHP-01"
        title={t("list.title")}
        noun={t("noun.other")}
        count={rows.length}
        meta={meta}
        views={[...VIEWS]}
        primaryAction={canWrite ? { label: t("list.new"), onClick: openNew, shortcut: "N" } : null}
        importAction={canWrite ? { href: "/import?kind=shipments" } : null}
        exportResource="shipments"
        exportColumns={columns.filter((c) => c.id !== "tracks" && (canSeeValue || c.id !== "value")).map((c) => ({ key: c.id, label: c.header }))}
        archivable={false}
        groupOptions={GROUP_IDS.map((id) => ({ id, label: groups.find((g) => g.id === id)!.label }))}
        sortOptions={[
          { id: "etd", label: t("list.col.etd") },
          { id: "eta", label: t("list.col.eta") },
          { id: "risk", label: t("list.col.risk") },
          { id: "ref", label: t("list.col.ref") },
        ]}
        searchPlaceholder={t("list.search")}
        loading={shipments.query.isLoading}
        error={shipments.query.error}
        onRetry={() => shipments.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("list.empty.title"), body: t("list.empty.body"), primary: canWrite ? { label: t("list.new"), onClick: openNew } : null }}
      >
        {(view) =>
          view === "board" ? (
            <BoardView rows={rows} group={boardGroup} canWrite={canWrite} canSeeValue={canSeeValue} loading={shipments.query.isLoading} />
          ) : view === "timeline" ? (
            <TimelineView filter={inView} />
          ) : view === "calendar" ? (
            <CalendarView filter={inView} />
          ) : view === "map" ? (
            <MapView filter={inView} onOpen={(ref) => router.push(`/shipments/${ref}`)} />
          ) : (
            <div className="flex min-w-0 gap-4">
              <div className="min-w-0 flex-1">
                <DataTable
                  label={t("list.title")}
                  list={list}
                  rows={rows}
                  columns={columns}
                  getRowId={(r) => r.id}
                  groups={groups}
                  sorting="client"
                  rowHref={(r) => toCard(r).href}
                  hasMore={shipments.hasMore}
                  loadingMore={shipments.isLoadingMore}
                  onLoadMore={shipments.loadMore}
                  renderCard={(r) => <ShipmentCard row={r} canSeeValue={canSeeValue} link={false} />}
                  rowMuted={(r) => r.status === "closed" || r.status === "cancelled"}
                  persistKey="shipments"
                  selectable={canWrite}
                  bulkActions={canWrite ? [{ id: "owner", label: t("list.bulk.assign"), run: (sel) => setBulk(sel) }] : undefined}
                  onRowActive={roomy ? onRowActive : undefined}
                />
              </div>
              {roomy && rows.length > 0 && <ShipmentPreviewRail rows={rows} store={active} canSeeValue={canSeeValue} />}
            </div>
          )
        }
      </ListPage>
      {newOpen && <NewShipmentDialog open onClose={closeNew} />}
      <BulkEditDialog
        open={!!bulk}
        onClose={() => setBulk(null)}
        rows={bulk ?? []}
        noun={t("noun.other")}
        rowLabel={(r) => r.ref}
        fields={[{ id: "owner_user_id", label: t("list.col.owner"), type: "select", options: people.people.map((p) => ({ value: p.id, label: p.name })), clearable: true }]}
        apply={(r, _field, value) => updateAny.mutateAsync({ id: r.id, version: r.version, body: { owner_user_id: value } })}
      />
    </>
  );
}
