/**
 * Synthetic "owed by the government" for Meridian (mock mode and tests): INR base, items in INR, USD and one in AED
 * with no listed rate (so "Not converted" shows), in the groups RODTEP, IGST_REFUND, DRAWBACK, ROSCTL and SCRIPS
 * (the pack's programme names; the screen never hard-codes them). Dates are relative to the workspace day (`dayKey`).
 * Totals are worked out here the way the server does (per currency, base only when every currency has a rate).
 */
import { DAY } from "@/lib/api/core/mock";
import { dayKey } from "@/lib/dates";
import { figureOf } from "@/lib/api/money-at-risk/fixtures";
import type { MoneyAtRiskKind, SuggestedActionCode } from "@/lib/api/money-at-risk/types";
import type { Schema } from "@/lib/api/core/typed";
import type { GovernmentOwed, GovernmentOwedBlock, GovernmentOwedGroup, GovernmentOwedLine, GovernmentProgrammeKind } from "./types";

type FxRateUsed = Schema<"FxRateUsed">;

const USD_INR = 84.1;
const dec = (n: number) => n.toFixed(4);
const day = (n: number) => dayKey(Date.now() + n * DAY);
const id = (n: number) => `d3540000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const KIND_LABELS: Partial<Record<MoneyAtRiskKind, string>> = {
  incentive_unclaimed: "Incentives not claimed",
  incentive_not_credited: "Incentives not credited",
  scrip_expiring: "Scrips expiring",
  refund_held: "Refunds held",
};
const ACTION_LABELS: Partial<Record<SuggestedActionCode, string>> = {
  file_claim: "File the claim",
  follow_up_claim: "Follow up the claim",
  use_or_transfer_scrip: "Use or sell the scrip",
  follow_up_refund: "Follow up the refund",
};

const GROUPS: Record<string, { label: string; kind: GovernmentProgrammeKind }> = {
  RODTEP: { label: "RoDTEP", kind: "incentive" },
  IGST_REFUND: { label: "IGST refund", kind: "refund" },
  DRAWBACK: { label: "Duty drawback", kind: "drawback" },
  ROSCTL: { label: "RoSCTL", kind: "incentive" },
  SCRIPS: { label: "Unused duty-credit scrips", kind: "scrip" },
};

const STATUS_LABELS: Record<string, string> = { eligible: "Ready to claim", claimed: "Claimed", active: "Active" };

type Seed = {
  n: number;
  group: keyof typeof GROUPS;
  kind: MoneyAtRiskKind;
  currency: string;
  amount: number;
  status: keyof typeof STATUS_LABELS;
  waited: number; // days waiting
  due: number | null;
  subject: [type: string, ref: string, href: string];
  code: SuggestedActionCode;
  text: string;
};

const SEEDS: Seed[] = [
  { n: 1, group: "RODTEP", kind: "incentive_not_credited", currency: "INR", amount: 168500, status: "claimed", waited: 30, due: null, subject: ["incentive_claim", "RODTEP-0092", "/payments/incentives"], code: "follow_up_claim", text: "INR 1,68,500.00 claimed 30 days ago has not been credited." },
  { n: 2, group: "IGST_REFUND", kind: "refund_held", currency: "USD", amount: 2000, status: "claimed", waited: 90, due: null, subject: ["incentive_claim", "IGST refund · SHP-26-0091", "/payments/incentives"], code: "follow_up_refund", text: "An IGST refund of USD 2,000.00 has been held since filing." },
  { n: 3, group: "DRAWBACK", kind: "incentive_not_credited", currency: "INR", amount: 150000, status: "claimed", waited: 41, due: null, subject: ["incentive_claim", "DBK-0031", "/payments/incentives"], code: "follow_up_claim", text: "INR 1,50,000.00 claimed 41 days ago has not been credited." },
  { n: 4, group: "DRAWBACK", kind: "incentive_unclaimed", currency: "INR", amount: 62000, status: "eligible", waited: 12, due: 12, subject: ["incentive_claim", "DBK-0044", "/payments/incentives"], code: "file_claim", text: "Duty drawback of INR 62,000.00 is not claimed yet; the claim window closes soon." },
  { n: 5, group: "ROSCTL", kind: "incentive_unclaimed", currency: "AED", amount: 5400, status: "eligible", waited: 18, due: null, subject: ["incentive_claim", "ROSCTL-0007", "/payments/incentives"], code: "file_claim", text: "AED 5,400.00 of RoSCTL is not claimed yet." },
  { n: 6, group: "ROSCTL", kind: "incentive_unclaimed", currency: "INR", amount: 4200, status: "eligible", waited: 0, due: null, subject: ["incentive_claim", "ROSCTL-0009", "/payments/incentives"], code: "file_claim", text: "INR 4,200.00 of RoSCTL is not claimed yet." },
  { n: 7, group: "SCRIPS", kind: "scrip_expiring", currency: "INR", amount: 25000, status: "active", waited: 719, due: 9, subject: ["scrip", "RODTEP-SCRIP-0042", "/payments/incentives/scrips"], code: "use_or_transfer_scrip", text: "A scrip worth INR 25,000.00 expires soon and is still unused." },
];

const baseOf = (currency: string, amount: number): number | null => (currency === "INR" ? amount : currency === "USD" ? amount * USD_INR : null);

function line(s: Seed): GovernmentOwedLine {
  const base = baseOf(s.currency, s.amount);
  return {
    key: `${s.kind}:${s.subject[0]}:${id(s.n)}`,
    kind: s.kind,
    kind_label: KIND_LABELS[s.kind] ?? s.kind,
    group: s.group,
    group_label: GROUPS[s.group].label,
    currency: s.currency,
    amount: dec(s.amount),
    base_amount: base === null ? null : dec(base),
    status: s.status,
    status_label: STATUS_LABELS[s.status],
    waiting_since: day(-s.waited),
    days_waiting: s.waited,
    due_on: s.due === null ? null : day(s.due),
    days_left: s.due,
    subject: { type: s.subject[0], id: id(s.n), ref: s.subject[1], href: s.subject[2] },
    explanation: s.text,
    suggested_action: { code: s.code, label: ACTION_LABELS[s.code] ?? s.code },
  };
}

/** The server's order: longest waiting first, then base amount (no base last), then key. */
function byWaiting(a: GovernmentOwedLine, b: GovernmentOwedLine): number {
  if (a.days_waiting !== b.days_waiting) return b.days_waiting - a.days_waiting;
  const x = a.base_amount === null ? -1 : Number(a.base_amount);
  const y = b.base_amount === null ? -1 : Number(b.base_amount);
  if (x !== y) return y - x;
  return a.key.localeCompare(b.key);
}

/** `figureOf` (#237) with the currencies in code order, as the backend's `Figures.make` sends them. */
function figure(lines: readonly GovernmentOwedLine[]) {
  const f = figureOf(lines);
  return { ...f, amounts: [...f.amounts].sort((a, b) => (a.currency < b.currency ? -1 : 1)), missing_rates: [...(f.missing_rates ?? [])].sort() };
}

const RATES = (): FxRateUsed[] => [{ currency: "USD", base_currency: "INR", rate: "84.100000", rate_date: day(-1), basis: "rate_table", basis_label: "Listed rate", inverse: false, fx_rate_id: null, source: "reference" }];

/** The groups with items, whatever the filter: base total (largest first, no base last), then the group code. */
function groupsOf(all: readonly GovernmentOwedLine[]): GovernmentOwedGroup[] {
  const codes = [...new Set(all.map((l) => l.group))];
  const rows = codes.map((code) => {
    const members = all.filter((l) => l.group === code);
    const total = figure(members);
    const raw = members.reduce((s, l) => s + Number(l.amount), 0);
    const row: GovernmentOwedGroup = { group: code, label: members[0].group_label, programme_kind: GROUPS[code]?.kind ?? "other", count: members.length, total, oldest_days: Math.max(...members.map((l) => l.days_waiting)) };
    return { row, raw };
  });
  rows.sort((a, b) => {
    const x = a.row.total.base === null ? null : Number(a.row.total.base);
    const y = b.row.total.base === null ? null : Number(b.row.total.base);
    if ((x === null) !== (y === null)) return x === null ? 1 : -1;
    if (x !== y) return (y ?? 0) - (x ?? 0);
    if (a.raw !== b.raw) return b.raw - a.raw;
    return a.row.group.localeCompare(b.row.group);
  });
  return rows.map((r) => r.row);
}

/**
 * Like the server: `groups` filters the items, `total`, `count` and `oldest` are over the filtered items, while
 * `groups[]`, the rates and `missing_rates` cover every item. An unknown group gives no items and a zero total.
 */
export function governmentOwedFixture(groups: readonly string[] = [], generatedAt: string = new Date().toISOString()): GovernmentOwed {
  const all = SEEDS.map(line).sort(byWaiting);
  const shown = groups.length ? all.filter((l) => groups.includes(l.group)) : all;
  return {
    generated_at: generatedAt,
    as_of: day(0),
    base_currency: "INR",
    rates: RATES(),
    missing_rates: [...new Set(all.filter((l) => l.base_amount === null).map((l) => l.currency))],
    total: figure(shown),
    count: shown.length,
    oldest: shown[0] ?? null,
    groups: groupsOf(all),
    items: shown,
    truncated: false,
  };
}

/** The owner dashboard's `owed_by_government` block (the server sends `null` instead without `finance:read`). */
export function governmentOwedBlockFixture(): GovernmentOwedBlock {
  const d = governmentOwedFixture();
  const o = d.oldest;
  return {
    total: d.total,
    count: d.count,
    oldest: o ? { subject: o.subject, group_label: o.group_label, days_waiting: o.days_waiting, currency: o.currency, amount: o.amount } : null,
    href: "/money-at-risk?view=government",
  };
}
