/**
 * Integrations (SET-13, ONB-05): email and WhatsApp connections (connect → finish at the provider → sync
 * activates), health, and the catalogue the page shows (Tally lives in its own domain, `lib/api/tally`).
 */
import type { Schema } from "@/lib/api/core/typed";

export type Integrations = Schema<"IntegrationsRead">;
export type ProviderStatus = Schema<"ProviderStatus">;
export type Provider = Schema<"IntegrationProvider">;
export type Connection = Schema<"ConnectionRead">;
export type ConnectStart = Schema<"ConnectStart">;
export type ConnectionHealth = Schema<"ConnectionHealth">;

export type CatalogueCategory = "email" | "messaging" | "accounting" | "carriers" | "storage";

export interface CatalogueEntry {
  key: string;
  label: string;
  category: CatalogueCategory;
  /** Served by `/integrations` (email, WhatsApp), `/integrations/tally`, `/integrations/accounting/<key>`, or not built yet. */
  via: "integrations" | "tally" | "accounting" | "planned";
  href?: string;
}

/** SET-13 cards. "Planned" ones show as "Coming soon" with no action. */
export const CATALOGUE: readonly CatalogueEntry[] = [
  { key: "gmail", label: "Gmail", category: "email", via: "integrations" },
  { key: "outlook", label: "Outlook", category: "email", via: "integrations" },
  { key: "whatsapp", label: "WhatsApp Business", category: "messaging", via: "integrations" },
  { key: "tally", label: "Tally", category: "accounting", via: "tally", href: "/integrations/tally" },
  { key: "quickbooks", label: "QuickBooks Online", category: "accounting", via: "accounting", href: "/integrations/accounting/quickbooks" },
  { key: "xero", label: "Xero", category: "accounting", via: "accounting", href: "/integrations/accounting/xero" },
  { key: "zoho_books", label: "Zoho Books", category: "accounting", via: "accounting", href: "/integrations/accounting/zoho_books" },
  { key: "google_drive", label: "Google Drive", category: "storage", via: "planned" },
  { key: "carrier_tracking", label: "Carrier tracking", category: "carriers", via: "planned" },
];

export const CATEGORY_LABELS: Record<CatalogueCategory, string> = { email: "Email", messaging: "Messaging", accounting: "Accounting", carriers: "Carriers and tracking", storage: "Files" };

export type ProviderState = "connected" | "connecting" | "needs_attention" | "not_connected" | "unavailable";

/** One word for a provider card: the worst live connection wins. */
export function providerState(p: Pick<ProviderStatus, "available" | "connected" | "connections">): ProviderState {
  if (!p.available) return "unavailable";
  const live = p.connections.filter((c) => c.status !== "disconnected");
  if (live.some((c) => c.status === "error" || c.health === "failing" || c.health === "degraded")) return "needs_attention";
  if (live.some((c) => c.status === "active")) return "connected";
  if (live.some((c) => c.status === "pending")) return "connecting";
  return "not_connected";
}

export function stateTone(s: ProviderState): "ok" | "warn" | "block" | "neutral" {
  return s === "connected" ? "ok" : s === "needs_attention" ? "block" : s === "connecting" ? "warn" : "neutral";
}

/** Connected mailboxes / numbers for the composer's "Send from" list. */
export function sendFromAddresses(i: Integrations | undefined): { provider: Provider; address: string }[] {
  return (i?.providers ?? []).flatMap((p) => p.connections.filter((c) => c.status === "active" && c.account_address).map((c) => ({ provider: p.provider, address: c.account_address! })));
}

/** Is anything able to receive email? (ONB-05 done-ness, inbox empty state). */
export function hasEmail(i: Integrations | undefined): boolean {
  return (i?.providers ?? []).some((p) => (p.provider === "gmail" || p.provider === "outlook") && providerState(p) === "connected");
}

/** Minutes since the last event/sync, for "Last synced 4 min ago" and stale warnings (> 60 min). */
export function minutesSince(iso: string | null | undefined, now = Date.now()): number | null {
  return iso ? Math.max(0, Math.round((now - Date.parse(iso)) / 60_000)) : null;
}
