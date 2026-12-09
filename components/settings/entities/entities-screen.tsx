"use client";

// SET-18 Legal entities: the companies a group trades through, each with its own profile, numbering and base
// currency; the group summary and inter-company trades sit beside them.
import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDeleteEntity, useEntities, useUpdateEntity } from "@/lib/api/entities/hooks";
import type { Entity } from "@/lib/api/entities";
import { etagOf } from "@/lib/api/core/etag";
import { formatDate } from "@/lib/format";
import { DataTable, ErrorPanel, type TableColumn } from "@/components/patterns";
import { Button, Checkbox, ConfirmDialog, EmptyState, Flag, Pill, Segmented } from "@/components/ui";
import { countryName } from "@/components/ui/display";
import { IconPlus } from "@/components/ui/icons";
import { Panel, ReadOnlyNote, SettingsPage, useHas, useRun } from "../kit";
import { useErrorText } from "@/lib/i18n/errors";
import { EntityDetailDrawer } from "./entity-detail";
import { EntityForm } from "./entity-form";
import { GroupTab } from "./group-tab";
import { IntercompanyTab } from "./intercompany-tab";
import { useEntitiesT } from "./t";

type Tab = "entities" | "group" | "intercompany";

export function EntitiesScreen() {
  const { t } = useEntitiesT();
  const has = useHas();
  const canEdit = has("settings:manage");
  const canGroup = has("finance:read");
  const canTrade = has("trade:read");
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const asked = params.get("tab");
  const tab: Tab = asked === "group" && canGroup ? "group" : asked === "intercompany" && canTrade ? "intercompany" : "entities";
  const setTab = (next: Tab) => {
    const sp = new URLSearchParams(params.toString());
    if (next === "entities") sp.delete("tab");
    else sp.set("tab", next);
    router.replace(`${path}${sp.size ? `?${sp}` : ""}`, { scroll: false });
  };
  const [adding, setAdding] = useState(false);
  const tabs = [
    { key: "entities" as const, label: t("tabs.entities") },
    ...(canGroup ? [{ key: "group" as const, label: t("tabs.group") }] : []),
    ...(canTrade ? [{ key: "intercompany" as const, label: t("tabs.intercompany") }] : []),
  ];
  return (
    <SettingsPage
      screen="SET-18"
      title={t("title")}
      description={t("intro")}
      actions={
        canEdit ? (
          <Button variant="primary" size="sm" icon={<IconPlus size={13} />} onClick={() => setAdding(true)}>
            {t("add")}
          </Button>
        ) : null
      }
    >
      {!canEdit && <ReadOnlyNote>{t("readOnly")}</ReadOnlyNote>}
      {tabs.length > 1 && <Segmented label={t("tabs.label")} value={tab} onChange={setTab} items={tabs} className="self-start" />}
      {tab === "group" ? <GroupTab /> : tab === "intercompany" ? <IntercompanyTab /> : <EntityList canEdit={canEdit} />}
      <EntityForm entity={null} open={adding} onClose={() => setAdding(false)} />
    </SettingsPage>
  );
}

function EntityList({ canEdit }: { canEdit: boolean }) {
  const { t } = useEntitiesT();
  const has = useHas();
  const canSeeArchived = has("records:archived");
  const [showArchived, setShowArchived] = useState(false);
  const q = useEntities({ includeArchived: showArchived && canSeeArchived });
  const update = useUpdateEntity();
  const remove = useDeleteEntity();
  const run = useRun();
  const errorText = useErrorText();
  // Keep ids, not records: after a refetch (say, a 412) the drawers and the next write use the current version.
  const [openId, setOpenId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Entity | null>(null);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const rows = useMemo(() => [...(q.data?.items ?? [])].sort((a, b) => Number(!!a.archived_at) - Number(!!b.archived_at) || Number(b.is_default) - Number(a.is_default) || a.code.localeCompare(b.code)), [q.data]);

  const open = rows.find((e) => e.id === openId) ?? null;
  const editing = rows.find((e) => e.id === editingId) ?? null;
  const setOpen = (e: Entity | null) => setOpenId(e?.id ?? null);
  const setEditing = (e: Entity | null) => setEditingId(e?.id ?? null);

  const columns: TableColumn<Entity>[] = [
    {
      id: "code",
      header: t("col.code"),
      value: (e) => e.code,
      width: 190,
      card: "title",
      cell: (e) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="mono font-medium text-ink">{e.code}</span>
          {e.is_default && <Pill tone="ok">{t("badge.default")}</Pill>}
          {e.archived_at && <Pill tone="neutral">{t("badge.archived", { date: formatDate(e.archived_at) })}</Pill>}
        </span>
      ),
    },
    {
      id: "name",
      header: t("col.legalName"),
      value: (e) => e.legal_name,
      width: 300,
      card: "subtitle",
      cell: (e) => (
        <span className="min-w-0">
          <span className="block truncate text-ink">{e.legal_name}</span>
          {e.trade_name && <span className="block truncate text-[12px] text-ink-4">{e.trade_name}</span>}
        </span>
      ),
    },
    {
      id: "country",
      header: t("col.country"),
      value: (e) => countryName(e.country),
      width: 200,
      card: "meta",
      cell: (e) => (
        <span className="inline-flex items-center gap-1.5 text-ink-2">
          <Flag country={e.country} size={14} />
          {countryName(e.country)}
        </span>
      ),
    },
    { id: "currency", header: t("col.currency"), value: (e) => e.base_currency, width: 120, card: "badge", cell: (e) => <span className="mono text-ink-2">{e.base_currency}</span> },
  ];

  if (q.error) return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <Panel className="overflow-hidden">
      {canSeeArchived && (
        <div className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5">
          <Checkbox checked={showArchived} onChange={setShowArchived} label={t("showArchived")} />
        </div>
      )}
      <DataTable
        label={t("title")}
        rows={rows}
        columns={columns}
        getRowId={(e) => e.id}
        loading={q.isPending}
        fill={false}
        rowMuted={(e) => !!e.archived_at}
        onRowOpen={setOpen}
        rowActions={
          canEdit
            ? (e) =>
                e.archived_at
                  ? []
                  : [
                      { id: "edit", label: t("actions.edit"), onSelect: () => setEditing(e) },
                      ...(!e.is_default
                        ? [{ id: "default", label: t("actions.makeDefault"), onSelect: () => void run(() => update.mutateAsync({ path: { entity_id: e.id }, body: { is_default: true }, ifMatch: etagOf(e) }), { success: t("actions.nowDefault", { code: e.code }) }) }]
                        : []),
                      { id: "delete", label: t("actions.delete"), tone: "danger" as const, onSelect: () => (setDeleteError(null), setDeleting(e)) },
                    ]
            : undefined
        }
        empty={
          <EmptyState title={t("empty.title")} drawing="doc">
            {t("empty.body")}
          </EmptyState>
        }
      />
      <EntityDetailDrawer
        entity={open}
        onClose={() => setOpen(null)}
        onEdit={(e) => {
          setOpen(null);
          setEditing(e);
        }}
      />
      <EntityForm entity={editing} open={!!editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        tone="danger"
        title={t("delete.title", { code: deleting?.code ?? "" })}
        confirmLabel={t("delete.confirm")}
        onConfirm={async () => {
          const e = deleting!;
          try {
            await remove.mutateAsync({ path: { entity_id: e.id } });
            setDeleting(null);
            await run(async () => undefined, { success: t("delete.done", { code: e.code }) });
          } catch (err) {
            setDeleteError(err);
          }
        }}
      >
        {deleteError ? (
          <p role="alert" className="m-0 text-block-ink">
            {errorText(deleteError)}
          </p>
        ) : (
          t("delete.body")
        )}
      </ConfirmDialog>
    </Panel>
  );
}
