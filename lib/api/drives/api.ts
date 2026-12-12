import type { BrowseOpts, DriveBrowse, DriveConnectStart, DriveConnection, DriveConnectionUpdate, DriveImport, DriveImportResult, DriveProvider, DrivesRead, ShipmentDriveSyncStart, ShipmentDriveSync, ShipmentDriveSyncStarted, ShipmentDriveSyncUpdate, ShipmentDriveSyncs, WriteOpts } from "./types";

/** Cloud drives. Connecting, choosing the root folder and disconnecting need `integrations:manage`. */
export interface DrivesApi {
  /** list_drives: only the providers the backend verified. */
  list(): Promise<DrivesRead>;
  /** connect_drive: send the person to `redirect_url`; the connection turns active when they finish. */
  connect(provider: DriveProvider): Promise<DriveConnectStart>;
  /** update_drive: the folder every shipment folder goes under (If-Match = the connection's version). */
  setRoot(connectionId: string, body: DriveConnectionUpdate, ifMatch: string): Promise<DriveConnection>;
  disconnect(connectionId: string): Promise<void>;
  /** browse_drive: one folder's sub-folders and files; no folder = the drive's top. */
  browse(connectionId: string, opts?: BrowseOpts): Promise<DriveBrowse>;
  /** start_shipment_drive_sync: 202; `pending_approval` the first time for a shipment. */
  startSync(shipmentId: string, body: ShipmentDriveSyncStart, opts?: WriteOpts): Promise<ShipmentDriveSyncStarted>;
  /** update_shipment_drive_sync: only the keep-in-sync flag; never proposes, uploads or cancels a save (If-Match = the sync's version). */
  updateSync(shipmentId: string, syncId: string, body: ShipmentDriveSyncUpdate, ifMatch: string): Promise<ShipmentDriveSync>;
  getSync(shipmentId: string, opts?: { signal?: AbortSignal }): Promise<ShipmentDriveSyncs>;
  /** import_document_from_drive: stored like a normal upload. */
  importFile(body: DriveImport, opts?: WriteOpts): Promise<DriveImportResult>;
}
