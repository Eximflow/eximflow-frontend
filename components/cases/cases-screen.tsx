"use client";

// CAS-01 Cases: what buyers and suppliers raised, who owns it, when it's due. "Mine" and "Overdue" quick filters.
import { useMemo } from "react";
import { DataTable, DateText, ListPage, NotStated, useListState, type FilterClause, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { Avatar, RefChip } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/use-now";
import { CASE_CATEGORIES, CASE_PRIORITIES, CASE_STATUSES, caseDue, priorityRank, searchText, type CaseListQuery, type CasePriority, type CaseRead, type CaseStatus } from "@/lib/api/cases";
import { useCases, usePartyOptionsLoader } from "@/lib/api/cases/hooks";
import { useMeId, useWorkspacePeople } from "@/lib/api/operations/hooks";
import { caseHref, CaseStatusText, PriorityPill, useCasesT } from "./shared";

/**
 * What `list_cases` understands: q, status, party, owner, priority, category and overdue. Party, owner, priority and
 * category go to the server with one value; with several, the filter applies to the loaded rows only.
 */
export function serverQuery(list: { q: string; clauses: FilterClause[] }, meId: string): CaseListQuery {
  const out: CaseListQuery = {};
  if (list.q.trim()) out.q = list.q.trim();
  const pick = (field: string) => list.clauses.find((c) => c.field === field && c.op === "in" && c.values.length);
  const status = pick("status");
  if (status) out.status = status.values as CaseStatus[];
  const priority = pick("priority");
  if (priority?.values.length === 1) out.priority = priority.values[0] as CasePriority;
  const category = pick("category");
  if (category?.values.length === 1) out.category = category.values[0] as CaseRead["category"];
  const party = pick("party");
  if (party?.values.length === 1) out.party_id = party.values[0];
  const owner = pick("owner");
  if (owner?.values.length === 1) out.owner_id = owner.values[0] === "me" ? meId : owner.values[0];
  if (list.clauses.some((c) => c.field === "overdue" && c.op === "is_true")) out.overdue = true;
  return out;
}

export function CasesScreen() {
  const { c } = useCasesT();
  const meId = useMeId();
  const people = useWorkspacePeople();
  const now = useNow(60_000);
  const loadParties = usePartyOptionsLoader();

  const fields = useMemo<FilterField<CaseRead>[]>(
    () => [
      { id: "status", label: c("col.status"), type: "enum", options: CASE_STATUSES.map((s) => ({ value: s, label: c(`status.${s}`) })), value: (r) => r.status },
      { id: "priority", label: c("col.priority"), type: "enum", options: CASE_PRIORITIES.map((s) => ({ value: s, label: c(`priority.${s}`) })), value: (r) => r.priority },
      { id: "category", label: c("col.category"), type: "enum", options: CASE_CATEGORIES.map((s) => ({ value: s, label: c(`category.${s}`) })), value: (r) => r.category },
      { id: "owner", label: c("col.owner"), type: "user", options: (people.data ?? []).filter((p) => p.canTrade).map((p) => ({ value: p.id, label: p.name })), value: (r) => r.owner_id },
      { id: "party", label: c("col.party"), type: "ref", operators: ["in"], loadOptions: loadParties, value: (r) => r.party_id },
      { id: "overdue", label: c("quick.overdue"), type: "boolean", value: (r) => caseDue(r, now).kind === "overdue" },
      { id: "due", label: c("col.due"), type: "date", value: (r) => r.due_at },
      { id: "created", label: c("col.opened"), type: "date", value: (r) => r.created_at },
    ],
    [c, people.data, now, loadParties],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "mine", label: c("quick.mine"), clauses: [{ field: "owner", op: "in", values: ["me"] }] },
      { id: "overdue", label: c("quick.overdue"), clauses: [{ field: "overdue", op: "is_true", values: [] }] },
      { id: "open", label: c("quick.open"), clauses: [{ field: "status", op: "in", values: ["open", "waiting_on_party", "waiting_on_us", "reopened"] }] },
    ],
    [c],
  );
  const list = useListState<CaseRead>({ page: "cases", fields, quickFilters: quick, defaults: { sort: [{ id: "created", desc: true }] }, sortToQuery: () => ({}) });
  const rows = useCases({ ...serverQuery(list, meId), limit: 50 });
  const shown = useMemo(
    () => list.apply(rows.items.filter((r) => !r.archived_at), { search: searchText }),
    [list, rows.items],
  );

  const columns = useMemo<TableColumn<CaseRead>[]>(
    () => [
      { id: "ref", header: c("col.ref"), kind: "ref", width: 140, hideable: false, value: (r) => r.ref, cell: (r) => <RefChip value={r.ref} href={caseHref(r)} size="sm" />, card: "title" },
      { id: "subject", header: c("col.subject"), minWidth: 240, value: (r) => r.subject, cell: (r) => <span className="truncate text-ink" dir="auto">{r.subject}</span>, card: "subtitle" },
      { id: "party", header: c("col.party"), kind: "party", width: 200, value: (r) => r.party_name, cell: (r) => (r.party_name ? <span className="truncate" dir="auto">{r.party_name}</span> : <NotStated />), card: "subtitle" },
      { id: "category", header: c("col.category"), width: 130, value: (r) => r.category, cell: (r) => <span className="text-[12.5px] text-ink-3">{c(`category.${r.category}`)}</span>, card: "hidden" },
      { id: "priority", header: c("col.priority"), width: 110, value: (r) => priorityRank(r.priority), cell: (r) => <PriorityPill priority={r.priority} />, card: "subtitle" },
      {
        id: "owner",
        header: c("col.owner"),
        width: 170,
        value: (r) => r.owner_name,
        cell: (r) =>
          r.owner_name ? (
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px]">
              <Avatar name={r.owner_name} size="xs" />
              <span className="truncate">{r.owner_name}</span>
            </span>
          ) : (
            <span className="text-[12.5px] text-ink-4">{c("unassigned")}</span>
          ),
        card: "hidden",
      },
      {
        id: "due",
        header: c("col.due"),
        kind: "date",
        width: 140,
        value: (r) => r.due_at,
        cell: (r) => {
          const due = caseDue(r, now);
          if (due.kind === "none") return <span className="text-ink-4">—</span>;
          return (
            <span data-tone={due.tone} data-overdue={due.kind === "overdue" ? "true" : undefined} className={cn("inline-flex items-center", due.kind === "overdue" ? "font-semibold text-block-ink" : due.kind === "today" ? "text-warn-ink" : "text-ink-2")}>
              <DateText value={r.due_at} mode="relative" now={now} />
            </span>
          );
        },
        card: "meta",
      },
      { id: "status", header: c("col.status"), kind: "status", width: 150, value: (r) => r.status, cell: (r) => <CaseStatusText status={r.status} />, card: "badge" },
      { id: "created", header: c("col.opened"), kind: "date", width: 120, hidden: true, value: (r) => r.created_at, cell: (r) => <DateText value={r.created_at} mode="relative" now={now} />, card: "hidden" },
    ],
    [c, now],
  );

  return (
    <ListPage
      list={list}
      screen="CAS-01"
      title={c("title")}
      noun={c("noun")}
      count={shown.length}
      archivable={false}
      searchPlaceholder={c("search")}
      sortOptions={[
        { id: "due", label: c("col.due") },
        { id: "created", label: c("col.opened") },
      ]}
      loading={rows.query.isLoading}
      error={rows.query.error}
      onRetry={() => void rows.query.refetch()}
      isEmpty={!rows.query.isLoading && shown.length === 0}
      empty={{ title: c("list.emptyTitle"), body: c("list.emptyBody"), primary: { label: c("list.openInbox"), href: "/inbox" } }}
    >
      <DataTable
        label={c("title")}
        list={list}
        rows={shown}
        columns={columns}
        getRowId={(r) => r.id}
        sorting="client"
        rowHref={(r) => caseHref(r)}
        hasMore={rows.hasMore}
        loadingMore={rows.isLoadingMore}
        onLoadMore={() => void rows.loadMore()}
        persistKey="cases"
      />
    </ListPage>
  );
}
