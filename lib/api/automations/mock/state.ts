/**
 * Automations in mock mode, composed the way the backend's AutomationService does: policies (from the autonomy
 * mock, so earned-autonomy stats move as people decide), the headline level = the most permissive policy, and
 * counts from the approvals mock plus a synthetic history.
 */
import { AUTOMATION_ACTIONS, AUTOMATION_KEYS, APPROVED_STATUSES, type AutomationKey } from "@/lib/api/autonomy/catalogue";
import { AUTOMATION_NAMES, LEVEL_LABELS } from "@/lib/api/autonomy/labels";
import { divideDecimal } from "@/lib/api/autonomy/logic/decimal";
import { mostPermissive } from "@/lib/api/autonomy/logic/policy";
import { policiesFor } from "@/lib/api/autonomy/mock/state";
import { allApprovals } from "@/lib/api/approvals/mock/state";
import type { AutomationRead } from "../types";

/** Synthetic 30-day history per automation: [today, decided, approved as is, edited, automatic]. */
const HISTORY: Record<AutomationKey, [number, number, number, number, number]> = {
  smart_inbox: [38, 93, 71, 18, 0],
  document_reading: [64, 325, 302, 21, 290],
  document_check: [12, 81, 66, 12, 0],
  document_drafting: [7, 78, 63, 12, 0],
  follow_ups: [41, 357, 334, 15, 212],
  freight_quotes: [3, 27, 22, 2, 0],
  live_tracking: [19, 118, 102, 13, 76],
  collections: [6, 59, 49, 8, 0],
  purser: [9, 52, 38, 10, 0],
  // The desk rows exist only to satisfy Record<AutomationKey>; desks are not listed as automations.
  documentation_desk: [0, 0, 0, 0, 0],
  logistics_desk: [0, 0, 0, 0, 0],
  collections_desk: [0, 0, 0, 0, 0],
  sales_desk: [0, 0, 0, 0, 0],
  external_agents: [0, 0, 0, 0, 0],
};

export function listAutomations(): AutomationRead[] {
  const approvals = allApprovals();
  return AUTOMATION_KEYS.map((key) => {
    const policies = policiesFor(key);
    const level = mostPermissive(policies.map((p) => p.level));
    const own = approvals.filter((a) => a.automation === key);
    const [today, decided0, asIs0, edited0, auto0] = HISTORY[key];
    const live = own.filter((a) => a.status !== "pending" && a.status !== "expired" && !a.decided_by_policy && a.decided_by);
    const decided = decided0 + live.length;
    const asIs = asIs0 + live.filter((a) => a.status === "approved").length;
    const edited = edited0 + live.filter((a) => a.status === "edited_and_approved").length;
    return {
      key,
      name: AUTOMATION_NAMES[key],
      level,
      level_label: LEVEL_LABELS[level],
      action_types: [...AUTOMATION_ACTIONS[key]].sort(),
      stats: {
        today: today + own.filter((a) => Date.now() - Date.parse(a.created_at) < 86_400_000).length,
        pending: own.filter((a) => a.status === "pending").length,
        decided,
        accuracy: divideDecimal(asIs + edited, decided, 4),
        approved_as_is: divideDecimal(asIs, decided, 4),
        automatic: auto0 + own.filter((a) => a.decided_by_policy && APPROVED_STATUSES.has(a.status)).length,
      },
      policies,
    };
  });
}
