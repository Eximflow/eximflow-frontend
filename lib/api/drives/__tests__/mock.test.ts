import { beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetMockGates } from "@/lib/api/me/mock";
import { addMockFinalDocument, approveMockDriveSync, setMockFinalDocuments, driveTileState, drivesApi, liveConnectionIds, pickSync, resetDrivesMock, setMockConsentDelay, setMockDriveAutoApprove, setMockDriveProviders, syncView, type DriveConnection } from "..";

const SHIPMENT = "sh000000-0000-4000-8000-000000000017";
const api = () => drivesApi();

/** The shipment's sync as the documents tab picks it: only on a connection that still exists. */
async function currentSync() {
  const live = liveConnectionIds((await api().list()).providers);
  return pickSync((await api().getSync(SHIPMENT)).syncs, live);
}

async function connected(provider: "google_drive" | "onedrive" = "google_drive"): Promise<DriveConnection> {
  await api().connect(provider);
  const list = await api().list(); // the person came back: pending turns active
  return list.providers.find((p) => p.provider === provider)!.connection!;
}

beforeEach(() => {
  setApiMode("mock");
  process.env.NEXT_PUBLIC_MOCK_LATENCY_MS = "0";
  resetDrivesMock();
  setMockConsentDelay(0);
  resetMockGates();
  setCurrentDemo("demo_owner");
});

describe("drives mock", () => {
  it("lists only the verified provider (Google Drive today); a test can widen the list", async () => {
    expect((await api().list()).providers.map((p) => [p.provider, driveTileState(p)])).toEqual([["google_drive", "not_connected"]]);
    setMockDriveProviders(["google_drive", "onedrive"]);
    expect((await api().list()).providers.map((p) => p.provider)).toEqual(["google_drive", "onedrive"]);
    setMockDriveProviders(["google_drive"]);
    await expect(api().connect("dropbox")).rejects.toMatchObject({ code: "provider_unsupported" });
  });

  it("connect returns a consent URL, the connection is pending then active, and a second connect is refused", async () => {
    const start = await api().connect("google_drive");
    expect(start.redirect_url).toMatch(/^https:\/\//);
    expect(start.status).toBe("pending");
    setMockConsentDelay(60_000);
    expect((await api().list()).providers[0]!.connection!.status).toBe("pending"); // still on the consent page
    setMockConsentDelay(0);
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
    expect(first.document_ids.length).toBeGreaterThan(0);
    expect(syncView(await currentSync())).toBe("waiting");
    approveMockDriveSync(SHIPMENT);
    expect(syncView(await currentSync())).toBe("saved");
    const again = await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: true });
    expect(again.status).toBe("up_to_date");
    expect(again.document_ids).toEqual([]);
    expect((await currentSync())!.keep_in_sync).toBe(true);
  });

  it("a document that became final after the first save needs its own approval when the switch is flipped", async () => {
    const c = await connected();
    await api().setRoot(c.id, { root_folder_id: "f-eximflow" }, `W/"${c.version}"`);
    await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: false });
    approveMockDriveSync(SHIPMENT);
    addMockFinalDocument(SHIPMENT);
    const r = await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: true });
    expect(r.status).toBe("pending_approval");
    expect(r.document_ids).toHaveLength(1);
  });

  it("an auto-approved save answers scheduled with an upload under way; saved with nothing final is not 'scheduled' for ever", async () => {
    const c = await connected();
    await api().setRoot(c.id, { root_folder_id: "f-eximflow" }, `W/"${c.version}"`);
    setMockDriveAutoApprove(true);
    expect((await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: false })).status).toBe("scheduled");
    expect(syncView(await currentSync())).toBe("scheduled");
    approveMockDriveSync(SHIPMENT);
    expect(syncView(await currentSync())).toBe("saved");
  });

  it("a save with no final documents answers up_to_date and reads as nothing to save, not as scheduled", async () => {
    const c = await connected();
    await api().setRoot(c.id, { root_folder_id: "f-eximflow" }, `W/"${c.version}"`);
    setMockFinalDocuments(SHIPMENT, 0);
    const r = await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: true });
    expect(r.status).toBe("up_to_date");
    expect(r.document_ids).toEqual([]);
    expect(syncView(await currentSync())).toBe("empty");
    expect(syncView(await currentSync(), true)).toBe("scheduled"); // only right after a scheduled answer
  });

  it("an idempotency key replays the same answer for the same body only", async () => {
    const c = await connected();
    await api().setRoot(c.id, { root_folder_id: "f-eximflow" }, `W/"${c.version}"`);
    const a = await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: false }, { idempotencyKey: "k" });
    const same = await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: false }, { idempotencyKey: "k" });
    expect(same.approval_id).toBe(a.approval_id);
    const other = await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: true }, { idempotencyKey: "k" });
    expect(other.sync.keep_in_sync).toBe(true);
  });

  it("disconnect then reconnect: the old record stays on the dead connection, is ignored, and the shipment can be saved again", async () => {
    const c1 = await connected();
    await api().setRoot(c1.id, { root_folder_id: "f-eximflow" }, `W/"${c1.version}"`);
    await api().startSync(SHIPMENT, { connection_id: c1.id, keep_in_sync: true });
    approveMockDriveSync(SHIPMENT);
    await api().disconnect(c1.id);
    // The backend keeps the shipment's records after a disconnect.
    expect((await api().getSync(SHIPMENT)).syncs).toHaveLength(1);
    expect(await currentSync()).toBeNull();

    const c2 = await connected();
    expect(c2.id).not.toBe(c1.id);
    expect(await currentSync()).toBeNull(); // the dead record is still ignored
    await api().setRoot(c2.id, { root_folder_id: "f-eximflow" }, `W/"${c2.version}"`);
    addMockFinalDocument(SHIPMENT);
    const again = await api().startSync(SHIPMENT, { connection_id: c2.id, keep_in_sync: false });
    expect(again.status).toBe("pending_approval");
    expect(again.sync.connection_id).toBe(c2.id);
    expect((await api().getSync(SHIPMENT)).syncs).toHaveLength(2);
    expect((await currentSync())!.connection_id).toBe(c2.id);
  });

  it("ac4_disconnect: removes the connection", async () => {
    const c = await connected();
    await api().disconnect(c.id);
    expect((await api().list()).providers[0]!.connection).toBeNull();
    await expect(api().browse(c.id)).rejects.toMatchObject({ status: 404 });
  });

  it("ac3_import_errors: size, type and virus are refused with the backend's words", async () => {
    const c = await connected();
    await expect(api().importFile({ connection_id: c.id, file_id: "file-scan" })).rejects.toMatchObject({ status: 413, problem: expect.objectContaining({ detail: expect.stringContaining("larger than 25 MB") }) });
    await expect(api().importFile({ connection_id: c.id, file_id: "file-video" })).rejects.toMatchObject({ status: 415, problem: expect.objectContaining({ detail: "Upload a PDF, PNG, JPEG or TIFF file." }) });
    await expect(api().importFile({ connection_id: c.id, file_id: "file-virus" })).rejects.toMatchObject({ problem: expect.objectContaining({ detail: "This file was blocked by the virus scan." }) });
  });

  it("ac3_import: a good file becomes a document with the chosen metadata, stored under the file_name sent", async () => {
    const c = await connected();
    const r = await api().importFile({ connection_id: c.id, file_id: "file-po", file_name: "Meridian_PO_4471.pdf", document_type_code: "OTHER", doc_number: "4471" });
    expect(r.document).toMatchObject({ original_filename: "Meridian_PO_4471.pdf", doc_number: "4471" });
  });

  it("without file_name the backend stores document.<ext>, and the mock does the same", async () => {
    const c = await connected();
    const r = await api().importFile({ connection_id: c.id, file_id: "file-po", document_type_code: "OTHER" });
    expect(r.document.original_filename).toBe("document.pdf");
  });
});
