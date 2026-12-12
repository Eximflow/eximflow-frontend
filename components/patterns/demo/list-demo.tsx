"use client";

// W-01 List page — reference implementation (dev catalogue). Module screens follow docs/patterns/patterns.md.
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { etagFor } from "@/lib/api/core";
import { useCurrentPerson } from "@/lib/auth/use-current-person";
import { dayKey } from "@/lib/dates";
import { useNow } from "@/lib/use-now";
import { Board, Calendar, Timeline, type BoardColumn, type CalendarEvent, type TimelineRow } from "@/components/views";
import { PartyChip, RefChip } from "@/components/ui/display";
import { BulkEditDialog } from "../bulk/bulk-edit-dialog";
import { useExportWithToasts } from "../export/export-dialog";
import { usePatternsT } from "../i18n";
import { IconArchive, IconDownload, IconEdit } from "@/components/ui/icons";
import { ListPage } from "../list/list-page";
import { useListState, type QuickFilter } from "../list/url-state";
import { ArchiveDialog } from "../record/archive";
import { DateText, MoneyText, NotStated } from "../table/cells";
import { StatusText } from "../table/cells";
import { DataTable, type BulkAction, type TableColumn } from "../table/data-table";
import type { GroupDef } from "../table/totals";
import { sumMoneyList } from "../table/totals";
import { formatDecimal } from "../decimal";
import {
  ORDER_FIELDS,
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
  owners,
  statusLabel,
  statusTone,
  useArchiveDemoOrder,
  useDemoOrders,
  useUpdateDemoOrder,
  type DemoOrder,
  type OrderStatus,
} from "./orders";

const QUICK: QuickFilter[] = [
  { id: "mine", label: "Mine", clauses: [{ field: "owner", op: "in", values: ["me"] }] },
  { id: "due_week", label: "Due this week", clauses: [{ field: "due", op: "next_days", values: ["7"] }] },
  { id: "ready", label: "Ready to ship", clauses: [{ field: "status", op: "in", values: ["ready"] }] },
  { id: "unpaid", label: "Invoiced, unpaid", clauses: [{ field: "status", op: "in", values: ["invoiced"] }] },
];

const GROUPS: GroupDef<DemoOrder>[] = [
  { id: "status", label: "Status", value: (r) => r.status, labelOf: statusLabel, order: ORDER_STATUSES.map((s) => s.value) },
  { id: "buyer", label: "Buyer", value: (r) => r.buyer.id, labelOf: (_k, r) => r.buyer.name },
  { id: "owner", label: "Owner", value: (r) => r.owner?.id, labelOf: (_k, r) => r.owner?.name ?? "" },
  { id: "incoterm", label: "Incoterm", value: (r) => r.incoterm },
];

export function ListDemo() {
  const t = usePatternsT();
  const params = useSearchParams();
  const demoState = params.get("state"); // loading | empty | error | forbidden
  const now = useNow(60_000);
  const meId = useCurrentPerson()?.id;
  const list = useListState<DemoOrder>({
    page: "patterns-demo",
    fields: ORDER_FIELDS,
    quickFilters: QUICK,
    defaults: { sort: [{ id: "due", desc: false }] },
  });
  const orders = useDemoOrders(
    { q: list.q, clauses: list.clauses, sort: list.sort, archived: list.archived },
    { failWith: demoState === "error" ? 503 : demoState === "forbidden" ? 403 : null, empty: demoState === "empty" },
  );
  const update = useUpdateDemoOrder();
  const archive = useArchiveDemoOrder();
  const exportRows = useExportWithToasts();
  const [bulk, setBulk] = useState<DemoOrder[] | null>(null);
  const [archiving, setArchiving] = useState<DemoOrder | null>(null);
  const total = (orders.first as { total?: number } | undefined)?.total;

  const columns = useMemo<TableColumn<DemoOrder>[]>(
    () => [
      { id: "ref", header: "Order", kind: "ref", value: (r) => r.ref, cell: (r) => <RefChip value={r.ref} href={`/ui/patterns/record?id=${r.id}`} size="sm" />, card: "title", hideable: false },
      { id: "buyer", header: "Buyer", kind: "party", value: (r) => r.buyer.name, cell: (r) => <PartyChip name={r.buyer.name} country={r.buyer.country} />, card: "subtitle" },
      { id: "status", header: "Status", kind: "status", value: (r) => r.status, cell: (r) => <StatusText tone={statusTone(r.status)}>{statusLabel(r.status)}</StatusText>, card: "badge" },
      { id: "value", header: "Value", kind: "money", money: (r) => r.value, base: (r) => r.value_base, sum: true, card: "meta" },
      {
        id: "due",
        header: "Due",
        kind: "date",
        value: (r) => r.due,
        cell: (r) => <DateText value={r.due} mode={Math.abs(Date.parse(r.due) - now) < 10 * 86_400_000 ? "relative" : "absolute"} now={now} className={r.due < dayKey(now) && !["paid", "shipped", "invoiced"].includes(r.status) ? "text-block-ink" : undefined} />,
        card: "subtitle",
      },
      {
        id: "owner",
        header: "Owner",
        value: (r) => r.owner?.name ?? null,
        cell: (r) => (r.owner ? <span className="truncate">{meId && r.owner.id === meId ? `${r.owner.name} (${t("common.you")})` : r.owner.name}</span> : <NotStated />),
        card: "hidden",
      },
      {
        id: "incoterm",
        header: "Incoterm",
        width: 110,
        value: (r) => r.incoterm,
        edit: {
          type: "select",
          options: ["EXW", "FCA", "FOB", "CFR", "CIF", "DAP"].map((v) => ({ value: v, label: v })),
          save: (r, v) => update.mutateAsync({ id: r.id, patch: { incoterm: v }, ifMatch: etagFor(r.version) }),
          canEdit: (r) => !r.archived_at,
        },
        card: "hidden",
      },
      {
        id: "margin",
        header: "Margin %",
        kind: "number",
        width: 112,
        value: (r) => r.margin_pct,
        cell: (r) => (r.margin_pct ? <span className="mono">{r.margin_pct}%</span> : <NotStated />),
        edit: {
          type: "number",
          get: (r) => r.margin_pct ?? "",
          validate: (v) => (v && !/^\d{1,2}(\.\d)?$/.test(v) ? t("demo.marginInvalid") : null),
          save: (r, v) => update.mutateAsync({ id: r.id, patch: { margin_pct: v || null }, ifMatch: etagFor(r.version) }),
        },
        card: "hidden",
      },
      { id: "pod", header: "Port of discharge", value: (r) => r.pod, cell: (r) => <span className="mono text-ink-3">{r.pod}</span>, hidden: true },
      { id: "created", header: "Created", kind: "date", value: (r) => r.created_at, cell: (r) => <DateText value={r.created_at} />, hidden: true },
    ],
    [now, t, update, meId],
  );

  const bulkActions: BulkAction<DemoOrder>[] = [
    { id: "edit", label: t("demo.setField"), icon: <IconEdit size={14} />, run: (rows) => setBulk(rows) },
    {
      id: "export",
      label: t("demo.exportSelected"),
      icon: <IconDownload size={14} />,
      run: (rows, clear) => {
        void exportRows({ resource: "sales_orders", format: "xlsx", filters: { q: rows.map((r) => r.ref).join(" "), include_inactive: false } }, t("demo.noun"));
        clear();
      },
    },
    {
      id: "archive",
      label: t("demo.archive"),
      icon: <IconArchive size={14} />,
      tone: "danger",
      disabledReason: (rows) => (rows.some((r) => r.archived_at) ? t("demo.alreadyArchived") : null),
      run: async (rows, clear) => {
        for (const r of rows) await archive.mutateAsync({ id: r.id }).catch(() => undefined);
        clear();
      },
    },
  ];

  // ---- board ----
  const boardColumns = useMemo<BoardColumn<DemoOrder>[]>(
    () =>
      ORDER_STATUSES.map((s) => {
        const items = orders.items.filter((o) => o.status === s.value);
        const sum = sumMoneyList(items.map((o) => o.value_base))[0];
        return {
          key: s.value,
          label: s.label,
          items,
          glyph: <span aria-hidden="true" className={`size-2 rounded-full ${s.tone === "ok" ? "bg-ok" : s.tone === "warn" ? "bg-warn" : s.tone === "info" ? "bg-action" : "bg-ink-5"}`} />,
          meta: sum ? `${formatDecimal(sum.amount, { scale: 0 })} USD` : undefined,
        };
      }),
    [orders.items],
  );

  const events = useMemo<CalendarEvent[]>(
    () => orders.items.map((o) => ({ id: o.id, at: o.due, title: o.buyer.name, meta: o.ref, tone: statusTone(o.status) === "ok" ? "ok" : o.due < dayKey(now) ? "block" : "info", href: `/ui/patterns/record?id=${o.id}` })),
    [orders.items, now],
  );
  const timeline = useMemo<TimelineRow[]>(
    () =>
      orders.items.slice(0, 40).map((o) => ({
        id: o.id,
        title: o.ref,
        subtitle: o.buyer.name,
        ariaLabel: `${o.ref}, ${o.buyer.name}`,
        href: `/ui/patterns/record?id=${o.id}`,
        bars: [{ start: o.created_at, end: `${o.due}T12:00:00Z`, tone: o.status === "paid" ? "ok" : o.due < dayKey(now) ? "block" : "action", label: statusLabel(o.status) }],
      })),
    [orders.items, now],
  );

  return (
    <>
      <ListPage
        list={list}
        screen="W-01"
        title={t("demo.title")}
        noun={t("demo.noun")}
        count={total ?? null}
        views={["list", "board", "timeline", "calendar"]}
        primaryAction={{ label: t("demo.new"), href: "/ui/patterns/create", shortcut: "C" }}
        importAction={{ href: "/ui/patterns/import" }}
        exportResource="sales_orders"
        exportColumns={[
          { key: "number", label: "Number" },
          { key: "customer", label: "Customer" },
          { key: "status", label: "Status" },
          { key: "total", label: "Total" },
        ]}
        groupOptions={GROUPS.map((g) => ({ id: g.id, label: g.label }))}
        sortOptions={[
          { id: "due", label: "Due" },
          { id: "value", label: "Value" },
          { id: "ref", label: "Order" },
          { id: "buyer", label: "Buyer" },
          { id: "created_at", label: "Created" },
        ]}
        loading={demoState === "loading" || orders.query.isLoading}
        error={orders.query.error}
        onRetry={() => orders.query.refetch()}
        isEmpty={orders.items.length === 0}
        empty={{ title: t("demo.emptyTitle"), body: t("demo.emptyBody") }}
      >
        {(view) =>
          view === "board" ? (
            <Board
              label={t("demo.title")}
              columns={boardColumns}
              getId={(o) => o.id}
              getLabel={(o) => `${o.ref} · ${o.buyer.name}`}
              href={(o) => `/ui/patterns/record?id=${o.id}`}
              move={{
                check: (o, from, to) => (ORDER_TRANSITIONS[from as OrderStatus].includes(to as OrderStatus) ? null : t("demo.illegalMove", { from: statusLabel(from), to: statusLabel(to) })),
                onMove: (o, _from, to) => update.mutateAsync({ id: o.id, patch: { status: to as OrderStatus }, ifMatch: etagFor(o.version) }),
              }}
              renderCard={(o) => (
                <>
                  <span className="flex items-center justify-between gap-2">
                    <span className="mono text-[12px] font-medium text-ink-3">{o.ref}</span>
                    <MoneyText value={o.value} className="text-[12px]" />
                  </span>
                  <span className="text-[13px] font-medium leading-tight">{o.buyer.name}</span>
                  <span className="flex items-center justify-between text-[12px] text-ink-4">
                    <span>{o.incoterm} · {o.pod}</span>
                    <DateText value={o.due} />
                  </span>
                </>
              )}
            />
          ) : view === "calendar" ? (
            <Calendar label={t("demo.title")} events={events} now={now} caption={t("demo.calendarCaption")} />
          ) : view === "timeline" ? (
            <Timeline label={t("demo.title")} rows={timeline} now={now} />
          ) : (
            <DataTable
              label={t("demo.title")}
              list={list}
              rows={orders.items}
              columns={columns}
              getRowId={(o) => o.id}
              groups={GROUPS}
              sorting="server"
              rowHref={(o) => `/ui/patterns/record?id=${o.id}`}
              rowMuted={(o) => !!o.archived_at}
              rowActions={(o) => [
                { id: "open", label: t("demo.open"), href: `/ui/patterns/record?id=${o.id}` },
                { id: "edit", label: t("demo.setField"), onSelect: () => setBulk([o]) },
                { id: "archive", label: t("demo.archive"), tone: "danger", separator: true, disabled: !!o.archived_at, onSelect: () => setArchiving(o) },
              ]}
              bulkActions={bulkActions}
              hasMore={orders.hasMore}
              loadingMore={orders.isLoadingMore}
              onLoadMore={() => void orders.loadMore()}
              totalCount={total}
              persistKey="patterns-demo"
            />
          )
        }
      </ListPage>
      {bulk && (
        <BulkEditDialog
          open
          onClose={() => setBulk(null)}
          rows={bulk}
          noun={t("demo.noun")}
          rowLabel={(o) => o.ref}
          fields={[
            { id: "owner", label: "Owner", type: "select", options: owners().map((o) => ({ value: o.id, label: o.name })), clearable: true },
            { id: "status", label: "Status", type: "select", options: ORDER_STATUSES.map((s) => ({ value: s.value, label: s.label })) },
            { id: "due", label: "Due", type: "date" },
            { id: "incoterm", label: "Incoterm", type: "select", options: ["EXW", "FCA", "FOB", "CFR", "CIF", "DAP"].map((v) => ({ value: v, label: v })) },
          ]}
          apply={async (o, field, value) => {
            if (field === "status" && value && !ORDER_TRANSITIONS[o.status].includes(value as OrderStatus) && o.status !== value) throw new Error(t("demo.illegalMove", { from: statusLabel(o.status), to: statusLabel(value) }));
            const patch: Partial<DemoOrder> =
              field === "owner" ? { owner: value ? (owners().find((x) => x.id === value) ?? null) : null } : ({ [field]: value } as Partial<DemoOrder>);
            await update.mutateAsync({ id: o.id, patch, ifMatch: etagFor(o.version) });
          }}
        />
      )}
      {archiving && (
        <ArchiveDialog
          open
          onClose={() => setArchiving(null)}
          label={archiving.ref}
          noun={t("demo.nounOne")}
          reasons={[t("demo.reasonDuplicate"), t("demo.reasonBuyerCancelled"), t("demo.reasonTest")]}
          linked={[{ label: archiving.buyer.name }]}
          onConfirm={(reason) => archive.mutateAsync({ id: archiving.id, ifMatch: etagFor(archiving.version), reason })}
          dependentHref={(_d, ref) => `/ui/patterns/list?q=${encodeURIComponent(ref)}`}
        />
      )}
    </>
  );
}
