"use client";

// SET-13 cloud drive tiles: one per provider the backend lists. Connect (opens the provider's consent page in a new
// tab), choose the folder shipments are saved under, disconnect. Changes need `integrations:manage`.
import { useState } from "react";
import { cn } from "@/lib/cn";
import { Button, ConfirmDialog, Pill, Skeleton } from "@/components/ui";
import { IconExternal, IconFile } from "@/components/ui/icons";
import { ErrorPanel } from "@/components/patterns";
import { Panel, StatusLabel, useRun } from "@/components/settings/kit";
import { useConnectDrive, useDisconnectDrive, useDrives } from "@/lib/api/drives/hooks";
import { driveTileState, safeRedirect, type DriveTileState } from "@/lib/api/drives/logic";
import type { DriveProviderStatus } from "@/lib/api/drives/types";
import { ChooseFolderDialog } from "./choose-folder-dialog";
import { PROVIDER_NAMES, useDriveT } from "./shared";

const TONE: Record<DriveTileState, "ok" | "warn" | "neutral" | "info"> = { connected: "ok", connecting: "info", needs_attention: "warn", not_connected: "neutral", unavailable: "neutral" };

/** `<li>` tiles for the Files section of the integrations page. */
export function DriveTiles({ canManage }: { canManage: boolean }) {
  const t = useDriveT();
  const q = useDrives();
  if (q.isPending && !q.error) {
    return (
      <li aria-busy="true" className="md:col-span-2 ultra:col-span-3">
        <Skeleton className="h-[120px] w-full" rounded="card" />
      </li>
    );
  }
  if (q.error || !q.data) {
    return (
      <li className="md:col-span-2 ultra:col-span-3">
        <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
      </li>
    );
  }
  const providers = q.data.providers;
  if (providers.length === 0) {
    return (
      <li className="md:col-span-2 ultra:col-span-3">
        <p className="m-0 rounded-card bg-subtle/60 px-4 py-6 text-center text-[13px] text-ink-4">{t("drives.empty")}</p>
      </li>
    );
  }
  return (
    <>
      {providers.map((p) => (
        <li key={p.provider}>
          <DriveTile status={p} canManage={canManage} />
        </li>
      ))}
    </>
  );
}

export function DriveTile({ status, canManage }: { status: DriveProviderStatus; canManage: boolean }) {
  const t = useDriveT();
  const run = useRun();
  const connect = useConnectDrive();
  const disconnect = useDisconnectDrive();
  const [choosing, setChoosing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const state = driveTileState(status);
  const name = PROVIDER_NAMES[status.provider] ?? status.label;
  const c = status.connection;
  // The consent address arrives after the request: a popup opened now would be blocked, so the person clicks it.
  const [consentUrl, setConsentUrl] = useState<string | null>(null);
  const start = async () => {
    const r = await run(() => connect.mutateAsync(status.provider));
    const url = safeRedirect(r?.redirect_url);
    if (url) setConsentUrl(url);
  };
  return (
    <Panel as="article" data-testid={`drive-${status.provider}`} className={cn("flex h-full flex-col gap-3 p-4", state === "unavailable" && "bg-subtle/60 shadow-none")}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-subtle text-ink-3">
          <IconFile size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="m-0 text-[14px] font-semibold text-ink">{name}</h3>
            {state === "unavailable" ? <Pill>{t("drives.states.unavailable")}</Pill> : <StatusLabel tone={TONE[state]}>{t(`drives.states.${state}`)}</StatusLabel>}
          </div>
          <p className="m-0 mt-0.5 text-[12.5px] leading-[18px] text-ink-4">{t("drives.tileHelp", { name })}</p>
        </div>
      </div>
      {state === "connected" && c && (
        <p className="m-0 flex flex-wrap items-center gap-x-2 rounded-control bg-subtle px-3 py-2 text-[12.5px] text-ink-2">
          {c.root_folder_id ? <span className="min-w-0 truncate">{t("drives.folder", { folder: c.root_folder_name ?? c.root_folder_id })}</span> : <span className="text-warn-ink">{t("drives.noFolder")}</span>}
        </p>
      )}
      {state === "connecting" && <p className="m-0 text-[12.5px] text-ink-3">{t("drives.finishHint", { name })}</p>}
      {consentUrl && state !== "connected" && state !== "unavailable" && canManage && (
        <a href={consentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 self-start rounded-control bg-ink px-3 text-[13px] font-medium text-on-ink hover:bg-ink-2 touch:h-11">
          {t("drives.continue", { name })}
          <IconExternal size={13} />
        </a>
      )}
      {state === "needs_attention" && <p className="m-0 text-[12.5px] text-warn-ink">{t("drives.reconnectHint", { name })}</p>}
      {canManage && state !== "unavailable" && (
        <div className="mt-auto flex flex-wrap gap-2">
          {(state === "not_connected" || state === "connecting" || state === "needs_attention") && !consentUrl && (
            <Button size="sm" variant={state === "not_connected" ? "primary" : "secondary"} loading={connect.isPending} onClick={start}>
              {state === "not_connected" ? t("drives.connect", { name }) : state === "connecting" ? t("drives.openAgain") : t("drives.reconnect")}
            </Button>
          )}
          {state === "connected" && (
            <Button size="sm" variant="secondary" onClick={() => setChoosing(true)}>
              {c?.root_folder_id ? t("drives.changeFolder") : t("drives.chooseFolder")}
            </Button>
          )}
          {state !== "not_connected" && (
            <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
              {t("drives.disconnect")}
            </Button>
          )}
        </div>
      )}
      {c && state === "connected" && <ChooseFolderDialog key={choosing ? "open" : "closed"} open={choosing} onClose={() => setChoosing(false)} connection={c} name={name} />}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        tone="danger"
        title={t("drives.disconnectTitle", { name })}
        confirmLabel={t("drives.disconnect")}
        onConfirm={async () => {
          setConfirming(false);
          setConsentUrl(null); // an old consent link must not come back with the next "Not connected"
          if (c) await run(() => disconnect.mutateAsync(c.id), { success: t("drives.disconnected", { name }) });
        }}
      >
        {t("drives.disconnectBody", { name })}
      </ConfirmDialog>
    </Panel>
  );
}
