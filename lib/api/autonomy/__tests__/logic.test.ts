import { describe, expect, it } from "vitest";
import { ACTION_TYPES, AUTOMATION_ACTIONS, AUTOMATION_KEYS, GATES, NEVER_AUTOMATIC, deskOf, gateFor, mayPropose } from "../catalogue";
import { addDecimal, compareDecimal, divideDecimal, fromFixed, isDecimal, ratioToPercent, toFixed } from "../logic/decimal";
import { certainty, publishable, wilson } from "../logic/stats";
import {
  allowSimilarRefusal,
  conditionsMatch,
  decideRoute,
  demotes,
  emptyStats,
  levelAfterAllowSimilar,
  mostPermissive,
  policyViolation,
  recordDecision,
  suggestLevel,
  type ActionView,
  type PolicyView,
} from "../logic/policy";
import { evaluateGate, highestAllowed, missingFrom, parseMissing, raiseRefusal } from "../logic/gates";
import { buildMatrix, cellLock, neverAutomaticList } from "../logic/matrix";
import { conditionsOf, findPolicy, toPolicyWrite, withPolicyLevel } from "../logic/writes";
import type { GateEvidence, Policy } from "../types";

describe("decimal", () => {
  it("compares and adds exactly, without floats", () => {
    expect(compareDecimal("0.1", "0.10")).toBe(0);
    expect(compareDecimal("0.92", "0.9199999")).toBe(1);
    expect(compareDecimal("-1.5", "1")).toBe(-1);
    expect(addDecimal(["0.1", "0.2"], 2)).toBe("0.30");
    expect(addDecimal(["0.0061", "0.0008", "0.21"], 4)).toBe("0.2169");
  });
  it("divides with half-up rounding and refuses zero", () => {
    expect(divideDecimal("2", "3", 4)).toBe("0.6667");
    expect(divideDecimal("1", "8", 2)).toBe("0.13");
    expect(divideDecimal("1", "0")).toBeNull();
  });
  it("parses only plain decimal strings", () => {
    expect(isDecimal("12450.00")).toBe(true);
    expect(isDecimal(".5")).toBe(true);
    expect(isDecimal("1e3")).toBe(false);
    expect(isDecimal("")).toBe(false);
    expect(() => toFixed("abc")).toThrow();
    expect(fromFixed(toFixed("-0.004"), 2)).toBe("0.00");
  });
  it("turns ratios into display percents", () => {
    expect(ratioToPercent("0.9731")).toBe(97);
    expect(ratioToPercent("0.975")).toBe(98);
    expect(ratioToPercent(null)).toBeNull();
    expect(ratioToPercent("n/a")).toBeNull();
  });
});

describe("Wilson intervals", () => {
  it("matches the textbook interval", () => {
    const w = wilson(95, 100);
    expect(w.rate).toBe("0.9500");
    expect(w.lower).toBe("0.8882");
    expect(w.upper).toBe("0.9785");
  });
  it("handles the edges", () => {
    expect(wilson(0, 0).rate).toBeNull();
    expect(wilson(10, 10).upper).toBe("1.0000");
    expect(Number(wilson(0, 10).lower)).toBe(0);
    expect(() => wilson(5, 3)).toThrow();
  });
  it("names how sure a rate is", () => {
    expect(certainty(wilson(9, 10))).toBe("early");
    expect(certainty(wilson(950, 1000))).toBe("solid");
    expect(certainty({ n: 0, lower: null, upper: null })).toBe("none");
    expect(publishable(500, 3, 30)).toBe(true);
    expect(publishable(499, 3, 30)).toBe(false);
  });
});

describe("catalogue", () => {
  it("mirrors the backend's never-automatic set and automation actions", () => {
    expect([...NEVER_AUTOMATIC].sort()).toEqual(["accept_lc_amendment", "accept_lc_discrepancies", "adopt_rule", "approve_report_schedule", "change_bank_details", "change_buyer_commitment", "confirm_memory", "delete_data", "government_filing", "move_money", "submit_booking_request", "submit_lc_application", "verify_agent_endpoint"]);
    expect(mayPropose("follow_ups", "send_reminder")).toBe(true);
    expect(mayPropose("follow_ups", "move_money")).toBe(false);
    expect(AUTOMATION_ACTIONS.purser).toHaveLength(ACTION_TYPES.length);
    expect(AUTOMATION_KEYS).toHaveLength(9);
  });
  it("has no gate for anything never automatic or sensitive", () => {
    for (const key of Object.keys(GATES)) {
      const [action, rc] = key.split(":");
      expect(NEVER_AUTOMATIC.has(action as never)).toBe(false);
      expect(["government", "new_recipient"]).not.toContain(rc);
    }
    expect(gateFor("send_document", "customer")).toBeNull();
  });
  it("finds the desk of an approval", () => {
    expect(deskOf({ automation: "document_check" })).toBe("documentation");
    expect(deskOf({ automation: "smart_inbox", subject_type: "requirement" })).toBe("sales");
    expect(deskOf({ automation: "purser", subject_type: "invoice" })).toBe("collections");
    expect(deskOf({ automation: "purser" })).toBeNull();
    expect(deskOf({ desk: "logistics", automation: "collections" })).toBe("logistics");
    expect(deskOf({ automation: "smart_inbox", action_type: "send_payment_reminder" })).toBe("collections");
  });
});

const action: ActionView = { automation: "follow_ups", action_type: "send_reminder", channel: "email", party_id: "p1" };
const policy: PolicyView = { automation: "follow_ups", action_type: "send_reminder", recipient_class: "regular_forwarder", level: "act_then_tell" };
const forwarder = { recipient_class: "regular_forwarder" as const };

describe("decideRoute (fails closed, first match wins)", () => {
  it("runs automatically only when everything allows it", () => {
    expect(decideRoute(action, policy, "0.99", [], forwarder)).toEqual({ route: "auto_with_undo", reason: "policy_allows" });
  });
  it("checks in the backend's order", () => {
    expect(decideRoute({ ...action, action_type: "move_money" }, policy, "1", [], { ...forwarder, first_contact: true }).reason).toBe("never_automatic");
    expect(decideRoute(action, policy, "1", ["scan_blocked"], { ...forwarder, first_contact: true }).reason).toBe("first_contact");
    expect(decideRoute(action, policy, "1", ["scan_blocked"], { recipient_class: "government" }).reason).toBe("sensitive_recipient");
    expect(decideRoute(action, policy, "1", ["scan_blocked"], forwarder).reason).toBe("risk_flags");
    expect(decideRoute(action, null, "1", [], forwarder).reason).toBe("no_policy");
    expect(decideRoute(action, { ...policy, recipient_class: "supplier" }, "1", [], forwarder).reason).toBe("policy_mismatch");
    expect(decideRoute(action, { ...policy, level: "always_ask" }, "1", [], forwarder).reason).toBe("always_ask");
    expect(decideRoute(action, { ...policy, conditions: { channels: ["whatsapp"] } }, "1", [], forwarder).reason).toBe("conditions_not_met");
  });
  it("uses the 0.90 default threshold for ask-if-unsure", () => {
    const p = { ...policy, level: "ask_if_unsure" as const };
    expect(decideRoute(action, p, "0.8999", [], forwarder).reason).toBe("low_confidence");
    expect(decideRoute(action, p, "0.90", [], forwarder).reason).toBe("policy_allows");
    expect(decideRoute(action, p, null, [], forwarder).reason).toBe("low_confidence");
    expect(decideRoute(action, { ...p, confidence_threshold: "0.95" }, "0.94", [], forwarder).reason).toBe("low_confidence");
  });
});

describe("conditionsMatch", () => {
  it("fails closed on unknown keys and malformed values", () => {
    expect(conditionsMatch({ weekdays: ["mon"] }, action)).toBe(false);
    expect(conditionsMatch({ channels: "email" }, action)).toBe(false);
    expect(conditionsMatch({ max_amount: "abc", currency: "USD" }, action)).toBe(false);
  });
  it("checks channels, parties and amount caps exactly", () => {
    expect(conditionsMatch({ channels: ["EMAIL"] }, action)).toBe(true);
    expect(conditionsMatch({ party_ids: ["P1"] }, action)).toBe(true);
    expect(conditionsMatch({ party_ids: ["p2"] }, action)).toBe(false);
    const money = { ...action, money: { amount: "25000.00", currency: "USD" } };
    expect(conditionsMatch({ max_amount: "25000", currency: "usd" }, money)).toBe(true);
    expect(conditionsMatch({ max_amount: "24999.99", currency: "USD" }, money)).toBe(false);
    expect(conditionsMatch({ max_amount: "25000", currency: "EUR" }, money)).toBe(false);
    expect(conditionsMatch({ max_amount: "25000", currency: "USD" }, action)).toBe(true);
  });
});

describe("policy rules", () => {
  it("never stores never-automatic or sensitive policies above always ask", () => {
    expect(policyViolation("move_money", "bank", "ask_if_unsure")).toBe("never_automatic");
    expect(policyViolation("send_message", "new_recipient", "act_then_tell")).toBe("sensitive_recipient");
    expect(policyViolation("move_money", "bank", "always_ask")).toBeNull();
    expect(policyViolation("send_reminder", "supplier", "act_then_tell")).toBeNull();
  });
  it("lets only owners and admins allow similar, never for never-automatic", () => {
    expect(allowSimilarRefusal("send_reminder", "supplier", "operations")).toBe("role");
    expect(allowSimilarRefusal("send_reminder", "supplier", "admin")).toBeNull();
    expect(allowSimilarRefusal("change_bank_details", "regular_forwarder", "owner")).toBe("never");
    expect(allowSimilarRefusal("send_message", "government", "owner")).toBe("never");
    expect(levelAfterAllowSimilar("always_ask")).toBe("ask_if_unsure");
    expect(levelAfterAllowSimilar("act_then_tell")).toBe("act_then_tell");
  });
  it("records decisions and suggests one step at a time", () => {
    let s = emptyStats();
    for (let i = 0; i < 20; i++) s = recordDecision(s, "approve_as_is", `2026-12-0${(i % 9) + 1}T00:00:00Z`);
    expect(s.consecutive_approved_as_is).toBe(20);
    expect(suggestLevel("always_ask", s, "send_reminder", "supplier")).toEqual({ direction: "raise", to_level: "ask_if_unsure" });
    expect(suggestLevel("act_then_tell", s, "send_reminder", "supplier")).toBeNull();
    expect(suggestLevel("always_ask", s, "send_message", "new_recipient")).toBeNull();
    const edited = recordDecision(s, "edit", "2026-12-02T00:00:00Z");
    expect(edited.consecutive_approved_as_is).toBe(0);
    expect(edited.edited_total).toBe(1);
    const rejected = recordDecision(s, "reject", "2026-12-03T00:00:00Z");
    expect(suggestLevel("ask_if_unsure", rejected, "send_reminder", "supplier")).toEqual({ direction: "lower", to_level: "always_ask" });
    expect(suggestLevel("always_ask", rejected, "send_reminder", "supplier")).toBeNull();
  });
  it("demotes on critical reasons and scanner blocks only", () => {
    expect(demotes("wrong_recipient")).toBe(true);
    expect(demotes("scan_blocked")).toBe(true);
    expect(demotes("tone")).toBe(false);
    expect(demotes(null)).toBe(false);
    expect(mostPermissive(["always_ask", "act_then_tell", "ask_if_unsure"])).toBe("act_then_tell");
    expect(mostPermissive([])).toBe("always_ask");
  });
});

const passing: GateEvidence = { samples: 31, lower_bound: "0.9500", critical_errors: 0, last_critical_at: null, golden_pass5: "0.9900" };

describe("gates", () => {
  it("checks samples, lower bound, critical errors and golden set", () => {
    const gate = gateFor("send_reminder", "regular_forwarder")!;
    expect(evaluateGate(gate, passing).passes).toBe(true);
    const r = evaluateGate(gate, { ...passing, samples: 27, critical_errors: 1 });
    expect(r.passes).toBe(false);
    expect(r.checks.filter((c) => !c.ok).map((c) => c.key)).toEqual(["samples", "critical"]);
    expect(r.progress).toBeCloseTo(0.9);
    expect(evaluateGate(null, passing).passes).toBe(false);
  });
  it("refuses raises without evidence, above the gate, or without a gate; lowering is always fine", () => {
    expect(raiseRefusal("send_reminder", "regular_forwarder", "always_ask", "act_then_tell", passing)).toBeNull();
    expect(raiseRefusal("send_reminder", "regular_forwarder", "always_ask", "act_then_tell", null)).toBe("gate_not_met");
    expect(raiseRefusal("send_payment_reminder", "customer", "always_ask", "act_then_tell", { ...passing, samples: 500, lower_bound: "0.99", golden_pass5: "0.999" })).toBe("above_gate");
    expect(raiseRefusal("send_document", "customer", "always_ask", "ask_if_unsure", passing)).toBe("no_gate");
    expect(raiseRefusal("move_money", "bank", "always_ask", "ask_if_unsure", passing)).toBe("never_automatic");
    expect(raiseRefusal("send_reminder", "supplier", "act_then_tell", "always_ask", null)).toBeNull();
    expect(highestAllowed("send_payment_reminder", "customer", { ...passing, samples: 200, lower_bound: "0.99", golden_pass5: "0.999" })).toBe("ask_if_unsure");
    expect(highestAllowed("send_reminder", "supplier", null)).toBe("always_ask");
  });
});

const policyRow = (o: Partial<Policy>): Policy =>
  ({
    id: "pol-1",
    automation: "follow_ups",
    action_type: "send_reminder",
    action_label: "Send a reminder",
    recipient_class: "regular_forwarder",
    recipient_class_label: "Forwarders and logistics partners",
    level: "act_then_tell",
    level_label: "Act, then tell me",
    conditions: { channels: ["email"], nonsense: 1 },
    confidence_threshold: "0.95",
    stats: emptyStats(),
    suggestion: null,
    version: 2,
    updated_at: "2026-11-20T10:00:00Z",
    ...o,
  }) as Policy;

describe("matrix and writes", () => {
  const automations = [
    { key: "follow_ups", name: "Follow-ups", level: "act_then_tell", level_label: "", action_types: [], stats: {} as never, policies: [policyRow({}), policyRow({ id: "pol-2", recipient_class: "supplier", level: "always_ask", suggestion: { direction: "raise", to_level: "ask_if_unsure", message: "m" } })] },
    { key: "live_tracking", name: "Live tracking", level: "always_ask", level_label: "", action_types: [], stats: {} as never, policies: [policyRow({ id: "pol-3", automation: "live_tracking", action_type: "send_message", level: "always_ask", updated_at: "2026-11-25T00:00:00Z" })] },
  ] as never[];

  it("builds action × class cells with locks, gates and proposals", () => {
    const m = buildMatrix(automations, [{ action_type: "send_reminder", recipient_class: "regular_forwarder", evidence: passing } as never]);
    const row = m.rows.find((r) => r.action_type === "send_reminder")!;
    const fwd = row.cells.find((c) => c.recipient_class === "regular_forwarder")!;
    expect(fwd.level).toBe("act_then_tell");
    expect(fwd.gateResult?.passes).toBe(true);
    expect(row.cells.find((c) => c.recipient_class === "supplier")!.suggestion?.policy_id).toBe("pol-2");
    expect(m.automaticCount).toBe(1);
    expect(m.suggestionCount).toBe(1);
    expect(m.rows.find((r) => r.action_type === "move_money")!.never).toBe(true);
    expect(cellLock("send_reminder", "government")).toBe("sensitive_recipient");
    expect(cellLock("send_document", "customer")).toBe("no_gate");
    expect(neverAutomaticList()).toHaveLength(13);
  });

  it("keeps threshold and known conditions when changing a level", () => {
    const w = toPolicyWrite(policyRow({}), { level: "ask_if_unsure" });
    expect(w).toEqual({ action_type: "send_reminder", recipient_class: "regular_forwarder", level: "ask_if_unsure", confidence_threshold: "0.95", conditions: { channels: ["email"] } });
    expect(conditionsOf({ conditions: { party_ids: ["a"], x: 1, currency: null } })).toEqual({ party_ids: ["a"] });
  });

  it("updates one policy and the automation's headline level", () => {
    const next = withPolicyLevel(automations as never, "pol-1", "always_ask");
    expect(next[0].level).toBe("always_ask");
    expect(next[0].policies[0].level_label).toBe("Always ask");
    expect(findPolicy(next, "pol-3")?.automation).toBe("live_tracking");
    expect(findPolicy(next, "missing")).toBeNull();
  });
});

describe("the 409's missing lines", () => {
  it("reads the backend's wording into items", () => {
    expect(parseMissing("samples: 12 of 50")).toEqual({ kind: "samples", more: 38 });
    expect(parseMissing("lower_bound: 0.8100 < 0.95")).toEqual({ kind: "lower_bound", actual: 81, need: 95 });
    expect(parseMissing("critical_errors: 2 in the last 200")).toEqual({ kind: "critical_errors", count: 2 });
    expect(parseMissing("golden_pass5: not run (needs 0.95)")).toEqual({ kind: "golden_not_run", need: 95 });
    expect(parseMissing("golden_pass5: 0.90 < 0.95")).toEqual({ kind: "golden", actual: 90, need: 95 });
    expect(parseMissing("max_auto_per_day: 80 above 50")).toEqual({ kind: "max_auto_per_day", actual: 80, need: 50 });
    expect(parseMissing("gate: none for this action and recipient class")).toEqual({ kind: "no_gate" });
    expect(parseMissing("lower_bound: 0.9460 < 0.95")).toEqual({ kind: "lower_bound", actual: 94.6, need: 95 });
    expect(parseMissing("level: act_then_tell only after ask_if_unsure")).toEqual({ kind: "level_after_ask_if_unsure" });
    expect(parseMissing("level: act_then_tell above ask_if_unsure")).toEqual({ kind: "level_above" });
    expect(parseMissing("something new")).toEqual({ kind: "raw", text: "something new" });
  });
  it("takes them from a problem's details, tolerating none", () => {
    expect(missingFrom({ missing: ["samples: 1 of 2", 5] })).toEqual([{ kind: "samples", more: 1 }]);
    expect(missingFrom(null)).toEqual([]);
  });
});
