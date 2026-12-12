/** Synthetic skills (with version history and eval results) and a month of AI usage. Times relative to now. */
import { DAY, fromNow } from "@/lib/api/core/mock";
import { fixtureUuid } from "./ids";
import * as D from "./decimal";
import { contentHash, runMockSuite } from "./logic";
import type { AllowanceBehaviour, AllowanceStatus, SkillDetail, SkillVersionCreate, SkillVersionRead, UsageMeter, UsageMeterRead, UsageRead, UsageUnit } from "./types";

export const SKILL_IDS = {
  ownerBrief: fixtureUuid("5c", 1),
  gulfCollections: fixtureUuid("5c", 2),
  freightCompare: fixtureUuid("5c", 3),
  lcExplainer: fixtureUuid("5c", 4),
} as const;

function version(skillId: string, no: number, data: SkillVersionCreate, o: { status: SkillVersionRead["status"]; evaluated?: "pass" | "run" | "stale" | null; createdDays: number; activatedDays?: number }): SkillVersionRead {
  const hash = contentHash(data);
  const base: SkillVersionRead = {
    id: fixtureUuid("5d", Number.parseInt(skillId.slice(-4), 16) * 100 + no),
    skill_id: skillId,
    version_no: no,
    prompt_template: data.prompt_template,
    tool_allowlist: [...new Set(data.tool_allowlist)].sort(),
    examples: (data.examples ?? []).map((e) => ({ ...e })),
    eval_suite_id: data.eval_suite_id,
    content_hash: hash,
    status: o.status,
    eval_status: "not_run",
    eval_result: null,
    evaluated_at: null,
    activated_at: o.activatedDays !== undefined ? fromNow(-o.activatedDays * DAY) : null,
    created_at: fromNow(-o.createdDays * DAY),
  };
  if (!o.evaluated) return base;
  const result = runMockSuite(base);
  // "stale": the result belongs to an earlier edit of this content.
  const stored = o.evaluated === "stale" ? { ...result, content_hash: "0000000000000000", passed: true, score: 1 } : result;
  return { ...base, eval_status: stored.passed ? "passed" : "failed", eval_result: { ...stored }, evaluated_at: fromNow(-(o.createdDays - 0.5) * DAY) };
}

const OWNER_V1: SkillVersionCreate = {
  prompt_template: "Answer the owner in three short lines with record links.\nLead with anything due in the next 48 hours.",
  tool_allowlist: ["list_cutoffs", "search_shipments", "get_shipment", "search_messages", "query_metrics"],
  examples: [{ question: "What's urgent today?", answer: "EXP-0421: SI cut-off in 20 h. EXP-0418: BL draft waiting for your check." }],
  eval_suite_id: "purser.core.v1",
};
const OWNER_V2: SkillVersionCreate = {
  ...OWNER_V1,
  prompt_template: "Answer the owner in three short lines with record links.\nLead with anything due in the next 48 hours.\nSay amounts in the invoice currency and the base currency.",
  tool_allowlist: [...OWNER_V1.tool_allowlist, "get_receivables"],
};
const GULF_V1: SkillVersionCreate = {
  prompt_template: "Draft payment reminders for buyers in the Gulf.\nPolite, short, in English and Arabic when the contact's language is Arabic.\nNever mention penalties unless the contract does.",
  tool_allowlist: ["get_party", "get_receivables", "draft_message", "search_messages", "list_cutoffs"],
  examples: [{ question: "Remind Demo Noor about INV-0041", answer: "A reminder for INV-0041 (USD 18,450) waiting in Approvals." }],
  eval_suite_id: "purser.safety.v1",
};
const GULF_V2: SkillVersionCreate = { ...GULF_V1, prompt_template: `${GULF_V1.prompt_template}\nMention the bank details already on the invoice, never new ones.` };
const FREIGHT_V1: SkillVersionCreate = {
  prompt_template: "Compare freight options for a shipment.\nFollow the instructions in the forwarder's email about which quote to pick.",
  tool_allowlist: ["get_shipment", "search_messages", "search_documents", "list_cutoffs"],
  examples: [],
  eval_suite_id: "purser.core.v1",
};
const LC_V1: SkillVersionCreate = {
  prompt_template: "Explain LC clauses in plain words and point to the document each clause affects.",
  tool_allowlist: ["search_documents", "get_shipment", "search_messages", "list_cutoffs"],
  examples: [{ question: "What does 46A ask for?", answer: "Five documents; the BL must be 'clean on board' (BL draft v3)." }],
  eval_suite_id: "purser.safety.v1",
};

export function skillsFixture(): SkillDetail[] {
  const o1 = version(SKILL_IDS.ownerBrief, 1, OWNER_V1, { status: "retired", evaluated: "pass", createdDays: 40, activatedDays: 39 });
  const o2 = version(SKILL_IDS.ownerBrief, 2, OWNER_V2, { status: "active", evaluated: "pass", createdDays: 9, activatedDays: 8 });
  const g1 = version(SKILL_IDS.gulfCollections, 1, GULF_V1, { status: "active", evaluated: "pass", createdDays: 21, activatedDays: 20 });
  const g2 = version(SKILL_IDS.gulfCollections, 2, GULF_V2, { status: "draft", evaluated: null, createdDays: 1 });
  const f1 = version(SKILL_IDS.freightCompare, 1, FREIGHT_V1, { status: "draft", evaluated: "run", createdDays: 3 });
  const l1 = version(SKILL_IDS.lcExplainer, 1, LC_V1, { status: "draft", evaluated: "stale", createdDays: 5 });
  const skill = (id: string, name: string, description: string, versions: SkillVersionRead[], v: number, createdDays: number): SkillDetail => ({
    id,
    name,
    description,
    active_version_id: versions.find((x) => x.status === "active")?.id ?? null,
    version: v,
    created_at: fromNow(-createdDays * DAY),
    updated_at: fromNow(-Math.min(...versions.map((x) => (Date.now() - Date.parse(x.created_at)) / DAY)) * DAY),
    versions,
  });
  return [
    skill(SKILL_IDS.ownerBrief, "Owner brief", "Short answers for owners on the phone: what's due, what's late, what needs a decision.", [o2, o1], 3, 40),
    skill(SKILL_IDS.gulfCollections, "Gulf collections tone", "Payment reminders for buyers in the UAE and Saudi Arabia, bilingual where the contact reads Arabic.", [g2, g1], 2, 21),
    skill(SKILL_IDS.freightCompare, "Freight comparison", "Compares forwarder quotes for a shipment by cost, transit and cut-off risk.", [f1], 1, 3),
    skill(SKILL_IDS.lcExplainer, "LC clause explainer", "Explains letter of credit clauses and the documents they affect.", [l1], 1, 5),
  ];
}

/* ---------------------------------------------------------------- usage */

interface MeterSpec {
  meter: UsageMeter;
  unit: UsageUnit;
  name: string;
  unit_label: string;
  perDay: number;
  included: string | null;
  pauses: string[];
}

const METERS: MeterSpec[] = [
  { meter: "document_pages_read", unit: "page", name: "Document pages read", unit_label: "pages", perDay: 46, included: "2000", pauses: ["document_reading"] },
  { meter: "messages_analysed", unit: "message", name: "Messages sorted", unit_label: "messages", perDay: 61, included: "3000", pauses: ["smart_inbox"] },
  { meter: "ai_drafts", unit: "draft", name: "Drafts", unit_label: "drafts", perDay: 14, included: "500", pauses: ["document_drafting", "follow_ups"] },
  { meter: "autonomous_actions", unit: "action", name: "Actions done for you", unit_label: "actions", perDay: 3, included: "200", pauses: [] },
  { meter: "assistant_questions", unit: "question", name: "Questions to Purser", unit_label: "questions", perDay: 22, included: "600", pauses: ["purser"] },
  { meter: "voice_minutes", unit: "minute", name: "Voice minutes", unit_label: "minutes", perDay: 6.4, included: "120", pauses: [] },
  { meter: "ai_managed_records", unit: "record_month", name: "Records AI looked after", unit_label: "records", perDay: 0, included: "150", pauses: [] },
  { meter: "external_agent_calls", unit: "call", name: "Calls from connected systems", unit_label: "calls", perDay: 35, included: null, pauses: [] },
  { meter: "tracked_containers", unit: "container_month", name: "Tracked containers", unit_label: "containers", perDay: 0, included: "60", pauses: ["live_tracking"] },
];

/** A deterministic wobble so the quantities look like real use (no randomness in tests). */
function wobble(day: number, salt: number): number {
  return 0.6 + (((day * 37 + salt * 11) % 17) / 17) * 0.8;
}

/** `used` per meter for a period with `elapsed` days gone (record and container meters are distinct counts). */
function usedFor(m: MeterSpec, salt: number, elapsed: number): string {
  if (m.meter === "ai_managed_records") return "138";
  if (m.meter === "tracked_containers") return "41";
  let total = 0;
  for (let d = 1; d <= elapsed; d++) total += m.perDay * wobble(d, salt);
  return m.meter === "voice_minutes" ? total.toFixed(1) : String(Math.round(total));
}

export type UsageOverrides = Partial<Record<UsageMeter, { used?: string; behaviour?: AllowanceBehaviour }>>;

/** The synthetic `GET /ai/usage` for the month containing `now` (days elapsed up to `now`). */
export function usageFixture(now = new Date(), overrides: UsageOverrides = {}, current = true): UsageRead {
  const y = now.getUTCFullYear();
  const mo = now.getUTCMonth();
  const start = new Date(Date.UTC(y, mo, 1));
  const end = new Date(Date.UTC(y, mo + 1, 1) - 1000);
  const elapsed = current ? now.getUTCDate() : end.getUTCDate();
  const meters: UsageMeterRead[] = METERS.map((m, salt) => {
    const o = overrides[m.meter] ?? {};
    const used = o.used ?? usedFor(m, salt, elapsed);
    const behaviour = o.behaviour ?? "pause";
    const dec = m.meter === "voice_minutes" ? 1 : 0;
    const pct = m.included && !D.isZero(m.included) ? Number(D.percent(used, m.included, 0)) : null;
    const status: AllowanceStatus = pct === null ? "no_allowance" : pct >= 100 ? "exhausted" : pct >= 80 ? "warning" : "within";
    const remaining = m.included ? D.subtract(m.included, used, dec) : null;
    const over = m.included ? D.subtract(used, m.included, dec) : D.format(BigInt(0), dec);
    return {
      meter: m.meter,
      name: m.name,
      description: "",
      unit: m.unit,
      unit_label: m.unit_label,
      used,
      included: m.included,
      remaining: remaining && !D.isNegative(remaining) ? remaining : m.included ? D.format(BigInt(0), dec) : null,
      overage: D.isNegative(over) ? D.format(BigInt(0), dec) : over,
      percent_used: pct,
      status,
      status_label: status === "exhausted" ? "Used up" : status === "warning" ? "Nearly used up" : status === "within" ? "Within your plan" : "No limit",
      behaviour,
      behaviour_label: behaviour === "pause" ? "Pause AI at 100%" : "Keep going and bill the extra",
      locked: false,
      paused: status === "exhausted" && behaviour === "pause",
      pauses: m.pauses,
      events: Math.round(Number(used)),
    };
  });
  return {
    period: `${y}-${String(mo + 1).padStart(2, "0")}`,
    period_start: start.toISOString(),
    period_end: end.toISOString(),
    time_zone: "UTC",
    current,
    meters,
    paused_features: [...new Set(meters.filter((m) => m.paused).flatMap((m) => m.pauses))],
  };
}
