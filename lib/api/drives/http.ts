import { callOp } from "@/lib/api/core/ops";
import type { DrivesApi } from "./api";

export const drivesHttp: DrivesApi = {
  list: () => callOp("list_drives"),
  connect: (provider) => callOp("connect_drive", { body: { provider } }),
  setRoot: (connectionId, body, ifMatch) => callOp("update_drive", { path: { connection_id: connectionId }, body, ifMatch }),
  disconnect: async (connectionId) => {
    await callOp("disconnect_drive", { path: { connection_id: connectionId } });
  },
  browse: (connectionId, opts = {}) => callOp("browse_drive", { path: { connection_id: connectionId }, query: { folder_id: opts.folderId ?? undefined, page_token: opts.pageToken ?? undefined }, signal: opts.signal }),
  startSync: (shipmentId, body, opts = {}) => callOp("start_shipment_drive_sync", { path: { shipment_id: shipmentId }, body, idempotencyKey: opts.idempotencyKey }),
  updateSync: (shipmentId, syncId, body, ifMatch) => callOp("update_shipment_drive_sync", { path: { shipment_id: shipmentId, sync_id: syncId }, body, ifMatch }),
  getSync: (shipmentId, opts = {}) => callOp("get_shipment_drive_sync", { path: { shipment_id: shipmentId }, signal: opts.signal }),
  importFile: (body, opts = {}) => callOp("import_document_from_drive", { body: { source: "received", ...body }, idempotencyKey: opts.idempotencyKey }),
};
