/** What a connection and a shipment's sync mean on screen. */
import type { DriveConnection, DriveProviderStatus, ShipmentDriveSync } from "./types";

export type DriveTileState = "unavailable" | "not_connected" | "connecting" | "needs_attention" | "connected";

export function driveTileState(p: DriveProviderStatus): DriveTileState {
  const c = p.connection;
  if (!c || c.status === "disconnected") return p.available ? "not_connected" : "unavailable";
  if (c.status === "pending") return "connecting";
  if (c.status === "error") return "needs_attention";
  return "connected";
}

/** Only the allowed schemes go to `window.open` (a consent URL from the server, still checked). */
export function safeRedirect(url: string | null | undefined): string | null {
  return url && /^https:\/\//i.test(url) ? url : null;
}

/** Active connections (the shipment folder may still be missing: the save dialog says so). */
export const savable = (providers: readonly DriveProviderStatus[]): DriveConnection[] =>
  providers.flatMap((p) => (p.connection && p.connection.status === "active" ? [p.connection] : []));

/** Connections that still exist. The backend keeps a shipment's sync records after a disconnect or reconnect. */
export const liveConnectionIds = (providers: readonly DriveProviderStatus[]): Set<string> =>
  new Set(providers.flatMap((p) => (p.connection && p.connection.status !== "disconnected" ? [p.connection.id] : [])));

export type SyncView = "none" | "waiting" | "saved" | "scheduled" | "empty";

/**
 * The state the shipment documents tab shows: nothing yet, waiting for approval, saved (with time), uploading, or
 * "nothing to save" (a save that found no final documents: `up_to_date` with no sync time yet).
 * `justScheduled` is the answer to the save that was just made (`scheduled` before any upload row exists).
 */
export function syncView(sync: ShipmentDriveSync | null | undefined, justScheduled = false): SyncView {
  if (!sync) return "none";
  if (sync.pending_approval_ids.length > 0) return "waiting";
  if (sync.uploads.some((u) => u.status === "uploading")) return "scheduled";
  if (sync.last_synced_at) return "saved";
  return justScheduled ? "scheduled" : "empty";
}

export const failedUploads = (sync: ShipmentDriveSync) => sync.uploads.filter((u) => u.status === "failed");

/**
 * The shipment's sync on the live drive (`connection_live`; a record of a disconnected or replaced connection is history),
 * preferring one that is waiting. The second argument is the old connections guess and is ignored.
 */
export function pickSync(syncs: readonly ShipmentDriveSync[], _legacyLive?: ReadonlySet<string> | null, connectionId?: string | null): ShipmentDriveSync | null {
  const own = syncs.filter((s) => s.connection_live && (!connectionId || s.connection_id === connectionId));
  return own.find((s) => s.pending_approval_ids.length > 0) ?? own[0] ?? null;
}

/** The first record (API order) on a drive that is gone, for the "that drive was disconnected" note (only when no live record exists). */
export const archivedSync = (syncs: readonly ShipmentDriveSync[]): ShipmentDriveSync | null => syncs.find((s) => !s.connection_live) ?? null;

/** Folder trail while browsing: the drive's top, then each folder opened. */
export interface Crumb {
  id: string | null;
  name: string;
}
export const openFolder = (trail: readonly Crumb[], folder: Crumb): Crumb[] => [...trail, folder];
export const goTo = (trail: readonly Crumb[], index: number): Crumb[] => trail.slice(0, index + 1);
export const currentFolder = (trail: readonly Crumb[]): Crumb => trail[trail.length - 1]!;
