import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setTokenSource } from "@/lib/auth/token";
import { resetMockGates } from "@/lib/api/me/mock";
import { archivedSync, drivesApi, pickSync, resetDrivesMock, setMockConsentDelay, type ShipmentDriveSync } from "..";

const SHIPMENT = "sh000000-0000-4000-8000-000000000017";
const SYNC = "sy000000-0000-4000-8000-000000000001";
const BASE = "http://localhost:3000/api/v1";

const row = (over: Partial<ShipmentDriveSync> = {}): ShipmentDriveSync => ({
  id: SYNC,
  shipment_id: SHIPMENT,
  connection_id: "c1",
  provider: "google_drive",
  folder_id: "fld_9",
  keep_in_sync: true,
  last_synced_at: "2026-12-11T09:30:00Z",
  uploads: [],
  pending_approval_ids: [],
  version: 2,
  connection_live: true,
  ...over,
});

describe("update_shipment_drive_sync over http", () => {
  const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];
  let release: () => void;
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
        return new Response(JSON.stringify(row({ keep_in_sync: false, version: 3 })), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
  });
  afterEach(() => {
    setApiMode(null);
    release();
    vi.unstubAllGlobals();
  });

  it("ac1_http_sends_if_match: PATCHes only the flag, with the sync's version as If-Match and no Idempotency-Key", async () => {
    const out = await drivesApi().updateSync(SHIPMENT, SYNC, { keep_in_sync: false }, 'W/"2"');
    const c = calls[0]!;
    expect(c).toMatchObject({ url: `${BASE}/shipments/${SHIPMENT}/drive-sync/${SYNC}`, method: "PATCH", body: { keep_in_sync: false } });
    expect(c.headers.get("If-Match")).toBe('W/"2"');
    expect(c.headers.get("Idempotency-Key")).toBeNull();
    expect(out.version).toBe(3);
  });
});

describe("the live record", () => {
  it("ac4_pick_sync_uses_connection_live: the record on the live drive wins (a waiting one first); archived records are only a note", () => {
    const old = row({ id: "old", connection_id: "c0", connection_live: false });
    const live = row({ id: "live" });
    const waiting = row({ id: "waiting", connection_id: "c2", pending_approval_ids: ["a1"] });
    expect(pickSync([old, live])?.id).toBe("live");
    expect(pickSync([old, live, waiting])?.id).toBe("waiting");
    expect(pickSync([old])).toBeNull();
    expect(pickSync([old, live], null, "c9")).toBeNull();
    expect(archivedSync([live, old])?.id).toBe("old");
    expect(archivedSync([live])).toBeNull();
  });
});

describe("update_shipment_drive_sync in mock mode", () => {
  const api = () => drivesApi();
  beforeEach(() => {
    setApiMode("mock");
    process.env.NEXT_PUBLIC_MOCK_LATENCY_MS = "0";
    resetDrivesMock();
    setMockConsentDelay(0);
    resetMockGates();
    setCurrentDemo("demo_owner");
  });

  async function saved(keep: boolean) {
    await api().connect("google_drive");
    const c = (await api().list()).providers[0]!.connection!;
    await api().setRoot(c.id, { root_folder_id: "f-eximflow", root_folder_name: "EximFlow" }, `W/"${c.version}"`);
    const started = await api().startSync(SHIPMENT, { connection_id: c.id, keep_in_sync: keep });
    return { connection: c, sync: started.sync };
  }

  it("ac6_mock_matches_http: flips the flag and bumps the version, proposes nothing, and a stale If-Match gives 412", async () => {
    const { sync } = await saved(true);
    expect(sync.version).toBe(1);
    const off = await api().updateSync(SHIPMENT, sync.id, { keep_in_sync: false }, 'W/"1"');
    expect(off).toMatchObject({ keep_in_sync: false, version: 2, connection_live: true });
    expect(off.pending_approval_ids).toEqual(sync.pending_approval_ids); // a pending save stays as it was
    await expect(api().updateSync(SHIPMENT, sync.id, { keep_in_sync: true }, 'W/"1"')).rejects.toMatchObject({ status: 412 });
    await expect(api().updateSync(SHIPMENT, sync.id, { keep_in_sync: true }, "")).rejects.toMatchObject({ status: 428 });
    // The same value again: 200, same version.
    expect((await api().updateSync(SHIPMENT, sync.id, { keep_in_sync: false }, 'W/"2"')).version).toBe(2);
    // A start that flips the flag bumps the version, so an older PATCH is stale.
    await api().startSync(SHIPMENT, { connection_id: sync.connection_id, keep_in_sync: true });
    await expect(api().updateSync(SHIPMENT, sync.id, { keep_in_sync: false }, 'W/"2"')).rejects.toMatchObject({ status: 412 });
    expect((await api().getSync(SHIPMENT)).syncs[0]).toMatchObject({ keep_in_sync: true, version: 3 });
  });

  it("marks records of a disconnected drive and refuses turning one on (turning off is allowed)", async () => {
    const { connection, sync } = await saved(true);
    await api().disconnect(connection.id);
    expect((await api().getSync(SHIPMENT)).syncs[0]).toMatchObject({ connection_live: false });
    await expect(api().updateSync(SHIPMENT, sync.id, { keep_in_sync: false }, 'W/"1"')).resolves.toMatchObject({ keep_in_sync: false, version: 2 });
    await expect(api().updateSync(SHIPMENT, sync.id, { keep_in_sync: true }, 'W/"2"')).rejects.toMatchObject({ status: 409, code: "not_connected" });
  });

  it("answers 404 for another shipment's or an unknown sync, and 403 without documents:write", async () => {
    const { sync } = await saved(false);
    await expect(api().updateSync("other", sync.id, { keep_in_sync: true }, 'W/"1"')).rejects.toMatchObject({ status: 404 });
    await expect(api().updateSync(SHIPMENT, "nope", { keep_in_sync: true }, 'W/"1"')).rejects.toMatchObject({ status: 404 });
    setCurrentDemo("demo_viewer");
    await expect(api().updateSync(SHIPMENT, sync.id, { keep_in_sync: true }, 'W/"1"')).rejects.toMatchObject({ status: 403 });
  });
});
