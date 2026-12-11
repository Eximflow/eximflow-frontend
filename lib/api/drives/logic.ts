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

/** The connections a save can go to: active and with a root folder chosen. */
export const savable = (providers: readonly DriveProviderStatus[]): DriveConnection[] =>
  providers.flatMap((p) => (p.connection && p.connection.status === "active" ? [p.connection] : []));

export type SyncView = "none" | "waiting" | "saved" | "scheduled";

/** The state the shipment documents tab shows: nothing yet, waiting for approval, saved (with time) or queued. */
export function syncView(sync: ShipmentDriveSync | null | undefined): SyncView {
  if (!sync) return "none";
  if (sync.pending_approval_ids.length > 0) return "waiting";
  return sync.last_synced_at ? "saved" : "scheduled";
}

export const failedUploads = (sync: ShipmentDriveSync) => sync.uploads.filter((u) => u.status === "failed");

/** The first sync a shipment has, preferring one that is waiting. */
export function pickSync(syncs: readonly ShipmentDriveSync[], connectionId?: string | null): ShipmentDriveSync | null {
  const own = connectionId ? syncs.filter((s) => s.connection_id === connectionId) : [...syncs];
  return own.find((s) => s.pending_approval_ids.length > 0) ?? own[0] ?? null;
}

/** Folder trail while browsing: the drive's top, then each folder opened. */
export interface Crumb {
  id: string | null;
  name: string;
}
export const openFolder = (trail: readonly Crumb[], folder: Crumb): Crumb[] => [...trail, folder];
export const goTo = (trail: readonly Crumb[], index: number): Crumb[] => trail.slice(0, index + 1);
export const currentFolder = (trail: readonly Crumb[]): Crumb => trail[trail.length - 1]!;
