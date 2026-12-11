/** Synthetic workspaces for the platform console mock (OPS-06/OPS-07): invented companies, `.example` emails, relative times. */
import { DAY, HOUR, fromNow } from "@/lib/api/core/mock";
import { dayKey } from "@/lib/dates";
import { OPS_WORKSPACES } from "./fixtures";
import { signupFixtures } from "./signups-fixtures";
import type { LimitKey, OpsAIOverride, OpsLimit, OpsLimits, OpsMember, OpsWorkspaceDetail } from "./types";
import { LIMIT_KEYS } from "./types";

/** The same synthetic company has the same id on every console screen: Insights' ids for Meridian and Nordhafen, Sign-ups' for the other two. */
const insightsId = (slug: string) => OPS_WORKSPACES.find((w) => w.slug === slug)!.workspace_id;
const signupId = (name: string) => signupFixtures().find((s) => s.name === name)!.tenant_id;

export const WS_QUICK = signupId("Quick Trade Synthetic");
export const WS_MERIDIAN = insightsId("meridian-exports-synthetic");
export const WS_NORDHAFEN = insightsId("nordhafen-handel-synthetic");
export const WS_HARBOUR = signupId("Harbour Lane Imports Synthetic");

/** This month, as the API names it ("2026-12"). */
const thisPeriod = () => dayKey(new Date()).slice(0, 7);

const NO_OVERRIDE: OpsAIOverride = { mode: "none", features: [], reason: null, set_at: null, set_by_email: null };

function member(n: number, full_name: string, email: string, role: OpsMember["role"], joinedDaysAgo: number, lastActiveHoursAgo: number | null): OpsMember {
  return {
    user_id: `0190f0d4-7c1a-7000-d000-${String(n).padStart(12, "0")}`,
    full_name,
    email,
    role,
    status: "active",
    joined_at: fromNow(-joinedDaysAgo * DAY),
    last_active_at: lastActiveHoursAgo === null ? null : fromNow(-lastActiveHoursAgo * HOUR),
  };
}

export function workspaceFixtures(): OpsWorkspaceDetail[] {
  const base = { base_currency: "USD", timezone: "UTC", open_credit_request_reference: null, usage_period: thisPeriod(), credits_cycle_started_at: null, credits_cycle_credited: null, credits_used_cycle: "0" };
  return [
    {
      ...base,
      tenant_id: WS_QUICK,
      name: "Quick Trade Synthetic",
      slug: "quick-trade-synthetic",
      country: "AE",
      base_currency: "AED",
      timezone: "Asia/Dubai",
      created_at: fromNow(-9 * DAY),
      status: "active",
      hold: "suspended",
      hold_since: fromNow(-3 * DAY),
      hold_reason: "Bulk sign-ups from a disposable domain",
      plan_code: "early_access",
      members: 2,
      credit_state: "ok",
      credits_balance: "1500",
      credits_cycle_started_at: fromNow(-9 * DAY),
      credits_cycle_credited: "1500",
      trade_roles: ["exporter"],
      members_list: [member(1, "Layla Quick", "layla@quicktrade.example", "owner", 9, 74), member(2, "Omar Quick", "omar@quicktrade.example", "sales", 8, null)],
      usage: [],
      cost_usd_mtd: "0",
      ai_override: { ...NO_OVERRIDE },
    },
    {
      ...base,
      tenant_id: WS_MERIDIAN,
      name: "Meridian Exports Synthetic",
      slug: "meridian-exports-synthetic",
      country: "IN",
      base_currency: "INR",
      timezone: "Asia/Kolkata",
      created_at: fromNow(-40 * DAY),
      status: "active",
      hold: null,
      hold_since: null,
      hold_reason: null,
      plan_code: "growth",
      members: 3,
      credit_state: "low",
      credits_balance: "212.5",
      credits_cycle_started_at: fromNow(-12 * DAY),
      credits_cycle_credited: "1500",
      credits_used_cycle: "1287.5",
      open_credit_request_reference: "CRQ-0007",
      trade_roles: ["exporter"],
      members_list: [member(3, "Anita Rao", "anita@meridian.example", "owner", 40, 3), member(4, "Vikram Shah", "vikram@meridian.example", "operations", 38, 20), member(5, "Neha Jain", "neha@meridian.example", "finance", 30, 400)],
      usage: [
        { meter: "document_pages_read", quantity: "412", credits: "412" },
        { meter: "assistant_questions", quantity: "38", credits: "38" },
        { meter: "voice_minutes", quantity: "12.5", credits: "62.5" },
      ],
      cost_usd_mtd: "14.21",
      ai_override: { ...NO_OVERRIDE },
    },
    {
      ...base,
      tenant_id: WS_NORDHAFEN,
      name: "Nordhafen Handel Synthetic",
      slug: "nordhafen-handel-synthetic",
      country: "DE",
      base_currency: "EUR",
      timezone: "Europe/Berlin",
      created_at: fromNow(-21 * DAY),
      status: "active",
      hold: null,
      hold_since: null,
      hold_reason: null,
      plan_code: "early_access",
      members: 1,
      credit_state: "ok",
      credits_balance: "980",
      credits_cycle_started_at: fromNow(-21 * DAY),
      credits_cycle_credited: "1500",
      credits_used_cycle: "520",
      trade_roles: ["importer", "trader"],
      members_list: [member(6, "Jonas Weber", "jonas@nordhafen.example", "owner", 21, 5)],
      usage: [{ meter: "messages_analysed", quantity: "150", credits: "150" }],
      cost_usd_mtd: "3.05",
      ai_override: { mode: "features_off", features: ["voice_notes", "translation"], reason: "Testing a fix for voice notes", set_at: fromNow(-2 * DAY), set_by_email: "ops@example.test" },
    },
    {
      ...base,
      tenant_id: WS_HARBOUR,
      name: "Harbour Lane Imports Synthetic",
      slug: "harbour-lane-imports-synthetic",
      country: "GB",
      base_currency: "GBP",
      timezone: "Europe/London",
      created_at: fromNow(-26 * HOUR),
      status: "active",
      hold: "pending_approval",
      hold_since: fromNow(-26 * HOUR),
      hold_reason: null,
      plan_code: null,
      members: 1,
      credit_state: "not_metered",
      credits_balance: null,
      trade_roles: ["importer"],
      members_list: [member(7, "Priya Nair", "owner@harbourlane.example", "owner", 1, 26)],
      usage: [],
      cost_usd_mtd: "0",
      ai_override: { ...NO_OVERRIDE },
    },
  ];
}

const UNITS: Record<LimitKey, string> = {
  document_pages_read: "page",
  messages_analysed: "message",
  ai_drafts: "draft",
  autonomous_actions: "action",
  assistant_questions: "question",
  voice_minutes: "minute",
  ai_managed_records: "record_month",
  external_agent_calls: "call",
  tracked_containers: "container_month",
  seats: "member",
};

/** Every key unlimited and on the platform default (the owner's default: nothing is capped), except what `overrides` sets. This month's usage comes from the workspace's own usage lines and member count. */
export function limitsFixture(w: Pick<OpsWorkspaceDetail, "usage" | "members" | "usage_period">, overrides: Partial<Record<LimitKey, Pick<OpsLimit, "limit" | "mode">>> = {}): OpsLimits {
  return {
    period: w.usage_period,
    limits: LIMIT_KEYS.map((key): OpsLimit => {
      const o = overrides[key];
      const used = key === "seats" ? String(w.members) : (w.usage.find((u) => u.meter === key)?.quantity ?? "0");
      return { key, unit: UNITS[key], limit: o?.limit ?? null, mode: o?.mode ?? "alert_only", source: o ? "workspace" : "platform", used, paused: false, overridden: !!o };
    }),
  };
}
