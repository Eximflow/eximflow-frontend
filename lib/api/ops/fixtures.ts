/**
 * Synthetic platform-console data: three invented workspaces with a daily history (relative to today, so the
 * figures stay live). Counts and amounts only, never customer content. Amounts are kept in integer tenths of a
 * credit and US cents so sums stay exact.
 */
import { DAY, fromNow } from "@/lib/api/core/mock";
import type { CreditState, FunnelKey, InsightAlert, Meter, OperatorRole, OpsOperator } from "./types";
import { FUNNEL_KEYS } from "./types";

export interface WorkspaceFixture {
  workspace_id: string;
  name: string;
  slug: string;
  country: string;
  plan_code: string | null;
  createdDaysAgo: number;
  members: number;
  active_members_7d: number;
  /** Hours since the last activity; null = never active. */
  lastActiveHoursAgo: number | null;
  funnel_reached: number;
  /** Days after creation each funnel step was reached (the first is creation itself). */
  funnelDays: number[];
  /** Balance in tenths of a credit; null = not metered. */
  balanceTenths: number | null;
  credit_state: CreditState;
  open_credit_requests: number;
  /** Alerts beyond the activity ones derived from the history (credit alerts come from the balance). */
  creditAlerts: InsightAlert[];
  /** Credits per active day, in tenths, cycling. */
  dailyTenths: number[];
  /** US cents of internal AI cost per tenth of a credit, times 100 (so 110 = 1.1 cents per tenth). */
  costPerTenthX100: number;
  /** No activity in the last N days. */
  quietDays: number;
  meters: { meter: Meter; quantity: string; creditsTenths: number; costCents: number }[];
}

const id = (n: number) => `0190f0d4-7c1a-7000-a000-${String(n).padStart(12, "0")}`;

export const OPS_WORKSPACES: readonly WorkspaceFixture[] = [
  {
    workspace_id: id(1),
    name: "Meridian Exports Synthetic",
    slug: "meridian-exports-synthetic",
    country: "IN",
    plan_code: "growth",
    createdDaysAgo: 40,
    members: 4,
    active_members_7d: 3,
    lastActiveHoursAgo: 20,
    funnel_reached: 5,
    funnelDays: [0, 1, 3, 4, 6],
    balanceTenths: 2125,
    credit_state: "low",
    open_credit_requests: 1,
    creditAlerts: ["near_zero"],
    dailyTenths: [325, 410, 0, 515, 380],
    costPerTenthX100: 110,
    quietDays: 0,
    meters: [
      { meter: "document_pages_read", quantity: "412", creditsTenths: 4120, costCents: 455 },
      { meter: "messages_analysed", quantity: "286", creditsTenths: 2860, costCents: 214 },
      { meter: "ai_drafts", quantity: "54", creditsTenths: 1080, costCents: 162 },
    ],
  },
  {
    workspace_id: id(2),
    name: "Nordhafen Handel Synthetic",
    slug: "nordhafen-handel-synthetic",
    country: "DE",
    plan_code: "scale",
    createdDaysAgo: 20,
    members: 6,
    active_members_7d: 6,
    lastActiveHoursAgo: 2,
    funnel_reached: 6,
    funnelDays: [0, 0, 1, 2, 2, 3],
    balanceTenths: 48000,
    credit_state: "ok",
    open_credit_requests: 0,
    creditAlerts: [],
    dailyTenths: [980, 1210, 870, 1040],
    costPerTenthX100: 105,
    quietDays: 0,
    meters: [
      { meter: "document_pages_read", quantity: "1180", creditsTenths: 11800, costCents: 1290 },
      { meter: "autonomous_actions", quantity: "96", creditsTenths: 4800, costCents: 512 },
      { meter: "assistant_questions", quantity: "143", creditsTenths: 1430, costCents: 188 },
      { meter: "voice_minutes", quantity: "37.5", creditsTenths: 1875, costCents: 240 },
    ],
  },
  {
    workspace_id: id(3),
    name: "Gulf Line Trading Synthetic",
    slug: "gulf-line-trading-synthetic",
    country: "AE",
    plan_code: null,
    createdDaysAgo: 12,
    members: 2,
    active_members_7d: 0,
    lastActiveHoursAgo: 9 * 24,
    funnel_reached: 2,
    funnelDays: [0, 1],
    balanceTenths: 0,
    credit_state: "exhausted",
    open_credit_requests: 0,
    creditAlerts: ["exhausted"],
    dailyTenths: [250, 0, 120],
    costPerTenthX100: 90,
    quietDays: 9,
    meters: [{ meter: "messages_analysed", quantity: "37", creditsTenths: 370, costCents: 33 }],
  },
];

/** "YYYY-MM-DD" of a UTC day, `offset` days from today. */
export function utcDay(offset = 0): string {
  return new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
}

/** Days between two "YYYY-MM-DD" strings (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
}

/** One day of a workspace's history: `ago` = days before today (0 = today). */
export function dayOf(w: WorkspaceFixture, ago: number) {
  if (ago < w.quietDays || ago > w.createdDaysAgo) return { creditsTenths: 0, costCents: 0, active: 0, aiEvents: 0 };
  const creditsTenths = w.dailyTenths[ago % w.dailyTenths.length];
  const active = creditsTenths === 0 ? 0 : Math.max(1, Math.min(w.members, w.active_members_7d || 1) - (ago % 2));
  return { creditsTenths, costCents: Math.round((creditsTenths * w.costPerTenthX100) / 100), active, aiEvents: Math.round(creditsTenths / 10) };
}

export function funnelOf(w: WorkspaceFixture): { key: FunnelKey; at: string | null }[] {
  return FUNNEL_KEYS.map((key, i) => ({ key, at: i < w.funnel_reached ? fromNow(-(w.createdDaysAgo - (w.funnelDays[i] ?? i)) * DAY) : null }));
}

export const MOCK_OPERATORS: Record<OperatorRole, OpsOperator> = {
  operator: {
    user_id: "0190f0d4-7c1a-7000-b000-000000000001",
    email: "ops@example.test",
    full_name: "Synthetic Operator",
    role: "operator",
    added_at: "2026-01-05T09:00:00Z",
    step_up_age_minutes: 4,
  },
  reviewer: {
    user_id: "0190f0d4-7c1a-7000-b000-000000000002",
    email: "review@example.test",
    full_name: "Synthetic Reviewer",
    role: "reviewer",
    added_at: "2026-02-10T09:00:00Z",
    step_up_age_minutes: 6,
  },
};
