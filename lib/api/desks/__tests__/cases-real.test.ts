/** Desk cases on the contract's operations (ticket #46, AI-03 / AI-11). */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { caseRead, ID } from "./case-fixture";
import { desksApi, useDeskCase, usePauseCase, useResumeCase, useWakeCase } from "../index";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
function stubFetch(respond: (c: Call) => Response | unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), headers: Object.fromEntries(new Headers(init?.headers).entries()), body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const r = respond(call);
      return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}
const problem = (status: number, code: string, detail: string) => new Response(JSON.stringify({ title: detail, status, detail, code }), { status, headers: { "content-type": "application/problem+json" } });

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return function W({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: qc }, children);
  };
}

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("desk cases on the contract (#46)", () => {
  it("ac1_the_six_operations_are_generated_ops_and_no_case_markers_remain", async () => {
    const src = readFileSync(join(__dirname, "../http.ts"), "utf8");
    for (const op of ["list_desk_cases", "get_desk_case", "list_desk_case_turns", "pause_desk_case", "resume_desk_case", "wake_desk_case"]) expect(src).toContain(`"${op}"`);
    expect(src).not.toMatch(/MOCK: .*desk-cases/);
    const calls = stubFetch((c) => (c.url.includes("/turns") ? { items: [], next_cursor: null } : c.url.endsWith("/wake") ? { case_id: ID, wake_at: "2026-12-04T10:00:00Z" } : c.url.includes("?") || c.url.endsWith("/desk-cases") ? { items: [caseRead()], next_cursor: null } : caseRead()));
    await desksApi.cases({ desk: "logistics" });
    await desksApi.getCase(ID);
    await desksApi.caseTurns(ID);
    await desksApi.pause(ID, { ifMatch: 'W/"7"' });
    await desksApi.resume(ID, { ifMatch: 'W/"7"' });
    await desksApi.wake(ID);
    expect(calls.map((c) => `${c.method} ${new URL(c.url, "http://x").pathname.replace("/api/v1", "")}`)).toEqual([
      "GET /desk-cases", `GET /desk-cases/${ID}`, `GET /desk-cases/${ID}/turns`, `POST /desk-cases/${ID}/pause`, `POST /desk-cases/${ID}/resume`, `POST /desk-cases/${ID}/wake`,
    ]);
  });

  it("maps the backend's names to the screen's: steps, done steps, hidden links, refs", async () => {
    stubFetch(() => caseRead());
    const c = await desksApi.getCase(ID);
    expect(c).toMatchObject({ subject_ref: "EXP-0418", subject_label: "", turns_today: 4, turns_per_day: 12, version: 7 });
    expect(c.open_items.map((i) => [i.id, i.state])).toEqual([["si_due", "waiting_for_you"], ["booking", "done"]]);
    expect(c.open_items[0]).toMatchObject({ approval_id: "c2d8", next_action: { kind: "propose_approval", label: "Send the SI" } });
    expect(c.open_items[1]).toMatchObject({ decided_by_name: "Priya Shah", proposed_by_desk: true });
    expect(c.links.map((l) => l.ref)).toEqual(["SO-0012", null]);
  });

  it("maps a turn's flat selections and outcome words", async () => {
    stubFetch(() => ({
      items: [{
        id: "t1", case_id: ID, desk: "logistics", seq: 1, trigger: "person", trigger_label: "Run now by Asha", status: "completed", status_label: "Completed", status_reason: null, reason_label: null, snapshot_hash: null,
        record_versions: [], items: [], candidates: [], selection: { note: "Chose the SI", note_label: null, selected: [], source: "model" }, results: [], ai_run_id: "r1", cost_usd: "0.0100",
        started_at: "2026-12-04T09:00:00Z", finished_at: "2026-12-04T09:00:03Z", items_count: 2, used_model: true,
        selections: [{ candidate_id: "si_due:propose_approval:3fa1b2c4d5e6", item_key: "si_due", kind: "propose_approval", label: "Send the SI", reason_code: "default_order", defer_until: null, outcome: "proposed", outcome_label: "Sent to Approvals", approval_id: "c2d8", task_id: null }],
      }],
      next_cursor: null,
    }));
    const page = await desksApi.caseTurns(ID);
    expect(page.items[0]).toMatchObject({ trigger: { kind: "person", label: "Run now by Asha" }, items_count: 2, used_model: true, note: "Chose the SI", mode: "on" });
    expect(page.items[0].selections[0]).toMatchObject({ kind: "propose_approval", result: "proposed", approval_id: "c2d8" });
  });

  it("ac2_pause_and_resume_send_if_match_and_an_idempotency_key", async () => {
    const calls = stubFetch(() => caseRead({ status: "paused", paused_by_name: "Priya Shah", version: 8 }));
    const { result } = renderHook(() => ({ p: usePauseCase(), r: useResumeCase() }), { wrapper: wrapper() });
    await act(() => result.current.p.mutateAsync({ id: ID, version: 7 } as never));
    await act(() => result.current.r.mutateAsync({ id: ID, version: 8 } as never));
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts[0].headers["if-match"]).toBe('W/"7"');
    expect(posts[1].headers["if-match"]).toBe('W/"8"');
    expect(posts[0].headers["idempotency-key"]).toBeTruthy();
  });

  it("ac2_a_412_surfaces_as_a_conflict_and_refetches_the_case", async () => {
    let gets = 0;
    const calls = stubFetch((c) => {
      if (c.method === "POST") return problem(412, "precondition_failed", "stale");
      gets++;
      return caseRead();
    });
    const { result } = renderHook(() => ({ q: useDeskCase(ID), p: usePauseCase() }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.q.data).toBeDefined());
    const before = gets;
    let err: unknown;
    await act(async () => {
      await result.current.p.mutateAsync(result.current.q.data!).catch((e) => (err = e));
    });
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).kind).toBe("precondition_failed");
    await waitFor(() => expect(gets).toBeGreaterThan(before));
    expect(calls.some((c) => c.method === "POST")).toBe(true);
  });

  it("ac3_waking_a_disabled_desk_is_the_ai_off_kind_not_a_server_error", async () => {
    stubFetch(() => problem(409, "ai_feature_disabled", "off"));
    const { result } = renderHook(() => useWakeCase(), { wrapper: wrapper() });
    let err: unknown;
    await act(async () => {
      await result.current.mutateAsync(ID).catch((e) => (err = e));
    });
    expect((err as ApiError).kind).toBe("ai_disabled");
  });
});
