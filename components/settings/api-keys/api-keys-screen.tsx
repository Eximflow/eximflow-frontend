"use client";

// SET-19 API keys: workspace keys for the public API (ADR 0146): list, create (token shown once), edit, rotate,
// revoke and each key's request log. Every key route, reads included, needs `integrations:manage` (backend
// `api_keys.py`): without it the screen shows the no-access state and never asks for the list.
import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { canEdit, canRevoke, canRotate, MAX_OVERLAP_HOURS, stateTone, type ApiKey, type ApiScope, type IssuedSecret } from "@/lib/api/api-keys";
import { useApiKeys, useRevokeApiKey } from "@/lib/api/api-keys/hooks";
import { apiKeyKeys } from "@/lib/api/api-keys/keys";
import { formatDate, formatRelative } from "@/lib/format";
import { DataTable, ErrorPanel, ListEmpty, NoAccess, type TableColumn } from "@/components/patterns";
import { usePermissions } from "@/lib/permissions";
import { Button, ConfirmDialog, IconPlus, Switch, useToast } from "@/components/ui";
import { DATE_Y, Panel, SettingsPage, StatusLabel, useHas, useRun, useSettingsT } from "../kit";
import { MemberName, useApiKeysT, useScopeLabel } from "./shared";
import { KeyDetailDrawer } from "./key-detail";
import { KeyFormDialog } from "./key-form";
import { RotateDialog } from "./rotate-dialog";
import { SecretDialog, type SecretView } from "./secret-dialog";

export function ApiKeysScreen() {
  const { t, tx } = useApiKeysT();
  const { t: st } = useSettingsT();
  const has = useHas();
  const canManage = has("integrations:manage");
  const toast = useToast();
  const run = useRun();
  const client = useQueryClient();
  const scopeLabel = useScopeLabel();
  const [showRevoked, setShowRevoked] = useState(false);
  const { ready } = usePermissions();
  const noAccess = ready && !canManage;
  const list = useApiKeys(showRevoked, canManage);
  const revoke = useRevokeApiKey();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ApiKey | null>(null);
  const [rotating, setRotating] = useState<ApiKey | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  // The one-time secret: local state only, cleared when its dialog closes.
  const [secret, setSecret] = useState<SecretView | null>(null);
  const detail = list.items.find((k) => k.id === detailId) ?? null;

  const onCreated = useCallback((issued: IssuedSecret) => setSecret({ issued }), []);
  const onRotated = useCallback((issued: IssuedSecret, until: string) => setSecret({ issued, oldUntil: until }), []);
  // After a rotation the list refetches: prefer the server's expiry of the old key over the local estimate.
  const oldKey = secret?.issued.key.rotated_from_id ? list.items.find((k) => k.id === secret.issued.key.rotated_from_id) : undefined;
  const secretView = secret && secret.oldUntil && oldKey?.expires_at ? { ...secret, oldUntil: oldKey.expires_at } : secret;

  const actions = (k: ApiKey) => [
    { id: "details", label: t("actions.details"), onSelect: () => setDetailId(k.id) },
    ...(canManage && canEdit(k) ? [{ id: "edit", label: t("actions.edit"), onSelect: () => setEditing(k) }] : []),
    ...(canManage && canRotate(k) ? [{ id: "rotate", label: t("actions.rotate"), onSelect: () => setRotating(k) }] : []),
    ...(canManage && canRevoke(k) ? [{ id: "revoke", label: t("actions.revoke"), onSelect: () => setRevoking(k) }] : []),
  ];

  const columns: TableColumn<ApiKey>[] = [
    { id: "name", header: t("col.name"), value: (k) => k.name, width: 200, card: "title", cell: (k) => <span className="font-medium text-ink">{k.name}</span> },
    { id: "key_id", header: t("col.keyId"), value: (k) => k.key_id, width: 180, card: "hidden", cell: (k) => <span className="mono text-[12.5px] text-ink-2">{k.key_id}</span> },
    { id: "hint", header: t("col.hint"), value: (k) => k.hint, width: 200, card: "subtitle", cell: (k) => <span className="mono text-[12.5px] text-ink-3">{k.hint}</span> },
    {
      id: "scopes",
      header: t("col.scopes"),
      value: (k) => k.scopes.map(scopeLabel).join(", "),
      width: 280,
      card: "meta",
      cell: (k) => <ScopeSummary scopes={k.scopes} />,
    },
    { id: "member", header: t("col.member"), value: (k) => k.member?.name ?? "", width: 160, card: "meta", cell: (k) => <MemberName member={k.member} /> },
    { id: "state", header: t("col.state"), value: (k) => k.state, width: 120, card: "badge", cell: (k) => <StatusLabel tone={stateTone(k.state)}>{tx(`state.${k.state}`)}</StatusLabel> },
    { id: "last_used", header: t("col.lastUsed"), value: (k) => k.last_used_at ?? "", width: 140, card: "meta", cell: (k) => <span className="text-ink-3">{k.last_used_at ? formatRelative(k.last_used_at) : t("values.neverUsed")}</span> },
    { id: "expires", header: t("col.expires"), value: (k) => k.expires_at ?? "", width: 140, cell: (k) => <span className="text-ink-3">{k.expires_at ? formatDate(k.expires_at, DATE_Y) : t("values.never")}</span> },
  ];

  const title = st("sections.api-keys.label" as never);
  return (
    <SettingsPage
      screen="SET-19"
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
          <Switch checked={showRevoked} onChange={setShowRevoked} label={t("showRevoked")} />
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
            getRowId={(k) => k.id}
            loading={list.query.isPending}
            fill={false}
            sorting="server"
            onRowOpen={(k) => setDetailId(k.id)}
            rowActions={actions}
            hasMore={list.hasMore}
            loadingMore={list.isLoadingMore}
            onLoadMore={() => void list.loadMore()}
            empty={<ListEmpty title={t("empty.title")} body={t("empty.body")} primary={canManage ? { label: t("create"), onClick: () => setCreating(true) } : undefined} />}
          />
        )}
      </Panel>

      <KeyDetailDrawer
        apiKey={detail}
        onClose={() => setDetailId(null)}
        canManage={canManage}
        // One modal at a time: an action from the drawer closes it first.
        onEdit={(k) => {
          setDetailId(null);
          setEditing(k);
        }}
        onRotate={(k) => {
          setDetailId(null);
          setRotating(k);
        }}
        onRevoke={(k) => {
          setDetailId(null);
          setRevoking(k);
        }}
      />
      {creating && <KeyFormDialog mode="create" onClose={() => setCreating(false)} onSecret={onCreated} />}
      {editing && (
        <KeyFormDialog
          mode="edit"
          apiKey={editing}
          onClose={() => setEditing(null)}
          onReload={() => {
            setEditing(null);
            void client.invalidateQueries({ queryKey: apiKeyKeys.all });
          }}
        />
      )}
      {rotating && <RotateDialog apiKey={rotating} max={MAX_OVERLAP_HOURS} onClose={() => setRotating(null)} onSecret={onRotated} />}
      <ConfirmDialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title={revoking ? t("revoke.title", { name: revoking.name }) : ""}
        confirmLabel={t("revoke.confirm")}
        tone="danger"
        onConfirm={async () => {
          if (!revoking) return;
          const ok = await run(() => revoke.revoke(revoking), { success: t("revoke.done") });
          if (ok) setRevoking(null);
        }}
      >
        {t("revoke.body")}
      </ConfirmDialog>
      <SecretDialog view={secretView} onClose={() => setSecret(null)} onCopied={() => toast(t("secret.copied"), { tone: "ok" })} />
    </SettingsPage>
  );
}

/** The first two scope labels and "+N more"; the full list in the tooltip. */
function ScopeSummary({ scopes }: { scopes: ApiScope[] }) {
  const { t } = useApiKeysT();
  const label = useScopeLabel();
  const all = scopes.map(label);
  const shown = all.slice(0, 2);
  return (
    <span className="block min-w-0 truncate text-[12.5px] text-ink-3" title={all.join("\n")}>
      {shown.join(" · ")}
      {all.length > shown.length && <span className="ms-1 text-ink-4">{t("values.moreScopes", { count: all.length - shown.length })}</span>}
    </span>
  );
}
