/**
 * In-memory autonomy state for mock mode: the policy table with earned-autonomy stats (the approvals mock
 * records every decision here, as the backend's `ApprovalService._learn` does), gate evidence, accuracy, shadow
 * samples and workspace AI settings. Enforces the API's rules: automations:manage to change a policy, the action
 * must belong to the automation, never-automatic and sensitive classes stay "Always ask", and raising needs the
 * gate (409 `autonomy_gate_not_met`, AG1.3).
 */
import { mockError, mockNotFound, mockPage } from "@/lib/api/core/mock";
import { etagFor, versionOf } from "@/lib/api/core/etag";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { ACTION_TYPES, RECIPIENT_CLASSES, gateFor, mayPropose, type ActionType, type AutomationKey, type AutonomyLevel, type RecipientClass, type RejectReasonCode } from "../catalogue";
import { ACTION_LABELS, AUTOMATION_NAMES, LEVEL_LABELS, LEVEL_SUGGESTION_TEXT, RECIPIENT_CLASS_LABELS, ROUTE_REASON_LABELS } from "../labels";
import { raiseRefusal } from "../logic/gates";
import { demotes, emptyStats, levelAfterAllowSimilar, policyViolation, recordDecision, suggestLevel, type DecisionKind } from "../logic/policy";
import { wilson } from "../logic/stats";
import type {
  AccuracyRead,
  AiWorkspaceSettings,
  AiWorkspaceSettingsUpdate,
  AutomationReadiness,
  AutonomySuggestion,
  GateEvidence,
  JobKey,
  Policy,
  PolicyWrite,
  ReadinessRow,
  SampleFilters,
  ShadowSample,
  ShadowSamplePage,
} from "../types";
import { mockActor, newId, personName, requirePermission } from "./actor";
import { accuracyFixtures, evidenceFixtures, policyFixtures, sampleFixtures, settingsFixture, type PolicyRow } from "./fixtures";

let policies: PolicyRow[] = policyFixtures();
let evidence: Record<string, GateEvidence> = evidenceFixtures();
let samples: ShadowSample[] = sampleFixtures();
let settings: AiWorkspaceSettings = settingsFixture();
let accuracyCache: ReturnType<typeof accuracyFixtures> | null = null;

/** Tests: back to the fixtures. */
export function resetAutonomyMock(): void {
  policies = policyFixtures();
  evidence = evidenceFixtures();
  samples = sampleFixtures();
  settings = settingsFixture();
  accuracyCache = null;
}

/* ------------------------------------------------------------------ policies */

export function policyRead(row: PolicyRow): Policy {
  const s = suggestLevel(row.level, row.stats, row.action_type, row.recipient_class);
  return {
    id: row.id,
    automation: row.automation,
    action_type: row.action_type,
    action_label: ACTION_LABELS[row.action_type],
    recipient_class: row.recipient_class,
    recipient_class_label: RECIPIENT_CLASS_LABELS[row.recipient_class],
    level: row.level,
    level_label: LEVEL_LABELS[row.level],
    conditions: structuredClone(row.conditions),
    confidence_threshold: row.confidence_threshold,
    stats: { ...row.stats },
    suggestion: s ? { direction: s.direction, to_level: s.to_level, message: LEVEL_SUGGESTION_TEXT[s.direction](row.stats.consecutive_approved_as_is, s.to_level) } : null,
    version: row.version,
    updated_at: row.updated_at,
    updated_by: row.updated_by,
    updated_by_name: personName(row.updated_by),
    demoted_at: row.demoted_at,
    demoted_reason: row.demoted_reason,
    max_auto_per_day: row.max_auto_per_day,
  };
}

export function listPolicyRows(): PolicyRow[] {
  return policies;
}

export function policiesFor(automation: AutomationKey): Policy[] {
  return policies.filter((p) => p.automation === automation).map(policyRead);
}

export function findPolicyRow(automation: AutomationKey | null, action: ActionType, rc: RecipientClass): PolicyRow | undefined {
  return policies.find((p) => p.automation === automation && p.action_type === action && p.recipient_class === rc);
}

export function getPolicyRow(id: string): PolicyRow {
  return policies.find((p) => p.id === id) ?? mockNotFound("Policy");
}

function getOrCreate(automation: AutomationKey, action: ActionType, rc: RecipientClass): PolicyRow {
  let row = findPolicyRow(automation, action, rc);
  if (!row) {
    row = {
      id: newId(),
      automation,
      action_type: action,
      recipient_class: rc,
      level: "always_ask",
      conditions: {},
      confidence_threshold: null,
      stats: emptyStats(),
      version: 1,
      updated_at: new Date().toISOString(),
      updated_by: null,
      demoted_at: null,
      demoted_reason: null,
      max_auto_per_day: null,
    };
    policies = [...policies, row];
  }
  return row;
}

function emitPolicy(row: PolicyRow) {
  emitMockStreamEvent({
    type: "autonomy_policy.updated",
    subject_type: "autonomy_policy" as never,
    subject_id: row.id,
    payload: { automation: row.automation, action_type: row.action_type, recipient_class: row.recipient_class, level: row.level },
  });
}

/** `PUT /automations/{key}/policy` */
export function putPolicy(key: AutomationKey, body: PolicyWrite): Policy {
  const actor = requirePermission("automations:manage");
  if (!mayPropose(key, body.action_type)) {
    throw mockError(400, `${AUTOMATION_NAMES[key]} doesn't do this kind of action.`, { code: "action_not_in_automation" }, "Bad request");
  }
  const violation = policyViolation(body.action_type, body.recipient_class, body.level);
  if (violation) {
    throw mockError(400, `This can't be set to run on its own: ${ROUTE_REASON_LABELS[violation]}`, { code: "policy_not_allowed", reason: violation }, "Bad request");
  }
  const existing = findPolicyRow(key, body.action_type, body.recipient_class);
  const from: AutonomyLevel = existing?.level ?? "always_ask";
  const refusal = raiseRefusal(body.action_type, body.recipient_class, from, body.level, evidence[`${body.action_type}:${body.recipient_class}`] ?? null);
  if (refusal) {
    throw mockError(409, "There isn't enough measured evidence yet to let this run on its own.", { code: "autonomy_gate_not_met", reason: refusal }, "Conflict");
  }
  const row = getOrCreate(key, body.action_type, body.recipient_class);
  const conditions = Object.fromEntries(Object.entries(body.conditions ?? {}).filter(([, v]) => v !== null && v !== undefined));
  if (typeof conditions.max_amount === "number") conditions.max_amount = String(conditions.max_amount);
  const threshold = body.confidence_threshold === null || body.confidence_threshold === undefined ? null : String(body.confidence_threshold);
  const changed = row.level !== body.level || row.confidence_threshold !== threshold || JSON.stringify(row.conditions) !== JSON.stringify(conditions);
  if (changed) {
    row.level = body.level;
    row.confidence_threshold = threshold;
    row.conditions = conditions;
    row.version += 1;
    row.updated_at = new Date().toISOString();
    row.updated_by = actor.id;
    if (body.level !== "always_ask") {
      row.demoted_at = null;
      row.demoted_reason = null;
    }
    emitPolicy(row);
  }
  return policyRead(row);
}

/** A person decided an approval: update the exact policy's earned-autonomy stats (created on first decision). */
export function recordPolicyDecision(automation: AutomationKey | null, action: ActionType, rc: RecipientClass | null, kind: DecisionKind): Policy | null {
  if (!automation || automation === "purser") return null;
  const row = getOrCreate(automation, action, rc ?? "other");
  row.stats = recordDecision(row.stats, kind, new Date().toISOString());
  return policyRead(row);
}

/** "Allow similar": raise the exact policy to at least ask_if_unsure, scoped to the party if it wasn't automatic. */
export function allowSimilarPolicy(automation: AutomationKey, action: ActionType, rc: RecipientClass, partyId: string | null): Policy {
  const row = getOrCreate(automation, action, rc);
  const wasAutomatic = row.level !== "always_ask";
  row.level = levelAfterAllowSimilar(row.level);
  if (!wasAutomatic && partyId) {
    const ids = Array.isArray(row.conditions.party_ids) ? (row.conditions.party_ids as string[]) : [];
    row.conditions = { ...row.conditions, party_ids: [...new Set([...ids, partyId])] };
  } else if (wasAutomatic && partyId && Array.isArray(row.conditions.party_ids)) {
    row.conditions = { ...row.conditions, party_ids: [...new Set([...(row.conditions.party_ids as string[]), partyId])] };
  }
  row.version += 1;
  row.updated_at = new Date().toISOString();
  row.updated_by = mockActor().id;
  emitPolicy(row);
  return policyRead(row);
}

/** A critical error or a scanner block on an automatic item lowers that exact policy to always_ask at once. */
export function demotePolicy(id: string, reason: RejectReasonCode | "scan_blocked"): Policy | null {
  if (!demotes(reason)) return null;
  const row = getPolicyRow(id);
  row.level = "always_ask";
  row.demoted_at = new Date().toISOString();
  row.demoted_reason = reason === "scan_blocked" ? "scan_blocked" : "critical_error";
  row.version += 1;
  row.updated_at = row.demoted_at;
  row.updated_by = null;
  emitMockStreamEvent({ type: "automation.demoted", subject_type: "autonomy_policy" as never, subject_id: row.id, payload: { automation: row.automation, reason } });
  return policyRead(row);
}

/** `GET /automations/suggestions` — raises first, then by automation and action. */
export function listSuggestions(): AutonomySuggestion[] {
  return policies
    .map(policyRead)
    .filter((p) => p.suggestion)
    .map((p) => ({
      policy_id: p.id,
      automation: p.automation,
      automation_name: AUTOMATION_NAMES[p.automation],
      action_type: p.action_type,
      action_label: p.action_label,
      recipient_class: p.recipient_class,
      level: p.level,
      direction: p.suggestion!.direction,
      to_level: p.suggestion!.to_level,
      message: p.suggestion!.message,
      consecutive_approved_as_is: p.stats.consecutive_approved_as_is,
      rejected_total: p.stats.rejected_total,
    }))
    .sort((a, b) => Number(a.direction !== "raise") - Number(b.direction !== "raise") || a.automation.localeCompare(b.automation) || a.action_type.localeCompare(b.action_type));
}

/* ------------------------------------------------------------------ readiness (AI-13) */

const pct = (s: number, n: number) => {
  const w = wilson(Math.min(s, n), n);
  return { value: w.rate, n, lower: w.lower, upper: w.upper };
};

export function evidenceFor(action: ActionType, rc: RecipientClass): GateEvidence | null {
  return evidence[`${action}:${rc}`] ?? null;
}

/** Tests and demos: set what the gate measured for an action × class. */
export function setMockEvidence(action: ActionType, rc: RecipientClass, e: GateEvidence | null): void {
  const k = `${action}:${rc}`;
  if (e) evidence = { ...evidence, [k]: e };
  else {
    const next = { ...evidence };
    delete next[k];
    evidence = next;
  }
}

export function readiness(key: AutomationKey): AutomationReadiness {
  if (!AUTOMATION_NAMES[key]) mockNotFound("Automation");
  const actions = key === "purser" ? [] : ACTION_TYPES.filter((a) => mayPropose(key, a));
  const rows: ReadinessRow[] = [];
  for (const action of actions) {
    for (const rc of RECIPIENT_CLASSES) {
      const row = findPolicyRow(key, action, rc);
      const gate = gateFor(action, rc);
      if (!row && !gate) continue;
      const ev = evidenceFor(action, rc) ?? { samples: 0, lower_bound: null, critical_errors: 0, last_critical_at: null, golden_pass5: null };
      const s = row?.stats ?? emptyStats();
      const decided = s.approved_as_is_total + s.edited_total + s.rejected_total;
      rows.push({
        action_type: action,
        recipient_class: rc,
        level: row?.level ?? "always_ask",
        gate,
        evidence: ev,
        volume_30d: Math.round(decided * 0.4) + ev.samples % 17,
        approve_as_is: pct(s.approved_as_is_total, decided),
        edit_rate: pct(s.edited_total, decided),
        reject_rate: pct(s.rejected_total, decided),
        rejects_by_reason: s.rejected_total ? { not_needed: Math.ceil(s.rejected_total / 2), tone: Math.floor(s.rejected_total / 2) } : {},
        undo_count: row?.level === "act_then_tell" ? 2 : 0,
        shadow_agreement: pct(Math.round(ev.samples * 0.94), ev.samples),
        coverage: decided ? "0.8800" : null,
        median_minutes_ai: decided ? 2 : null,
        median_minutes_person: decided ? 46 : null,
        cost_per_item_usd: decided ? "0.0042" : null,
        examples: [],
      });
    }
  }
  return { automation: key, rows, as_of: new Date().toISOString() };
}

/* ------------------------------------------------------------------ accuracy and samples (AI-12) */

export function accuracyOverview(): AccuracyRead {
  accuracyCache ??= accuracyFixtures();
  return structuredClone(accuracyCache);
}

export function listSamples(job: JobKey, filters: SampleFilters = {}, cursor?: string | null, limit?: number | null): ShadowSamplePage {
  let rows = samples.filter((s) => s.job === job);
  if (filters.verdict === "pending") rows = rows.filter((s) => s.status === "pending");
  else if (filters.verdict) rows = rows.filter((s) => s.match?.verdict === filters.verdict);
  if (filters.critical) rows = rows.filter((s) => s.match?.critical_error);
  rows = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return mockPage(rows, { cursor, limit: limit ?? 50 });
}

/** MOCK: `POST /ai/accuracy/samples/{id}/review` (backend #50) — a person looked at a compared sample. */
export function reviewSample(id: string): ShadowSample {
  requirePermission("automations:manage");
  const s = samples.find((x) => x.id === id) ?? mockNotFound("Sample");
  if (s.status === "pending") throw mockError(409, "This one has not been compared with what your team did yet.", undefined, "Not ready to review");
  s.status = "reviewed";
  return structuredClone(s);
}

/* ------------------------------------------------------------------ workspace settings */

export function getSettings(): AiWorkspaceSettings {
  return structuredClone(settings);
}

export function putSettings(body: AiWorkspaceSettingsUpdate, ifMatch?: string | null): AiWorkspaceSettings {
  requirePermission("automations:manage");
  if (ifMatch) {
    const v = versionOf(ifMatch);
    if (v !== settings.version) throw mockError(412, "Someone changed these settings after you loaded them.", { current_version: settings.version }, "The record changed since you loaded it");
  }
  const errors: { loc: string[]; msg: string }[] = [];
  if (!Number.isInteger(body.daily_auto_cap) || body.daily_auto_cap < 0 || body.daily_auto_cap > 10_000) errors.push({ loc: ["body", "daily_auto_cap"], msg: "Enter a whole number from 0 to 10,000." });
  if (!/^\d+(\.\d{1,2})?$/.test(body.desk_case_budget_usd) || Number(body.desk_case_budget_usd) > 100) errors.push({ loc: ["body", "desk_case_budget_usd"], msg: "Enter an amount up to 100.00." });
  if (errors.length) {
    const err = mockError(422, "Some fields need attention.", undefined, "Validation failed");
    err.problem.errors = errors;
    throw err;
  }
  settings = { ...settings, ...body, version: settings.version + 1, updated_at: new Date().toISOString() };
  return structuredClone(settings);
}

export const settingsEtag = () => etagFor(settings.version);
