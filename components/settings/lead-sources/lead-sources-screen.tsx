"use client";

// LEAD-01 lead sources: the places leads come from (your website form, IndiaMART, Alibaba, ...) — list, add (intake
// URL and signing secret shown once), edit (If-Match), switch on/off, rotate the secret, archive. Everything needs
// `settings:manage`, reads included: without it the screen shows the no-access state and never asks for the list.
import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { stateOf, type IssuedSecret, type LeadSource } from "@/lib/api/lead-sources/logic";
import { useArchiveLeadSource, useLeadSources, useUpdateLeadSource } from "@/lib/api/lead-sources/hooks";
import { leadSourceKeys } from "@/lib/api/lead-sources/keys";
import { formatDateTime, formatRelative } from "@/lib/format";
import { DataTable, ErrorPanel, ListEmpty, NoAccess, type TableColumn } from "@/components/patterns";
import { usePermissions } from "@/lib/permissions";
import { Button, ConfirmDialog, IconPlus, Switch, useToast } from "@/components/ui";
import { Panel, SettingsPage, StatusLabel, useHas, useRun } from "../kit";
import { RotateDialog } from "./rotate-dialog";
import { SecretDialog, type SecretView } from "./secret-dialog";
import { useKindLabel, useLeadT } from "./shared";
import { SourceDetailDrawer } from "./source-detail";
import { SourceFormDrawer } from "./source-form";

export function LeadSourcesScreen() {
  const { t } = useLeadT();
  const kindLabel = useKindLabel();
  const has = useHas();
  const canManage = has("settings:manage");
  const toast = useToast();
  const run = useRun();
  const client = useQueryClient();
  const [showArchived, setShowArchived] = useState(false);
  const { ready } = usePermissions();
  const noAccess = ready && !canManage;
  const list = useLeadSources(showArchived, canManage);
  const archive = useArchiveLeadSource();
  const update = useUpdateLeadSource();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<LeadSource | null>(null);
  const [rotating, setRotating] = useState<LeadSource | null>(null);
  const [archiving, setArchiving] = useState<LeadSource | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  // The one-time secret: local state only, cleared when its dialog closes.
  const [secret, setSecret] = useState<SecretView | null>(null);
  const detail = list.items.find((s) => s.id === detailId) ?? null;

  const onCreated = useCallback((issued: IssuedSecret) => setSecret({ issued }), []);
  const onRotated = useCallback((issued: IssuedSecret) => setSecret({ issued, rotated: true }), []);
  const copied = () => toast(t("toast.copied"), { tone: "ok" });
  const setOn = (s: LeadSource, on: boolean) => void run(() => update.save(s, { enabled: on }), { success: on ? t("toast.enabled") : t("toast.disabled") });
  // One modal at a time: an action from the drawer closes it first.
  const fromDrawer = (fn: (s: LeadSource) => void) => (s: LeadSource) => {
    setDetailId(null);
    fn(s);
  };

  const actions = (s: LeadSource) => [
    { id: "details", label: t("actions.details"), onSelect: () => setDetailId(s.id) },
    ...(canManage && !s.archived_at
      ? [
          { id: "edit", label: t("actions.edit"), onSelect: () => setEditing(s) },
          s.enabled ? { id: "disable", label: t("actions.disable"), onSelect: () => setOn(s, false) } : { id: "enable", label: t("actions.enable"), onSelect: () => setOn(s, true) },
          ...(s.auth_mode === "hmac" ? [{ id: "rotate", label: t("actions.rotate"), onSelect: () => setRotating(s) }] : []),
          { id: "archive", label: t("actions.archive"), onSelect: () => setArchiving(s) },
        ]
      : []),
  ];

  const columns: TableColumn<LeadSource>[] = [
    { id: "name", header: t("col.name"), value: (s) => s.name, width: 260, card: "title", cell: (s) => <bdi className="block truncate text-[13.5px] font-medium text-ink">{s.name}</bdi> },
    { id: "kind", header: t("col.kind"), value: (s) => kindLabel(s), width: 200, card: "subtitle", cell: (s) => <span className="text-ink-2">{kindLabel(s)}</span> },
    {
      id: "status",
      header: t("col.status"),
      value: (s) => stateOf(s),
      width: 130,
      card: "badge",
      cell: (s) => <StatusLabel tone={stateOf(s) === "active" ? "ok" : "neutral"}>{t(`state.${stateOf(s)}`)}</StatusLabel>,
    },
    {
      id: "last_lead",
      header: t("col.lastLead"),
      value: (s) => s.last_lead_at ?? "",
      width: 160,
      card: "meta",
      cell: (s) => (
        <span className="text-ink-3" title={s.last_lead_at ? formatDateTime(s.last_lead_at) : undefined}>
          {s.last_lead_at ? formatRelative(s.last_lead_at) : t("values.never")}
        </span>
      ),
    },
  ];

  return (
    <SettingsPage
      screen="LEAD-01"
      title={t("title")}
      description={t("intro")}
      actions={
        canManage ? (
          <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => setCreating(true)}>
            {t("create")}
          </Button>
        ) : undefined
      }
    >
      {!noAccess && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Switch checked={showArchived} onChange={setShowArchived} label={t("showArchived")} />
        </div>
      )}
      <Panel className="overflow-hidden">
        {noAccess ? (
          <NoAccess permission="settings:manage" />
        ) : list.query.error ? (
          <ErrorPanel error={list.query.error} onRetry={() => list.query.refetch()} />
        ) : (
          <DataTable
            label={t("tableLabel")}
            rows={list.items}
            columns={columns}
            getRowId={(s) => s.id}
            loading={list.query.isPending}
            fill={false}
            sorting="server"
            onRowOpen={(s) => setDetailId(s.id)}
            rowActions={actions}
            hasMore={list.hasMore}
            loadingMore={list.isLoadingMore}
            onLoadMore={() => void list.loadMore()}
            empty={<ListEmpty title={t("empty.title")} body={t("empty.body")} primary={canManage ? { label: t("create"), onClick: () => setCreating(true) } : undefined} />}
          />
        )}
      </Panel>

      <SourceDetailDrawer
        source={detail}
        onClose={() => setDetailId(null)}
        canManage={canManage}
        actions={{ onEdit: fromDrawer(setEditing), onRotate: fromDrawer(setRotating), onArchive: fromDrawer(setArchiving), onSetEnabled: setOn, onCopied: copied }}
      />
      {creating && <SourceFormDrawer mode="create" onClose={() => setCreating(false)} onSecret={onCreated} />}
      {editing && (
        <SourceFormDrawer
          mode="edit"
          source={editing}
          onSecret={onRotated}
          onClose={() => setEditing(null)}
          onReload={() => {
            setEditing(null);
            void client.invalidateQueries({ queryKey: leadSourceKeys.all });
          }}
        />
      )}
      {rotating && <RotateDialog source={rotating} onClose={() => setRotating(null)} onSecret={onRotated} />}
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchiving(null)}
        title={t("archive.title")}
        confirmLabel={t("archive.confirm")}
        tone="danger"
        onConfirm={async () => {
          if (!archiving) return;
          const ok = await run(() => archive.archive(archiving), { success: t("toast.archived") });
          if (ok) setArchiving(null);
        }}
      >
        <bdi className="mb-2 block break-all text-[13px] font-medium">{archiving?.name}</bdi>
        {t("archive.body")}
      </ConfirmDialog>
      <SecretDialog view={secret} onClose={() => setSecret(null)} onCopied={copied} />
    </SettingsPage>
  );
}
