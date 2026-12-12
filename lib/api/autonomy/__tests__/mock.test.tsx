import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError, setApiMode } from "@/lib/api/core";
import { callOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import ai from "@/messages/en/ai.json";
import { ACTION_TYPES, APPROVAL_STATUSES, AUTOMATION_KEYS, DESK_KEYS, LEVEL_LADDER, RECIPIENT_CLASSES, REJECT_REASON_CODES, ROUTE_REASONS } from "../catalogue";
import { ACTION_LABELS, RECIPIENT_CLASS_LABELS, RISK_FLAG_LABELS, ROUTE_REASON_LABELS } from "../labels";
import { autonomyApi, autonomyKeys, resetAutonomyMock, setMockEvidence, useAcceptSuggestion, useAccuracy, useAiSettings, useReviewSample, useSaveAiSettings, useShadowSamples } from "../index";
import { POLICY_IDS } from "../mock/fixtures";
import { listPolicyRows, recordPolicyDecision } from "../mock/state";
import { useAutomations } from "@/lib/api/automations";

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

async function refusal(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected a refusal");
}

beforeEach(() => {
  resetAutonomyMock();
  setApiMode("mock");
  setCurrentDemo(null);
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

describe("ai message catalogue", () => {
  it("has a label for every enum the AI layer shows", () => {
    for (const a of ACTION_TYPES) expect(ai.actions[a]).toBe(ACTION_LABELS[a]);
    for (const r of RECIPIENT_CLASSES) expect(ai.recipientClasses[r]).toBe(RECIPIENT_CLASS_LABELS[r]);
    for (const r of ROUTE_REASONS) expect(ai.routeReasons[r]).toBe(ROUTE_REASON_LABELS[r]);
    for (const l of LEVEL_LADDER) expect(ai.levels[l]).toBeTruthy();
    for (const s of APPROVAL_STATUSES) expect(ai.statuses[s]).toBeTruthy();
    for (const k of AUTOMATION_KEYS) expect(ai.automationNames[k]).toBeTruthy();
    for (const d of DESK_KEYS) expect(ai.deskNames[d]).toBeTruthy();
    for (const c of REJECT_REASON_CODES) expect(ai.approvals.reasonCodes[c]).toBeTruthy();
    for (const k of Object.keys(RISK_FLAG_LABELS)) expect((ai.risks as Record<string, string>)[k]).toBe(RISK_FLAG_LABELS[k]);
  });
  it("never says agent", () => {
    // Values only: contract-named keys (`verify_agent_endpoint`, `external_agents`) legitimately contain the word.
    const values: string[] = [];
    JSON.stringify(ai, (_k, v) => (typeof v === "string" ? (values.push(v), v) : v));
    expect(values.join("\n").toLowerCase()).not.toContain("agent");
  });
});

describe("autonomy mock: policy writes", () => {
  it("lowers a level and keeps the rest", async () => {
    const p = await autonomyApi.setPolicy("follow_ups", { action_type: "send_reminder", recipient_class: "regular_forwarder", level: "always_ask", conditions: { channels: ["email"] } });
    expect(p.level).toBe("always_ask");
    expect(p.version).toBe(5);
  });

  it("raises only when the gate passes (409 autonomy_gate_not_met otherwise)", async () => {
    const e = await refusal(autonomyApi.setPolicy("follow_ups", { action_type: "send_reminder", recipient_class: "supplier", level: "act_then_tell" }));
    expect(e.status).toBe(409);
    expect(e.code).toBe("autonomy_gate_not_met");
    expect(e.problem.details?.reason).toBe("gate_not_met");
    expect((e.problem.details?.missing as string[]).length).toBeGreaterThan(0);
    const ok = await autonomyApi.setPolicy("follow_ups", { action_type: "send_reminder", recipient_class: "other", level: "ask_if_unsure" });
    expect(ok.level).toBe("ask_if_unsure");
    setMockEvidence("send_reminder", "supplier", { samples: 60, lower_bound: "0.9700", critical_errors: 0, last_critical_at: null, golden_pass5: "0.9950" });
    expect((await autonomyApi.setPolicy("follow_ups", { action_type: "send_reminder", recipient_class: "supplier", level: "act_then_tell" })).level).toBe("act_then_tell");
  });

  it("refuses never-automatic, actions outside the automation, no gate, and other roles", async () => {
    expect((await refusal(autonomyApi.setPolicy("collections", { action_type: "government_filing", recipient_class: "government", level: "ask_if_unsure" }))).code).toBe("policy_not_allowed");
    expect((await refusal(autonomyApi.setPolicy("follow_ups", { action_type: "move_money", recipient_class: "bank", level: "always_ask" }))).code).toBe("action_not_in_automation");
    expect((await refusal(autonomyApi.setPolicy("document_drafting", { action_type: "send_document", recipient_class: "customer", level: "ask_if_unsure" }))).problem.details?.reason).toBe("no_gate");
    setCurrentDemo("demo_ops");
    expect((await refusal(autonomyApi.setPolicy("follow_ups", { action_type: "send_reminder", recipient_class: "other", level: "always_ask" }))).kind).toBe("forbidden");
  });

  it("creates the exact policy on a first decision and counts streaks", () => {
    const before = listPolicyRows().length;
    recordPolicyDecision("freight_quotes", "send_message", "supplier", "approve_as_is");
    expect(listPolicyRows()).toHaveLength(before + 1);
    expect(recordPolicyDecision("purser", "send_message", "customer", "approve_as_is")).toBeNull();
  });

  it("serves suggestions raises first, with the backend's wording", async () => {
    const s = await autonomyApi.suggestions();
    expect(s.map((x) => x.direction)).toEqual([...s.map((x) => x.direction)].sort((a, b) => Number(a !== "raise") - Number(b !== "raise")));
    const supplier = s.find((x) => x.policy_id === POLICY_IDS.remindersSuppliers)!;
    expect(supplier).toMatchObject({ direction: "raise", to_level: "act_then_tell", consecutive_approved_as_is: 23 });
    expect(supplier.message).toBe('You approved the last 23 without changes. Let it run as "Act, then tell me"?');
    expect(s.find((x) => x.policy_id === POLICY_IDS.paymentReminders)?.direction).toBe("lower");
    expect(await callOp("list_autonomy_suggestions")).toHaveLength(s.length);
  });

  it("reports readiness rows with gates and evidence", async () => {
    const r = await autonomyApi.readiness("follow_ups");
    const fwd = r.rows.find((x) => x.action_type === "send_reminder" && x.recipient_class === "regular_forwarder")!;
    expect(fwd.gate?.minSamples).toBe(30);
    expect(fwd.evidence.samples).toBe(221);
    expect(r.rows.every((x) => x.action_type === "send_reminder" || x.action_type === "send_message")).toBe(true);
    expect((await autonomyApi.readiness("purser")).rows).toEqual([]);
  });

  it("serves every backend job with intervals", async () => {
    const a = await autonomyApi.accuracy();
    expect(a.jobs.map((j) => j.job).sort()).toEqual(["buyer_updates", "document_reading", "follow_ups", "freight_quote_reading", "intake_intent", "intake_linking", "payment_matching"]);
    expect(a.date_from < a.date_to).toBe(true);
    const fu = a.jobs.find((j) => j.job === "follow_ups")!;
    expect(fu.match_rate.n).toBe(fu.match_rate.successes + (fu.verdicts.partial + fu.verdicts.miss + fu.verdicts.false_positive));
    expect(fu.match_rate.lower).toBeLessThan(fu.match_rate.value!);
    expect(fu.match_rate.value!).toBeLessThan(fu.match_rate.upper);
    expect(a.jobs.find((j) => j.job === "document_reading")?.field_accuracy?.n).toBeGreaterThan(0);
    expect(a.jobs.find((j) => j.job === "buyer_updates")?.match_rate).toMatchObject({ n: 0, value: null });
    expect(await callOp("get_accuracy")).toEqual(a);
  });

  it("filters samples by verdict and critical errors and records reviews", async () => {
    const all = await autonomyApi.samples("follow_ups");
    const misses = await autonomyApi.samples("document_reading", { verdict: "miss" });
    expect(misses.items.length).toBeGreaterThan(0);
    expect(misses.items.every((s) => s.match?.verdict === "miss")).toBe(true);
    const pending = await autonomyApi.samples("follow_ups", { verdict: "pending" });
    expect(pending.items.length).toBeGreaterThan(0);
    expect(pending.items.length).toBeLessThan(all.items.length);
    expect(pending.items.every((s) => s.status === "pending" && s.match === null)).toBe(true);
    const critical = await autonomyApi.samples("document_reading", { critical: true });
    expect(critical.items.length).toBeGreaterThan(0);
    expect(critical.items.every((s) => s.match?.critical_error)).toBe(true);
    const r = await autonomyApi.reviewSample(misses.items[0].id, { note: "The person was right." });
    expect(r.reviewed).toBe(true);
    expect(r.review_note).toBe("The person was right.");
    expect(r.reviewed_at).toBeTruthy();
    expect((await autonomyApi.samples("document_reading", { verdict: "miss" })).items.find((s) => s.id === r.id)?.reviewed).toBe(true);
    expect((await autonomyApi.samples("document_reading", { reviewed: true })).items.map((s) => s.id)).toEqual([r.id]);
    expect((await autonomyApi.samples("document_reading", { reviewed: false })).items.some((s) => s.id === r.id)).toBe(false);
    expect((await refusal(autonomyApi.reviewSample(pending.items[0].id, { note: "x" }))).status).toBe(409);
    const fresh = all.items.find((s) => s.status === "compared" && !s.reviewed)!.id;
    expect((await refusal(autonomyApi.reviewSample(fresh, { note: "" }))).status).toBe(422);
    expect((await autonomyApi.reviewSample(fresh, { note: "  " })).reviewed).toBe(true); // the backend has minLength 1 and does not trim
    setCurrentDemo("demo_viewer");
    expect((await refusal(autonomyApi.reviewSample(misses.items[0].id, { note: "x" }))).status).toBe(403);
    expect(await callOp("list_accuracy_samples", { path: { job: "follow_ups" }, query: { verdict: "pending" } })).toEqual(pending);
  });

  it("saves AI settings with If-Match (412 when stale) and validates them", async () => {
    const s = await autonomyApi.settings();
    const saved = await autonomyApi.saveSettings({ daily_auto_cap: 50, anomaly_hold: true, digest: "weekly", desk_case_budget_usd: "0.75" }, { ifMatch: `W/"${s.version}"` });
    expect(saved.version).toBe(s.version + 1);
    expect((await refusal(autonomyApi.saveSettings({ daily_auto_cap: 50, anomaly_hold: true, digest: "weekly", desk_case_budget_usd: "0.75" }, { ifMatch: `W/"${s.version}"` }))).kind).toBe("precondition_failed");
    const bad = await refusal(autonomyApi.saveSettings({ daily_auto_cap: -1, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "abc" }, {}));
    expect(Object.keys(bad.fieldErrors).sort()).toEqual(["daily_auto_cap", "desk_case_budget_usd"]);
    expect(Object.keys((await refusal(autonomyApi.saveSettings({ daily_auto_cap: 0, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.75" }, {}))).fieldErrors)).toEqual(["daily_auto_cap"]);
    expect(Object.keys((await refusal(autonomyApi.saveSettings({ daily_auto_cap: 1001, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.40" }, {}))).fieldErrors).sort()).toEqual(["daily_auto_cap", "desk_case_budget_usd"]);
  });
});

describe("autonomy hooks", () => {
  it("accepting a proposal applies it optimistically and keeps conditions", async () => {
    const { client, wrapper } = setup();
    const { result } = renderHook(() => ({ automations: useAutomations(), accept: useAcceptSuggestion() }), { wrapper });
    await waitFor(() => expect(result.current.automations.data).toBeDefined());
    const suggestion = (await autonomyApi.suggestions()).find((s) => s.policy_id === POLICY_IDS.remindersOther)!;
    await act(() => result.current.accept.mutateAsync({ suggestion }));
    const fu = client.getQueryData<{ key: string; policies: { id: string; level: string }[] }[]>(autonomyKeys.automationList())!;
    await waitFor(() => expect(fu.find((a) => a.key === "follow_ups")!.policies.find((p) => p.id === POLICY_IDS.remindersOther)!.level).toBe("ask_if_unsure"));
  });

  it("a refused proposal rolls back and comes back to the list", async () => {
    const { client, wrapper } = setup();
    const { result } = renderHook(() => ({ automations: useAutomations(), accept: useAcceptSuggestion() }), { wrapper });
    await waitFor(() => expect(result.current.automations.data).toBeDefined());
    const all = await autonomyApi.suggestions();
    client.setQueryData(autonomyKeys.suggestions(), all);
    const supplier = all.find((s) => s.policy_id === POLICY_IDS.remindersSuppliers)!;
    await act(async () => {
      await expect(result.current.accept.mutateAsync({ suggestion: supplier })).rejects.toBeInstanceOf(ApiError);
    });
    expect(client.getQueryData<unknown[]>(autonomyKeys.suggestions())).toHaveLength(all.length);
  });

  it("loads accuracy, samples, settings and saves with the loaded version", async () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ acc: useAccuracy(), samples: useShadowSamples("document_reading"), settings: useAiSettings(), save: useSaveAiSettings(), review: useReviewSample() }), { wrapper });
    await waitFor(() => expect(result.current.acc.data && result.current.settings.data && result.current.samples.items.length).toBeTruthy());
    const v = result.current.settings.data!.version;
    await act(() => result.current.save.mutateAsync({ body: { daily_auto_cap: 80, anomaly_hold: false, digest: "daily", desk_case_budget_usd: "0.50" }, version: v }));
    await waitFor(() => expect(result.current.settings.data?.daily_auto_cap).toBe(80));
    const id = result.current.samples.items.find((s) => s.status === "compared")!.id;
    await act(() => result.current.review.mutateAsync({ id, note: "Checked." }));
    await waitFor(() => expect(result.current.samples.items.find((s) => s.id === id)?.reviewed).toBe(true));
  });
});
