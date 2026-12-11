/**
 * Cloud drives in mock mode, with the backend's rules (backend #332): only verified providers are listed (Dropbox is
 * listed but `available: false`, as when the workspace has no sign-in set up for it); connecting returns a consent URL
 * and the connection turns active when the list is next read (the person finished in the other tab); one live
 * connection per provider (`already_connected`); the root folder is written with the connection's version
 * (If-Match); a shipment's first save waits for approval (`pending_approval`) and needs the root folder first
 * (`root_not_set`); a file import goes through the normal upload checks (size, type, virus scan).
 * Backend permissions: list `tenant:read`, connect/update/disconnect `integrations:manage`, browse `integrations:manage`
 * or `documents:write`, save and import `documents:write`, sync state `trade:read`.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { DAY, fromNow } from "@/lib/api/core/mock";
import { act, actorCan, checkIfMatch, mockUuid, notFound, onMockReset, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { DrivesApi } from "./api";
import type { DriveBrowse, DriveConnection, DriveFile, DriveFolder, DriveProvider, DriveProviderStatus, ShipmentDriveSync } from "./types";

const LABELS: Record<DriveProvider, string> = { google_drive: "Google Drive", onedrive: "OneDrive", dropbox: "Dropbox" };
const AVAILABLE: Record<DriveProvider, boolean> = { google_drive: true, onedrive: true, dropbox: false };
/** How many files one page of a folder holds in the mock (so "Load more" can be exercised). */
export const MOCK_PAGE_SIZE = 4;

let connections: DriveConnection[] = [];
let syncs: ShipmentDriveSync[] = [];
const started = new Map<string, unknown>();
let seq = 0;

export function resetDrivesMock(): void {
  connections = [];
  syncs = [];
  started.clear();
  seq = 0;
}
onMockReset(resetDrivesMock);

const nextId = () => `00000000-0000-4000-8000-${String(++seq + 700000).padStart(12, "0")}`;

interface Node {
  id: string;
  name: string;
  folders: DriveFolder[];
  files: DriveFile[];
}
const file = (id: string, name: string, size: number, mime: string, days = -3): DriveFile => ({ id, name, size, mime, modified_at: fromNow(days * DAY) });
const TREE: Record<string, Node> = {
  "": { id: "", name: "My Drive", folders: [{ id: "f-eximflow", name: "EximFlow" }, { id: "f-customers", name: "Customers" }, { id: "f-archive", name: "Archive" }], files: [] },
  "f-eximflow": { id: "f-eximflow", name: "EximFlow", folders: [{ id: "f-2026", name: "2026" }], files: [] },
  "f-2026": { id: "f-2026", name: "2026", folders: [], files: [] },
  "f-customers": {
    id: "f-customers",
    name: "Customers",
    folders: [{ id: "f-meridian", name: "Meridian Foods" }],
    files: [
      file("file-po", "Meridian_PO_4471.pdf", 182_400, "application/pdf"),
      file("file-pl", "Packing_list_EXP-0418.xlsx", 64_000, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", -5),
      file("file-coa", "COA_batch_2611.pdf", 220_100, "application/pdf", -9),
      file("file-bl", "BL_draft_MUM2611.pdf", 310_000, "application/pdf", -1),
      file("file-photo", "Loading_photo.jpg", 2_400_000, "image/jpeg", -2),
      file("file-video", "Loading_video.mov", 9_000_000, "video/quicktime", -2),
      file("file-scan", "Full_shipment_scan.pdf", 80_000_000, "application/pdf", -12),
      file("file-virus", "Supplier_quote_infected.pdf", 90_000, "application/pdf", -20),
    ],
  },
  "f-meridian": { id: "f-meridian", name: "Meridian Foods", folders: [], files: [file("file-inv", "Invoice_scan.pdf", 150_000, "application/pdf", -6)] },
  "f-archive": { id: "f-archive", name: "Archive", folders: [], files: [] },
};

function find(id: string): DriveConnection {
  const c = connections.find((x) => x.id === id && x.status !== "disconnected");
  if (!c) throw notFound("Drive connection");
  return c;
}

function active(id: string): DriveConnection {
  const c = find(id);
  if (c.status !== "active") throw problem(409, "Finish connecting this drive first.", { code: "not_connected" });
  return c;
}

/** The person came back from the consent screen: pending connections turn active. */
function settleConnections() {
  for (const c of connections) if (c.status === "pending") Object.assign(c, { status: "active", updated_at: new Date().toISOString(), version: c.version + 1 });
}

const live = (provider: DriveProvider) => connections.find((c) => c.provider === provider && c.status !== "disconnected") ?? null;

export const drivesMock: DrivesApi = {
  list: async () => {
    await respond(undefined);
    settleConnections();
    const providers: DriveProviderStatus[] = (Object.keys(LABELS) as DriveProvider[]).map((provider) => ({ provider, label: LABELS[provider], available: AVAILABLE[provider], connection: live(provider) }));
    return structuredClone({ providers });
  },
  connect: (provider) =>
    act(() => {
      requirePermission("integrations:manage");
      if (!AVAILABLE[provider]) throw problem(400, "This drive isn't available yet. Contact support to turn it on.", { code: "not_configured" });
      if (live(provider)?.status === "active") throw problem(409, "This drive is already connected. Disconnect it first to use another account.", { code: "already_connected" });
      const now = new Date().toISOString();
      connections = connections.filter((c) => !(c.provider === provider && c.status !== "disconnected"));
      const c: DriveConnection = { id: nextId(), provider, status: "pending", root_folder_id: null, root_folder_name: null, version: 1, created_at: now, updated_at: now };
      connections.push(c);
      return { connection_id: c.id, provider, status: "pending" as const, redirect_url: `https://consent.example.test/${provider}?connection=${c.id}` };
    }),
  setRoot: (connectionId, body, ifMatch) =>
    act(() => {
      requirePermission("integrations:manage");
      const c = active(connectionId);
      checkIfMatch(c.version, ifMatch);
      const known = Object.values(TREE).find((n) => n.id === body.root_folder_id);
      if (!known) throw problem(422, "We couldn't open that folder on the drive.", { code: "folder_not_found" });
      Object.assign(c, { root_folder_id: known.id, root_folder_name: body.root_folder_name ?? known.name, version: c.version + 1, updated_at: new Date().toISOString() });
      return c;
    }),
  disconnect: (connectionId) =>
    act(() => {
      requirePermission("integrations:manage");
      const c = find(connectionId);
      c.status = "disconnected";
      syncs = syncs.filter((s) => s.connection_id !== connectionId);
    }),
  browse: async (connectionId, opts = {}) => {
    await respond(undefined);
    if (!actorCan("integrations:manage") && !actorCan("documents:write")) requirePermission("integrations:manage");
    active(connectionId);
    const node = TREE[opts.folderId ?? ""];
    if (!node) throw problem(422, "We couldn't open that folder on the drive.", { code: "folder_not_found" });
    const from = opts.pageToken ? Number.parseInt(opts.pageToken, 10) || 0 : 0;
    const files = node.files.slice(from, from + MOCK_PAGE_SIZE);
    const next = from + MOCK_PAGE_SIZE < node.files.length ? String(from + MOCK_PAGE_SIZE) : null;
    const out: DriveBrowse = { folder_id: opts.folderId ?? null, folders: from === 0 ? node.folders : [], files, next_page_token: next };
    return structuredClone(out);
  },
  startSync: (shipmentId, body, opts = {}) =>
    act(() => {
      requirePermission("documents:write");
      const key = opts.idempotencyKey;
      if (key && started.has(key)) return started.get(key) as never;
      const c = active(body.connection_id);
      if (!c.root_folder_id) throw problem(409, "Choose the drive folder for shipments in Integrations first.", { code: "root_not_set" });
      const keep = body.keep_in_sync ?? false;
      let sync = syncs.find((s) => s.shipment_id === shipmentId && s.connection_id === c.id);
      let status: "pending_approval" | "scheduled" | "up_to_date";
      let approvalId: string | null = null;
      if (!sync) {
        approvalId = mockUuid();
        sync = { id: nextId(), shipment_id: shipmentId, connection_id: c.id, provider: c.provider, folder_id: null, keep_in_sync: keep, last_synced_at: null, uploads: [], pending_approval_ids: [approvalId] };
        syncs.push(sync);
        status = "pending_approval";
      } else {
        sync.keep_in_sync = keep;
        status = sync.pending_approval_ids.length ? "pending_approval" : sync.last_synced_at ? "up_to_date" : "scheduled";
        approvalId = sync.pending_approval_ids[0] ?? null;
      }
      const result = { status, approval_id: approvalId, document_ids: [], sync };
      if (key) started.set(key, result);
      return result;
    }),
  getSync: async (shipmentId) => {
    await respond(undefined);
    requirePermission("trade:read");
    return structuredClone({ syncs: syncs.filter((s) => s.shipment_id === shipmentId) });
  },
  importFile: async (body, opts = {}) => {
    await respond(undefined);
    requirePermission("documents:write");
    active(body.connection_id);
    {
      const f = Object.values(TREE).flatMap((n) => n.files).find((x) => x.id === body.file_id);
      if (!f) throw problem(422, "We couldn't fetch that file from the drive.", { code: "file_unavailable" });
      if ((f.size ?? 0) > 25 * 2 ** 20) throw problem(413, "This file is too large. The limit is 25 MB.", { code: "too_large" });
      if (/\.(mov|mp4|exe)$/i.test(f.name)) throw problem(415, "This file type isn't accepted. Use PDF, an image or an Office file.", { code: "unsupported_type" });
      if (/infected/i.test(f.name)) throw problem(422, "The virus scan refused this file.", { code: "virus_found" });
      const { documentsApi } = await import("@/lib/api/documents/adapter");
      const document = await documentsApi.upload(
        { file: new Blob([`mock ${f.name}`], { type: f.mime ?? "application/octet-stream" }), filename: body.file_name ?? f.name, document_type_code: body.document_type_code ?? null, doc_number: body.doc_number ?? null, issued_on: body.issued_on ?? null, shipment_id: body.shipment_id ?? null, sales_order_id: body.sales_order_id ?? null, purchase_order_id: body.purchase_order_id ?? null, replaces_document_id: body.replaces_document_id ?? null, source: body.source },
        { idempotencyKey: opts.idempotencyKey },
      );
      return { document, created: true };
    }
  },
};

/** Test and demo helper: the approval for a shipment's first save came through; the files are saved. */
export function approveMockDriveSync(shipmentId: string): void {
  for (const s of syncs) {
    if (s.shipment_id !== shipmentId) continue;
    s.pending_approval_ids = [];
    s.last_synced_at = new Date().toISOString();
    s.folder_id = `shipment-${shipmentId.slice(0, 8)}`;
  }
}

export function registerDriveMockOps(): void {
  defineMockOp("list_drives", () => drivesMock.list());
  defineMockOp("connect_drive", ({ body }) => drivesMock.connect(body!.provider));
  defineMockOp("update_drive", ({ path, body, ifMatch }) => drivesMock.setRoot(path!.connection_id, body!, ifMatch ?? ""));
  defineMockOp("disconnect_drive", async ({ path }) => {
    await drivesMock.disconnect(path!.connection_id);
    return undefined as never;
  });
  defineMockOp("browse_drive", ({ path, query }) => drivesMock.browse(path!.connection_id, { folderId: query?.folder_id, pageToken: query?.page_token }));
  defineMockOp("start_shipment_drive_sync", ({ path, body, idempotencyKey }) => drivesMock.startSync(path!.shipment_id, body!, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("get_shipment_drive_sync", ({ path }) => drivesMock.getSync(path!.shipment_id));
  defineMockOp("import_document_from_drive", ({ body, idempotencyKey }) => drivesMock.importFile(body!, { idempotencyKey: idempotencyKey || undefined }));
}
registerDriveMockOps();
