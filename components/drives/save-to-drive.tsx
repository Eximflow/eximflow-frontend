"use client";

// SHP-03 "Save to drive": a section on a shipment's documents tab. The first save of a shipment waits for approval
// (with a link to /approvals); afterwards it shows when the files were last synced and the "Keep in sync" switch.
// Only final documents go to the drive.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button, Dialog, Pill, Select, Switch, useToast } from "@/components/ui";
import { Callout } from "@/components/ui";
import { Section, SectionState } from "@/components/shipments/tabs/section";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { formatRelative } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import { useDrives, useShipmentDriveSync, useStartShipmentDriveSync, useUpdateShipmentDriveSync } from "@/lib/api/drives/hooks";
import type { ShipmentDriveSyncStarted } from "@/lib/api/drives/types";
import { archivedSync, failedUploads, pickSync, savable, syncView } from "@/lib/api/drives/logic";
import { PROVIDER_NAMES, useDriveT } from "./shared";

export function SaveToDriveSection({ shipmentId, canWrite: shipmentWritable }: { shipmentId: string; canWrite: boolean }) {
  const t = useDriveT();
  const toast = useToast();
  const router = useRouter();
  const errorText = useErrorText();
  const canWrite = usePermission("documents:write") && shipmentWritable;
  const drives = useDrives();
  const syncs = useShipmentDriveSync(shipmentId);
  const start = useStartShipmentDriveSync(shipmentId);
  const update = useUpdateShipmentDriveSync(shipmentId);
  const [open, setOpen] = useState(false);
  const [notConnected, setNotConnected] = useState(false);
  const [justScheduled, setJustScheduled] = useState(false);
  const providers = drives.data?.providers ?? [];
  const connections = savable(providers);
  const syncList = syncs.data?.syncs ?? [];
  const sync = pickSync(syncList);
  // Only records of a drive that is gone, and no drive connected now: say so instead of showing them as current.
  const archived = !sync && connections.length === 0 ? archivedSync(syncList) : null;
  const view = syncView(sync, justScheduled);
  const providerName = sync ? PROVIDER_NAMES[sync.provider] : "";
  const failed = sync ? failedUploads(sync) : [];

  /** What a start (a save, "Save again" or the switch) answered. */
  const answered = (r: ShipmentDriveSyncStarted, keep: boolean) => {
    setJustScheduled(r.status === "scheduled");
    if (r.status === "pending_approval" && r.document_ids.length > 0) {
      toast(t("drives.save.waitingToast"), { tone: "ok", action: { label: t("drives.save.openApprovals"), onClick: () => router.push("/approvals") } });
    } else if (r.status === "scheduled") toast(t("drives.save.startedToast"), { tone: "ok" });
    else if (r.status === "up_to_date") toast(t("drives.save.upToDateToast"), { tone: "ok" });
    else toast(keep ? t("drives.save.keepOn") : t("drives.save.keepOff"), { tone: "ok" });
  };
  /** "Save again": a save is proposed (the switch keeps its current value). */
  const restart = (keep: boolean) => {
    if (!sync) return;
    start.mutate({ connection_id: sync.connection_id, keep_in_sync: keep }, { onSuccess: (r) => answered(r, keep), onError: (e) => toast(errorText(e), { tone: "block" }) });
  };
  /** The switch: changes only the setting. Never proposes a save. */
  const toggle = (keep: boolean) => {
    if (!sync) return;
    setNotConnected(false);
    update.mutate(
      { sync, keep_in_sync: keep },
      {
        onSuccess: () => toast(keep ? t("drives.save.keepOn") : t("drives.save.keepOff"), { tone: "ok" }),
        onError: (e) => {
          // 412: changed elsewhere; the list is refetched (never retried with a guessed version) and the switch shows the server value.
          if (isConflictError(e)) toast(t("drives.save.staleToast"), { tone: "warn" });
          else if (isApiError(e) && e.status === 409 && e.code === "not_connected") setNotConnected(true);
          else toast(errorText(e), { tone: "block" });
        },
      },
    );
  };

  // Nothing to offer: the backend lists no drives, or none is connected and this shipment has no saved record.
  if (drives.isSuccess && syncs.isSuccess && connections.length === 0 && !sync && !archived) return null;

  return (
    <Section
      id="drive-sync"
      title={t("drives.save.title")}
      description={t("drives.save.description")}
      actions={
        canWrite && view === "none" && connections.length > 0 ? (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {t("drives.save.action")}
          </Button>
        ) : canWrite && sync && (view === "saved" || view === "scheduled" || view === "empty") ? (
          <Button size="sm" variant="secondary" loading={start.isPending} onClick={() => restart(sync.keep_in_sync)}>
            {t("drives.save.again")}
          </Button>
        ) : undefined
      }
    >
      <SectionState loading={drives.isPending || syncs.isPending} error={drives.error ?? syncs.error} onRetry={() => (drives.error ? drives.refetch() : syncs.refetch())} rows={1} />
      {drives.isSuccess && syncs.isSuccess && (
        <div className="flex flex-col gap-2.5 text-[13px]" data-testid="drive-sync-state">
          {view === "none" && <p className="m-0 text-ink-3">{t("drives.save.none")}</p>}
          {view === "waiting" && (
            <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Pill tone="warn">{t("drives.save.waiting")}</Pill>
              <Link href="/approvals" className="text-action hover:underline">
                {t("drives.save.openApprovals")}
              </Link>
            </p>
          )}
          {view === "scheduled" && <p className="m-0 text-ink-3">{t("drives.save.scheduled", { provider: providerName })}</p>}
          {view === "empty" && <p className="m-0 text-ink-3">{t("drives.save.nothingToSave")}</p>}
          {view === "saved" && sync?.last_synced_at && <p className="m-0 text-ink">{t("drives.save.saved", { provider: providerName, when: formatRelative(sync.last_synced_at) })}</p>}
          {archived && <p className="m-0 text-ink-3">{t("drives.save.disconnectedNote", { provider: PROVIDER_NAMES[archived.provider] })}</p>}
          {sync && view !== "none" && (
            <Switch
              size="sm"
              className="max-md:min-h-11"
              checked={sync.keep_in_sync}
              disabled={!canWrite || update.isPending || start.isPending}
              onChange={toggle}
              label={t("drives.save.keep")}
              description={t("drives.save.keepHint")}
            />
          )}
          {notConnected && (
            <p role="alert" className="m-0 text-[12.5px] text-warn-ink">
              {t("drives.save.notConnected")}{" "}
              <Link href="/integrations" className="underline">
                {t("drives.save.openIntegrations")}
              </Link>
            </p>
          )}
          {failed.length > 0 && (
            <Callout tone="warn" title={t("drives.save.failed", { count: failed.length })}>
              {failed.map((f) => f.error).filter(Boolean).join(" ")}
            </Callout>
          )}
        </div>
      )}
      <SaveDialog key={open ? "open" : "closed"} open={open} onClose={() => setOpen(false)} shipmentId={shipmentId} onAnswered={answered} />
    </Section>
  );
}

function SaveDialog({ open, onClose, shipmentId, onAnswered }: { open: boolean; onClose: () => void; shipmentId: string; onAnswered: (r: ShipmentDriveSyncStarted, keep: boolean) => void }) {
  const t = useDriveT();
  const errorText = useErrorText();
  const manage = usePermission("integrations:manage");
  const formId = useId();
  const drives = useDrives({ enabled: open });
  const start = useStartShipmentDriveSync(shipmentId);
  const connections = savable(drives.data?.providers ?? []);
  const [chosen, setChosen] = useState("");
  const [keep, setKeep] = useState(false);
  const connectionId = chosen || connections[0]?.id || "";
  const connection = connections.find((c) => c.id === connectionId);
  const noRoot = !!connection && !connection.root_folder_id;
  const rootMissing = isApiError(start.error) && start.error.code === "root_not_set";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectionId || noRoot) return;
    start.mutate(
      { connection_id: connectionId, keep_in_sync: keep },
      {
        onSuccess: (r) => {
          onAnswered(r, keep);
          onClose();
        },
      },
    );
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      dismissible={!start.isPending}
      title={t("drives.save.dialogTitle")}
      description={t("drives.save.dialogDescription")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={start.isPending}>
            {t("drives.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={start.isPending} disabled={!connectionId || noRoot}>
            {t("drives.save.submit")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-3 px-5 py-4">
        {connections.length > 1 && (
          <Select
            label={t("drives.save.drive")}
            value={connectionId}
            onChange={setChosen}
            options={connections.map((c) => ({ value: c.id, label: PROVIDER_NAMES[c.provider], hint: c.root_folder_name ?? undefined }))}
          />
        )}
        {connection && !noRoot && (
          <p className="m-0 text-[12.5px] text-ink-3">
            {t("drives.save.where", { provider: PROVIDER_NAMES[connection.provider], folder: connection.root_folder_name ?? connection.root_folder_id ?? "" })}
          </p>
        )}
        {noRoot && (
          <p role="alert" className="m-0 text-[12.5px] text-warn-ink">
            {t("drives.save.rootMissing")}{" "}
            {manage && (
              <Link href="/integrations" className="underline">
                {t("drives.save.openIntegrations")}
              </Link>
            )}
          </p>
        )}
        <Switch checked={keep} onChange={setKeep} label={t("drives.save.keep")} description={t("drives.save.keepHint")} />
        <p className="m-0 text-[12.5px] text-ink-4">{t("drives.save.approvalNote")}</p>
        {start.error && (
          <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {errorText(start.error)}{" "}
            {rootMissing && manage && (
              <Link href="/integrations" className="underline">
                {t("drives.save.openIntegrations")}
              </Link>
            )}
          </p>
        )}
      </form>
    </Dialog>
  );
}
