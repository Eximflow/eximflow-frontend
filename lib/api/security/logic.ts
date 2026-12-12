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

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/;

/**
 * IPv4 keeps the first two octets (`103.21.•••.•••`), also inside an IPv4-mapped IPv6 (`::ffff:103.21.4.5`); IPv6
 * keeps at most the first two groups written before any `::` (`2401:4900:•••`, `2401::1` → `2401:•••`, `::1` → "").
 * Missing or unreadable → "".
 */
export function maskIp(ip: string | null | undefined): string {
  const a = (ip ?? "").trim();
  if (!a) return "";
  const v4 = IPV4.exec(a.replace(/^::ffff:/i, ""));
  if (v4) return `${v4[1]}.${v4[2]}.•••.•••`;
  if (!a.includes(":")) return "";
  // Only the groups before "::" are the prefix; anything after it is the tail of the address.
  const head = a.split("::")[0].split(":").filter(Boolean);
  return head.length ? `${head.slice(0, 2).join(":")}:•••` : "";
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
