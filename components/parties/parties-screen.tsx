"use client";

// PTY-01 Parties — everyone you trade with or work through: buyers, suppliers, forwarders, brokers, lines,
// banks, insurers, inspection agencies. Table or board (by role, country, status), filters in the URL.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Board, type BoardColumn } from "@/components/views";
import { Flag, countryName, IconArchive, IconUsers, IconDownload, IconOutside, useToast } from "@/components/ui";
import {
  ArchiveDialog,
  ListPageSkeleton,
  BulkEditDialog,
  DataTable,
  ListPage,
  MoneyText,
  NotStated,
  compareValues,
  matchAll,
  useExportWithToasts,
  useListState,
  useMediaQuery,
  type BulkAction,
  type FilterField,
  type GroupDef,
  type QuickFilter,
  type TableColumn,
} from "@/components/patterns";
import { usePermission } from "@/lib/permissions";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { useCountries, useCurrencies, useIncoterms } from "@/lib/api/reference";
import { useArchiveParty, useParties, usePartyBoard, usePatchParty, type Party, type PartyFilters, type PartyGroupBy, type PartyRole } from "@/lib/api/parties";
import { PARTY_ROLES, matchesQuery, partyName, partyStatus, tradeDocumentIds, type PartyStatus } from "@/lib/api/parties/logic";
import { NewPartyDrawer } from "./new-party-drawer";
import { shortType } from "./registrations";
import { MergeDialog } from "./merge-dialog";
import { PartyStatusText, RoleChips, usePartiesT } from "./shared";

const SERVICE_ROLES: PartyRole[] = ["freight_forwarder", "customs_broker", "shipping_line", "trucker", "inspection_agency", "certifying_body", "insurer", "bank"];
const STATUSES: PartyStatus[] = ["active", "inactive", "archived"];
const BOARD_GROUPS: PartyGroupBy[] = ["role", "country", "status"];

export function PartiesScreen() {
  const t = usePartiesT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const canWrite = usePermission("master:write");
  const canSeeArchived = usePermission("records:archived");
  const exportRows = useExportWithToasts();
  const archive = useArchiveParty();
  const patch = usePatchParty();
  const [archiving, setArchiving] = useState<Party | null>(null);
  const [bulkRole, setBulkRole] = useState<Party[] | null>(null);
  const [merging, setMerging] = useState<[Party, Party] | null>(null);
  const [newRole, setNewRole] = useState<PartyRole | null>(null);
  const creating = params.get("new") === "1";

  const openNew = useCallback(
    (role?: PartyRole | null) => {
      setNewRole(role ?? null);
      const next = new URLSearchParams(params.toString());
      next.set("new", "1");
      router.push(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );
  const closeNew = useCallback(() => {
    const next = new URLSearchParams(params.toString());
    next.delete("new");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [params, pathname, router]);

  usePaletteAction(canWrite ? { id: "parties-add", label: t("list.add"), keywords: t("palette.addKeywords"), icon: "parties", run: () => openNew() } : null);

  const roleLabel = useCallback((r: string) => t(`roles.${r as PartyRole}`), [t]);
  const statusLabel = useCallback((s: string) => t(`status.${s as PartyStatus}`), [t]);

  const countries = useCountries();
  const currencies = useCurrencies();
  const incoterms = useIncoterms();
  const fields = useMemo<FilterField<Party>[]>(
    () => [
      { id: "role", label: t("filters.role"), type: "enum", options: PARTY_ROLES.map((r) => ({ value: r, label: roleLabel(r) })), value: (p) => p.roles },
      { id: "country", label: t("filters.country"), type: "enum", value: (p) => p.country, options: (countries.data ?? []).map((c) => ({ value: c.iso2, label: countryName(c.iso2) })).sort((a, b) => a.label.localeCompare(b.label)) },
      { id: "status", label: t("filters.status"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: statusLabel(s) })), value: (p) => partyStatus(p) },
      { id: "currency", label: t("filters.currency"), type: "enum", value: (p) => p.default_currency, options: (currencies.data ?? []).map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })), group: t("filters.groupDefaults") },
      { id: "incoterm", label: t("filters.incoterm"), type: "enum", value: (p) => p.default_incoterm, options: (incoterms.data ?? []).map((i) => ({ value: i.code, label: `${i.code} · ${i.name}` })), group: t("filters.groupDefaults") },
      { id: "channel", label: t("filters.channel"), type: "enum", value: (p) => p.preferred_channel, options: (["email", "phone", "portal"] as const).map((c) => ({ value: c, label: t(`channels.${c}`) })), group: t("filters.groupDefaults") },
      { id: "terms", label: t("filters.paymentTerms"), type: "number", value: (p) => p.payment_terms_days, group: t("filters.groupDefaults") },
      { id: "registrations", label: t("filters.registrations"), type: "number", value: (p) => p.tax_ids.length },
      { id: "name", label: t("columns.name"), type: "text", value: (p) => partyName(p) },
    ],
    [t, roleLabel, statusLabel, countries.data, currencies.data, incoterms.data],
  );

  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "customers", label: t("quick.customers"), clauses: [{ field: "role", op: "in", values: ["customer", "consignee"] }] },
      { id: "suppliers", label: t("quick.suppliers"), clauses: [{ field: "role", op: "in", values: ["supplier"] }] },
      { id: "services", label: t("quick.services"), clauses: [{ field: "role", op: "in", values: SERVICE_ROLES }] },
      { id: "unregistered", label: t("quick.unregistered"), clauses: [{ field: "registrations", op: "eq", values: ["0"] }] },
      { id: "inactive", label: t("quick.inactive"), clauses: [{ field: "status", op: "in", values: ["inactive"] }] },
    ],
    [t],
  );

  const list = useListState<Party>({ page: "parties", fields, quickFilters: quick, defaults: { sort: [{ id: "name", desc: false }] } });

  // The API filters one role and one country; everything else narrows the loaded rows (same rules as the backend).
  const apiFilters = useMemo<PartyFilters>(() => {
    const one = (field: string) => {
      const vals = list.clauses.filter((c) => c.field === field && c.op === "in").map((c) => c.values);
      return vals.length === 1 && vals[0].length === 1 ? vals[0][0] : undefined;
    };
    return {
      q: list.q.trim() || undefined,
      role: one("role") as PartyRole | undefined,
      country: one("country"),
      include_inactive: true,
      include_archived: list.archived && canSeeArchived ? true : undefined,
    };
  }, [list.clauses, list.q, list.archived, canSeeArchived]);

  const parties = useParties(apiFilters, { limit: 100 });
  const rows = useMemo(() => {
    const out = parties.items.filter((p) => matchesQuery(p, list.q) && matchAll(p, list.clauses, fields));
    const sort = list.sort.length ? list.sort : [{ id: "name", desc: false }];
    return out.sort((a, b) => {
      for (const s of sort) {
        const f = fields.find((x) => x.id === s.id);
        const get = (p: Party) => (f?.value ? f.value(p) : (p as unknown as Record<string, unknown>)[s.id]);
        const c = compareValues(get(a), get(b));
        if (c) return s.desc ? -c : c;
      }
      return 0;
    });
  }, [parties.items, list.q, list.clauses, list.sort, fields]);

  const groups = useMemo<GroupDef<Party>[]>(
    () => [
      { id: "role", label: t("groups.role"), value: (p) => p.roles[0], labelOf: (k) => roleLabel(String(k)), order: [...PARTY_ROLES] },
      { id: "country", label: t("groups.country"), value: (p) => p.country, labelOf: (k) => countryName(String(k)) },
      { id: "status", label: t("groups.status"), value: (p) => partyStatus(p), labelOf: (k) => statusLabel(String(k)), order: STATUSES },
    ],
    [t, roleLabel, statusLabel],
  );

  // Column widths fit the table at 1440 (the canvas size) and widen on monitors and TVs instead of leaving a gap.
  const wide = useMediaQuery("(min-width: 1700px)");
  const w = useCallback((base: number, big: number) => (wide ? big : base), [wide]);
  const columns = useMemo<TableColumn<Party>[]>(
    () => [
      {
        id: "name",
        header: t("columns.name"),
        hideable: false,
        width: w(230, 340),
        minWidth: 200,
        value: (p) => partyName(p),
        card: "title",
        cell: (p) => (
          <span className="flex min-w-0 items-center gap-2.5" title={p.display_name && p.display_name !== p.legal_name ? p.legal_name : undefined}>
            <Flag country={p.country} size={16} className="shrink-0" />
            <span className="flex min-w-0 flex-col">
              <span className="flex min-w-0 items-center gap-1 font-medium text-ink">
                <span className="truncate" dir="auto">
                  {partyName(p)}
                </span>
                <IconOutside size={12} className="shrink-0 text-ink-4" aria-hidden="true" />
              </span>
              {p.display_name && p.display_name !== p.legal_name && (
                <span className="truncate text-[12px] text-ink-4" dir="auto">
                  {p.legal_name}
                </span>
              )}
            </span>
          </span>
        ),
      },
      { id: "roles", header: t("columns.roles"), width: w(150, 200), value: (p) => p.roles.map(roleLabel).join(", "), cell: (p) => <RoleChips roles={p.roles} max={1} nowrap />, card: "subtitle", sortable: false },
      { id: "country", header: t("columns.country"), width: w(140, 170), value: (p) => countryName(p.country), cell: (p) => <span className="truncate">{countryName(p.country)}</span>, card: "hidden" },
      {
        id: "registration",
        header: t("columns.registration"),
        width: w(180, 220),
        sortable: false,
        value: (p) => tradeDocumentIds(p.country, p.tax_ids)[0]?.value ?? null,
        cell: (p) => {
          const id = tradeDocumentIds(p.country, p.tax_ids)[0];
          return id ? (
            <span className="flex min-w-0 items-baseline gap-1.5">
              <span className="shrink-0 text-[11.5px] text-ink-4">{id.type === "OTHER" || id.type === "TAX" ? t("taxIds.otherShort") : shortType(id.type)}</span>
              <span className="mono truncate text-[12.5px] text-ink-2">{id.value}</span>
            </span>
          ) : (
            <NotStated />
          );
        },
        card: "hidden",
      },
      {
        id: "defaults",
        header: t("columns.defaults"),
        width: w(150, 210),
        value: (p) => [p.default_currency, p.default_incoterm].filter(Boolean).join(" "),
        cell: (p) =>
          p.default_currency || p.default_incoterm ? (
            <span className="truncate text-ink-2">
              {[p.default_currency, p.default_incoterm && [p.default_incoterm, p.default_incoterm_place].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}
            </span>
          ) : (
            <NotStated />
          ),
        card: "hidden",
      },
      { id: "terms", header: t("columns.terms"), kind: "number", width: w(90, 110), value: (p) => p.payment_terms_days, cell: (p) => (p.payment_terms_days === null ? <NotStated /> : <span className="tabular">{t("values.days", { count: p.payment_terms_days })}</span>), card: "hidden" },
      {
        id: "credit",
        header: t("columns.creditLimit"),
        kind: "money",
        width: 150,
        value: (p) => p.credit_limit_amount,
        cell: (p) => (p.credit_limit_amount && p.credit_limit_currency ? <MoneyText value={{ amount: p.credit_limit_amount, currency: p.credit_limit_currency }} /> : <NotStated />),
        card: "hidden",
        hidden: true,
      },
      { id: "channel", header: t("columns.channel"), width: 120, value: (p) => p.preferred_channel, cell: (p) => (p.preferred_channel ? t(`channels.${p.preferred_channel}`) : <NotStated />), card: "hidden", hidden: true },
      { id: "status", header: t("columns.status"), kind: "status", width: w(100, 116), value: (p) => partyStatus(p), cell: (p) => <PartyStatusText status={partyStatus(p)} />, card: "badge" },
    ],
    [t, roleLabel, w],
  );

  const bulkActions: BulkAction<Party>[] = canWrite
    ? [
        { id: "role", label: t("bulk.setRole"), icon: <IconUsers size={14} />, run: (rs) => setBulkRole(rs) },
        {
          id: "merge",
          label: t("bulk.merge"),
          disabledReason: (rs) => (rs.length !== 2 ? t("bulk.mergeNeedsTwo") : null),
          run: (rs, clear) => {
            const [a, b] = [...rs].sort((x, y) => x.created_at.localeCompare(y.created_at));
            setMerging([a, b]);
            clear();
          },
        },
        {
          id: "export",
          label: t("bulk.export"),
          icon: <IconDownload size={14} />,
          run: (rs, clear) => {
            void exportRows({ resource: "parties", format: "xlsx", filters: { party_ids: rs.map((r) => r.id), include_inactive: true, include_archived: rs.some((r) => !!r.archived_at) } }, t("list.noun"));
            clear();
          },
        },
        {
          id: "archive",
          label: t("bulk.archive"),
          icon: <IconArchive size={14} />,
          tone: "danger",
          disabledReason: (rs) => (rs.some((r) => r.archived_at) ? t("bulk.alreadyArchived") : null),
          run: async (rs, clear) => {
            let done = 0;
            const blocked: string[] = [];
            for (const r of rs) {
              try {
                await archive.mutateAsync({ partyId: r.id, version: r.version });
                done += 1;
              } catch {
                blocked.push(partyName(r));
              }
            }
            clear();
            toast(t("bulk.archived", { count: done }), { tone: blocked.length ? "warn" : "ok", description: blocked.length ? t("bulk.archiveBlocked", { names: blocked.join(", ") }) : undefined });
          },
        },
      ]
    : [];

  const boardGroup: PartyGroupBy = BOARD_GROUPS.includes(list.group as PartyGroupBy) ? (list.group as PartyGroupBy) : "role";
  const board = usePartyBoard(boardGroup, { ...apiFilters, role: undefined, country: undefined, show_empty: false }, list.view === "board");
  const boardColumns = useMemo<BoardColumn<Party>[]>(
    () =>
      (board.data?.groups ?? []).map((g) => ({
        key: g.key,
        label: boardGroup === "role" ? roleLabel(g.key) : boardGroup === "status" ? statusLabel(g.key) : countryName(g.key),
        // Group responses contain only the first 20 cards. Use the same records as the table.
        items: rows.filter((p) => {
          if (boardGroup === "role") return p.roles.some((role) => role === g.key);
          if (boardGroup === "country") return p.country === g.key;
          return partyStatus(p) === g.key;
        }),
        glyph: boardGroup === "country" ? <Flag country={g.key} size={14} /> : undefined,
      })),
    [board.data, boardGroup, roleLabel, statusLabel, rows],
  );

  // The board has no pagination controls. Finish loading before displaying group counts.
  const onBoard = list.view === "board";
  const seekingMatch = parties.hasMore && (onBoard || (list.isFiltered && rows.length === 0));
  const boardLoading = onBoard && (board.isLoading || parties.query.isLoading || parties.hasMore);
  const { fetchNextPage, isFetching, isError } = parties.query;
  useEffect(() => {
    if (seekingMatch && !isFetching && !isError) void fetchNextPage({ cancelRefetch: false });
  }, [seekingMatch, isFetching, isError, fetchNextPage, parties.pages.length]);

  const total = parties.hasMore ? null : parties.items.length;

  return (
    <>
      <ListPage
        list={list}
        screen="PTY-01"
        title={t("list.title")}
        noun={t("list.noun")}
        count={parties.hasMore || boardLoading ? undefined : list.isFiltered ? rows.length : total}
        meta={t("list.meta")}
        views={["list", "board"]}
        primaryAction={canWrite ? { label: t("list.add"), onClick: () => openNew(), shortcut: "C" } : null}
        importAction={canWrite ? { href: "/settings/data/import?kind=parties&return=/parties" } : null}
        exportResource="parties"
        exportColumns={[
          { key: "legal_name", label: t("columns.legalName") },
          { key: "roles", label: t("columns.roles") },
          { key: "country", label: t("columns.country") },
          { key: "tax_ids", label: t("columns.registration") },
          { key: "default_currency", label: t("fields.currency") },
          { key: "payment_terms_days", label: t("columns.paymentTerms") },
        ]}
        archivable={canSeeArchived}
        groupOptions={groups.map((g) => ({ id: g.id, label: g.label }))}
        sortOptions={[
          { id: "name", label: t("columns.name") },
          { id: "country", label: t("columns.country") },
          { id: "terms", label: t("columns.paymentTerms") },
          { id: "status", label: t("columns.status") },
        ]}
        searchPlaceholder={t("list.search")}
        loading={onBoard ? boardLoading : parties.query.isLoading || seekingMatch}
        error={onBoard ? board.error ?? parties.query.error : parties.query.error}
        onRetry={() => void (onBoard && board.error ? board.refetch() : parties.query.refetch())}
        isEmpty={onBoard ? !!board.error || isError || boardColumns.every((c) => c.items.length === 0) : rows.length === 0}
        empty={
          list.isFiltered
            ? { title: t("empty.filteredTitle"), body: t("empty.filteredBody") }
            : { title: t("empty.title"), body: t("empty.body"), primary: canWrite ? { label: t("list.add"), onClick: () => openNew() } : null }
        }
      >
        {(view) =>
          view === "board" && boardLoading ? <ListPageSkeleton /> : view === "board" ? (
            <Board
              label={t("list.boardLabel", { group: t(`groups.${boardGroup}`) })}
              columns={boardColumns}
              getId={(p) => p.id}
              getLabel={(p) => `${partyName(p)} · ${countryName(p.country)}`}
              href={(p) => `/parties/${p.id}`}
              lockedReason={boardGroup === "status" ? undefined : t(boardGroup === "role" ? "board.lockedRole" : "board.lockedCountry")}
              move={
                boardGroup === "status" && canWrite
                  ? {
                      check: (_p, _from, to) => (to === "archived" ? t("board.useArchive") : null),
                      onMove: (p, _from, to) => patch.mutateAsync({ party: p, patch: { is_active: to === "active" } }),
                    }
                  : undefined
              }
              onAdd={canWrite && boardGroup === "role" ? (key) => openNew(key as PartyRole) : undefined}
              addLabel={(c) => t("board.addIn", { group: c.label })}
              emptyText={t("board.empty")}
              renderCard={(p) => (
                <>
                  <span className="flex min-w-0 items-center gap-2">
                    <Flag country={p.country} size={14} />
                    <span className="truncate text-[13px] font-medium leading-tight" dir="auto">
                      {partyName(p)}
                    </span>
                  </span>
                  <span className="flex items-center justify-between gap-2 text-[12px] text-ink-4">
                    <span className="truncate">{countryName(p.country)}</span>
                    {!p.is_active && <span>{t("status.inactive")}</span>}
                  </span>
                  {boardGroup !== "role" && <RoleChips roles={p.roles} max={2} />}
                </>
              )}
            />
          ) : (
            <DataTable
              label={t("list.title")}
              list={list}
              rows={rows}
              columns={columns}
              getRowId={(p) => p.id}
              groups={groups}
              sorting="server"
              rowHref={(p) => `/parties/${p.id}`}
              rowActions={(p) => [
                { id: "open", label: t("actions.open"), href: `/parties/${p.id}` },
                { id: "edit", label: t("actions.edit"), href: `/parties/${p.id}?edit=1`, disabled: !canWrite || !!p.archived_at },
                { id: "contacts", label: t("actions.contacts"), href: `/parties/${p.id}?tab=contacts` },
                { id: "archive", label: t("actions.archive"), tone: "danger", separator: true, disabled: !canWrite || !!p.archived_at, onSelect: () => setArchiving(p) },
              ]}
              bulkActions={bulkActions}
              selectable={canWrite}
              hasMore={parties.hasMore}
              loadingMore={parties.isLoadingMore}
              onLoadMore={() => void parties.loadMore()}
              totalCount={list.isFiltered ? rows.length : total}
              persistKey="parties"
            />
          )
        }
      </ListPage>
      <NewPartyDrawer open={creating} onClose={closeNew} defaultRole={newRole} />
      {archiving && (
        <ArchiveDialog
          open
          onClose={() => setArchiving(null)}
          label={partyName(archiving)}
          noun={t("record.noun")}
          reasons={[t("archive.reasons.duplicate"), t("archive.reasons.stopped"), t("archive.reasons.closed")]}
          onConfirm={() => archive.mutateAsync({ partyId: archiving.id, version: archiving.version })}
          onDone={() => toast(t("archive.done", { name: partyName(archiving) }), { tone: "ok" })}
        />
      )}
      {bulkRole && (
        <BulkEditDialog
          open
          onClose={() => setBulkRole(null)}
          rows={bulkRole}
          noun={t("list.noun")}
          rowLabel={(p) => partyName(p)}
          fields={[{ id: "role", label: t("bulk.roleToAdd"), type: "select", options: PARTY_ROLES.map((r) => ({ value: r, label: roleLabel(r) })) }]}
          apply={async (p, _field, value) => {
            if (!value || p.roles.includes(value as PartyRole)) return;
            await patch.mutateAsync({ party: p, patch: { roles: [...p.roles, value as PartyRole] } });
          }}
        />
      )}
      {merging && <MergeDialog open onClose={() => setMerging(null)} survivorId={merging[0].id} duplicateId={merging[1].id} />}
    </>
  );
}
