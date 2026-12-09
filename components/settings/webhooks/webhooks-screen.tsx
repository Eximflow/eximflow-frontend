"use client";

// SET-20 webhooks (ADR 0147): outbound subscriptions — list, add (signing secret shown once), edit (If-Match),
// enable/disable, rotate the secret with overlap, send a test event, archive, and each subscription's deliveries
// with payload, attempts and redeliver. Subscriptions and deliveries need `integrations:manage`, reads included
// (backend `webhook_subscriptions.py`): without it the screen shows the no-access state and never asks for the list.
import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { canSend, isLive, stateOf, stateTone, type IssuedSecret, type Webhook } from "@/lib/api/webhooks";
import { useArchiveWebhook, useSetWebhookEnabled, useTestWebhook, useWebhooks } from "@/lib/api/webhooks/hooks";
import { webhookKeys } from "@/lib/api/webhooks/keys";
import { formatDateTime, formatRelative } from "@/lib/format";
import { DataTable, ErrorPanel, ListEmpty, NoAccess, type TableColumn } from "@/components/patterns";
import { usePermissions } from "@/lib/permissions";
import { Button, ConfirmDialog, IconPlus, Switch, useToast } from "@/components/ui";
import { Panel, SettingsPage, StatusLabel, useHas, useLabel, useRun } from "../kit";
import { useWebhooksT } from "./shared";
import { WebhookDetailDrawer } from "./webhook-detail";
import { WebhookFormDialog } from "./webhook-form";
import { RotateDialog } from "./rotate-dialog";
import { SecretDialog, type SecretView } from "./secret-dialog";

export function WebhooksScreen() {
  const { t, tx } = useWebhooksT();
  const label = useLabel();
  const has = useHas();
  const canManage = has("integrations:manage");
  const toast = useToast();
  const run = useRun();
  const client = useQueryClient();
  const [showArchived, setShowArchived] = useState(false);
  const { ready } = usePermissions();
  const noAccess = ready && !canManage;
  const list = useWebhooks(showArchived, canManage);
  const archive = useArchiveWebhook();
  const enabled = useSetWebhookEnabled();
  const test = useTestWebhook();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Webhook | null>(null);
  const [rotating, setRotating] = useState<Webhook | null>(null);
  const [archiving, setArchiving] = useState<Webhook | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  // The one-time secret: local state only, cleared when its dialog closes.
  const [secret, setSecret] = useState<SecretView | null>(null);
  const detail = list.items.find((w) => w.id === detailId) ?? null;

  const onCreated = useCallback((issued: IssuedSecret) => setSecret({ issued }), []);
  const onRotated = useCallback((issued: IssuedSecret) => setSecret({ issued, rotated: true }), []);
  const setOn = (w: Webhook, on: boolean) => void run(() => enabled.setEnabled(w, on), { success: on ? t("toast.enabled") : t("toast.disabled") });
  const sendTest = (w: Webhook) => void run(() => test.send(w), { success: t("toast.testQueued") });
  // One modal at a time: an action from the drawer closes it first.
  const fromDrawer = (fn: (w: Webhook) => void) => (w: Webhook) => {
    setDetailId(null);
    fn(w);
  };

  const actions = (w: Webhook) => [
    { id: "details", label: t("actions.details"), onSelect: () => setDetailId(w.id) },
    ...(canManage && isLive(w)
      ? [
          { id: "edit", label: t("actions.edit"), onSelect: () => setEditing(w) },
          w.status === "active" ? { id: "disable", label: t("actions.disable"), onSelect: () => setOn(w, false) } : { id: "enable", label: t("actions.enable"), onSelect: () => setOn(w, true) },
          ...(canSend(w) ? [{ id: "test", label: t("actions.test"), onSelect: () => sendTest(w) }] : []),
          { id: "rotate", label: t("actions.rotate"), onSelect: () => setRotating(w) },
          { id: "archive", label: t("actions.archive"), onSelect: () => setArchiving(w) },
        ]
      : []),
  ];

  const columns: TableColumn<Webhook>[] = [
    {
      id: "url",
      header: t("col.url"),
      value: (w) => w.url,
      width: 320,
      card: "title",
      cell: (w) => (
        <span className="flex min-w-0 flex-col">
          <bdi className="mono block truncate text-[12.5px] text-ink" title={w.url}>
            {w.url}
          </bdi>
          {w.description && <span className="truncate text-[12px] text-ink-4">{w.description}</span>}
        </span>
      ),
    },
    { id: "events", header: t("col.events"), value: (w) => w.event_types.length, width: 110, card: "meta", cell: (w) => <span className="text-ink-3">{t("values.eventCount", { count: w.event_types.length })}</span> },
    { id: "acts_as", header: t("col.actsAs"), value: (w) => w.acts_as.label, width: 160, card: "subtitle", cell: (w) => <span className="text-ink-2">{w.acts_as.label || t("values.roleUnknown")}</span> },
    {
      id: "status",
      header: t("col.status"),
      value: (w) => stateOf(w),
      width: 180,
      card: "badge",
      cell: (w) => {
        const s = stateOf(w);
        return (
          <span className="flex min-w-0 flex-col items-start gap-0.5">
            <StatusLabel tone={stateTone(s)}>{tx(`state.${s}`)}</StatusLabel>
            {s === "failing" && w.failing_since && <span className="text-[12px] text-ink-4">{t("values.failingSince", { date: formatDateTime(w.failing_since) })}</span>}
          </span>
        );
      },
    },
    { id: "last_success", header: t("col.lastSuccess"), value: (w) => w.last_success_at ?? "", width: 140, card: "subtitle", cell: (w) => <span className="text-ink-3" title={w.last_success_at ? formatDateTime(w.last_success_at) : undefined}>{w.last_success_at ? formatRelative(w.last_success_at) : t("values.never")}</span> },
    { id: "last_failure", header: t("col.lastFailure"), value: (w) => w.last_failure_at ?? "", width: 140, cell: (w) => <span className="text-ink-3" title={w.last_failure_at ? formatDateTime(w.last_failure_at) : undefined}>{w.last_failure_at ? formatRelative(w.last_failure_at) : t("values.never")}</span> },
  ];

  const title = label("sections", "webhooks.label", t("tableLabel"));
  return (
    <SettingsPage
      screen="SET-20"
      title={title}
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
          <NoAccess permission="integrations:manage" />
        ) : list.query.error ? (
          <ErrorPanel error={list.query.error} onRetry={() => list.query.refetch()} />
        ) : (
          <DataTable
            label={t("tableLabel")}
            rows={list.items}
            columns={columns}
            getRowId={(w) => w.id}
            loading={list.query.isPending}
            fill={false}
            sorting="server"
            onRowOpen={(w) => setDetailId(w.id)}
            rowActions={actions}
            hasMore={list.hasMore}
            loadingMore={list.isLoadingMore}
            onLoadMore={() => void list.loadMore()}
            empty={<ListEmpty title={t("empty.title")} body={t("empty.body")} primary={canManage ? { label: t("create"), onClick: () => setCreating(true) } : undefined} />}
          />
        )}
      </Panel>

      <WebhookDetailDrawer
        webhook={detail}
        onClose={() => setDetailId(null)}
        canManage={canManage}
        actions={{
          onEdit: fromDrawer(setEditing),
          onRotate: fromDrawer(setRotating),
          onArchive: fromDrawer(setArchiving),
          onSetEnabled: setOn,
          onTest: sendTest,
        }}
      />
      {creating && <WebhookFormDialog mode="create" onClose={() => setCreating(false)} onSecret={onCreated} />}
      {editing && (
        <WebhookFormDialog
          mode="edit"
          webhook={editing}
          onClose={() => setEditing(null)}
          onReload={() => {
            setEditing(null);
            void client.invalidateQueries({ queryKey: webhookKeys.all });
          }}
        />
      )}
      {rotating && <RotateDialog webhook={rotating} onClose={() => setRotating(null)} onSecret={onRotated} />}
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
        <bdi className="mono mb-2 block break-all text-[12.5px]">{archiving?.url}</bdi>
        {t("archive.body")}
      </ConfirmDialog>
      <SecretDialog view={secret} onClose={() => setSecret(null)} onCopied={() => toast(t("toast.copied"), { tone: "ok" })} />
    </SettingsPage>
  );
}
