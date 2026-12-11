import { opKey } from "@/lib/api/core/ops";

/** Connections live under `integrations`; a shipment's sync state under `shipments` (so shipment events refresh it). */
export const driveKeys = {
  all: ["integrations"] as const,
  list: () => opKey("list_drives"),
  browse: (connectionId: string, folderId: string | null) => opKey("browse_drive", { path: { connection_id: connectionId }, query: { folder_id: folderId } }),
  sync: (shipmentId: string) => opKey("get_shipment_drive_sync", { path: { shipment_id: shipmentId } }),
};
