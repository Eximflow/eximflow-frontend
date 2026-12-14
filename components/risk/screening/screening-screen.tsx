"use client";

// SCR-01 Screening log: list_screenings with the server's filters (status, unresolved, latest per party, party),
// the pending and confirmed counts per run, and the lists panel (list_screening_lists, with its notice).
import { useMemo, useState } from "react";
import { DataTable, ListPage, StatusText, useListState, type FilterClause, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { Button, Callout, PartyChip, Pill, Tag, Tooltip } from "@/components/ui";
import { IconClose, IconShield } from "@/components/ui/icons";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { useShortcut } from "@/components/shell/shortcuts";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useT } from "@/lib/i18n";
import { usePermission } from "@/lib/permissions";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { usePersonName } from "@/lib/api/parties";
import { useScreenings, type Screening, type ScreeningFilters, type ScreeningTrigger } from "@/lib/api/risk";
import { LIST_CODES, isOutdated, screeningResult, screenedName, screeningSummary, screeningTone } from "@/lib/api/risk/logic";
import { useScreeningLists } from "@/lib/api/risk";
import { SummaryTile, useRiskCan, useUrlParam } from "../kit";
import { ListsPanel } from "./lists-panel";
import { ScreenPartyDialog } from "./screen-party-dialog";
import { ScreeningDrawer } from "./screening-drawer";

const TRIGGERS: ScreeningTrigger[] = ["party_created", "party_changed", "party_restored", "list_update", "manual", "order_confirmation", "document_finalization"];

/** The list_screenings query from the active filters: status, unresolved and latest-only go to the server. */
export function serverFilters(clauses: readonly FilterClause[], partyId?: string | null): ScreeningFilters {
  const out: ScreeningFilters = {};
  for (const c of clauses) {
    if (c.field === "status" && c.op === "in" && c.values.length === 1) out.status = c.values[0] === "partial" ? "clear" : c.values[0] as ScreeningFilters["status"];
    if (c.field === "unresolved" && c.op === "is_true") out.unresolved = true;
    if (c.field === "latest" && c.op === "is_true") out.latest_only = true;
  }
  if (partyId) out.party_id = partyId;
  return out;
}

export function ScreeningScreen() {
  const t = useT("risk");
  const now = useNow(60_000);
  const canScreen = usePermission("master:write");
  const canDecide = useRiskCan("screening:decide");
  const [open, setOpen] = useUrlParam("screening");
  const [partyId, setPartyId] = useUrlParam("party_id");
  const [screening, setScreening] = useState(false);
  const personName = usePersonName();
  useBreadcrumb(t("screening.title"));

  const lists = useScreeningLists();
  const current = useMemo(() => lists.data?.lists ?? [], [lists.data]);
  const fields = useMemo<FilterField<Screening>[]>(
    () => [
      { id: "status", label: t("screening.col.result"), type: "enum", options: (["clear", "potential_match", "partial"] as const).map((s) => ({ value: s, label: s === "partial" ? t("screening.partial") : t(`screening.status.${s}`) })), value: (r) => screeningResult(r, current) },
      { id: "unresolved", label: t("screening.filters.unresolved"), type: "boolean", value: (r) => r.pending_count > 0 || r.confirmed_count > 0 },
      { id: "latest", label: t("screening.filters.latestOnly"), type: "boolean", value: (r) => r.is_latest },
      { id: "trigger", label: t("screening.col.trigger"), type: "enum", options: TRIGGERS.map((s) => ({ value: s, label: t(`screening.trigger.${s}`) })), value: (r) => r.trigger },
      { id: "list", label: t("screening.col.lists"), type: "enum", options: LIST_CODES.map((c) => ({ value: c, label: t(`screening.listShort.${c}`) })), value: (r) => r.lists.map((l) => l.list_code) },
      { id: "party", label: t("screening.col.party"), type: "text", value: (r) => screenedName(r) },
      { id: "country", label: t("screening.col.country"), type: "text", value: (r) => r.screened_country ?? "" },
      { id: "screened_at", label: t("screening.col.when"), type: "date", value: (r) => r.screened_at },
    ],
    [t, current],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "needs", label: t("screening.filters.needsDecision"), clauses: [{ field: "unresolved", op: "is_true", values: [] }] },
      { id: "latest", label: t("screening.filters.latestOnly"), clauses: [{ field: "latest", op: "is_true", values: [] }] },
      { id: "potential", label: t("screening.status.potential_match"), clauses: [{ field: "status", op: "in", values: ["potential_match"] }] },
      { id: "partial", label: t("screening.partial"), clauses: [{ field: "status", op: "in", values: ["partial"] }] },
      { id: "clear", label: t("screening.status.clear"), clauses: [{ field: "status", op: "in", values: ["clear"] }] },
    ],
    [t],
  );
  const list = useListState<Screening>({ page: "screening", fields, quickFilters: quick, defaults: { quick: ["needs"], sort: [{ id: "screened_at", desc: true }] }, sortToQuery: () => ({}) });

  const query = useMemo(() => serverFilters(list.clauses, partyId), [list.clauses, partyId]);
  const page = useScreenings(query, { limit: 200 });
  // The tiles count across the whole log, whatever the filters.
  const all = useScreenings({}, { limit: 200 });
  const summary = useMemo(() => screeningSummary(all.items), [all.items]);
  const rows = useMemo(() => list.apply(page.items, { search: (r) => r.screened_names.join(" ") }), [list, page.items]);
  const unloaded = current.filter((l) => l.enabled && !l.current);
  const complete = all.items.filter((s) => screeningResult(s, current) === "clear");
  const latestByParty = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of all.items) if (!m.has(s.party_id) || (m.get(s.party_id) ?? "") < s.screened_at) m.set(s.party_id, s.screened_at);
    return m;
  }, [all.items]);

  const listsLabel = (r: Screening) => r.lists.map((l) => t("screening.listVersion", { list: t(`screening.listShort.${l.list_code}`), version: l.version_label })).join("\n");

  const columns = useMemo<TableColumn<Screening>[]>(
    () => [
      {
        id: "screened_at",
        header: t("screening.col.when"),
        kind: "date",
        width: 132,
        value: (r) => r.screened_at,
        cell: (r) => (
          <span className="mono text-[12.5px] text-ink-3" title={formatDateTime(r.screened_at, { year: true })}>
            {formatRelative(r.screened_at, now)}
          </span>
        ),
        card: "meta",
      },
      {
        id: "party",
        header: t("screening.col.party"),
        kind: "party",
        minWidth: 280,
        value: (r) => screenedName(r),
        cell: (r) => (
          <span className="flex min-w-0 items-center gap-2" dir="auto">
            <PartyChip name={screenedName(r)} country={r.screened_country ?? undefined} />
            {current.length > 0 && latestByParty.get(r.party_id) === r.screened_at && isOutdated(r, current) && <Pill>{t("screening.partyState.outdated")}</Pill>}
          </span>
        ),
        card: "title",
        hideable: false,
      },
      {
        id: "status",
        header: t("screening.col.result"),
        kind: "status",
        width: 150,
        value: (r) => screeningResult(r, current),
        cell: (r) => screeningResult(r, current) === "partial" ? <StatusText tone="warn">{t("screening.partial")}</StatusText> : <StatusText tone={screeningTone(r)}>{t(`screening.status.${r.status}`)}</StatusText>,
        card: "badge",
      },
      {
        id: "matches",
        header: t("screening.col.matches"),
        width: 170,
        value: (r) => r.pending_count,
        cell: (r) => <MatchCounts r={r} />,
        card: "meta",
      },
      {
        id: "trigger",
        header: t("screening.col.trigger"),
        width: 280,
        value: (r) => r.trigger,
        cell: (r) => <span className="truncate text-ink-2">{t(`screening.trigger.${r.trigger}`)}</span>,
        card: "subtitle",
      },
      {
        id: "lists",
        header: t("screening.col.lists"),
        width: 92,
        value: (r) => r.lists.length,
        cell: (r) => (
          <Tooltip content={<span className="whitespace-pre-line">{listsLabel(r)}</span>}>
            <span tabIndex={0} className="tabular cursor-default rounded-chip text-ink-3 underline decoration-dotted underline-offset-4 focus-visible:outline-2 focus-visible:outline-action">
              {t("screening.listsCount", { count: r.lists.length })}
            </span>
          </Tooltip>
        ),
        card: "hidden",
      },
      {
        id: "screened_by",
        header: t("screening.col.by"),
        width: 130,
        value: (r) => personName(r.screened_by) ?? "",
        cell: (r) => <span className="truncate text-ink-3">{personName(r.screened_by) ?? t("screening.system")}</span>,
        card: "hidden",
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- listsLabel reads t
    [t, now, current, latestByParty, personName],
  );

  usePaletteAction(canScreen ? { id: "risk-screen-party", label: t("screening.actions.screenParty"), keywords: t("screening.paletteKeywords"), icon: "compliance", run: () => setScreening(true) } : null);
  useShortcut({ id: "screening-open", keys: "enter", group: "lists", label: t("screening.shortcuts.open") });

  const needsActive = list.quick.includes("needs") && list.quick.length === 1 && list.filters.length === 0 && !list.q;

  return (
    <>
      <ListPage
        list={list}
        screen="SCR-01"
        title={t("screening.title")}
        meta={t("screening.subtitle")}
        noun={t("screening.noun")}
        count={rows.length}
        archivable={false}
        savedViews={false}
        primaryAction={canScreen ? { label: t("screening.actions.screenParty"), onClick: () => setScreening(true), shortcut: "S" } : null}
        sortOptions={[
          { id: "screened_at", label: t("screening.col.when") },
          { id: "party", label: t("screening.col.party") },
        ]}
        loading={page.query.isLoading}
        error={page.query.error}
        onRetry={() => page.query.refetch()}
        isEmpty={page.query.isLoading ? undefined : false}
      >
        <div className="flex flex-col gap-4">
          {partyId && (
            <div className="flex items-center gap-2 text-[13px]">
              <Tag>
                {t("screening.col.party")}: <span dir="auto">{page.items[0] ? screenedName(page.items[0]) : partyId}</span>
                <button type="button" onClick={() => setPartyId(null)} aria-label={t("kit.clearFilters")} className="ms-1 inline-flex items-center text-ink-4 hover:text-ink">
                  <IconClose size={12} aria-hidden="true" />
                </button>
              </Tag>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <SummaryTile
              label={t("screening.summary.pendingLabel")}
              tone={summary.pending_matches > 0 ? "warn" : "neutral"}
              onClick={() => list.set({ quick: ["needs"], filters: [], q: "" })}
              active={needsActive}
              hint={summary.pending_matches > 0 ? t("screening.summary.pendingHint") : t("screening.summary.noneHint")}
            >
              {summary.pending_matches}
            </SummaryTile>
            <SummaryTile label={t("screening.summary.heldLabel")} tone={summary.held_parties > 0 ? "warn" : "neutral"} hint={t("screening.summary.heldHint")}>
              {summary.held_parties}
            </SummaryTile>
            <SummaryTile label={t("screening.summary.monthLabel")} hint={t("screening.summary.monthHint", { clear: complete.length })}>
              {all.items.filter((s) => now - Date.parse(s.screened_at) < 30 * 86_400_000).length}
            </SummaryTile>
          </div>
          {unloaded.length > 0 && <Callout tone="warn" title={t("screening.partial")}>{t("screening.unchecked", { lists: unloaded.map((l) => t(`screening.listShort.${l.list_code}`)).join(", ") })}</Callout>}
          {!canDecide && summary.pending_matches > 0 && <Callout tone="info">{t("screening.noPermission")}</Callout>}
          {rows.length === 0 && !page.hasMore ? (
            needsActive && all.items.length > 0 ? (
              <Callout
                tone="ok"
                title={t("screening.allClearTitle")}
                action={
                  <Button size="sm" onClick={() => list.set({ quick: [] })}>
                    {t("screening.filters.all")}
                  </Button>
                }
              >
                {t("screening.allClearBody")}
              </Callout>
            ) : (
              <div className="flex flex-col items-center gap-2 rounded-card border border-hairline bg-panel px-6 py-12 text-center">
                <IconShield size={22} className="text-ink-4" />
                <p className="m-0 max-w-md text-[13.5px] text-ink-3">{list.isFiltered ? t("screening.emptyFiltered") : t("screening.empty")}</p>
                {list.isFiltered && (
                  <Button size="sm" variant="ghost" onClick={list.reset}>
                    {t("kit.clearFilters")}
                  </Button>
                )}
              </div>
            )
          ) : (
            <DataTable
              label={t("screening.title")}
              list={list}
              rows={rows}
              columns={columns}
              getRowId={(r) => r.id}
              sorting="client"
              onRowOpen={(r) => setOpen(r.id)}
              renderCard={(r) => (
                <span className="flex min-w-0 flex-1 flex-col gap-1" dir="auto">
                  <span className="flex items-center justify-between gap-2">
                    <PartyChip name={screenedName(r)} country={r.screened_country ?? undefined} />
                    <span className="mono shrink-0 text-[12px] text-ink-4">{formatRelative(r.screened_at, now)}</span>
                  </span>
                  <span className="text-[12.5px] text-ink-3">{t(`screening.trigger.${r.trigger}`)}</span>
                  <span className="flex items-center justify-between gap-2 text-[12.5px]">
                    {screeningResult(r, current) === "partial" ? <StatusText tone="warn">{t("screening.partial")}</StatusText> : <StatusText tone={screeningTone(r)}>{t(`screening.status.${r.status}`)}</StatusText>}
                    {r.match_count > 0 && <MatchCounts r={r} />}
                  </span>
                </span>
              )}
              selectable={false}
              fill={false}
              persistKey="risk-screening"
              hasMore={page.hasMore}
              loadingMore={page.isLoadingMore}
              onLoadMore={page.loadMore}
            />
          )}
          <ListsPanel lists={lists.data} now={now} />
        </div>
      </ListPage>
      <ScreeningDrawer id={open} onClose={() => setOpen(null)} onOpen={setOpen} />
      <ScreenPartyDialog open={screening} onClose={() => setScreening(false)} onScreened={(id) => setOpen(id)} />
    </>
  );
}

/** Pending and confirmed matches of one run (confirmed ones hold the party until an owner authorises). */
function MatchCounts({ r }: { r: Screening }) {
  const t = useT("risk");
  if (r.match_count === 0) return <span className="text-ink-4">{t("screening.noMatches")}</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      {r.pending_count > 0 ? (
        <span className="font-medium text-warn-ink">{t("screening.pendingOf", { pending: r.pending_count, count: r.match_count })}</span>
      ) : r.confirmed_count === 0 ? (
        <span className="text-ink-3">{t("screening.allDecided", { count: r.match_count })}</span>
      ) : null}
      {r.confirmed_count > 0 && <span className="font-medium text-block-ink">{t("screening.confirmedOf", { count: r.confirmed_count })}</span>}
    </span>
  );
}
