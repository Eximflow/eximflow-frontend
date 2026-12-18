"use client";

// ECL-01 Export licences: the register of licences for controlled goods, with what is left on each.
import { usePermission } from "@/lib/permissions";
import { CreateLicence } from "./create-licence";
import { useEntities } from "@/lib/api/entities/hooks";
import { useEffect, useMemo, useState } from "react";
import { DataTable, DateText, ListPage, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { useFittedColumns } from "@/components/money/shared";
import { LICENCE_STATUSES, useExportLicences, useExportRegimes, balancePct, type ExportLicence } from "@/lib/api/export-controls";
import { cn } from "@/lib/cn";
import { StatusPill, capText, useRegimeName, useRisk } from "./shared";

function Left({ l, kind }: { l: ExportLicence; kind: "value" | "quantity" }) {
  const t = useRisk();
  const cap = kind === "value" ? l.value_cap : l.quantity_cap;
  const bal = kind === "value" ? l.value_balance : l.quantity_balance;
  if (cap == null || bal == null) return <span className="text-ink-4">{t("exportLicences.noCap")}</span>;
  const pct = balancePct(cap, bal) ?? 0;
  const unit = kind === "value" ? null : l.quantity_unit;
  return (
    <span className="flex flex-col leading-tight">
      <span className={cn("tabular-nums text-[12.5px]", pct <= 0 && "text-block-ink", pct > 0 && pct <= 15 && "text-warn-ink")}>{capText(bal, kind === "value" ? l.currency : null, unit)}</span>
      <span className="text-[11.5px] text-ink-4">{t("exportLicences.ofCap", { cap: capText(cap, kind === "value" ? l.currency : null, unit) ?? "" })}</span>
    </span>
  );
}

export function ExportLicencesScreen() {
  const t = useRisk();
  const canWrite = usePermission("trade:write");
  const [creating, setCreating] = useState(false);
  const q = useExportLicences();
  const regimes = useExportRegimes({});
  const entities = useEntities();
  const holders = useMemo(() => new Map((entities.data?.items ?? []).map(e => [e.id, e.legal_name])), [entities.data]);
  const { fetchNextPage, hasNextPage, isFetching, isError } = q.query;
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [fetchNextPage, hasNextPage, isFetching, isError, q.items.length]);
  const regimeName = useRegimeName();
  const items = q.items as ExportLicence[];
  const fields = useMemo<FilterField<ExportLicence>[]>(() => {
    const codes = [...new Set([...(regimes.data ?? []).map((r) => r.code), ...items.map((l) => l.regime)])];
    return [
      { id: "regime", label: t("exportLicences.regime"), type: "enum", options: codes.map((c) => ({ value: c, label: regimeName(c) })), value: (r) => r.regime },
      { id: "status", label: t("exportLicences.statusLabel"), type: "enum", options: LICENCE_STATUSES.map((s) => ({ value: s, label: t(`exportLicences.status.${s}`) })), value: (r) => r.status },
      { id: "valid_to", label: t("exportLicences.validTo"), type: "date", value: (r) => r.valid_to },
    ];
  }, [t, regimes.data, items, regimeName]);
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "valid", label: t("exportLicences.quick.valid"), clauses: [{ field: "status", op: "in", values: ["valid"] }] },
      { id: "expiring", label: t("exportLicences.quick.expiring"), clauses: [{ field: "valid_to", op: "next_days", values: ["60"] }] },
    ],
    [t],
  );
  const list = useListState<ExportLicence>({ page: "export-licences", fields, quickFilters: quick, defaults: { sort: [{ id: "valid_to", desc: false }] } });
  const rows = useMemo(() => list.apply(items, { search: (r) => [r.number, r.authority, r.regime, regimeName(r.regime),
    r.general_name, t(`exportLicences.kind.${r.kind}`), holders.get(r.entity_id),
    ...r.end_users.map(u => u.name), ...r.items.map(i => i.code)].join(" ") }), [list, items, regimeName, t, holders]);

  const columns = useMemo<TableColumn<ExportLicence>[]>(
    () => [
      { id: "number", header: t("exportLicences.number"), kind: "ref", width: 240, hideable: false, value: (r) => r.number, cell: (r) => <span className="flex flex-col leading-tight"><span className="mono text-[12.5px] font-medium">{r.number}</span>
        <span className="text-xs text-ink-3">{t(`exportLicences.kind.${r.kind}`)} · {holders.get(r.entity_id) ?? r.entity_id}</span></span>, card: "title" },
      { id: "regime", header: t("exportLicences.regime"), width: 170, value: (r) => regimeName(r.regime), card: "subtitle" },
      { id: "authority", header: t("exportLicences.authority"), width: 190, value: (r) => r.authority, card: "hidden" },
      { id: "valid_to", header: t("exportLicences.validity"), width: 150, kind: "date", value: (r) => r.valid_to, cell: (r) => <span className="flex flex-col leading-tight"><DateText value={r.valid_from} />{r.valid_to ? <DateText value={r.valid_to} /> : <span className="text-ink-4">{t("exportLicences.openEnded")}</span>}</span>, card: "subtitle" },
      { id: "value_left", header: t("exportLicences.valueLeft"), width: 160, value: (r) => r.value_balance ?? "", cell: (r) => <Left l={r} kind="value" />, card: "meta" },
      { id: "quantity_left", header: t("exportLicences.quantityLeft"), width: 150, value: (r) => r.quantity_balance ?? "", cell: (r) => <Left l={r} kind="quantity" />, card: "subtitle" },
      { id: "status", header: t("exportLicences.statusLabel"), kind: "status", value: (r) => r.status, cell: (r) => <StatusPill status={r.status} />, card: "badge" },
    ],
    [t, regimeName, holders],
  );
  const fitted = useFittedColumns(columns, ["authority", "quantity_left", "regime"]);

  // Search and totals are only reliable after every cursor has loaded.
  const incomplete = q.hasMore || q.query.isError;
  return (
    <>
    {canWrite && creating && <CreateLicence close={() => setCreating(false)} />}
    <ListPage
      primaryAction={canWrite ? {label: t("exportLicences.create"), onClick: () => setCreating(true)} : null}
      list={list}
      screen="ECL-01"
      title={t("exportLicences.title")}
      noun={t("exportLicences.noun")}
      count={incomplete ? undefined : rows.length}
      archivable={false}
      sortOptions={[{ id: "valid_to", label: t("exportLicences.validTo") }]}
      loading={q.query.isLoading || (q.hasMore && !q.query.isError)}
      error={q.query.error}
      onRetry={() => void q.query.refetch()}
      isEmpty={incomplete || rows.length === 0}
      empty={{ title: t("exportLicences.emptyTitle"), body: t("exportLicences.emptyBody") }}
    >
      <DataTable label={t("exportLicences.title")} list={list} rows={rows} columns={fitted} getRowId={(r) => r.id} sorting="client" rowHref={(r) => `/compliance/export-licences/${r.id}`} persistKey="export-licences" />
    </ListPage>
    </>
  );
}
