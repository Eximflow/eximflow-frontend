/** Report schedules on the real API (#158): the ten generated operations, If-Match, error codes, run log paging. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { reportsHttp } from "../http";
import { scheduleChanges } from "../logic";

type Call = { url: string; method: string; body: unknown; headers: Headers };

function stubFetch(respond: (c: Call) => { status?: number; body?: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init?.headers) };
      calls.push(call);
      const r = respond(call);
      const problem = (r.status ?? 200) >= 400;
      return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { "content-type": problem ? "application/problem+json" : "application/json" } });
    }),
  );
  return calls;
}

const path = (c: Call) => new URL(c.url, "http://x").pathname;

const schedule = (over: Record<string, unknown> = {}) => ({
  id: "s1", name: "Weekly ageing to bank", target: { kind: "report", report_key: "receivables-ageing", saved_view_id: null },
  cadence: { frequency: "weekly", weekdays: [1], day_of_month: null, time: "08:00", timezone: "Asia/Kolkata" }, format: "xlsx",
  recipients: [{ user_id: null, email: "rm@bank.example", name: null, external: true }], subject: null, message: null, skip_if_empty: false,
  status: "pending_approval", approval_id: "ap1", rejection_reason: null, next_run_at: null, last_run_at: null, last_run_status: null,
  created_by: "u1", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", archived_at: null, version: 1, ...over,
});
const run = (over: Record<string, unknown> = {}) => ({
  id: "r1", schedule_id: "s1", ran_at: "2026-12-02T08:00:00Z", scheduled_for: "2026-12-02T08:00:00Z", status: "sent", trigger: "schedule",
  recipient_count: 2, row_count: 10, file_name: "ageing.xlsx", error: null, ...over,
});
const problem = (status: number, code: string, detail: string) => ({ status, body: { type: "about:blank", title: "x", status, detail, details: { code } } });

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("report schedules over HTTP", () => {
  it("ac1_crud_and_states: list, create, edit (If-Match), pause, resume, archive and restore call the generated operations", async () => {
    const calls = stubFetch((c) => {
      if (c.method === "DELETE") return { status: 204 };
      if (c.method === "GET" && !c.url.includes("/runs") && new URL(c.url, "http://x").pathname.endsWith("/report-schedules")) return { body: { items: [schedule()], next_cursor: "c2" } };
      return { body: schedule({ version: 2 }) };
    });
    const list = await reportsHttp.listSchedules({ report_key: "ageing", include_archived: false, limit: 20 });
    // The backend's report key maps to the frontend's, and back on the query.
    expect(list.items[0].target).toMatchObject({ kind: "report", report_key: "ageing" });
    expect(list.next_cursor).toBe("c2");
    expect(new URL(calls[0].url, "http://x").searchParams.get("report_key")).toBe("receivables-ageing");

    await reportsHttp.createSchedule(
      {
        name: "Weekly ageing to bank", target: { kind: "report", report_key: "ageing" }, cadence: { frequency: "weekly", weekdays: [1], day_of_month: null, time: "08:00", timezone: "Asia/Kolkata" }, format: "xlsx",
        recipients: [{ user_id: "u2", email: "a@x.example", name: "A", external: false }, { email: "rm@bank.example", external: true }],
      },
      { idempotencyKey: "idem-1" },
    );
    const created = calls[1];
    expect(created).toMatchObject({ method: "POST" });
    expect(path(created)).toBe("/api/v1/report-schedules");
    expect(created.headers.get("idempotency-key")).toBe("idem-1");
    const sent = created.body as { target: unknown; recipients: unknown[] };
    expect(sent.target).toMatchObject({ kind: "report", report_key: "receivables-ageing" });
    // A member goes by id alone; an address by email alone: `external` and `name` are the server's.
    expect(sent.recipients).toEqual([{ user_id: "u2" }, { email: "rm@bank.example" }]);

    await reportsHttp.updateSchedule("s1", { name: "Renamed" }, '"1"');
    expect(calls[2]).toMatchObject({ method: "PATCH", body: { name: "Renamed" } });
    expect(path(calls[2])).toBe("/api/v1/report-schedules/s1");
    expect(calls[2].headers.get("if-match")).toBe('"1"');

    await reportsHttp.pauseSchedule("s1", '"2"');
    await reportsHttp.resumeSchedule("s1", '"3"');
    expect(calls[3]).toMatchObject({ method: "POST" });
    expect(path(calls[3])).toBe("/api/v1/report-schedules/s1/pause");
    expect(calls[3].headers.get("if-match")).toBe('"2"');
    expect(path(calls[4])).toBe("/api/v1/report-schedules/s1/resume");

    await reportsHttp.archiveSchedule("s1", '"4"');
    expect(calls[5]).toMatchObject({ method: "DELETE" });
    expect(calls[5].headers.get("if-match")).toBe('"4"');
    await reportsHttp.restoreSchedule("s1", '"5"');
    expect(path(calls[6])).toBe("/api/v1/report-schedules/s1/restore");
    expect(calls[6].headers.get("if-match")).toBe('"5"');
    await reportsHttp.getSchedule("s1");
    expect(calls[7]).toMatchObject({ method: "GET" });
  });

  it("ac2_outside_recipient_approval: the created schedule keeps its approval id and recipients' external flag", async () => {
    stubFetch(() => ({ status: 201, body: schedule() }));
    const s = await reportsHttp.createSchedule({ name: "x", target: { kind: "report", report_key: "ageing" }, cadence: { frequency: "daily", time: "08:00", timezone: "UTC" }, format: "xlsx", recipients: [{ email: "rm@bank.example" }] });
    expect(s).toMatchObject({ status: "pending_approval", approval_id: "ap1", next_run_at: null });
    expect(s.recipients[0].external).toBe(true);
  });

  it("ac4_send_now_errors: posts send-now; 409 schedule_not_sendable and 429 send_now_limited keep their code", async () => {
    let n = 0;
    const calls = stubFetch(() => {
      n += 1;
      if (n === 1) return { status: 202, body: run({ trigger: "manual" }) };
      if (n === 2) return problem(409, "schedule_not_sendable", "This schedule can't be sent now.");
      return problem(429, "send_now_limited", "Try again in 10 min.");
    });
    const r = await reportsHttp.sendScheduleNow("s1", { idempotencyKey: "k" });
    expect(r.trigger).toBe("manual");
    expect(calls[0]).toMatchObject({ method: "POST" });
    expect(path(calls[0])).toBe("/api/v1/report-schedules/s1/send-now");
    expect(calls[0].headers.get("idempotency-key")).toBe("k");
    const busy = await reportsHttp.sendScheduleNow("s1").catch((e) => e);
    expect(busy).toBeInstanceOf(ApiError);
    expect(busy).toMatchObject({ status: 409, code: "schedule_not_sendable", kind: "conflict" });
    const limited = await reportsHttp.sendScheduleNow("s1").catch((e) => e);
    expect(limited).toMatchObject({ status: 429, code: "send_now_limited", kind: "rate_limited" });
  });

  it("restore sends the version it is given (required)", async () => {
    const calls = stubFetch(() => ({ body: schedule({ version: 6 }) }));
    await reportsHttp.restoreSchedule("s1", '"5"');
    expect(calls[0].headers.get("if-match")).toBe('"5"');
  });

  it("s2_edit_sends_only_changed_fields: a rename does not re-send the target", async () => {
    const before = { name: "A", target: { kind: "report" as const, report_key: "ageing" as const, saved_view_id: null }, cadence: { frequency: "daily" as const, time: "08:00", timezone: "UTC", weekdays: null, day_of_month: null }, format: "xlsx" as const, recipients: [{ email: "x@y.example", user_id: null }], subject: null, message: null, skip_if_empty: false };
    expect(scheduleChanges(before, { ...before, name: "B" })).toEqual({ name: "B" });
    expect(scheduleChanges(before, { ...before, format: "pdf", subject: "Hi" })).toEqual({ format: "pdf", subject: "Hi" });
    expect(scheduleChanges(before, before)).toEqual({});
  });

  it("a stale version (412) is a precondition_failed error", async () => {
    stubFetch(() => problem(412, "version_mismatch", "stale"));
    const e = await reportsHttp.updateSchedule("s1", { name: "x" }, '"1"').catch((x) => x);
    expect(e).toMatchObject({ status: 412, kind: "precondition_failed" });
  });

  it("ac5_run_log: lists runs with a cursor", async () => {
    const calls = stubFetch((c) => (new URL(c.url, "http://x").searchParams.get("cursor") ? { body: { items: [run({ id: "r2" })], next_cursor: null } } : { body: { items: [run()], next_cursor: "c2" } }));
    const first = await reportsHttp.listScheduleRuns("s1", { limit: 20 });
    expect(first).toMatchObject({ next_cursor: "c2" });
    expect(first.items[0]).toMatchObject({ status: "sent", file_name: "ageing.xlsx", row_count: 10, trigger: "schedule" });
    const second = await reportsHttp.listScheduleRuns("s1", { cursor: "c2", limit: 20 });
    expect(second.items[0].id).toBe("r2");
    expect(second.next_cursor).toBeNull();
    expect(path(calls[0])).toBe("/api/v1/report-schedules/s1/runs");
  });
});

describe("the in-memory schedules copy the backend's codes", () => {
  it("a CSV dashboard is 422 format_not_supported; Send now is 429 send_now_limited after five in an hour", async () => {
    setApiMode(null);
    const { reportsMockApi, reportsMock, resetReportsMock } = await import("../mock");
    resetReportsMock();
    const base = { name: "x", cadence: { frequency: "daily" as const, time: "08:00", timezone: "UTC" }, recipients: [{ email: "owner@example.com" }] };
    const bad = await reportsMockApi.createSchedule({ ...base, target: { kind: "dashboard", dashboard_id: reportsMock.ids.dashboard(1) }, format: "csv" }).catch((e) => e);
    expect(bad).toMatchObject({ status: 422, code: "format_not_supported" });
    const id = reportsMock.ids.schedule(1);
    for (let i = 0; i < 5; i++) await reportsMockApi.sendScheduleNow(id);
    const limited = await reportsMockApi.sendScheduleNow(id).catch((e) => e);
    expect(limited).toMatchObject({ status: 429, code: "send_now_limited" });
  });
});
