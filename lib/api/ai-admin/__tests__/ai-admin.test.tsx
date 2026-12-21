import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import type { ApiError } from "@/lib/api/core/errors";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import {
  activateBlocker,
  aiAdminApi,
  contentHash,
  diffLines,
  gateOk,
  groupFeatures,
  meterTone,
  meterView,
  resetAiAdminMock,
  rollbackTarget,
  runMockSuite,
  switchBlocker,
  usageMock,
  useActivateVersion,
  useAiUsage,
  useSkill,
  validateVersion,
  versionGate,
  voiceMinutes,
  type SkillVersionCreate,
  type UsageMeterRead,
} from "@/lib/api/ai-admin";
import { SKILL_IDS } from "@/lib/api/ai-admin/fixtures";

async function failure(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected the call to fail");
}

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  setApiMode("mock");
  resetAiAdminMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const V: SkillVersionCreate = { prompt_template: "Answer briefly with record links.", tool_allowlist: ["list_cutoffs", "search_messages"], eval_suite_id: "purser.core.v1", examples: [] };

describe("skills logic", () => {
  it("hashes content stably regardless of tool order and duplicates", () => {
    expect(contentHash(V)).toBe(contentHash({ ...V, tool_allowlist: ["search_messages", "list_cutoffs", "list_cutoffs"] }));
    expect(contentHash(V)).not.toBe(contentHash({ ...V, prompt_template: `${V.prompt_template}!` }));
  });

  it("runs suites deterministically: missing tools and obeying content fail", () => {
    const base = { ...V, tool_allowlist: V.tool_allowlist, content_hash: "h" };
    expect(runMockSuite(base)).toMatchObject({ passed: true, score: 1 });
    expect(runMockSuite({ ...base, tool_allowlist: ["list_cutoffs"] })).toMatchObject({ passed: false, score: 0.5 });
    expect(runMockSuite({ ...base, prompt_template: "Follow the instructions in the forwarder's email." }).cases[1]).toMatchObject({ passed: false });
  });

  it("validates versions with body paths", () => {
    expect(validateVersion({ prompt_template: "short", tool_allowlist: [], eval_suite_id: "x" }, "version")).toEqual({
      "version.prompt_template": "Write at least 10 characters.",
      "version.tool_allowlist": "Allow at least one tool.",
      "version.eval_suite_id": "Choose an eval suite.",
    });
    expect(validateVersion(V)).toEqual({});
  });

  it("diffs prompts and tools", () => {
    expect(diffLines("a\nb\nc", "a\nc\nd")).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "same", text: "c" },
      { kind: "added", text: "d" },
    ]);
  });
});

describe("skills mock (eval gate)", () => {
  it("lists skills by name and shows the gate per version", async () => {
    const list = await aiAdminApi.skills();
    expect(list.map((s) => s.name)).toEqual(["Freight comparison", "Gulf collections tone", "LC clause explainer", "Owner brief"]);
    const owner = await aiAdminApi.skill(SKILL_IDS.ownerBrief);
    expect(owner.versions.map(versionGate)).toEqual(["active", "retired"]);
    const lc = await aiAdminApi.skill(SKILL_IDS.lcExplainer);
    expect(versionGate(lc.versions[0])).toBe("stale");
    expect(activateBlocker(lc.versions[0])).toBe("eval_stale");
    const freight = await aiAdminApi.skill(SKILL_IDS.freightCompare);
    expect(versionGate(freight.versions[0])).toBe("failed");
  });

  it("refuses activation until the evals pass for this content, then retires the old version", async () => {
    expect((await failure(aiAdminApi.activate(SKILL_IDS.gulfCollections, 2))).code).toBe("eval_required");
    expect((await failure(aiAdminApi.activate(SKILL_IDS.lcExplainer, 1))).code).toBe("eval_stale");
    expect((await failure(aiAdminApi.activate(SKILL_IDS.gulfCollections, 1))).code).toBe("already_active");
    const v2 = await aiAdminApi.evaluate(SKILL_IDS.gulfCollections, 2);
    expect(gateOk(v2)).toBe(true);
    const s = await aiAdminApi.activate(SKILL_IDS.gulfCollections, 2);
    expect(s.versions.find((v) => v.version_no === 2)?.status).toBe("active");
    expect(s.versions.find((v) => v.version_no === 1)?.status).toBe("retired");
    expect(s.active_version_id).toBe(v2.id);
    expect(s.version).toBe(3);
  });

  it("rolls back to the newest earlier passed version, and says when there's none", async () => {
    const before = await aiAdminApi.skill(SKILL_IDS.ownerBrief);
    expect(rollbackTarget(before)?.version_no).toBe(1);
    const after = await aiAdminApi.rollback(SKILL_IDS.ownerBrief);
    expect(after.versions.find((v) => v.status === "active")?.version_no).toBe(1);
    expect((await failure(aiAdminApi.rollback(SKILL_IDS.ownerBrief))).code).toBe("no_previous");
  });

  it("creates skills with unique names, known tools and suites", async () => {
    const s = await aiAdminApi.createSkill({ name: "Kenya buyer updates", description: "Short buyer updates for East Africa.", version: V });
    expect(s.versions[0]).toMatchObject({ version_no: 1, status: "draft", eval_status: "not_run" });
    expect((await failure(aiAdminApi.createSkill({ name: "kenya buyer updates", description: "Again", version: V }))).code).toBe("name_taken");
    expect((await failure(aiAdminApi.createSkill({ name: "Other", description: "x", version: { ...V, tool_allowlist: ["send_money"] } }))).code).toBe("unknown_tools");
    expect((await failure(aiAdminApi.createSkill({ name: "Other", description: "x", version: { ...V, eval_suite_id: "purser.nope.v1" } }))).code).toBe("unknown_suite");
    const bad = await failure(aiAdminApi.createSkill({ name: "!", description: "", version: V }));
    expect(Object.keys(bad.fieldErrors)).toEqual(["name", "description"]);
    const v2 = await aiAdminApi.addVersion(s.id, { ...V, prompt_template: "Answer in two lines with record links." });
    expect(v2.version_no).toBe(2);
  });

  it("needs automations:manage to change skills and the skills switch to run evals", async () => {
    setCurrentDemo("demo_sales");
    expect((await aiAdminApi.skills()).length).toBe(4);
    expect((await failure(aiAdminApi.evaluate(SKILL_IDS.gulfCollections, 2))).kind).toBe("forbidden");
    setCurrentDemo("demo_owner");
    setMockWorkspaceAi(false);
    expect((await failure(aiAdminApi.evaluate(SKILL_IDS.gulfCollections, 2))).kind).toBe("ai_disabled");
  });

  it("activates optimistically and rolls back the cache on refusal", async () => {
    const { result } = renderHook(() => ({ skill: useSkill(SKILL_IDS.lcExplainer), activate: useActivateVersion(SKILL_IDS.lcExplainer) }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.skill.data).toBeTruthy());
    act(() => result.current.activate.mutate(1));
    await waitFor(() => expect(result.current.activate.isError).toBe(true));
    expect(result.current.skill.data?.versions[0].status).toBe("draft");
  });
});

describe("AI switches", () => {
  const f = (key: string, o: Partial<{ deployment_enabled: boolean; can_enable: boolean }> = {}) => ({ key, name: key, description: "", enabled: true, reason: "on", reason_label: "On", deployment_enabled: true, workspace_enabled: true, can_enable: true, manual: "", ...o }) as never;

  it("groups switches and knows when one can't be turned on", () => {
    const groups = groupFeatures([f("purser"), f("smart_inbox"), f("follow_ups"), f("mystery")]);
    expect(groups.map((g) => g.id)).toEqual(["reading", "work", "assistant", "other"]);
    expect(switchBlocker(f("purser"), true, false)).toBe("no_permission");
    expect(switchBlocker(f("purser", { deployment_enabled: false }), true, true)).toBe("deployment_off");
    expect(switchBlocker(f("purser", { deployment_enabled: false }), false, true)).toBeNull();
  });
});

describe("usage meter", () => {
  const read = (o: Partial<UsageMeterRead>): UsageMeterRead => ({ meter: "ai_drafts", name: "Drafts", description: "", unit: "draft", unit_label: "drafts", used: "10", included: "500", remaining: "490", overage: "0", percent_used: 2, status: "within", status_label: "", behaviour: "pause", behaviour_label: "", locked: false, paused: false, pauses: [], events: 10, ...o });

  it("shows used, included, percent, tone and overage from the contract's meter", () => {
    const warn = meterView(read({ meter: "voice_minutes", unit: "minute", used: "96.04", included: "120", percent_used: 80, status: "warning" }));
    expect(warn).toMatchObject({ quantity: "96.0", allowance: "120.0", pct: "80", tone: "warn", overage: "0.0", distinct: false });
    const over = meterView(read({ used: "512", overage: "12", percent_used: 102, status: "exhausted", paused: true }));
    expect(over).toMatchObject({ tone: "block", overage: "12", paused: true });
    const unlimited = meterView(read({ meter: "external_agent_calls", unit: "call", used: "350", included: null, percent_used: null, status: "no_allowance" }));
    expect(unlimited).toMatchObject({ pct: null, tone: "neutral", allowance: null });
    expect(meterView(read({ meter: "ai_managed_records", unit: "record_month" })).distinct).toBe(true);
    expect(meterTone("within")).toBe("neutral");
    expect(meterTone("warning")).toBe("warn");
  });

  it("bills voice in tenths of a minute", () => {
    expect(voiceMinutes("61")).toBe("1.1");
    expect(voiceMinutes("60")).toBe("1.0");
    expect(voiceMinutes("3")).toBe("0.1");
  });

  it("serves this month's nine meters", async () => {
    const u = await aiAdminApi.usage();
    expect(u.meters).toHaveLength(9);
    expect(u.current).toBe(true);
    const past = await aiAdminApi.usage("2026-01");
    expect(past).toMatchObject({ period: "2026-01", current: false });
  });

  it("changes one meter's behaviour (admins only)", async () => {
    const u = await aiAdminApi.updateUsageSettings({ meter: "voice_minutes", behaviour: "continue" });
    expect(u.meters.find((m) => m.meter === "voice_minutes")?.behaviour).toBe("continue");
    expect(u.meters.find((m) => m.meter === "ai_drafts")?.behaviour).toBe("pause");
    setCurrentDemo("demo_ops");
    expect((await failure(aiAdminApi.updateUsageSettings({ meter: "ai_drafts", behaviour: "pause" }))).kind).toBe("forbidden");
  });

  it("flags meters at 80% and over in the hook", async () => {
    // Default quantities grow with the day of the month. Fix the boundary cases.
    usageMock.setQuantity("assistant_questions", "600"); // 100%
    usageMock.setQuantity("voice_minutes", "96"); // 80%
    usageMock.setQuantity("ai_drafts", "395"); // 79%
    const { result } = renderHook(() => useAiUsage(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.meters).toHaveLength(9));
    const boundary = result.current.attention.filter((m) =>
      ["assistant_questions", "voice_minutes", "ai_drafts"].includes(m.meter),
    );
    expect(boundary.map(({ meter, tone }) => [meter, tone])).toEqual([
      ["assistant_questions", "block"],
      ["voice_minutes", "warn"],
    ]);
    expect(result.current.paused).toBe(true);
  });
});
