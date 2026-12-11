import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, etagFor, hasMockOp, setApiMode } from "@/lib/api/core";
import { fixtureId, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { companyOptions, mappingUpdateBody, masterOptions, needsAttentionCount, tallyHttp, tallyMock as m, type MappingsUpdate } from "@/lib/api/tally";
import { mappingsFixture } from "@/lib/api/tally/fixtures";
import { setMockTallyBridges } from "@/lib/api/tally/mock";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[] = [];

function stubFetch(respond: (c: Call) => unknown = () => ({})) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const c: Call = { url: String(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body === undefined ? undefined : JSON.parse(String(init.body)) };
      calls.push(c);
      return new Response(JSON.stringify(respond(c)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
}

beforeEach(() => resetSetupMocks());
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

/** Every key of `MappingsUpdate`: a key the backend adds makes this object fail typecheck until it's listed. */
const EVERY_UPDATE_KEY: Record<keyof MappingsUpdate, true> = {
  enabled: true,
  company_name: true,
  sync_from: true,
  sales_ledger: true,
  credit_note_ledger: true,
  debit_note_ledger: true,
  bank_ledger: true,
  bank_ledgers: true,
  bank_charges_ledger: true,
  forex_gain_loss_ledger: true,
  round_off_ledger: true,
  tax_ledger: true,
  sales_voucher_type: true,
  receipt_voucher_type: true,
  credit_note_voucher_type: true,
  debit_note_voucher_type: true,
  party_ledger_template: true,
  customer_group: true,
  party_ledgers: true,
  currency_mode: true,
  rate_source: true,
  rate_max_age_days: true,
  purchase_ledger: true,
  expense_ledger: true,
  input_tax_ledger: true,
  input_igst_ledger: true,
  input_cgst_ledger: true,
  input_sgst_ledger: true,
  purchase_voucher_type: true,
  payment_voucher_type: true,
  supplier_group: true,
};

describe("tally logic", () => {
  it("mappingUpdateBody copies exactly the MappingsUpdate keys and keeps the overrides", () => {
    const read = mappingsFixture();
    const body = mappingUpdateBody(read);
    expect(Object.keys(body).sort()).toEqual(Object.keys(EVERY_UPDATE_KEY).sort());
    expect(body.bank_ledgers).toEqual(read.bank_ledgers);
    expect(body.party_ledgers).toEqual(read.party_ledgers);
    expect(body.currency_mode).toBe("base");
    expect(body).not.toHaveProperty("version");
    expect(body).not.toHaveProperty("tally");
  });
  it("lists companies from every bridge without case duplicates, and keeps typed names", async () => {
    const s = await m.status();
    expect(companyOptions(s)).toEqual(["Meridian Exports Pvt Ltd (2026-27)", "Meridian Exports Pvt Ltd (2025-26)", "Meridian Exports (old)"]);
    expect(needsAttentionCount(s.counts)).toBe(3);
    expect(masterOptions([{ name: "Sales" }], "Export Sales")).toEqual(["Export Sales", "Sales"]);
  });
});

describe("tally http adapter", () => {
  it("ac2_http_save_sends_if_match_and_only_update_keys", async () => {
    setApiMode("http");
    stubFetch(() => ({ ...mappingsFixture(), version: 5 }));
    const saved = await tallyHttp.saveMappings(mappingUpdateBody(mappingsFixture()), 4);
    expect(saved.version).toBe(5);
    const [c] = calls;
    expect(c.method).toBe("PUT");
    expect(new URL(c.url, "http://x").pathname).toMatch(/\/integrations\/tally\/mappings$/);
    expect(c.headers["If-Match"]).toBe('W/"4"');
    expect(Object.keys(c.body as object).sort()).toEqual(Object.keys(EVERY_UPDATE_KEY).sort());
    // First save of a never-saved mapping sends W/"0".
    await tallyHttp.saveMappings(mappingUpdateBody(mappingsFixture()), 0);
    expect(calls[1].headers["If-Match"]).toBe('W/"0"');
  });

  it("ac3_http_log_passes_filters_and_retry_body", async () => {
    setApiMode("http");
    stubFetch(() => ({ items: [], next_cursor: null }));
    await tallyHttp.syncLog({ status: "needs_attention", kind: "sales_voucher", source_type: "invoice", source_id: "inv-1", cursor: "50", limit: 50 });
    const u = new URL(calls[0].url, "http://x");
    expect(u.pathname).toMatch(/\/integrations\/tally\/sync-log$/);
    expect(Object.fromEntries(u.searchParams)).toEqual({ status: "needs_attention", kind: "sales_voucher", source_type: "invoice", source_id: "inv-1", cursor: "50", limit: "50" });

    await tallyHttp.retry("item-1");
    expect(calls[1]).toMatchObject({ method: "POST", body: undefined });
    expect(calls[1].url).toMatch(/\/integrations\/tally\/sync-log\/item-1\/retry$/);
    await tallyHttp.retry("item-1", { confirmInTally: true });
    expect(calls[2].body).toEqual({ confirm_in_tally: true });

    await tallyHttp.rotateBridgeKey("key-1");
    expect(calls[3]).toMatchObject({ method: "POST", body: { overlap_hours: 24 } });
    expect(calls[3].url).toMatch(/\/integrations\/tally\/bridge-keys\/key-1\/rotate$/);
  });
});

describe("tally mock", () => {
  it("ac6_mock_serves_every_web_op_with_backend_rules", async () => {
    const ops = ["get_tally_status", "get_tally_mappings", "set_tally_mappings", "refresh_tally_masters", "list_tally_sync_log", "get_tally_sync_item", "retry_tally_sync_item", "list_tally_bridge_keys", "create_tally_bridge_key", "rotate_tally_bridge_key", "revoke_tally_bridge_key"] as const;
    expect(ops.filter((id) => !hasMockOp(id))).toEqual([]);
    expect(["register_tally_bridge", "lease_tally_jobs", "report_tally_job"].filter((id) => hasMockOp(id as never))).toEqual([]);

    setApiMode("mock");
    const s = await callOp("get_tally_status");
    expect(s.connection).toBe("online");
    expect(s.bridges).toHaveLength(2);
    expect(s.active_keys).toBe(2);

    // Every status in the log, one in doubt.
    const log = await callOp("list_tally_sync_log");
    expect(new Set(log.items.map((i) => i.status))).toEqual(new Set(["pending", "leased", "succeeded", "failed", "needs_attention", "cancelled", "superseded"]));
    const inDoubt = log.items.find((i) => i.error_code === "in_doubt")!;
    expect((await callOp("list_tally_sync_log", { query: { status: "failed" } })).items.every((i) => i.status === "failed")).toBe(true);

    // Mapping: If-Match like the backend (412 stale, 428 missing), extra keys 422.
    const cur = await callOp("get_tally_mappings");
    const body = mappingUpdateBody(cur);
    const saved = await callOp("set_tally_mappings", { body, ifMatch: etagFor(cur.version) });
    expect(saved.version).toBe(cur.version + 1);
    expect((await fails(callOp("set_tally_mappings", { body, ifMatch: etagFor(cur.version) }))).status).toBe(412);
    expect((await fails(callOp("set_tally_mappings", { body }))).status).toBe(428);
    expect((await fails(callOp("set_tally_mappings", { body: { ...body, version: 9 } as MappingsUpdate, ifMatch: etagFor(saved.version) }))).status).toBe(422);
    const tpl = await fails(m.saveMappings({ ...body, party_ledger_template: "{name}" }, saved.version));
    expect(tpl.code).toBe("template_tokens");
    expect(tpl.problem.details?.field).toBe("party_ledger_template");
    expect((await fails(m.saveMappings({ ...body, company_name: null }, saved.version))).code).toBe("company_required");

    // Retry: 409 not_retryable, confirm only when in doubt.
    const succeeded = log.items.find((i) => i.status === "succeeded")!;
    expect((await fails(callOp("retry_tally_sync_item", { path: { tally_sync_item_id: succeeded.id }, body: null }))).code).toBe("not_retryable");
    expect((await fails(callOp("retry_tally_sync_item", { path: { tally_sync_item_id: fixtureId(52, 4) }, body: { confirm_in_tally: true } }))).code).toBe("not_in_doubt");
    expect((await callOp("retry_tally_sync_item", { path: { tally_sync_item_id: inDoubt.id }, body: { confirm_in_tally: true } })).status).toBe("succeeded");
    expect((await callOp("retry_tally_sync_item", { path: { tally_sync_item_id: fixtureId(52, 4) }, body: null })).status).toBe("pending");

    // Masters refresh queues one job (a second ask reuses it).
    expect((await callOp("refresh_tally_masters")).created).toBe(true);
    expect((await callOp("refresh_tally_masters")).created).toBe(false);

    // Keys: the token comes back once and isn't listed; rotate keeps the old one for 24 h; 409 key_revoked.
    const created = await callOp("create_tally_bridge_key", { body: { label: "Accounts PC" } });
    expect(created.token).toMatch(/^eftb_/);
    const keys = await callOp("list_tally_bridge_keys");
    expect(keys.items.some((k) => "token" in k)).toBe(false);
    expect(keys.items.map((k) => k.state)).toContain("expiring");
    const rotated = await callOp("rotate_tally_bridge_key", { path: { bridge_key_id: created.id }, body: { overlap_hours: 24 } });
    expect(rotated.id).not.toBe(created.id);
    expect((await m.bridgeKeys()).items.find((k) => k.id === created.id)).toMatchObject({ state: "expiring", replaced_by_id: rotated.id });
    await callOp("revoke_tally_bridge_key", { path: { bridge_key_id: rotated.id } });
    expect((await fails(callOp("revoke_tally_bridge_key", { path: { bridge_key_id: rotated.id } }))).code).toBe("key_revoked");

    // Permissions per operation.
    setMockActor({ role: "finance" });
    expect((await fails(callOp("create_tally_bridge_key", { body: { label: "x" } }))).status).toBe(403);
    expect((await fails(callOp("list_tally_bridge_keys"))).status).toBe(403);
    // finance:write may retry (already queued, so the answer is the 409, not a 403).
    expect((await fails(callOp("retry_tally_sync_item", { path: { tally_sync_item_id: fixtureId(52, 4) }, body: null }))).code).toBe("not_retryable");
    setMockActor({ role: "admin" });
    expect((await fails(m.saveMappings(body, saved.version))).status).toBe(403);
    expect((await callOp("refresh_tally_masters")).created).toBe(false);
    setMockActor({ role: "viewer" });
    expect((await fails(callOp("get_tally_status"))).status).toBe(403);
  });

  it("computes the connection: not set up, waiting for the bridge, offline", async () => {
    setMockTallyBridges([]);
    expect((await m.status()).connection).toBe("waiting_for_bridge");
    for (const k of (await m.bridgeKeys()).items) await m.revokeBridgeKey(k.id);
    expect((await m.status()).connection).toBe("not_set_up");
    setMockTallyBridges([{ id: "b", machine_name: "PC", bridge_version: "1", tally_version: null, companies: [], registered_at: new Date(0).toISOString(), last_seen_at: new Date(Date.now() - 3_600_000).toISOString(), company_open: null }]);
    expect((await m.status()).connection).toBe("offline");
  });
});
