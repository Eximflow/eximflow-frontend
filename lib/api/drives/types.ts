/** Cloud drives (SET-13, SHP-03, DOC-01): types straight from the contract, plus the inputs the screens build. */
import type { Schema } from "@/lib/api/core/typed";
import type { Defaulted } from "@/lib/api/setup/adapter";

export type DrivesRead = Schema<"DrivesRead">;
export type DriveProviderStatus = Schema<"DriveProviderStatus">;
export type DriveConnection = Schema<"DriveConnectionRead">;
export type DriveConnectStart = Schema<"DriveConnectStart">;
export type DriveConnectionUpdate = Schema<"DriveConnectionUpdate">;
export type DriveProvider = Schema<"DriveProvider">;
export type DriveConnectionStatus = Schema<"DriveConnectionStatus">;
export type DriveBrowse = Schema<"DriveBrowseRead">;
export type DriveFolder = Schema<"DriveFolderRead">;
export type DriveFile = Schema<"DriveFileRead">;
export type ShipmentDriveSync = Schema<"ShipmentDriveSyncRead">;
export type ShipmentDriveSyncs = Schema<"ShipmentDriveSyncsRead">;
export type ShipmentDriveSyncUpdate = Schema<"ShipmentDriveSyncUpdate">;
export type ShipmentDriveSyncStart = Schema<"ShipmentDriveSyncStart">;
export type ShipmentDriveSyncStarted = Schema<"ShipmentDriveSyncStarted">;
export type DriveSyncOutcome = Schema<"DriveSyncOutcome">;
/** `source` defaults to "received" on the server. */
export type DriveImport = Defaulted<Schema<"DriveImport">, "source">;
export type DriveImportResult = Schema<"DocumentUploadResult">;

export const DRIVE_PROVIDERS: readonly DriveProvider[] = ["google_drive", "onedrive", "dropbox"];

export interface BrowseOpts {
  folderId?: string | null;
  pageToken?: string | null;
  signal?: AbortSignal;
}

export interface WriteOpts {
  idempotencyKey?: string;
}
