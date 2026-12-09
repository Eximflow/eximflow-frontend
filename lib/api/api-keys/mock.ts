/**
 * Mock adapter for workspace API keys (SET-19): synthetic keys for Meridian, the backend's rules (permission,
 * If-Match on edits, rotation overlap, revoke is final) and a request log per key. Secrets are made fresh on
 * create and rotate, returned once and never kept: the table stores keys without them, like the server.
 * Every key route, reads included, needs `integrations:manage` (backend `api_keys.py`); scopes are `tenant:read`.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { DAY, HOUR, MIN } from "@/lib/api/core/mock";
import { membersTable } from "@/lib/api/members/mock";
import { act, audit, checkIfMatch, fixtureId, invalidField, memberMembershipId, mockActor, mockTable, mockUuid, nowIso, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { ApiKeysApi } from "./api";
import { ipListProblem, MAX_NAME_LENGTH, MAX_OVERLAP_HOURS, MAX_RATE_LIMIT, type ApiKey, type ApiKeyMember, type ApiKeyOutcome, type ApiKeyRequest, type ApiKeySecret, type ApiKeyState, type ApiScope, type ApiScopeInfo } from "./logic";

/** The backend's catalogue (api_key_service.SCOPE_LABELS); the screen reads it from `list_api_scopes`. */
const SCOPES: ApiScopeInfo[] = [
  { key: "shipments:read", label: "Read shipments, their lines, containers, bookings and milestones", operations: ["list_shipments", "get_shipment"] },
  { key: "shipments:write", label: "Create and change shipments", operations: ["create_shipment", "update_shipment"] },
  { key: "orders:read", label: "Read enquiries, quotations, sales orders and purchase orders", operations: ["list_sales_orders", "get_sales_order"] },
  { key: "orders:write", label: "Create and change enquiries", operations: ["create_enquiry"] },
  { key: "parties:read", label: "Read parties, contacts and addresses", operations: ["list_parties", "get_party"] },
  { key: "parties:write", label: "Create and change parties, contacts and addresses", operations: ["create_party", "update_party"] },
  { key: "products:read", label: "Read products", operations: ["list_products", "get_product"] },
  { key: "products:write", label: "Create and change products", operations: ["create_product", "update_product"] },
  { key: "documents:read", label: "Read and download documents", operations: ["list_documents", "get_document"] },
  { key: "invoices:read", label: "Read invoices", operations: ["list_invoices", "get_invoice"] },
  { key: "payments:read", label: "Read payments received", operations: ["list_payments"] },
  { key: "reference:read", label: "Read reference data (countries, currencies, ports, units)", operations: ["list_countries", "list_currencies"] },
];
const SCOPE_KEYS = new Set(SCOPES.map((s) => s.key));
const DEFAULT_RATE = 600;

/** A key as stored: `state` is worked out on every read (expiry passes with the clock). */
type Row = Omit<ApiKey, "state"> & { revoked: boolean };

const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const B32 = "abcdefghijklmnopqrstuvwxyz234567";
const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function randomChars(alphabet: string, n: number): string {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function memberRef(membershipId: string): ApiKeyMember | null {
  const m = membersTable.maybe(membershipId);
  return m ? { id: m.membership_id, name: m.full_name, email: m.email } : null;
}

function row(n: number, keyId: string, name: string, member: number, scopes: ApiScope[], extra: Partial<Row> = {}): Row {
  const mid = memberMembershipId(member);
  const m = memberRef(mid);
  return {
    id: fixtureId(46, n),
    key_id: keyId,
    hint: `efk_${keyId}`,
    name,
    scopes,
    member: m,
    expires_at: null,
    ip_allowlist: [],
    rate_limit_per_minute: DEFAULT_RATE,
    last_used_at: null,
    last_used_ip: null,
    rotated_at: null,
    rotated_from_id: null,
    revoked_at: null,
    created_at: at(-60 * DAY),
    created_by: mockActor().user_id,
    version: 1,
    revoked: false,
    ...extra,
  };
}

/** Meridian's keys: an ERP link, a warehouse feed mid-rotation, an expired and a revoked key, one for a deactivated colleague. */
function fixtures(): Row[] {
  return [
    row(1, "q7mx2kdl4ar9wb3t", "ERP sync", 1, ["orders:read", "shipments:read"], { last_used_at: at(-12 * MIN), last_used_ip: "203.0.113.24", ip_allowlist: ["203.0.113.0/24"], rate_limit_per_minute: 120, created_at: at(-90 * DAY) }),
    row(2, "h3vn6pc2tz7ks4ye", "Warehouse feed", 3, ["shipments:read", "shipments:write", "documents:read"], { last_used_at: at(-2 * HOUR), last_used_ip: "198.51.100.7", rotated_at: at(-6 * HOUR), expires_at: at(18 * HOUR), version: 2, created_at: at(-200 * DAY) }),
    row(3, "b5ryd6wq2mn3xj7f", "Warehouse feed", 3, ["shipments:read", "shipments:write", "documents:read"], { rotated_from_id: fixtureId(46, 2), created_at: at(-6 * HOUR) }),
    row(4, "t2kf7hs4bp6lc3za", "BI dashboard", 7, ["invoices:read", "payments:read", "reference:read"], { last_used_at: at(-40 * DAY), expires_at: at(-3 * DAY), created_at: at(-300 * DAY) }),
    row(5, "n4ge3yx7cw2rd6ub", "Old web shop", 1, ["products:read", "orders:write"], { revoked: true, revoked_at: at(-20 * DAY), version: 2, last_used_at: at(-21 * DAY), created_at: at(-400 * DAY) }),
    row(6, "x6cp4jm2qw7ht5vk", "Price list export", 12, ["products:read", "parties:read"], { last_used_at: at(-5 * DAY), created_at: at(-120 * DAY) }),
  ];
}

export const apiKeysTable = mockTable(fixtures, "API key");

const PATHS: [string, string, string][] = [
  ["GET", "/api/v1/shipments", "list_shipments"],
  ["GET", "/api/v1/sales-orders", "list_sales_orders"],
  ["POST", "/api/v1/shipments", "create_shipment"],
  ["GET", "/api/v1/workspace", "get_workspace"],
  ["GET", "/api/v1/invoices", "list_invoices"],
];
const OUTCOMES: ApiKeyOutcome[] = ["allowed", "allowed", "allowed", "scope_missing", "allowed", "route_not_public", "allowed", "ip_denied", "allowed", "rate_limited"];

function requestFixtures(): ApiKeyRequest[] {
  const out: ApiKeyRequest[] = [];
  // ERP sync: 64 requests (more than one page), every outcome.
  for (let i = 0; i < 64; i++) {
    const outcome = OUTCOMES[i % OUTCOMES.length];
    const [method, path, operation] = outcome === "route_not_public" ? PATHS[3] : outcome === "scope_missing" ? PATHS[2] : PATHS[i % 2];
    out.push({ id: fixtureId(47, i + 1), created_at: at(-(i * 17 + 12) * MIN), method, path, operation: outcome === "route_not_public" ? null : operation, outcome, ip: outcome === "ip_denied" ? "192.0.2.55" : "203.0.113.24", request_id: `req_${String(i + 1).padStart(4, "0")}` });
  }
  for (let i = 0; i < 6; i++) out.push({ id: fixtureId(48, i + 1), created_at: at(-(i * 50 + 120) * MIN), method: "GET", path: "/api/v1/shipments", operation: "list_shipments", outcome: "allowed", ip: "198.51.100.7", request_id: null });
  return out;
}
/** Requests per key id (the ERP key's and the rotating warehouse key's logs). */
const requestsTable = mockTable(requestFixtures, "API key request");
const requestOwner = (r: ApiKeyRequest) => (r.id.startsWith("00000047-") ? fixtureId(46, 1) : fixtureId(46, 2));

function stateOf(r: Row, now = Date.now()): ApiKeyState {
  if (r.revoked) return "revoked";
  if (r.expires_at && new Date(r.expires_at).getTime() <= now) return "expired";
  if (r.rotated_at) return "rotating";
  return "active";
}

function read(r: Row): ApiKey {
  const rest: Partial<Row> = { ...r };
  delete rest.revoked;
  return { ...(rest as Omit<Row, "revoked">), state: stateOf(r) };
}

function newSecret(): { key_id: string; token: string } {
  const key_id = randomChars(B32, 16);
  return { key_id, token: `efk_${key_id}.${randomChars(B64URL, 43)}` };
}

function checkName(name: string | null | undefined): string {
  const v = (name ?? "").trim();
  if (!v) throw invalidField("name", "Give the key a name.");
  if (v.length > MAX_NAME_LENGTH) throw invalidField("name", `Use at most ${MAX_NAME_LENGTH} characters.`);
  return v;
}
function checkScopes(scopes: readonly string[] | null | undefined): ApiScope[] {
  if (!scopes?.length) throw invalidField("scopes", "Pick at least one scope.");
  const bad = scopes.find((s) => !SCOPE_KEYS.has(s as ApiScope));
  if (bad) throw invalidField("scopes", `Unknown scope: ${bad}.`);
  return [...new Set(scopes as ApiScope[])].sort();
}
function checkIps(list: readonly string[] | null | undefined): string[] {
  const ips = [...(list ?? [])];
  const p = ipListProblem(ips);
  if (p?.kind === "too_many") throw invalidField("ip_allowlist", `Use at most ${p.max} entries.`);
  if (p?.kind === "invalid") throw invalidField("ip_allowlist", `Not an IP address or network: ${p.value}.`);
  return ips;
}
function checkRate(rate: number | null | undefined): number | null {
  if (rate == null) return null;
  if (!Number.isInteger(rate) || rate < 1 || rate > MAX_RATE_LIMIT) throw invalidField("rate_limit_per_minute", `Use a whole number from 1 to ${MAX_RATE_LIMIT}.`);
  return rate;
}


export const apiKeysMock: ApiKeysApi = {
  list: (query = {}) =>
    act(() => {
      requirePermission("integrations:manage");
      const rows = apiKeysTable
        .all()
        .filter((r) => query.include_revoked || !r.revoked)
        .filter((r) => !query.member_id || r.member?.id === query.member_id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(read);
      return pageOf(rows, query.cursor, query.limit);
    }),
  get: (id) =>
    act(() => {
      requirePermission("integrations:manage");
      return read(apiKeysTable.find(id));
    }),
  create: async (body): Promise<ApiKeySecret> => {
    const fresh = newSecret();
    const key = await act(() => {
      requirePermission("integrations:manage");
      const name = checkName(body.name);
      const scopes = checkScopes(body.scopes);
      if (body.expires_at && new Date(body.expires_at).getTime() <= Date.now()) throw invalidField("expires_at", "Pick a date in the future.", "expiry_past");
      const memberId = body.member_id ?? mockActor().membership_id;
      const member = memberRef(memberId);
      if (body.member_id && !member) throw invalidField("member_id", "That member isn't in this workspace.");
      const r: Row = {
        ...row(0, fresh.key_id, name, 1, scopes),
        id: mockUuid(),
        member: member ?? { id: memberId, name: mockActor().full_name, email: mockActor().email },
        expires_at: body.expires_at ?? null,
        ip_allowlist: checkIps(body.ip_allowlist),
        rate_limit_per_minute: checkRate(body.rate_limit_per_minute) ?? DEFAULT_RATE,
        created_at: nowIso(),
        created_by: mockActor().user_id,
      };
      apiKeysTable.insert(r);
      audit({ subject_type: "api_key", subject_id: r.id, action: "create", summary: `API key ${r.name} (${r.hint}) created` });
      return read(r);
    });
    // The token is added outside the table and the audit trail: it exists only in this answer.
    return { ...key, token: fresh.token };
  },
  update: (id, body, ifMatch) =>
    act(() => {
      requirePermission("integrations:manage");
      const r = apiKeysTable.find(id);
      checkIfMatch(r.version, ifMatch);
      if (r.revoked) throw problem(409, "This key is revoked; it can't be changed.", { code: "api_key_revoked" });
      const next: Row = { ...r };
      if (body.name != null) next.name = checkName(body.name);
      if (body.scopes != null) next.scopes = checkScopes(body.scopes);
      if (body.ip_allowlist != null) next.ip_allowlist = checkIps(body.ip_allowlist);
      if (body.rate_limit_per_minute != null) next.rate_limit_per_minute = checkRate(body.rate_limit_per_minute) ?? r.rate_limit_per_minute;
      const changed = JSON.stringify([next.name, next.scopes, next.ip_allowlist, next.rate_limit_per_minute]) !== JSON.stringify([r.name, r.scopes, r.ip_allowlist, r.rate_limit_per_minute]);
      if (!changed) return read(r);
      next.version = r.version + 1;
      apiKeysTable.put(next);
      audit({ subject_type: "api_key", subject_id: r.id, action: "update", summary: `API key ${next.name} updated` });
      return read(next);
    }),
  rotate: async (id, overlapHours): Promise<ApiKeySecret> => {
    const fresh = newSecret();
    const key = await act(() => {
      requirePermission("integrations:manage");
      const old = apiKeysTable.find(id);
      const state = stateOf(old);
      if (state === "revoked" || state === "expired") throw problem(409, "This key no longer works; create a new one instead.", { code: "api_key_revoked" });
      if (!Number.isInteger(overlapHours) || overlapHours < 0 || overlapHours > MAX_OVERLAP_HOURS) throw invalidField("overlap_hours", `Use a whole number of hours from 0 to ${MAX_OVERLAP_HOURS}.`);
      const now = Date.now();
      let until = now + overlapHours * HOUR;
      if (old.expires_at) until = Math.min(until, new Date(old.expires_at).getTime());
      apiKeysTable.put({ ...old, rotated_at: new Date(now).toISOString(), expires_at: new Date(until).toISOString(), version: old.version + 1 });
      const r: Row = { ...old, id: mockUuid(), key_id: fresh.key_id, hint: `efk_${fresh.key_id}`, expires_at: null, rotated_at: null, rotated_from_id: old.id, last_used_at: null, last_used_ip: null, created_at: new Date(now).toISOString(), created_by: mockActor().user_id, version: 1 };
      apiKeysTable.insert(r);
      audit({ subject_type: "api_key", subject_id: old.id, action: "update", summary: `API key ${old.name} rotated; the old key works until ${new Date(until).toISOString()}` });
      audit({ subject_type: "api_key", subject_id: r.id, action: "create", summary: `API key ${r.name} (${r.hint}) created` });
      return read(r);
    });
    return { ...key, token: fresh.token };
  },
  revoke: (id) =>
    act(() => {
      requirePermission("integrations:manage");
      const r = apiKeysTable.find(id);
      if (r.revoked) return read(r);
      const next: Row = { ...r, revoked: true, revoked_at: nowIso(), version: r.version + 1 };
      apiKeysTable.put(next);
      audit({ subject_type: "api_key", subject_id: r.id, action: "update", summary: `API key ${r.name} revoked` });
      return read(next);
    }),
  requests: (id, query = {}) =>
    act(() => {
      requirePermission("integrations:manage");
      apiKeysTable.find(id);
      const rows = requestsTable
        .all()
        .filter((r) => requestOwner(r) === id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return pageOf(rows, query.cursor, query.limit);
    }),
  scopes: () => {
    requirePermission("tenant:read");
    return respond(SCOPES);
  },
};

export function registerApiKeyMockOps(): void {
  defineMockOp("list_api_keys", ({ query }) => apiKeysMock.list(query ?? {}));
  defineMockOp("get_api_key", ({ path }) => apiKeysMock.get(path!.api_key_id));
  defineMockOp("create_api_key", ({ body }) => apiKeysMock.create(body!));
  defineMockOp("update_api_key", ({ path, body, ifMatch }) => apiKeysMock.update(path!.api_key_id, body!, ifMatch ?? ""));
  defineMockOp("rotate_api_key", ({ path, body }) => apiKeysMock.rotate(path!.api_key_id, body?.overlap_hours ?? 24));
  defineMockOp("revoke_api_key", ({ path }) => apiKeysMock.revoke(path!.api_key_id));
  defineMockOp("list_api_key_requests", ({ path, query }) => apiKeysMock.requests(path!.api_key_id, query ?? {}));
  defineMockOp("list_api_scopes", () => apiKeysMock.scopes());
}
registerApiKeyMockOps();
