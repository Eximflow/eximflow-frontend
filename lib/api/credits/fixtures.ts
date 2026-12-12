/** Synthetic credits data for mock mode and tests: one workspace, four states (ok, low, exhausted, not metered). */
import type { Schema } from "@/lib/api/core/typed";

/** `exhausted_continues`: used up, but the workspace keeps running AI (`pauses_at_zero` false). */
export type CreditsScenario = "ok" | "low" | "exhausted" | "exhausted_continues" | "not_metered";
type Overview = Schema<"CreditsOverviewRead">;
type Entry = Schema<"CreditEntryRead">;
type Meter = Schema<"Meter">;
type Unit = Schema<"MeterUnit">;

const d4 = (n: number) => n.toFixed(4);
const DAY_MS = 86_400_000;

export const MONTHLY_GRANT = 1500;

const METERS: { meter: Meter; unit: Unit; name: string; unit_label: string; rate: number; qty: number; feature: string; feature_name: string }[] = [
  { meter: "document_pages_read", unit: "page", name: "Document pages read", unit_label: "pages", rate: 1, qty: 140, feature: "document_reading", feature_name: "Document reading" },
  { meter: "messages_analysed", unit: "message", name: "Messages sorted", unit_label: "messages", rate: 0.1, qty: 300, feature: "smart_inbox", feature_name: "Smart inbox" },
  { meter: "ai_drafts", unit: "draft", name: "Drafts", unit_label: "drafts", rate: 1, qty: 20, feature: "document_drafting", feature_name: "Document drafting" },
  { meter: "assistant_questions", unit: "question", name: "Questions to Purser", unit_label: "questions", rate: 0.2, qty: 100, feature: "purser", feature_name: "Purser" },
  { meter: "autonomous_actions", unit: "action", name: "Actions done for you", unit_label: "actions", rate: 0.5, qty: 80, feature: "follow_ups", feature_name: "Follow-ups" },
  { meter: "voice_minutes", unit: "minute", name: "Voice minutes", unit_label: "minutes", rate: 2, qty: 5, feature: "voice_assistant", feature_name: "Voice" },
];
const BASE_USED = METERS.reduce((s, m) => s + m.rate * m.qty, 0); // 260

const OTHER_RATES: { meter: Meter; unit: Unit; name: string; unit_label: string; rate: number }[] = [
  { meter: "ai_managed_records", unit: "record_month", name: "Records AI looked after", unit_label: "records", rate: 0.05 },
  { meter: "external_agent_calls", unit: "call", name: "Calls from connected systems", unit_label: "calls", rate: 0.01 },
  { meter: "tracked_containers", unit: "container_month", name: "Tracked containers", unit_label: "containers", rate: 0.5 },
];

export const USED: Record<CreditsScenario, number> = { ok: 260, low: 1287.5, exhausted: 1500, exhausted_continues: 1500, not_metered: 0 };

/** The first of this month at noon UTC: every workspace time zone shows the 1st. */
export function cycleStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 12)).toISOString();
}

/** The rate card names one unit ("1 credit per page"). */
const SINGULAR: Record<Unit, string> = { page: "page", message: "message", draft: "draft", action: "action", question: "question", minute: "minute", record_month: "record", call: "call", container_month: "container" };

export function rateCard(): Overview["rates"] {
  const eff = new Date(Date.UTC(2026, 0, 1)).toISOString();
  return [...METERS, ...OTHER_RATES].map((m) => ({ meter: m.meter, name: m.name, unit: m.unit, unit_label: SINGULAR[m.unit], credits_per_unit: d4(m.rate), effective_from: eff }));
}

export function overviewFor(s: CreditsScenario, open: Schema<"CreditRequestSummary"> | null): Overview {
  if (s === "not_metered") {
    return { state: "not_metered", balance: null, cycle_started_at: null, cycle_credited: null, open_request: null, pauses_at_zero: false, paused_reason: null, used_this_cycle: d4(0), unfunded_this_cycle: d4(0), by_meter: [], by_feature: [], rates: rateCard() };
  }
  const used = USED[s];
  const k = used / BASE_USED;
  const by_meter = METERS.map((m) => ({ meter: m.meter, name: m.name, unit: m.unit, unit_label: m.unit_label, quantity: d4(m.qty * k), credits: d4(m.rate * m.qty * k) }));
  const by_feature = METERS.map((m) => ({ feature: m.feature, name: m.feature_name, credits: d4(m.rate * m.qty * k) })).sort((a, b) => Number(b.credits) - Number(a.credits));
  return {
    state: s === "exhausted_continues" ? "exhausted" : s,
    balance: d4(MONTHLY_GRANT - used),
    cycle_started_at: cycleStart(),
    cycle_credited: d4(MONTHLY_GRANT),
    open_request: open,
    pauses_at_zero: s !== "exhausted_continues",
    // Paused for credits on the demo exhausted state; `exhausted_continues` keeps running, so nothing is paused.
    paused_reason: s === "exhausted" ? "credits_exhausted" : null,
    used_this_cycle: d4(used),
    unfunded_this_cycle: d4(0),
    by_meter,
    by_feature,
    rates: rateCard(),
  };
}

/** Newest first: 50 usage entries and the monthly grant this cycle, then last cycle (grant, top-up, usage, expiry). */
export function ledgerFor(s: CreditsScenario, now = Date.now()): Entry[] {
  if (s === "not_metered") return [];
  const used = USED[s];
  const rows: Omit<Entry, "id">[] = [];
  let balance = 0;
  const base = (over: Partial<Entry> & Pick<Entry, "created_at" | "kind" | "kind_label" | "amount" | "balance_after">): Omit<Entry, "id"> => ({
    unfunded: d4(0), meter: null, meter_name: null, quantity: null, unit_label: null, feature: null, feature_name: null, reason: null, credit_request_reference: null, ...over,
  });
  const push = (amount: number, over: Partial<Entry> & Pick<Entry, "created_at" | "kind" | "kind_label">) => {
    balance += amount;
    rows.push(base({ ...over, amount: d4(amount), balance_after: d4(balance) }));
  };
  const at = (daysAgo: number) => new Date(now - daysAgo * DAY_MS).toISOString();
  push(MONTHLY_GRANT, { created_at: at(70), kind: "grant", kind_label: "Monthly credits" });
  push(1000, { created_at: at(68), kind: "top_up", kind_label: "Credits added", reason: "Onboarding month" });
  push(-3, { created_at: at(66), kind: "usage", kind_label: "AI usage", meter: "document_pages_read", meter_name: "Document pages read", quantity: d4(3), unit_label: "pages", feature: "document_reading", feature_name: "Document reading" });
  push(-2237.5, { created_at: at(45), kind: "usage", kind_label: "AI usage", meter: "autonomous_actions", meter_name: "Actions done for you", quantity: d4(4475), unit_label: "actions", feature: "follow_ups", feature_name: "Follow-ups" });
  push(-balance, { created_at: at(40), kind: "expiry", kind_label: "Unused credits expired" });
  push(MONTHLY_GRANT, { created_at: at(35), kind: "grant", kind_label: "Monthly credits" });
  const each = used / 50;
  for (let i = 0; i < 50; i++) {
    const m = METERS[i % METERS.length];
    push(-each, { created_at: at(34 - i * 0.6), kind: "usage", kind_label: "AI usage", meter: m.meter, meter_name: m.name, quantity: d4(each / m.rate), unit_label: m.unit_label, feature: m.feature, feature_name: m.feature_name });
  }
  return rows.reverse().map((r, i) => ({ ...r, id: `00000070-0000-4000-8000-${String(i + 1).padStart(12, "0")}` }));
}
