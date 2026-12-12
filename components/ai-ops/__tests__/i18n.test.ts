/** Every value the AI-layer screens render through a dynamic key has copy in `messages/en/ai.json`, and every literal key exists. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import ai from "@/messages/en/ai.json";
import { ACTION_TYPES, APPROVAL_STATUSES, APPROVAL_TABS, AUTOMATION_KEYS, DESK_KEYS, LEVEL_LADDER, RECIPIENT_CLASSES, REJECT_REASON_CODES, ROUTE_REASONS } from "@/lib/api/autonomy/catalogue";
import { RISK_FLAG_LABELS } from "@/lib/api/autonomy/labels";
import { RUN_OUTCOMES } from "@/lib/api/ai-runs/logic";
import { URGENCIES } from "@/lib/api/approvals/logic";

const has = (key: string): boolean => {
  let o: unknown = ai;
  for (const p of key.split(".")) {
    if (!o || typeof o !== "object" || !(p in o)) return false;
    o = (o as Record<string, unknown>)[p];
  }
  return typeof o === "string";
};

const families: [string, readonly string[]][] = [
  ["actions", ACTION_TYPES],
  ["recipientClasses", RECIPIENT_CLASSES],
  ["levels", LEVEL_LADDER],
  ["statuses", APPROVAL_STATUSES],
  ["routeReasons", ROUTE_REASONS],
  ["tabs", APPROVAL_TABS],
  ["urgency", URGENCIES],
  ["automationNames", AUTOMATION_KEYS],
  ["deskNames", [...DESK_KEYS, "other"]],
  ["desks.purpose", DESK_KEYS],
  ["runs.deskPlanner", DESK_KEYS],
  ["approvals.reasonCodes", REJECT_REASON_CODES],
  ["risks", [...Object.keys(RISK_FLAG_LABELS), "untrusted_trigger", "ai_free_text", "above_limit", "owner_required", "limit_currency", "bank_detail_change", "first_contact"]],
  ["approvals.blocks", ["decided", "expired", "scan_findings", "permission", "over_limit", "limit_currency", "owner_required"]],
  ["approvals.blockHints", ["decided", "expired", "scan_findings", "permission", "over_limit", "limit_currency", "owner_required"]],
  ["approvals.editErrors", ["subject_too_long", "body_empty", "body_too_long", "too_many_attachments", "not_editable"]],
  ["approvals.batch.exclusions", ["not_pending", "expired", "risky", "needs_edit"]],
  ["channels", ["email", "whatsapp", "phone", "portal"]],
  ["modes", ["off", "shadow", "on"]],
  ["modeHints", ["off", "shadow", "on"]],
  ["desks.itemStates", ["done", "waiting_for_you", "scheduled", "in_progress", "blocked", "open"]],
  ["desks.caseStatuses", ["active", "paused", "closed"]],
  ["desks.turnKinds", ["acted", "proposed", "waited", "stale", "failed", "skipped", "dry_run"]],
  ["desks.wakeRefusals", ["desk_off", "paused", "closed", "turn_cap"]],
  ["runs.outcomes", RUN_OUTCOMES],
  ["runs.statuses", ["running", "succeeded", "needs_review", "deferred", "failed"]],
  ["runs.purposes", ["primary", "fallback", "second_opinion", "repair", "judge"]],
  ["runs.callStatuses", ["succeeded", "failed", "refused", "invalid"]],
  ["runs.tiers", ["decide", "fast", "frontier"]],
  ["accuracy.verdicts", ["match", "partial", "miss", "false_positive", "no_human_action", "pending"]],
  ["accuracy.metrics", ["approve_as_is", "shadow_match", "precision_blocking", "field_accuracy", "coverage"]],
  ["autonomy.gate", ["samples", "lower_bound", "critical", "golden", "none"]],
  ["autonomy.refusals", ["never_automatic", "sensitive_recipient", "no_gate", "above_gate", "gate_not_met"]],
  ["autonomy.locks", ["never_automatic", "sensitive_recipient", "no_gate"]],
  ["autonomy.limits.digests", ["off", "daily", "twice_daily", "weekly"]],
  ["readiness.outcomes", ["approved", "edited", "rejected", "shadow_match", "shadow_miss"]],
  ["memory.kinds", ["fact", "preference", "procedure"]],
  ["memory.sources", ["purser", "learning", "manual"]],
  ["memory.statuses", ["proposed", "confirmed", "rejected", "expired"]],
  ["memory.scopes", ["tenant", "party", "product", "lane", "user"]],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "__tests__" ? [] : files(p);
    return p.endsWith(".tsx") || p.endsWith(".ts") ? [p] : [];
  });
}

describe("ai message catalogue", () => {
  it.each(families)("has a label for every %s value", (prefix, values) => {
    const missing = values.filter((v) => !has(`${prefix}.${v}`));
    expect(missing).toEqual([]);
  });

  it("has every literal key the AI-layer screens use", () => {
    const missing: string[] = [];
    for (const f of files(join(process.cwd(), "components/ai-ops"))) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/\b(?:t|tx|txOr)\(\s*"([a-zA-Z0-9_.]+)"/g)) if (!has(m[1])) missing.push(`${f}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });

  it("never calls AI an agent", () => {
    expect(JSON.stringify(ai)).not.toMatch(/\bagents?\b/i);
  });
});
