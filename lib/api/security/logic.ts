/** Security (SET-15): data-region labels and session helpers. */
import type { SessionInfo } from "./api";

export const REGION_LABELS: Record<string, string> = { "in-west-1": "India (Mumbai)", "ap-south-1": "India (Mumbai)", "eu-central-1": "European Union (Frankfurt)", "me-central-1": "UAE (Dubai)", "us-east-1": "United States (Virginia)", "sa-east-1": "Brazil (São Paulo)" };

export function regionLabel(cell: string): string {
  return REGION_LABELS[cell] ?? cell;
}

export function otherSessions(s: readonly SessionInfo[]): SessionInfo[] {
  return s.filter((x) => !x.current);
}

/** The parts of a Clerk `SessionWithActivitiesResource` the sessions list reads (no Clerk import: demo never ships it). */
export interface ClerkSessionLike {
  id: string;
  lastActiveAt: Date;
  latestActivity?: {
    browserName?: string;
    browserVersion?: string;
    deviceType?: string;
    city?: string;
    country?: string;
    ipAddress?: string;
  } | null;
}

/** IPv4 keeps the first two octets (`103.21.•••.•••`), IPv6 the first two groups (`2401:4900:•••`); missing → "". */
export function maskIp(ip: string | null | undefined): string {
  const a = (ip ?? "").trim();
  if (!a) return "";
  if (a.includes(":")) {
    const groups = a.split(":").filter(Boolean);
    return groups.length ? `${groups.slice(0, 2).join(":")}:•••` : "";
  }
  const octets = a.split(".");
  return octets.length === 4 ? `${octets[0]}.${octets[1]}.•••.•••` : "";
}

/**
 * A Clerk session as a row. Unknown device and location stay "" (the screen shows "Unknown device"/"Unknown location");
 * the browser is "<name> <major version>".
 */
export function sessionFromClerk(s: ClerkSessionLike, currentId: string | null | undefined): SessionInfo {
  const act = s.latestActivity ?? {};
  const major = (act.browserVersion ?? "").split(".")[0];
  return {
    id: s.id,
    device: act.deviceType?.trim() ?? "",
    browser: [act.browserName?.trim(), major].filter(Boolean).join(" "),
    location: [act.city?.trim(), act.country?.trim()].filter(Boolean).join(", "),
    ip_masked: maskIp(act.ipAddress),
    last_active_at: new Date(s.lastActiveAt).toISOString(),
    current: s.id === currentId,
  };
}

/** The current session first, then the most recently active. */
export function sortSessions(list: readonly SessionInfo[]): SessionInfo[] {
  return list.slice().sort((a, b) => Number(b.current) - Number(a.current) || Date.parse(b.last_active_at) - Date.parse(a.last_active_at));
}
