/** Accounting books (SET-13 cards, `/integrations/accounting/[provider]`): shapes from openapi.json and what the screen derives. */
import type { Schema } from "@/lib/api/core/typed";

export type AccountingProvider = Schema<"AccountingProviderKey">;
export type AccountingStatus = Schema<"AccountingStatusRead">;
export type AccountingConnection = Schema<"AccountingConnectionState">;
export type AccountingCounts = Schema<"AccountingCounts">;
export type AccountingMappings = Schema<"AccountingMappingsRead">;
export type AccountingMappingsUpdate = Schema<"AccountingMappingsUpdate">;
export type AccountingOptions = Schema<"AccountingOptionsRead">;
export type AccountingSyncItem = Schema<"AccountingSyncItemRead">;
export type AccountingSyncLogPage = Schema<"AccountingSyncLogPage">;
export type AccountingSyncState = Schema<"AccountingSyncStatus">;
export type AccountKey = Schema<"AccountKey">;
export type MappedRef = Schema<"MappedRef">;
export type MappingKind = "accounts" | "taxes" | "items" | "bank_accounts";

/** Provider names as the brands spell them. */
export const ACCOUNTING_PROVIDERS: readonly { key: AccountingProvider; label: string }[] = [
  { key: "quickbooks", label: "QuickBooks Online" },
  { key: "xero", label: "Xero" },
  { key: "zoho_books", label: "Zoho Books" },
];

export function isAccountingProvider(v: string | null | undefined): v is AccountingProvider {
  return ACCOUNTING_PROVIDERS.some((p) => p.key === v);
}

export function providerLabel(key: string | null | undefined): string {
  return ACCOUNTING_PROVIDERS.find((p) => p.key === key)?.label ?? (key === "tally" ? "Tally" : String(key ?? ""));
}

/** The accounts a workspace maps, in the order the screen lists them. */
export const ACCOUNT_KEYS: readonly AccountKey[] = ["export_sales", "domestic_sales", "credit_notes", "debit_notes", "bank_charges"];
/** The fall-back key for tax treatments and bank accounts, and the one item every invoice line uses. */
export const DEFAULT_KEY = "default";
export const ITEM_KEYS = ["sales"] as const;

export const MAPPING_KINDS: readonly MappingKind[] = ["accounts", "taxes", "items", "bank_accounts"];

/** What `get_accounting_status` answers (as a 404) for a provider that was never connected. */
export function notConnected(provider: AccountingProvider): AccountingStatus {
  return { provider, status: "not_connected", external_org_name: null, connected_at: null, counts: { pending: 0, waiting: 0, failed: 0, done_today: 0 }, last_success_at: null };
}

/** The books are the workspace's ledger (also while they need signing in again). */
export function isActiveLedger(s: Pick<AccountingStatus, "status"> | undefined | null): boolean {
  return s?.status === "connected" || s?.status === "needs_reconnect";
}

export function connectionTone(s: AccountingConnection): "ok" | "warn" | "block" | "neutral" {
  return s === "connected" ? "ok" : s === "needs_reconnect" ? "block" : "neutral";
}

export function itemTone(s: AccountingSyncState): "ok" | "warn" | "block" | "neutral" | "info" {
  if (s === "done") return "ok";
  if (s === "failed") return "block";
  if (s === "waiting") return "warn";
  if (s === "pending" || s === "sending") return "info";
  return "neutral";
}

/**
 * Retry is for entries that failed or wait on a person; not for done, cancelled, queued or in-flight ones.
 * An entry stuck in `sending` is retried only by the backend's own reconcile, never from here.
 */
export function canRetry(i: Pick<AccountingSyncItem, "status">): boolean {
  return i.status === "failed" || i.status === "waiting";
}

/** The mapping as the PUT body: exactly the four maps (read-only `missing`, `version` etc. dropped). */
export function mappingsUpdateBody(m: Pick<AccountingMappings, MappingKind>): AccountingMappingsUpdate {
  return { accounts: { ...m.accounts }, taxes: { ...m.taxes }, items: { ...m.items }, bank_accounts: { ...m.bank_accounts } };
}

/** One mapping with a local key set to (or cleared from) a provider record. */
export function withMapped(m: AccountingMappingsUpdate, kind: MappingKind, key: string, ref: MappedRef | null): AccountingMappingsUpdate {
  const next = { ...(m[kind] ?? {}) };
  if (ref) next[key] = ref;
  else delete next[key];
  return { ...m, [kind]: next };
}

/** The server's refusal of a second ledger names the active one in `details.provider` (a provider key or `tally`). */
export function activeLedgerOf(err: unknown): string | null {
  const d = (err as { problem?: { details?: Record<string, unknown> } } | null)?.problem?.details;
  return typeof d?.provider === "string" ? d.provider : null;
}

export function isErrorCode(err: unknown, code: string): boolean {
  return (err as { code?: string } | null)?.code === code;
}
