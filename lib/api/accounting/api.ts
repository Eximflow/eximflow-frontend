import type {
  AccountingMappings,
  AccountingMappingsUpdate,
  AccountingOptions,
  AccountingProvider,
  AccountingStatus,
  AccountingSyncItem,
  AccountingSyncLogPage,
  AccountingSyncState,
} from "./logic";

/**
 * Accounting books (QuickBooks Online, Xero, Zoho Books; backend #329). One ledger per workspace.
 * Viewing needs `finance:read`; connecting, mapping, retrying and disconnecting need `integrations:manage`.
 */
export interface AccountingApi {
  /** A provider that was never connected answers 404 `provider_not_connected`; this returns its `not_connected` state instead. */
  status(provider: AccountingProvider): Promise<AccountingStatus>;
  /** `redirect_url` is the provider's sign-in page: the browser navigates there; the callback returns to the page with `?connected=1` or `?error=<code>`. */
  connect(provider: AccountingProvider): Promise<{ redirect_url: string }>;
  disconnect(provider: AccountingProvider): Promise<void>;
  options(provider: AccountingProvider): Promise<AccountingOptions>;
  mappings(provider: AccountingProvider): Promise<AccountingMappings>;
  /** PUT replaces the whole mapping; `version` is the one loaded (`If-Match: W/"<version>"`). */
  saveMappings(provider: AccountingProvider, body: AccountingMappingsUpdate, version: number): Promise<AccountingMappings>;
  syncLog(provider: AccountingProvider, query?: { status?: AccountingSyncState | null; cursor?: string | null; limit?: number | null }): Promise<AccountingSyncLogPage>;
  retry(provider: AccountingProvider, id: string): Promise<AccountingSyncItem>;
}
