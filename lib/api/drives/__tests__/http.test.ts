import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setTokenSource } from "@/lib/auth/token";
import { drivesApi } from "..";

const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];

function stub(body: unknown = {}, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
      return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
}

let release: () => void;
beforeEach(() => {
  calls.length = 0;
  setApiMode("http");
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
  stub();
});
afterEach(() => {
  setApiMode(null);
  release();
  vi.unstubAllGlobals();
});

const BASE = "http://localhost:3000/api/v1";
const last = () => calls[calls.length - 1]!;

describe("drives http adapter", () => {
  it("lists drives and starts a connection with the provider in the body", async () => {
    await drivesApi().list();
    expect(last()).toMatchObject({ url: `${BASE}/integrations/drives`, method: "GET" });
    await drivesApi().connect("google_drive");
    expect(last()).toMatchObject({ url: `${BASE}/integrations/drives`, method: "POST", body: { provider: "google_drive" } });
  });

  it("ac1_root_folder_if_match: choosing the folder sends the connection's version as If-Match", async () => {
    await drivesApi().setRoot("c1", { root_folder_id: "f-1", root_folder_name: "EximFlow" }, 'W/"3"');
    expect(last()).toMatchObject({ url: `${BASE}/integrations/drives/c1`, method: "PATCH", body: { root_folder_id: "f-1", root_folder_name: "EximFlow" } });
    expect(last().headers.get("If-Match")).toBe('W/"3"');
  });

  it("ac4_disconnect: deletes the connection", async () => {
    stub(undefined, 204);
    await drivesApi().disconnect("c1");
    expect(last()).toMatchObject({ url: `${BASE}/integrations/drives/c1`, method: "DELETE" });
  });

  it("browses a folder with its page token, and the top with none", async () => {
    await drivesApi().browse("c1");
    expect(last().url).toBe(`${BASE}/integrations/drives/c1/browse`);
    await drivesApi().browse("c1", { folderId: "f-9", pageToken: "p2" });
    expect(last().url).toBe(`${BASE}/integrations/drives/c1/browse?folder_id=f-9&page_token=p2`);
  });

  it("ac2_start_sync: saves a shipment with keep_in_sync and an Idempotency-Key; reads its state", async () => {
    await drivesApi().startSync("s1", { connection_id: "c1", keep_in_sync: true }, { idempotencyKey: "k-1" });
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/drive-sync`, method: "POST", body: { connection_id: "c1", keep_in_sync: true } });
    expect(last().headers.get("Idempotency-Key")).toBe("k-1");
    await drivesApi().getSync("s1");
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/drive-sync`, method: "GET" });
  });

  it("ac3_import: sends the file and the upload form's metadata", async () => {
    await drivesApi().importFile({ connection_id: "c1", file_id: "file-po", file_name: "Meridian_PO_4471.pdf", document_type_code: "PO", doc_number: "4471", shipment_id: "s1" });
    expect(last()).toMatchObject({ url: `${BASE}/documents/import-from-drive`, method: "POST", body: { connection_id: "c1", file_id: "file-po", file_name: "Meridian_PO_4471.pdf", document_type_code: "PO", doc_number: "4471", shipment_id: "s1", source: "received" } });
  });
});
