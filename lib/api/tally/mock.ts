/**
 * Tally mock adapter and the typed-operation handlers for mock mode. Mirrors the backend's rules
 * (app/api/v1/endpoints/tally.py): permissions per operation, If-Match on the mapping, `extra="forbid"` on its
 * body, retry and key-state conflicts. The bridge-facing operations are never mocked (the web app never calls them).
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { act, actorCan, mockActor, audit, checkIfMatch, invalidField, mockTable, mockUuid, nowIso, onMockReset, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { missingPermissionText, type Permission } from "@/lib/api/roles/logic";
import type { BridgeKey, BridgeKeyCreated, MappingsRead, MappingsUpdate, SyncItem, TallyApi, TallyStatus } from "./api";
import { bridgeKeyFixtures, mappingsFixture, reviewFixtures, statusBaseFixture, syncLogFixtures } from "./fixtures";
import { MAPPING_UPDATE_KEYS } from "./logic";

/** A bridge seen within this many minutes counts as online (the backend's own rule; the screen never recomputes it). */
const ONLINE_MINUTES = 5;
const TEMPLATE_TOKENS = ["country", "currency", "display_name", "legal_name"];

let base = statusBaseFixture();
let mappings = mappingsFixture();
onMockReset(() => {
  base = statusBaseFixture();
  mappings = mappingsFixture();
});
export const syncLogTable = mockTable(syncLogFixtures, "Sync item");
export const reviewsTable = mockTable(reviewFixtures, "Tally review");
export const bridgeKeysTable = mockTable(bridgeKeyFixtures, "Bridge key");

function requireAny(...perms: Permission[]): void {
  if (!perms.some((p) => actorCan(p))) throw problem(403, missingPermissionText(perms[0]), { code: "permission_denied", details: { permission: perms[0] } });
}

function liveKeys(): BridgeKey[] {
  return bridgeKeysTable.all().filter((k) => k.state === "active" || k.state === "expiring");
}

function connection(): TallyStatus["connection"] {
  if (!base.bridges.length) return liveKeys().length ? "waiting_for_bridge" : "not_set_up";
  const fresh = base.bridges.some((b) => Date.now() - Date.parse(b.last_seen_at) <= ONLINE_MINUTES * 60_000);
  return fresh ? "online" : "offline";
}

function status(): TallyStatus {
  const rows = syncLogTable.all();
  const count = (s: SyncItem["status"]) => rows.filter((r) => r.status === s).length;
  const lastSeen = base.bridges.map((b) => b.last_seen_at).sort().at(-1) ?? null;
  return {
    ...base,
    connection: connection(),
    last_seen_at: lastSeen,
    active_keys: liveKeys().length,
    counts: { pending: count("pending"), leased: count("leased"), succeeded: count("succeeded"), failed: count("failed"), needs_attention: count("needs_attention"), cancelled: count("cancelled"), superseded: count("superseded") },
  };
}

function validate(body: MappingsUpdate): void {
  const extra = Object.keys(body).filter((k) => !(MAPPING_UPDATE_KEYS as string[]).includes(k));
  if (extra.length) throw invalidField(extra[0], "Extra inputs are not permitted", "extra_forbidden");
  if (body.enabled && !body.company_name?.trim()) throw invalidField("company_name", "Choose the Tally company before turning sync on.", "company_required");
  const tpl = body.party_ledger_template;
  if (/[{}]/.test(tpl.replace(/\{[a-z_]+\}/g, ""))) throw invalidField("party_ledger_template", "Every { needs a matching }.", "template_braces");
  const tokens = [...tpl.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]);
  if (tokens.some((t) => !TEMPLATE_TOKENS.includes(t))) throw invalidField("party_ledger_template", `A ledger name can use only these fields: ${TEMPLATE_TOKENS.join(", ")}.`, "template_tokens");
  if (!tokens.includes("legal_name") && !tokens.includes("display_name")) throw invalidField("party_ledger_template", "A ledger name needs {legal_name} or {display_name}.", "template_needs_name");
}

function token(): string {
  return `eftb_${mockUuid().replace(/-/g, "")}${mockUuid().replace(/-/g, "").slice(0, 16)}`;
}

function newKey(label: string): BridgeKeyCreated {
  const id = mockUuid();
  const key: BridgeKey = { id, label, hint: `eftb_${id.slice(0, 8)}`, state: "active", created_at: nowIso(), created_by: null, expires_at: null, revoked_at: null, last_used_at: null, last_used_ip: null, bridge_id: null, replaced_by_id: null };
  bridgeKeysTable.insert(key);
  // The secret goes to the caller once; the table keeps only the hint.
  return { ...key, token: token() };
}

function keyFor(id: string): BridgeKey {
  const k = bridgeKeysTable.find(id);
  if (k.state === "revoked") throw problem(409, "This key was revoked. Create a new one.", { code: "key_revoked" });
  if (k.state === "expired") throw problem(409, "This key has expired. Create a new one.", { code: "key_expired" });
  return k;
}

/** `set_tally_mappings`: a stale or missing If-Match is a 412 / 428 like the backend. */
function saveMappings(body: MappingsUpdate, ifMatch: string | null | undefined): Promise<MappingsRead> {
  return act(() => {
    requirePermission("finance:write");
    checkIfMatch(mappings.version, ifMatch);
    validate(body);
    const next: MappingsRead = { ...mappings, ...body, version: mappings.version + 1, updated_at: nowIso() };
    mappings = next;
    base = { ...base, enabled: next.enabled, company: next.company_name ?? null, missing_mappings: next.bank_charges_ledger ? [] : base.missing_mappings };
    audit({ subject_type: "integration", subject_id: null, action: "update", summary: "Tally mapping updated" });
    return next;
  });
}

export const tallyMock: TallyApi = {
  status: () =>
    act(() => {
      requirePermission("finance:read");
      return status();
    }),
  mappings: () =>
    act(() => {
      requirePermission("finance:read");
      return mappings;
    }),
  saveMappings: (body, version) => saveMappings(body, `W/"${version}"`),
  refreshMasters: () =>
    act(() => {
      requireAny("finance:write", "integrations:manage");
      const open = syncLogTable.all().find((r) => r.kind === "export_masters" && (r.status === "pending" || r.status === "leased"));
      if (open) return { item: open, created: false };
      const now = nowIso();
      const it: SyncItem = { ...syncLogTable.all().find((r) => r.kind === "export_masters")!, id: mockUuid(), status: "pending", status_label: "Waiting", attempts: 0, succeeded_at: null, created_at: now, updated_at: now, last_attempt_at: null };
      syncLogTable.insert(it);
      return { item: it, created: true };
    }),
  syncLog: (q = {}) =>
    act(() => {
      requirePermission("finance:read");
      const rows = syncLogTable
        .all()
        .filter((r) => (!q.status || r.status === q.status) && (!q.kind || r.kind === q.kind) && (!q.source_type || r.source_type === q.source_type) && (!q.source_id || r.source_id === q.source_id))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return pageOf(rows, q.cursor, q.limit);
    }),
  syncItem: (id) =>
    act(() => {
      requirePermission("finance:read");
      return syncLogTable.find(id);
    }),
  retry: (id, opts) =>
    act(() => {
      requireAny("finance:write", "integrations:manage");
      const row = syncLogTable.find(id);
      const now = nowIso();
      if (opts?.confirmInTally) {
        if (row.error_code !== "in_doubt") throw problem(409, "Only an entry whose outcome is unknown can be marked as already in Tally.", { code: "not_in_doubt" });
        return syncLogTable.put({ ...row, status: "succeeded", status_label: "In Tally", error_code: null, error_message: null, can_retry: false, succeeded_at: now, updated_at: now });
      }
      if (!row.can_retry) throw problem(409, "This entry can't be retried.", { code: "not_retryable" });
      return syncLogTable.put({ ...row, status: "pending", status_label: "Waiting", error_code: null, error_message: null, tally_errors: [], can_retry: false, next_attempt_at: now, updated_at: now });
    }),
  reviews: (q = {}) =>
    act(() => {
      requirePermission("finance:read");
      const rows = reviewsTable
        .all()
        .filter((r) => r.status === (q.status ?? "open") && (!q.kind || r.kind === q.kind))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return pageOf(rows, q.cursor, q.limit);
    }),
  resolveReview: (id, body) =>
    act(() => {
      requirePermission("finance:write");
      const row = reviewsTable.find(id);
      if (row.status !== "open") throw problem(409, "Someone already resolved this.", { code: "review_closed" });
      const now = nowIso();
      const closed = { ...row, resolved_by: mockActor().user_id, resolved_at: now };
      if (body.action === "ignore") return reviewsTable.put({ ...closed, status: "ignored" });
      if (row.reason === "missing") {
        const name = body.tally_name?.trim();
        if (!name) throw invalidField("tally_name", "Choose the name it has in Tally now.", "resolve_target_required");
        // Only ledger names are exposed to the web app; a stock item's name can't be checked here.
        if (row.kind === "ledger" && !mappings.tally.ledgers.some((l) => l.name === name)) throw invalidField("tally_name", "That name isn't in the latest names from Tally: refresh names first.", "tally_name_unknown");
        return reviewsTable.put({ ...closed, status: "linked" });
      }
      const target = row.kind === "ledger" ? body.party_id : body.product_id;
      if (!target) throw invalidField(row.kind === "ledger" ? "party_id" : "product_id", "Choose what to link it to.", "resolve_target_required");
      const taken = (row.kind === "ledger" && Object.keys(mappings.party_ledgers ?? {}).includes(target)) || reviewsTable.all().some((r) => r.id !== row.id && r.status === "linked" && r.kind === row.kind && (row.kind === "ledger" ? r.party_id : r.product_id) === target);
      if (taken) throw problem(409, "That record is already linked to another Tally name.", { code: row.kind === "ledger" ? "party_already_linked" : "product_already_linked" });
      return reviewsTable.put({ ...closed, status: "linked", ...(row.kind === "ledger" ? { party_id: target } : { product_id: target }) });
    }),
  bridgeKeys: (q = {}) =>
    act(() => {
      requirePermission("integrations:manage");
      return pageOf(bridgeKeysTable.all(), q.cursor, q.limit);
    }),
  createBridgeKey: (label) =>
    act(() => {
      requirePermission("integrations:manage");
      const l = label.trim();
      if (!l || l.length > 100) throw invalidField("label", "Give the key a name of up to 100 characters.");
      const k = newKey(l);
      audit({ subject_type: "integration", subject_id: null, action: "create", summary: `Created Tally bridge key ${k.hint}` });
      return k;
    }),
  rotateBridgeKey: (id, body) =>
    act(() => {
      requirePermission("integrations:manage");
      const old = keyFor(id);
      const hours = body?.overlap_hours ?? 24;
      if (hours < 0 || hours > 168) throw invalidField("overlap_hours", "Choose an overlap from 0 to 168 hours.");
      const k = newKey(body?.label?.trim() || old.label);
      const now = Date.now();
      bridgeKeysTable.put({ ...old, state: hours ? "expiring" : "expired", expires_at: new Date(now + hours * 3_600_000).toISOString(), replaced_by_id: k.id });
      audit({ subject_type: "integration", subject_id: null, action: "update", summary: `Replaced Tally bridge key ${old.hint}` });
      return k;
    }),
  revokeBridgeKey: (id) =>
    act(() => {
      requirePermission("integrations:manage");
      const k = keyFor(id);
      audit({ subject_type: "integration", subject_id: null, action: "delete", summary: `Revoked Tally bridge key ${k.hint}` });
      return bridgeKeysTable.put({ ...k, state: "revoked", revoked_at: nowIso() });
    }),
};

/** Test/demo hook: replace the bridges (an empty list with no keys is "not set up"). */
export function setMockTallyBridges(bridges: TallyStatus["bridges"]): void {
  base = { ...base, bridges };
}

/** Test hook: the status as served, without latency or permission checks. */
export function mockTallyStatus(): Promise<TallyStatus> {
  return respond(status());
}

let registered = false;

export function registerTallyMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("get_tally_status", () => tallyMock.status());
  defineMockOp("get_tally_mappings", () => tallyMock.mappings());
  defineMockOp("set_tally_mappings", ({ body, ifMatch }) => saveMappings(body!, ifMatch));
  defineMockOp("refresh_tally_masters", () => tallyMock.refreshMasters());
  defineMockOp("list_tally_sync_log", ({ query }) => tallyMock.syncLog(query ?? {}));
  defineMockOp("get_tally_sync_item", ({ path }) => tallyMock.syncItem(path!.tally_sync_item_id));
  defineMockOp("retry_tally_sync_item", ({ path, body }) => tallyMock.retry(path!.tally_sync_item_id, { confirmInTally: !!body?.confirm_in_tally }));
  defineMockOp("list_tally_reviews", ({ query }) => tallyMock.reviews(query ?? {}));
  defineMockOp("resolve_tally_review", ({ path, body }) => tallyMock.resolveReview(path!.tally_review_id, body!));
  defineMockOp("list_tally_bridge_keys", ({ query }) => tallyMock.bridgeKeys(query ?? {}));
  defineMockOp("create_tally_bridge_key", ({ body }) => tallyMock.createBridgeKey(body!.label));
  defineMockOp("rotate_tally_bridge_key", ({ path, body }) => tallyMock.rotateBridgeKey(path!.bridge_key_id, body ?? undefined));
  defineMockOp("revoke_tally_bridge_key", ({ path }) => tallyMock.revokeBridgeKey(path!.bridge_key_id));
}
registerTallyMockOps();
