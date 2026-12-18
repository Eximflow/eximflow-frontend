/**
 * Calendar-date helpers on plain "YYYY-MM-DD" strings (no time zone drift), plus wall-time ⇄ UTC conversion for
 * a named IANA zone. Used by DateInput / DateTimeInput / DateRange / Countdown.
 */

export type ISODate = string; // YYYY-MM-DD

const RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isISODate(s: string): boolean {
  const m = RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function toDate(s: ISODate): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function fromDate(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

export function addDays(s: ISODate, n: number): ISODate {
  const d = toDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fromDate(d);
}

export function addMonths(s: ISODate, n: number): ISODate {
  const d = toDate(s);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return fromDate(d);
}

export function startOfMonth(s: ISODate): ISODate {
  return `${s.slice(0, 7)}-01`;
}

export function daysInMonth(s: ISODate): number {
  const d = toDate(s);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(s: ISODate): number {
  return toDate(s).getUTCDay();
}

/** Today in a time zone. */
export function todayIn(tz: string, now = new Date()): ISODate {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return p.slice(0, 10);
}

/** First day of week for a locale: 1 = Monday, 7 = Sunday (Intl.Locale weekInfo where supported). */
export function firstDayOfWeek(locale: string): number {
  try {
    const loc = new Intl.Locale(locale) as Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?: () => { firstDay: number } };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info?.firstDay) return info.firstDay;
  } catch {
    /* fall through */
  }
  const region = locale.split("-")[1]?.toUpperCase();
  return region && ["US", "CA", "JP", "BR", "IN", "IL", "PH", "MX", "SA", "AE"].includes(region) ? 7 : 1;
}

/** 6×7 grid of dates for the month containing `month`, starting on the locale's first day. */
export function monthGrid(month: ISODate, firstDay: number): ISODate[] {
  const first = startOfMonth(month);
  const wd = weekday(first); // 0..6, Sunday 0
  const start = (wd - (firstDay % 7) + 7) % 7;
  const begin = addDays(first, -start);
  return Array.from({ length: 42 }, (_, i) => addDays(begin, i));
}

export function compareDates(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Locale order of day/month/year for numeric input ("dmy", "mdy", "ymd"). */
export function dateOrder(locale: string): "dmy" | "mdy" | "ymd" {
  const parts = new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" }).formatToParts(new Date(Date.UTC(2026, 10, 22)));
  const order = parts.filter((p) => p.type === "day" || p.type === "month" || p.type === "year").map((p) => p.type[0]).join("");
  return order === "mdy" || order === "ymd" ? order : "dmy";
}

const MONTHS_EN = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Typed text → ISO date, or null. Accepts ISO ("2026-12-02"), the locale's numeric order ("02/12/2026",
 * "2.12.26"), month names ("2 Dec 2026", "Dec 2"), and "today" / "tomorrow" / "yesterday" / "+3" (days).
 */
export function parseDateInput(text: string, locale: string, today: ISODate): ISODate | null {
  const s = text.trim().toLowerCase();
  if (!s) return null;
  if (s === "today" || s === "t") return today;
  if (s === "tomorrow") return addDays(today, 1);
  if (s === "yesterday") return addDays(today, -1);
  const rel = /^([+-])\s*(\d{1,3})\s*(d|w|m)?$/.exec(s);
  if (rel) {
    const n = Number(rel[2]) * (rel[1] === "-" ? -1 : 1);
    return rel[3] === "m" ? addMonths(today, n) : addDays(today, rel[3] === "w" ? n * 7 : n);
  }
  if (isISODate(s)) return s;
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  const mk = (y: number, m: number, d: number) => {
    const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    return isISODate(iso) ? iso : null;
  };
  const num = /^(\d{1,4})[./\s-](\d{1,2})(?:[./\s-](\d{2,4}))?$/.exec(s);
  if (num) {
    const order = dateOrder(locale);
    const [a, b, c] = [num[1], num[2], num[3]];
    if (a.length === 4) return mk(Number(a), Number(b), Number(c ?? "1"));
    const y = c ? year(c) : Number(today.slice(0, 4));
    return order === "mdy" ? mk(y, Number(a), Number(b)) : mk(y, Number(b), Number(a));
  }
  const named = /^(\d{1,2})\s+([a-z]{3,})\.?,?\s*(\d{2,4})?$/.exec(s) ?? null;
  const namedUs = /^([a-z]{3,})\.?\s+(\d{1,2}),?\s*(\d{2,4})?$/.exec(s) ?? null;
  if (named) {
    const m = MONTHS_EN.indexOf(named[2].slice(0, 3));
    if (m >= 0) return mk(named[3] ? year(named[3]) : Number(today.slice(0, 4)), m + 1, Number(named[1]));
  }
  if (namedUs) {
    const m = MONTHS_EN.indexOf(namedUs[1].slice(0, 3));
    if (m >= 0) return mk(namedUs[3] ? year(namedUs[3]) : Number(today.slice(0, 4)), m + 1, Number(namedUs[2]));
  }
  return null;
}

export function formatISODate(s: ISODate, locale: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }): string {
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(toDate(s));
}

/* ---- zoned wall time ⇄ UTC ---- */

function partsIn(date: Date, tz: string) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(date);
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return { y: get("year"), mo: get("month"), d: get("day"), h: get("hour") % 24, mi: get("minute"), s: get("second") };
}

/** Offset of `tz` from UTC at `date`, in minutes (IST → 330). */
export function tzOffsetMinutes(date: Date, tz: string): number {
  const p = partsIn(date, tz);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** Wall date + "HH:MM" in `tz` → UTC ISO string. */
export function zonedToUtc(date: ISODate, time: string, tz: string): string {
  const [h, mi] = time.split(":").map(Number);
  const [y, mo, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let off = tzOffsetMinutes(new Date(guess), tz);
  let utc = guess - off * 60000;
  const off2 = tzOffsetMinutes(new Date(utc), tz);
  if (off2 !== off) {
    off = off2;
    utc = guess - off * 60000;
  }
  return new Date(utc).toISOString();
}

/** Possible UTC instants for a wall minute, ordered earliest first. Check both sides
 * of a clock change, including half-hour transitions. A skipped minute has no match. */
export function wallMinuteOptions(date: ISODate, time: string, tz: string) {
  const local = Date.parse(`${date}T${time}:00Z`);
  const offsets = new Set([-1, 0, 1].map((day) => tzOffsetMinutes(new Date(local + day * 86400000), tz)));
  return [...offsets].sort((a, b) => b - a).flatMap((offset) => {
    const iso = new Date(local - offset * 60000).toISOString();
    const wall = utcToZoned(iso, tz);
    return wall.date === date && wall.time === time ? [{ iso, offset }] : [];
  });
}

/** UTC ISO → { date, time } wall clock in `tz`. */
export function utcToZoned(iso: string, tz: string): { date: ISODate; time: string } {
  const p = partsIn(new Date(iso), tz);
  const pad = (n: number) => String(n).padStart(2, "0");
  return { date: `${p.y}-${pad(p.mo)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.mi)}` };
}

/** Short zone name, e.g. "GMT+5:30" / "CET" / "PST", in a locale. */
export function tzShortName(tz: string, locale = "en", at = new Date()): string {
  try {
    return new Intl.DateTimeFormat(locale, { timeZone: tz, timeZoneName: "short" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? tz;
  } catch {
    return tz;
  }
}

/** Parse "9", "930", "9:30", "9.30 pm", "21:30" → "HH:MM" or null. */
export function parseTimeInput(text: string): string | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, "");
  const m = /^(\d{1,2})(?:[:.]?(\d{2}))?(am|pm|a|p)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const mi = Number(m[2] ?? "0");
  if (m[3]?.startsWith("p") && h < 12) h += 12;
  if (m[3]?.startsWith("a") && h === 12) h = 0;
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}
