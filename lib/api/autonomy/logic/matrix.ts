/**
 * The autonomy matrix (plan §6.8): action types × recipient classes, each cell the current level, when it changed
 * and when, its gate and any earned-autonomy proposal. Built from `GET /automations` (policies per automation)
 * and, when loaded, the readiness rows.
 */
import type { Schema } from "@/lib/api/core/typed";
import { ACTION_TYPES, NEVER_AUTOMATIC, RECIPIENT_CLASSES, SENSITIVE_RECIPIENT_CLASSES, gateFor, type ActionType, type AutonomyLevel, type Gate, type RecipientClass } from "../catalogue";
import { evaluateGate, type GateResult } from "./gates";
import { isMoreAutonomous, mostPermissive } from "./policy";
import type { Policy, ReadinessRow } from "../types";

type AutomationRead = Schema<"AutomationRead">;

export type CellLock = "never_automatic" | "sensitive_recipient" | "no_gate" | null;

export interface MatrixCell {
  action_type: ActionType;
  recipient_class: RecipientClass;
  /** Most permissive level among the automations' policies for this pair; always_ask when none exist. */
  level: AutonomyLevel;
  /** The policies behind the cell (one per automation that proposes this action). */
  policies: Policy[];
  /** Why the cell can't be raised, if it can't. */
  lock: CellLock;
  gate: Gate | null;
  gateResult: GateResult | null;
  /** The latest change. */
  updated_at: string | null;
  /** A pending earned-autonomy proposal on any of its policies. */
  suggestion: { direction: string; to_level: AutonomyLevel; message: string; policy_id: string } | null;
  demoted_at: string | null;
}

export interface MatrixRow {
  action_type: ActionType;
  never: boolean;
  cells: MatrixCell[];
}

export interface AutonomyMatrix {
  rows: MatrixRow[];
  columns: readonly RecipientClass[];
  /** Cells set above always_ask. */
  automaticCount: number;
  suggestionCount: number;
}

export function cellLock(action: ActionType, recipientClass: RecipientClass): CellLock {
  if (NEVER_AUTOMATIC.has(action)) return "never_automatic";
  if (SENSITIVE_RECIPIENT_CLASSES.has(recipientClass)) return "sensitive_recipient";
  if (!gateFor(action, recipientClass)) return "no_gate";
  return null;
}

export function buildMatrix(automations: readonly AutomationRead[], readiness: readonly ReadinessRow[] = [], opts: { actions?: readonly ActionType[]; columns?: readonly RecipientClass[] } = {}): AutonomyMatrix {
  const columns = opts.columns ?? RECIPIENT_CLASSES;
  const actions = opts.actions ?? ACTION_TYPES;
  const policies = automations.flatMap((a) => a.policies as Policy[]);
  const evidence = new Map(readiness.map((r) => [`${r.action_type}:${r.recipient_class}`, r.evidence]));
  let automaticCount = 0;
  let suggestionCount = 0;
  const rows = actions.map((action) => {
    const cells = columns.map((rc): MatrixCell => {
      const own = policies.filter((p) => p.action_type === action && p.recipient_class === rc);
      const level = mostPermissive(own.map((p) => p.level));
      if (isMoreAutonomous(level, "always_ask")) automaticCount++;
      const latest = [...own].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      const withSuggestion = own.find((p) => p.suggestion);
      if (withSuggestion) suggestionCount++;
      const gate = gateFor(action, rc);
      const ev = evidence.get(`${action}:${rc}`);
      return {
        action_type: action,
        recipient_class: rc,
        level,
        policies: own,
        lock: cellLock(action, rc),
        gate,
        gateResult: gate && ev ? evaluateGate(gate, ev) : null,
        updated_at: latest?.updated_at ?? null,
        suggestion: withSuggestion?.suggestion ? { ...withSuggestion.suggestion, policy_id: withSuggestion.id } : null,
        demoted_at: own.map((p) => p.demoted_at ?? null).find(Boolean) ?? null,
      };
    });
    return { action_type: action, never: NEVER_AUTOMATIC.has(action), cells };
  });
  return { rows, columns, automaticCount, suggestionCount };
}

/** The "Never automatic" list, shown permanently (plan §6.8), in a stable order. */
export function neverAutomaticList(): ActionType[] {
  return ACTION_TYPES.filter((a) => NEVER_AUTOMATIC.has(a));
}
