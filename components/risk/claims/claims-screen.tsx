"use client";

// CLM-01 Claims
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { DataTable, ListPage, StatusText, useListState, type FilterField, type GroupDef, type QuickFilter, type TableColumn } from "@/components/patterns";
import { Board, type BoardColumn } from "@/components/views";
import { Countdown, MoneyText, PartyChip, Pill, RefChip, Segmented } from "@/components/ui";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { useT } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";
import { usePermission } from "@/lib/permissions";
import { formatDate, formatMoney } from "@/lib/format";
import { useClaims, type Claim, type ClaimGroupBy, type ClaimStatus } from "@/lib/api/claims";
import { CLAIM_KINDS, CLAIM_STATUSES, GROUP_ORDER, groupClaims, isOpen, netOf, registerSummary, statusTone } from "@/lib/api/claims/logic";
import { downloadCsv, MoneyLines, SummaryTile, useUrlParam } from "../kit";
import { IconClock, IconDownload } from "@/components/ui/icons";
import { ClaimCreateDrawer } from "./claim-create-drawer";

const DAY = 86_400_000;

export function ClaimsScreen() {
  const t = useT("risk");
  const router = useRouter();
  const canCreate = usePermission("trade:write");
  const [creating, setCreating] = useUrlParam("new");

  const statusLabel = (s: string) => t(`claims.status.${s as ClaimStatus}`);
  const fields = useMemo<FilterField<Claim>[]>(
    () => [
      { id: "status", label: t("claims.col.status"), type: "enum", options: CLAIM_STATUSES.map((s) => ({ value: s, label: t(`claims.status.${s}`) })), value: (r) => r.status },
      { id: "kind", label: t("claims.col.kind"), type: "enum", options: CLAIM_KINDS.map((s) => ({ value: s, label: t(`claims.kind.${s}`) })), value: (r) => r.kind },
      { id: "direction", label: t("claims.col.direction"), type: "enum", options: (["received", "filed"] as const).map((s) => ({ value: s, label: t(`claims.direction.${s}`) })), value: (r) => r.direction },
      { id: "open", label: t("claims.col.open"), type: "boolean", value: (r) => isOpen(r) },
      { id: "settlement_pending", label: t("claims.col.needsApproval"), type: "boolean", value: (r) => r.settlement_pending },
      { id: "counterparty", label: t("claims.col.counterparty"), type: "text", value: (r) => r.counterparty.name },
      { id: "shipment", label: t("claims.col.shipment"), type: "text", value: (r) => r.shipment_ref },
      { id: "policy", label: t("claims.col.policy"), type: "text", value: (r) => r.policy_no },
      { id: "claimed", label: t("claims.fields.claimed"), type: "money", value: (r) => r.claimed.amount, group: t("claims.group.money") },
      { id: "time_bar", label: t("claims.fields.timeBar"), type: "date", value: (r) => r.time_bar, group: t("claims.group.dates") },
      { id: "incident_date", label: t("claims.col.incident"), type: "date", value: (r) => r.incident_date, group: t("claims.group.dates") },
      { id: "created_at", label: t("claims.col.created"), type: "date", value: (r) => r.created_at, group: t("claims.group.dates") },
    ],
    [t],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "open", label: t("claims.quick.open"), clauses: [{ field: "open", op: "is_true", values: [] }] },
      { id: "received", label: t("claims.direction.received"), clauses: [{ field: "direction", op: "in", values: ["received"] }] },
      { id: "filed", label: t("claims.direction.filed"), clauses: [{ field: "direction", op: "in", values: ["filed"] }] },
      { id: "approval", label: t("claims.quick.needsApproval"), clauses: [{ field: "settlement_pending", op: "is_true", values: [] }] },
      { id: "timebar", label: t("claims.quick.timeBar"), clauses: [{ field: "time_bar", op: "next_days", values: ["30"] }] },
    ],
    [t],
  );
  const groups = useMemo<GroupDef<Claim>[]>(
    () => [
      { id: "status", label: t("claims.col.status"), value: (r) => r.status, labelOf: statusLabel, order: CLAIM_STATUSES },
      { id: "kind", label: t("claims.col.kind"), value: (r) => r.kind, labelOf: (k) => t(`claims.kind.${k as Claim["kind"]}`), order: CLAIM_KINDS },
      { id: "direction", label: t("claims.col.direction"), value: (r) => r.direction, labelOf: (k) => t(`claims.direction.${k as Claim["direction"]}`), order: GROUP_ORDER.direction },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- statusLabel reads t
    [t],
  );
  const list = useListState<Claim>({ page: "claims", fields, quickFilters: quick, defaults: { sort: [{ id: "created_at", desc: true }] }, sortToQuery: () => ({}) });
  const claims = useClaims({ include_archived: list.archived || undefined }, { limit: 200 });
  const rows = useMemo(
    () => list.apply(claims.items, { search: (r) => [r.ref, r.title, r.counterparty.name, r.buyer_name, r.shipment_ref, r.invoice_ref, r.sales_order_ref, r.policy_no].filter(Boolean).join(" ") }),
    [list, claims.items],
  );
  const summary = useMemo(() => registerSummary(claims.items.filter((c) => !c.archived_at)), [claims.items]);
  const yearStart = `${new Date().getUTCFullYear()}-01-01`;
  const recoveredThisYear = useMemo(() => registerSummary(claims.items.filter((c) => c.updated_at >= yearStart)).recovered, [claims.items, yearStart]);

  const now = useNow(60_000);
  const columns = useMemo<TableColumn<Claim>[]>(
    () => [
      { id: "ref", header: t("claims.col.ref"), kind: "ref", width: 146, value: (r) => r.ref, cell: (r) => <RefChip value={r.ref} href={`/claims/${r.id}`} size="sm" />, card: "title", hideable: false },
      { id: "title", header: t("claims.col.title"), minWidth: 200, value: (r) => r.title, cell: (r) => <span className="truncate text-ink">{r.title}</span>, card: "subtitle" },
      { id: "kind", header: t("claims.col.kind"), width: 140, value: (r) => r.kind, cell: (r) => <span className="text-ink-2">{t(`claims.kind.${r.kind}`)}</span>, card: "hidden", hidden: true },
      {
        id: "status",
        header: t("claims.col.status"),
        kind: "status",
        width: 136,
        value: (r) => r.status,
        cell: (r) => (
          <span className="flex min-w-0 items-center gap-1.5">
            <StatusText tone={statusTone(r.status)}>{t(`claims.status.${r.status}`)}</StatusText>
            {r.settlement_pending && (
              <span title={t("claims.col.needsApproval")} className="inline-flex shrink-0 text-warn-ink">
                <IconClock size={13} aria-label={t("claims.col.needsApproval")} />
              </span>
            )}
          </span>
        ),
        card: "badge",
      },
      { id: "claimed", header: t("claims.fields.claimed"), kind: "money", align: "end", width: 136, value: (r) => r.claimed.amount, cell: (r) => <MoneyText amount={r.claimed.amount} currency={r.claimed.currency} />, card: "meta" },
      {
        id: "agreed",
        header: t("claims.col.agreedSettled"),
        kind: "money",
        align: "end",
        width: 140,
        hidden: true,
        value: (r) => (r.settled ?? r.agreed)?.amount ?? null,
        cell: (r) => {
          const m = r.settled ?? r.agreed;
          return m ? <MoneyText amount={m.amount} currency={m.currency} /> : <span className="text-ink-4">—</span>;
        },
        card: "hidden",
      },
      {
        id: "net",
        header: t("claims.fields.net"),
        kind: "money",
        align: "end",
        width: 124,
        hidden: true,
        value: (r) => netOf(r).amount,
        cell: (r) => {
          const n = netOf(r);
          return <MoneyText amount={n.amount} currency={n.currency} className={Number(n.amount) === 0 ? "text-ink-4" : undefined} />;
        },
        card: "hidden",
      },
      {
        id: "time_bar",
        header: t("claims.fields.timeBar"),
        width: 124,
        value: (r) => r.time_bar,
        cell: (r) =>
          r.time_bar && isOpen(r) ? (
            Date.parse(`${r.time_bar}T23:59:59Z`) - now > 30 * DAY ? (
              <span className="tabular text-ink-3">{formatDate(r.time_bar, { day: "numeric", month: "short", year: "numeric" })}</span>
            ) : (
              <Countdown to={`${r.time_bar}T23:59:59Z`} />
            )
          ) : (
            <span className="text-ink-4">—</span>
          ),
        card: "meta",
      },
      {
        id: "counterparty",
        header: t("claims.col.counterparty"),
        kind: "party",
        width: 210,
        value: (r) => r.counterparty.name,
        cell: (r) => <PartyChip name={r.counterparty.name} country={r.counterparty.country ?? undefined} role={t(`claims.counterpartyRole.${r.counterparty.role}`)} />,
        card: "subtitle",
      },
      { id: "direction", header: t("claims.col.direction"), width: 118, value: (r) => r.direction, cell: (r) => <Pill tone={r.direction === "received" ? "warn" : "neutral"}>{t(`claims.direction.${r.direction}`)}</Pill>, card: "hidden" },
      { id: "shipment", header: t("claims.col.shipment"), width: 150, value: (r) => r.shipment_ref, cell: (r) => (r.shipment_ref ? <RefChip value={r.shipment_ref} href={r.shipment_id ? `/shipments/${r.shipment_ref}` : undefined} size="sm" /> : <span className="text-ink-4">—</span>), card: "hidden", hidden: true },
      { id: "owner", header: t("claims.col.owner"), width: 140, value: (r) => r.owner_name, cell: (r) => <span className="truncate text-ink-3">{r.owner_name ?? "—"}</span>, card: "hidden", hidden: true },
      { id: "created_at", header: t("claims.col.created"), kind: "date", width: 120, value: (r) => r.created_at, hidden: true, card: "hidden" },
    ],
    [t, now],
  );

  const boardBy = (["status", "kind", "direction"].includes(list.group ?? "") ? list.group : "status") as ClaimGroupBy;
  const boardColumns = useMemo<BoardColumn<Claim>[]>(() => {
    const board = groupClaims(rows, boardBy, (k) => (boardBy === "status" ? statusLabel(k) : boardBy === "kind" ? t(`claims.kind.${k as Claim["kind"]}`) : t(`claims.direction.${k as Claim["direction"]}`)), boardBy !== "status");
    return board.groups.map((g) => ({
      key: g.key,
      label: g.label,
      items: g.items,
      glyph: boardBy === "status" ? <span aria-hidden="true" className={`size-2 rounded-full ${dotClass(statusTone(g.key as ClaimStatus))}`} /> : undefined,
      meta: g.totals.length ? <span className="tabular text-ink-3">{g.totals.map((m) => formatMoney(m, { display: "code" })).join(" · ")}</span> : undefined,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- statusLabel reads t
  }, [rows, boardBy, t]);

  usePaletteAction(canCreate ? { id: "claims-new", label: t("claims.actions.newClaim"), keywords: t("claims.paletteKeywords"), icon: "claims", run: () => setCreating("1") } : null);

  const soon = claims.items.filter((c) => isOpen(c) && c.time_bar && Date.parse(`${c.time_bar}T23:59:59Z`) - now < 30 * DAY).length;

  return (
    <>
      <ListPage
        list={list}
        screen="CLM-01"
        title={t("claims.title")}
        meta={t("claims.subtitle")}
        noun={t("claims.noun")}
        count={rows.length}
        views={["list", "board"]}
        primaryAction={canCreate ? { label: t("claims.actions.newClaim"), onClick: () => setCreating("1"), shortcut: "N" } : null}
        moreActions={[
          {
            id: "csv",
            label: t("kit.downloadCsv"),
            icon: <IconDownload size={14} />,
            onSelect: () =>
              downloadCsv(
                "claims.csv",
                [t("claims.col.ref"), t("claims.col.title"), t("claims.col.kind"), t("claims.col.direction"), t("claims.col.counterparty"), t("claims.col.shipment"), t("claims.col.status"), t("claims.fields.claimed"), t("claims.col.currency"), t("claims.fields.agreed"), t("claims.fields.settled"), t("claims.fields.recovered"), t("claims.fields.net"), t("claims.fields.timeBar")],
                rows.map((r) => [r.ref, r.title, t(`claims.kind.${r.kind}`), t(`claims.direction.${r.direction}`), r.counterparty.name, r.shipment_ref ?? "", t(`claims.status.${r.status}`), r.claimed.amount, r.claimed.currency, r.agreed?.amount ?? "", r.settled?.amount ?? "", r.recovered.amount, netOf(r).amount, r.time_bar ?? ""]),
              ),
          },
        ]}
        groupOptions={groups.map((g) => ({ id: g.id, label: g.label }))}
        sortOptions={[
          { id: "created_at", label: t("claims.col.created") },
          { id: "time_bar", label: t("claims.fields.timeBar") },
          { id: "claimed", label: t("claims.fields.claimed") },
          { id: "ref", label: t("claims.col.ref") },
        ]}
        toolbarExtra={
          list.view === "board" ? (
            <Segmented
              size="sm"
              label={t("claims.boardBy")}
              value={boardBy}
              onChange={(k) => list.set({ group: k })}
              items={groups.map((g) => ({ key: g.id as ClaimGroupBy, label: g.label }))}
            />
          ) : undefined
        }
        loading={claims.query.isLoading}
        error={claims.query.error}
        onRetry={() => claims.query.refetch()}
        isEmpty={claims.query.isLoading ? undefined : claims.items.length === 0}
        empty={{ title: t("claims.emptyTitle"), body: t("claims.empty") }}
      >
        {(view) => (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
              <SummaryTile
                label={t("claims.summary.againstUs", { count: summary.received_open })}
                tone={summary.received_open ? "warn" : "neutral"}
                onClick={() => list.set({ quick: ["open", "received"], filters: [] })}
                active={list.quick.includes("received") && list.quick.includes("open")}
                hint={t("claims.summary.exposureHint")}
              >
                <MoneyLines values={summary.exposure} empty={t("claims.summary.none")} />
              </SummaryTile>
              <SummaryTile
                label={t("claims.summary.filedByUs", { count: summary.filed_open })}
                onClick={() => list.set({ quick: ["open", "filed"], filters: [] })}
                active={list.quick.includes("filed") && list.quick.includes("open")}
                hint={t("claims.summary.receivableHint")}
              >
                <MoneyLines values={summary.receivable} empty={t("claims.summary.none")} />
              </SummaryTile>
              <SummaryTile label={t("claims.summary.recovered")} hint={soon ? <span className="text-warn-ink">{t("claims.summary.timeBarSoon", { count: soon })}</span> : t("claims.summary.recoveredHint")}>
                <MoneyLines values={recoveredThisYear} empty={t("claims.summary.none")} />
              </SummaryTile>
            </div>
            {rows.length === 0 ? (
              <div className="rounded-card border border-hairline bg-panel px-6 py-12 text-center text-[13.5px] text-ink-3">
                {t("claims.emptyFiltered")}{" "}
                <button type="button" onClick={list.reset} className="hit-y text-action hover:underline touch:min-h-11">
                  {t("kit.clearFilters")}
                </button>
              </div>
            ) : view === "board" ? (
              <Board
                label={t("claims.title")}
                columns={boardColumns}
                getId={(c) => c.id}
                getLabel={(c) => `${c.ref} · ${c.title}`}
                href={(c) => `/claims/${c.id}`}
                lockedReason={t("claims.boardLocked")}
                renderCard={(c) => (
                  <>
                    <span className="flex items-center justify-between gap-2">
                      <span className="mono text-[12px] font-medium text-ink-3">{c.ref}</span>
                      <MoneyText amount={c.claimed.amount} currency={c.claimed.currency} className="text-[12px]" />
                    </span>
                    <span className="line-clamp-2 text-[13px] font-medium leading-tight">{c.title}</span>
                    <span className="flex items-center justify-between gap-2 text-[12px] text-ink-4">
                      <span className="truncate">{c.counterparty.name}</span>
                      {boardBy !== "status" && <StatusText tone={statusTone(c.status)}>{t(`claims.status.${c.status}`)}</StatusText>}
                    </span>
                  </>
                )}
              />
            ) : (
              <DataTable
                label={t("claims.title")}
                list={list}
                rows={rows}
                columns={columns}
                getRowId={(r) => r.id}
                groups={groups}
                sorting="client"
                rowHref={(r) => `/claims/${r.id}`}
                rowMuted={(r) => !!r.archived_at}
                renderCard={(r) => (
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="mono text-[12.5px] font-medium text-ink-3">{r.ref}</span>
                      <MoneyText amount={r.claimed.amount} currency={r.claimed.currency} />
                    </span>
                    <span className="truncate text-[14px] font-medium text-ink">{r.title}</span>
                    <span className="flex min-w-0 items-center justify-between gap-2 text-[12.5px]">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <StatusText tone={statusTone(r.status)}>{t(`claims.status.${r.status}`)}</StatusText>
                        {r.settlement_pending && <IconClock size={13} className="shrink-0 text-warn-ink" aria-label={t("claims.col.needsApproval")} />}
                      </span>
                      <span className="truncate text-ink-3">{r.counterparty.name}</span>
                    </span>
                  </span>
                )}
                rowActions={(r) => [{ id: "open", label: t("claims.actions.open"), onSelect: () => router.push(`/claims/${r.id}`) }]}
                selectable={false}
                fill={false}
                persistKey="claims"
                hasMore={claims.hasMore}
                loadingMore={claims.isLoadingMore}
                onLoadMore={claims.loadMore}
              />
            )}
          </div>
        )}
      </ListPage>
      <ClaimCreateDrawer open={creating === "1"} onClose={() => setCreating(null)} onCreated={(id) => router.push(`/claims/${id}`)} />
    </>
  );
}

function dotClass(tone: string) {
  return tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-warn" : tone === "block" ? "bg-block" : tone === "info" ? "bg-action" : "bg-ink-5";
}
