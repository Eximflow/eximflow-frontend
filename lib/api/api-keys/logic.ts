/**
 * Workspace API keys (SET-19, ADR 0146): types from the contract and the small rules the screen and the mock
 * share. The secret (`token`) exists only in `ApiKeySecret`, the answer to create and rotate; `splitSecret`
 * separates it from the key so nothing but the one-time dialog ever holds it.
 */
import type { Schema } from "@/lib/api/core/typed";

export type ApiKey = Schema<"ApiKeyRead">;
export type ApiKeySecret = Schema<"ApiKeySecret">;
export type ApiKeyCreate = Schema<"ApiKeyCreate">;
export type ApiKeyUpdate = Schema<"ApiKeyUpdate">;
export type ApiKeyRotate = Schema<"ApiKeyRotate">;
export type ApiKeyState = Schema<"ApiKeyState">;
export type ApiKeyMember = Schema<"ApiKeyMember">;
export type ApiKeyRequest = Schema<"ApiKeyRequestRead">;
export type ApiKeyOutcome = Schema<"ApiKeyOutcome">;
export type ApiScope = Schema<"ApiScope">;
export type ApiScopeInfo = Schema<"ApiScopeRead">;

export const API_KEY_STATES: readonly ApiKeyState[] = ["active", "rotating", "expired", "revoked"];
export const API_KEY_OUTCOMES: readonly ApiKeyOutcome[] = ["allowed", "route_not_public", "scope_missing", "ip_denied", "rate_limited"];

/** The backend's limits (platform_constants.py, schemas/platform_access.py). */
export const MAX_OVERLAP_HOURS = 24 * 7;
export const DEFAULT_OVERLAP_HOURS = 24;
export const MAX_IP_ALLOWLIST = 20;
export const MAX_RATE_LIMIT = 6000;
export const MAX_NAME_LENGTH = 100;

/** What the one-time dialog gets: the key without its secret, and the secret. */
export interface IssuedSecret {
  key: ApiKey;
  token: string;
}

/** Split create/rotate's answer: the key (safe to cache and show) and the token (shown once, never stored). */
export function splitSecret(secret: ApiKeySecret): IssuedSecret {
  const { token, ...key } = secret;
  return { key, token };
}

export function stateTone(state: ApiKeyState): "ok" | "warn" | "neutral" | "block" {
  return state === "active" ? "ok" : state === "rotating" ? "warn" : state === "revoked" ? "block" : "neutral";
}

export function outcomeTone(outcome: ApiKeyOutcome): "ok" | "warn" | "block" {
  return outcome === "allowed" ? "ok" : outcome === "rate_limited" ? "warn" : "block";
}

/** Rotate and edit apply to keys that still work; revoke to any key not yet revoked. */
export function canRotate(key: Pick<ApiKey, "state">): boolean {
  return key.state === "active" || key.state === "rotating";
}
export function canEdit(key: Pick<ApiKey, "state">): boolean {
  return key.state !== "revoked";
}
export function canRevoke(key: Pick<ApiKey, "state">): boolean {
  return key.state !== "revoked";
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}(\/(3[0-2]|[12]?\d))?$/;
const IPV6 = /^[0-9a-f:]*:[0-9a-f:.]*(\/(12[0-8]|1[01]\d|\d?\d))?$/i;

/** An IP address or network (CIDR), v4 or v6. The server has the last word. */
export function isIpOrNetwork(value: string): boolean {
  return IPV4.test(value) || (IPV6.test(value) && value.includes(":"));
}

/** The allow-list text box (one entry per line, or separated by commas or spaces) as a list. */
export function parseIpList(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))];
}

/** The first problem with an allow-list, or null. */
export function ipListProblem(list: readonly string[]): { kind: "too_many"; max: number } | { kind: "invalid"; value: string } | null {
  if (list.length > MAX_IP_ALLOWLIST) return { kind: "too_many", max: MAX_IP_ALLOWLIST };
  const bad = list.find((v) => !isIpOrNetwork(v));
  return bad ? { kind: "invalid", value: bad } : null;
}

/** The end of a calendar day in the person's zone, as the instant the API wants. */
export function endOfDayIso(date: string): string {
  return new Date(`${date}T23:59:59`).toISOString();
}

/** Only the fields that changed (ApiKeyUpdate), or null when nothing did. */
export function updateOf(key: ApiKey, next: { name: string; scopes: ApiScope[]; ip_allowlist: string[]; rate_limit_per_minute: number | null }): ApiKeyUpdate | null {
  const out: ApiKeyUpdate = {};
  if (next.name.trim() !== key.name) out.name = next.name.trim();
  if ([...next.scopes].sort().join() !== [...key.scopes].sort().join()) out.scopes = next.scopes;
  if (next.ip_allowlist.join() !== key.ip_allowlist.join()) out.ip_allowlist = next.ip_allowlist;
  if (next.rate_limit_per_minute !== null && next.rate_limit_per_minute !== key.rate_limit_per_minute) out.rate_limit_per_minute = next.rate_limit_per_minute;
  return Object.keys(out).length ? out : null;
}
