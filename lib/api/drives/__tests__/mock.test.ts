import { beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetMockGates } from "@/lib/api/me/mock";
import { approveMockDriveSync, driveTileState, drivesApi, pickSync, resetDrivesMock, syncView, type DriveConnection } from "..";

const SHIPMENT = "sh000000-0000-4000-8000-000000000017";
const api = () => drivesApi();

async function connected(provider: "google_drive" | "onedrive" = "google_drive"): Promise<DriveConnection> {
  await api().connect(provider);
  const list = await api().list(); // the person came back: pending turns active
  return list.providers.find((p) => p.provider === provider)!.connection!;
}

beforeEach(() => {
  setApiMode("mock");
  process.env.NEXT_PUBLIC_MOCK_LATENCY_MS = "0";
  resetDrivesMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});

describe("drives mock", () => {
  it("lists the verified providers; one is not available yet", async () => {
    const { providers } = await api().list();
    expect(providers.map((p) => [p.provider, driveTileState(p)])).toEqual([["google_drive", "not_connected"], ["onedrive", "not_connected"], ["dropbox", "unavailable"]]);
  });

  it("connect returns a consent URL, the connection is pending then active, and a second connect is refused", async () => {
    const start = await api().connect("google_drive");
    expect(start.redirect_url).toMatch(/^https:\/\//);
    expect(start.status).toBe("pending");
    const c = (await api().list()).providers[0]!.connection!;
    expect(c.status).toBe("active");
    await expect(api().connect("google_drive")).rejects.toMatchObject({ code: "already_connected" });
  });

  it("needs integrations:manage to connect", async () => {
    setCurrentDemo("demo_viewer");
    await expect(api().connect("google_drive")).rejects.toMatchObject({ status: 403 });
  });

  it("ac1_root_folder: setRoot checks the version and stores the folder", async () => {
    const c = await connected();
    await expect(api().setRoot(c.id, { root_folder_id: "f-eximflow" }, 'W/"99"')).rejects.toMatchObject({ status: 412 });
    const saved = await api().setRoot(c.id, { root_folder_id: "f-eximflow", root_folder_name: "EximFlow" }, `W/"${c.version}"`);
    expect(saved).toMatchObject({ root_folder_id: "f-eximflow", root_folder_name: "EximFlow", version: c.version + 1 });
  });

  it("browses folders and pages a long folder's files", async () => {
    const c = await connected();
    const top = await api().browse(c.id);
    expect(top.folders.map((f) => f.name)).toEqual(["EximFlow", "Customers", "Archive"]);
    const first = await api().browse(c.id, { folderId: "f-customers" });
    expect(first.files).toHaveLength(4);
    expect(first.next_page_token).toBe("4");
    const second = await api().browse(c.id, { folderId: "f-customers", pageToken: first.next_page_token });
    expect(second.files).toHaveLength(4);
    expect(second.next_page_token).toBeNull();
  });

  it("ac2_first_save_needs_approval: the folder must be set, the first save waits, toggling keep_in_sync persists", async () => {
    const c = await connected();
    await expect(api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: false })).rejects.toMatchObject({ code: "root_not_set" });
    await api().setRoot(c.id, { root_folder_id: "f-eximflow", root_folder_name: "EximFlow" }, `W/"${c.version}"`);
    const first = await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: false });
    expect(first.status).toBe("pending_approval");
    expect(syncView(pickSync((await api().getSync(SHIPMENT)).syncs))).toBe("waiting");
    approveMockDriveSync(SHIPMENT);
    const synced = pickSync((await api().getSync(SHIPMENT)).syncs)!;
    expect(syncView(synced)).toBe("saved");
    const again = await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: true });
    expect(again.status).toBe("up_to_date");
    expect(pickSync((await api().getSync(SHIPMENT)).syncs)!.keep_in_sync).toBe(true);
  });

  it("ac4_disconnect: removes the connection and its sync state", async () => {
    const c = await connected();
    await api().disconnect(c.id);
    expect((await api().list()).providers[0]!.connection).toBeNull();
    await expect(api().browse(c.id)).rejects.toMatchObject({ status: 404 });
  });

  it("ac3_import_errors: size, type and virus are refused with the upload's words", async () => {
    const c = await connected();
    await expect(api().importFile({ connection_id: c.id, file_id: "file-scan" })).rejects.toMatchObject({ status: 413 });
    await expect(api().importFile({ connection_id: c.id, file_id: "file-video" })).rejects.toMatchObject({ status: 415 });
    await expect(api().importFile({ connection_id: c.id, file_id: "file-virus" })).rejects.toMatchObject({ code: "virus_found" });
  });

  it("ac3_import: a good file becomes a document with the chosen metadata", async () => {
    const c = await connected();
    const r = await api().importFile({ connection_id: c.id, file_id: "file-po", document_type_code: "OTHER", doc_number: "4471" });
    expect(r.document).toMatchObject({ original_filename: "Meridian_PO_4471.pdf", doc_number: "4471" });
  });
});
