/** Desks overview, mode switch, desk turns and next steps on the contract's operations (ticket #47, AI-DSK / AI-10). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { desksApi } from "../index";
import { toDeskRead } from "../http";
import { caseRead } from "./case-fixture";
import { summary } from "./desk-fixture";

type Call = { url: string; method: string; body: unknown };
function stubFetch(respond: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      return new Response(JSON.stringify(respond(call)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}
const at = (c: Call) => {
  const u = new URL(c.url, "http://x");
  return `${c.method} ${u.pathname.replace("/api/v1", "")}${u.search}`;
};

const stepsBody = {
  subject_type: "shipment", subject_id: "s1", ai_planning: true, generated_at: "2026-12-08T10:00:00Z",
  items: [
    { key: "bl_draft", title: "BL draft not received", state: "waiting_for_you", deadline: "2026-12-09T18:00:00Z", depends_on: [], desk: "documentation", desk_name: "Documentation desk", approval_id: "a1", task_id: null, scheduled_for: null, done_at: null, next_action: { candidate_id: "c1", kind: "propose_approval", label: "Ask the carrier" }, proposed_by_desk: true, decided_by_name: null, priority: 10, provenance: "deterministic", provenance_label: "Rule", state_label: "Waiting for you", waiting_on: null },
    { key: "si_filed", title: "Shipping instructions filed", state: "open", deadline: null, depends_on: ["bl_draft"], desk: "documentation", desk_name: "Documentation desk", approval_id: null, task_id: null, scheduled_for: null, done_at: null, next_action: null, proposed_by_desk: false, decided_by_name: null, priority: 20, provenance: "deterministic", provenance_label: "Rule", state_label: "Open", waiting_on: null },
  ],
};

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("desks on the contract (#47)", () => {
  it("ac1_list_desks_maps_summary_rows", async () => {
    const calls = stubFetch(() => [summary(), summary({ key: "sales", available: false, mode: "off", accuracy: { value: 0.9, n: 20, lower: 0.7, upper: 0.97 } })]);
    const rows = await desksApi.desks();
    expect(calls.map(at)).toEqual(["GET /desks"]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ key: "logistics", feature_key: "logistics_desk", available: true, mode: "on", open_cases: 3, waiting_for_you: 2, done_7d: 9, spent_usd_month: "1.50", accuracy: null, jobs: ["booking_followup"] });
    expect(rows[1]).toMatchObject({ available: false, mode: "off", accuracy: { value: 0.9, n: 20 } });
    expect(toDeskRead({} as never).jobs).toEqual([]);
  });

  it("ac3_set_mode_puts_mode_only", async () => {
    const calls = stubFetch(() => ({ features: [] }));
    await expect(desksApi.setMode("logistics", "on")).resolves.toBeUndefined();
    expect(calls.map(at)).toEqual(["PUT /ai/features/logistics_desk"]);
    expect(calls[0].body).toEqual({ mode: "on" });
  });

  it("ac4_desk_turns_op_and_mapping", async () => {
    const calls = stubFetch(() => ({
      items: [{ id: "t1", case_id: "c1", desk: "logistics", trigger: "timer", trigger_label: "Timer", status: "completed", started_at: "2026-12-08T09:00:00Z", finished_at: "2026-12-08T09:00:02Z", items_count: 2, selections: [], selection: { note: "n" }, used_model: false, ai_run_id: null, cost_usd: "0" }],
      next_cursor: "n2",
    }));
    const page = await desksApi.deskTurns("logistics", { limit: 20 });
    expect(calls.map(at)).toEqual(["GET /desks/logistics/turns?limit=20"]);
    expect(page.next_cursor).toBe("n2");
    expect(page.items[0]).toMatchObject({ id: "t1", case_id: "c1", subject_ref: "", trigger: { kind: "timer", label: "Timer" }, note: "n" });
  });

  it("ac5_next_steps_three_ops_and_mapping", async () => {
    const calls = stubFetch(() => stepsBody);
    const ns = await desksApi.nextSteps("shipment", "s1");
    await desksApi.nextSteps("invoice", "i1", "collections");
    await desksApi.nextSteps("requirement", "r1");
    expect(calls.map(at)).toEqual(["GET /shipments/s1/next-steps", "GET /invoices/i1/next-steps?desk=collections", "GET /orders/requirements/r1/next-steps"]);
    expect(ns.ai_planning).toBe(true);
    expect(ns.items[0]).toMatchObject({ id: "documentation:bl_draft", code: "bl_draft", due_at: "2026-12-09T18:00:00Z", desk: "documentation", approval_id: "a1", next_action: { kind: "propose_approval", label: "Ask the carrier" } });
    expect(ns.items[1]).toMatchObject({ id: "documentation:si_filed", depends_on: ["documentation:bl_draft"] });
  });

  it("ac8_only_the_accuracy_marker_remains", () => {
    const dir = join(__dirname, "..");
    expect((readFileSync(join(dir, "http.ts"), "utf8").match(/\/\/ MOCK:/g) ?? []).length).toBe(1);
    expect(readFileSync(join(dir, "api.ts"), "utf8")).not.toContain("// MOCK:");
    expect(readFileSync(join(dir, "types.ts"), "utf8")).not.toContain("// MOCK:");
    expect(caseRead().id).toBeTruthy();
  });
});
