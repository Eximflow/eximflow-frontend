/**
 * Accounting mock adapter and typed-operation handlers for mock mode. Mirrors the backend's rules: one ledger at a
 * time (409 `accounting_already_connected`, naming the active one), permissions per operation, `If-Match` on the
 * mapping, retry only for failed or waiting entries (409 `item_not_retryable`). Provider secrets and tokens never
 * exist here: connecting just flips the state, as the callback would.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { act, actorCan, audit, checkIfMatch, mockTable, nowIso, onMockReset, pageOf, problem, requirePermission } from "@/lib/api/setup/mock-kit";
import { missingPermissionText, type Permission } from "@/lib/api/roles/logic";
import type { AccountingApi } from "./api";
import { connectionFixtures, mappingsFixture, optionsFixture, orgNameFor, syncLogFixtures, type ConnectionFixture } from "./fixtures";
import { ACCOUNT_KEYS, ACCOUNTING_PROVIDERS, canRetry, isActiveLedger, notConnected, providerLabel, type AccountingMappings, type AccountingMappingsUpdate, type AccountingProvider, type AccountingStatus } from "./logic";

let connections = connectionFixtures();
let mappings = Object.fromEntries(ACCOUNTING_PROVIDERS.map((p) => [p.key, mappingsFixture(p.key)])) as Record<AccountingProvider, AccountingMappings>;
onMockReset(() => {
  connections = connectionFixtures();
  mappings = Object.fromEntries(ACCOUNTING_PROVIDERS.map((p) => [p.key, mappingsFixture(p.key)])) as Record<AccountingProvider, AccountingMappings>;
});
export const accountingLogTable = mockTable(syncLogFixtures, "Sync item");

function requireRead(): void {
  requirePermission("finance:read");
}

function requireManage(): void {
  requirePermission("integrations:manage");
}

function requireAny(...perms: Permission[]): void {
  if (!perms.some((p) => actorCan(p))) throw problem(403, missingPermissionText(perms[0]), { code: "permission_denied", details: { permission: perms[0] } });
}

function activeProvider(): AccountingProvider | null {
  return ACCOUNTING_PROVIDERS.find((p) => isActiveLedger(connections[p.key]))?.key ?? null;
}

/** What sending still needs, as the backend's codes: `account:<key>`, `tax:default`, `bank_account:default`, and `item:sales` for QuickBooks. */
function missingFor(p: AccountingProvider, m: Pick<AccountingMappings, "accounts" | "taxes" | "items" | "bank_accounts">): string[] {
  const out: string[] = ACCOUNT_KEYS.filter((k) => !m.accounts[k]).map((k) => `account:${k}`);
  if (!m.taxes.default) out.push("tax:default");
  if (!m.bank_accounts.default) out.push("bank_account:default");
  if (p === "quickbooks" && !m.items.sales) out.push("item:sales");
  return out;
}

function status(p: AccountingProvider): AccountingStatus {
  const c = connections[p];
  if (c.status === "not_connected") return notConnected(p);
  const rows = accountingLogTable.all().filter((r) => r.provider === p);
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const today = new Date().toDateString();
  const done = rows.filter((r) => r.status === "done" && r.done_at && new Date(r.done_at).toDateString() === today);
  const last = rows.map((r) => r.done_at).filter((d): d is string => !!d).sort().at(-1) ?? null;
  return { provider: p, status: c.status, external_org_name: c.external_org_name, connected_at: c.connected_at, counts: { pending: count("pending"), waiting: count("waiting"), failed: count("failed"), done_today: done.length }, last_success_at: last };
}

function connected(p: AccountingProvider): ConnectionFixture {
  const c = connections[p];
  if (c.status === "not_connected" || c.status === "disconnected") throw problem(404, "Connect this ledger first.", { code: "provider_not_connected" });
  return c;
}

function validate(body: AccountingMappingsUpdate): void {
  const extra = Object.keys(body).filter((k) => !["accounts", "taxes", "items", "bank_accounts"].includes(k));
  if (extra.length) throw problem(422, "Extra inputs are not permitted", { code: "extra_forbidden", errors: [{ field: extra[0], message: "Extra inputs are not permitted", code: "extra_forbidden" }] as never });
  const bad = Object.keys(body.accounts ?? {}).find((k) => !(ACCOUNT_KEYS as readonly string[]).includes(k));
  if (bad) throw problem(422, `${bad} isn't an account EximFlow maps.`, { code: "invalid", errors: [{ field: `accounts.${bad}`, message: "Not an account EximFlow maps", code: "invalid" }] as never });
}

function connect(p: AccountingProvider): { redirect_url: string } {
  requireManage();
  const active = activeProvider();
  if (active && active !== p) {
    throw problem(409, `${providerLabel(active)} is already connected as this workspace's books. Disconnect it before connecting ${providerLabel(p)}: two ledgers would book everything twice.`, { code: "accounting_already_connected", details: { provider: active } });
  }
  const now = nowIso();
  const was = connections[p];
  // The provider's sign-in page and the callback are simulated: the books come back connected.
  connections[p] = { status: "connected", external_org_name: was.external_org_name ?? orgNameFor(p), connected_at: was.status === "needs_reconnect" ? (was.connected_at ?? now) : now };
  audit({ subject_type: "integration", subject_id: null, action: "update", summary: `${providerLabel(p)} connected as the workspace's books` });
  return { redirect_url: `/integrations/accounting/${p}?connected=1` };
}

/** `set_accounting_mappings`: a stale or missing If-Match is a 412 / 428 like the backend. */
function save(p: AccountingProvider, body: AccountingMappingsUpdate, ifMatch: string | null | undefined): Promise<AccountingMappings> {
  return act(() => {
    requireManage();
    connected(p);
    checkIfMatch(mappings[p].version, ifMatch);
    validate(body);
    const next: AccountingMappings = { ...mappings[p], accounts: body.accounts ?? {}, taxes: body.taxes ?? {}, items: body.items ?? {}, bank_accounts: body.bank_accounts ?? {}, version: mappings[p].version + 1, updated_at: nowIso() };
    next.missing = missingFor(p, next);
    mappings[p] = next;
    // Like the backend: every save queues the entries that waited for a mapping again (the sender re-checks each one).
    const now = nowIso();
    for (const r of accountingLogTable.all()) if (r.provider === p && r.status === "waiting" && r.error_code === "mapping_missing") accountingLogTable.put({ ...r, status: "pending", error_code: null, error_message: null, next_attempt_at: now, updated_at: now });
    audit({ subject_type: "integration", subject_id: null, action: "update", summary: `${providerLabel(p)} mapping updated` });
    return next;
  });
}

export const accountingMock: AccountingApi = {
  status: (p) =>
    act(() => {
      requireRead();
      return status(p);
    }),
  connect: (p) => act(() => connect(p)),
  disconnect: (p) =>
    act(() => {
      requireManage();
      connected(p);
      connections[p] = { status: "disconnected", external_org_name: null, connected_at: null };
      audit({ subject_type: "integration", subject_id: null, action: "delete", summary: `${providerLabel(p)} disconnected` });
    }),
  options: (p) =>
    act(() => {
      requireManage();
      const c = connected(p);
      if (c.status === "needs_reconnect") throw problem(409, `${providerLabel(p)} needs you to sign in again.`, { code: "provider_needs_reconnect" });
      return optionsFixture(p);
    }),
  mappings: (p) =>
    act(() => {
      requireRead();
      connected(p);
      return { ...mappings[p], missing: missingFor(p, mappings[p]) };
    }),
  saveMappings: (p, body, version) => save(p, body, `W/"${version}"`),
  syncLog: (p, q = {}) =>
    act(() => {
      requireRead();
      connected(p);
      const rows = accountingLogTable
        .all()
        .filter((r) => r.provider === p && (!q?.status || r.status === q.status))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return pageOf(rows, q?.cursor, q?.limit);
    }),
  retry: (p, id) =>
    act(() => {
      requireAny("integrations:manage");
      connected(p);
      const row = accountingLogTable.find(id);
      if (row.provider !== p || !canRetry(row)) throw problem(409, "Only entries that failed or are waiting can be sent again.", { code: "item_not_retryable" });
      const now = nowIso();
      return accountingLogTable.put({ ...row, status: "pending", error_code: null, error_message: null, next_attempt_at: now, updated_at: now });
    }),
};

/** Test hook: the mapping version the mock holds (for stale-version tests). */
export function mockAccountingMappingsVersion(p: AccountingProvider): number {
  return mappings[p].version;
}

/** Test hook: set a provider's connection (e.g. `needs_reconnect`). */
export function setMockAccountingConnection(p: AccountingProvider, c: Partial<ConnectionFixture>): void {
  connections[p] = { ...connections[p], ...c };
}

let registered = false;

export function registerAccountingMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("get_accounting_status", ({ path }) => accountingMock.status(path!.provider as AccountingProvider));
  defineMockOp("connect_accounting", ({ path }) => accountingMock.connect(path!.provider as AccountingProvider));
  defineMockOp("disconnect_accounting", async ({ path }) => {
    await accountingMock.disconnect(path!.provider as AccountingProvider);
    return undefined as never;
  });
  defineMockOp("list_accounting_options", ({ path }) => accountingMock.options(path!.provider as AccountingProvider));
  defineMockOp("get_accounting_mappings", ({ path }) => accountingMock.mappings(path!.provider as AccountingProvider));
  defineMockOp("set_accounting_mappings", ({ path, body, ifMatch }) => save(path!.provider as AccountingProvider, body!, ifMatch));
  defineMockOp("list_accounting_sync_log", ({ path, query }) => accountingMock.syncLog(path!.provider as AccountingProvider, query ?? {}));
  defineMockOp("retry_accounting_sync_item", ({ path }) => accountingMock.retry(path!.provider as AccountingProvider, path!.accounting_sync_item_id));
}
registerAccountingMockOps();
