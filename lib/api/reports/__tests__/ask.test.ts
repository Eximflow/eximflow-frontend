/** "Ask in words" on the real API (#55): the adapter, the request, and the mock twin. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { reportsHttp } from "../http";
import { reportsApi, reportsMock, resetReportsMock } from "../index";
import { toAskResult } from "../adapt";

type Call = { url: string; method: string; body: unknown; headers: Headers };

function stubFetch(respond: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init?.headers) };
      calls.push(call);
      return new Response(JSON.stringify(respond(call)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

const answered = (over: Record<string, unknown> = {}) => ({
  id: "01938a00-0000-7000-8000-000000000001",
  question: "Which invoices are overdue in USD?",
  status: "answered",
  report_key: "receivables-ageing",
  title: "Receivables ageing",
  query: { filters: { currency: "USD", overdue_only: true, q: "INV-1", rate_source: "reference" }, group_by: "bucket", sort: "-days_overdue" },
  explanation: "Overdue invoices in USD, by bucket.",
  confidence: 0.9,
  alternatives: [
    { report_key: "realisation-pending", title: "Realisation pending", explanation: "Proceeds not yet realised." },
    { report_key: "tariff-lookup", title: "Tariff lookup", explanation: "A report the frontend lacks." },
  ],
  dropped: [{ key: "sort", reason: "unknown_sort" }],
  ...over,
});

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
  resetReportsMock();
});

describe("ask in words (#55)", () => {
  it("ac1_maps_answered_query_and_lifts_q_and_rate", () => {
    const r = toAskResult(answered() as never);
    expect(r).toMatchObject({
      status: "answered",
      report_key: "ageing",
      title: "Receivables ageing",
      query: { filters: { currency: "USD", overdue_only: true }, q: "INV-1", rate_source: "reference", group_by: "bucket", sort: "-days_overdue" },
      dropped: [{ key: "sort", reason: "unknown_sort" }],
    });
    expect(r.query.filters).not.toHaveProperty("q");
    expect(r.query.filters).not.toHaveProperty("rate_source");
    expect(r.alternatives).toEqual([{ report_key: "realisation", title: "Realisation pending", explanation: "Proceeds not yet realised." }]);
    const none = toAskResult(answered({ query: { filters: {}, group_by: null, sort: null } }) as never);
    expect(none.query).toMatchObject({ group_by: null, sort: null, q: null, rate_source: null });
  });

  it("ac1_posts_question_without_idempotency_key", async () => {
    const calls = stubFetch(() => answered());
    const r = await reportsHttp.ask("Which invoices are overdue in USD?");
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toMatch(/\/api\/v1\/reports\/ask$/);
    expect(calls[0].body).toEqual({ question: "Which invoices are overdue in USD?" });
    expect(calls[0].headers.get("Idempotency-Key")).toBeNull();
    expect(r.report_key).toBe("ageing");
  });

  it("ac1_unknown_backend_key_becomes_unsupported", () => {
    const r = toAskResult(answered({ report_key: "tariff-lookup", title: "Tariff lookup" }) as never);
    expect(r.status).toBe("unsupported");
    expect(r.report_key).toBeNull();
    expect(r.title).toBeNull();
    const failed = toAskResult(answered({ status: "failed", report_key: null, title: null }) as never);
    expect(failed.status).toBe("failed");
  });

  it("ac5_mock_answered_unsupported_and_off", async () => {
    setApiMode(null);
    const ok = await reportsApi.ask("open orders that are late");
    expect(ok).toMatchObject({ status: "answered", report_key: "order-book", dropped: [] });
    expect(ok.title).toBeTruthy();
    const no = await reportsApi.ask("what's going on?");
    expect(no).toMatchObject({ status: "unsupported", report_key: null, title: null, confidence: 0, query: { filters: {}, group_by: null, sort: null } });
    expect(no.alternatives).toHaveLength(1);
    expect(no.alternatives[0].report_key).toBe("shipment-register");
    await expect(reportsApi.ask("ab")).rejects.toMatchObject({ status: 422 });
    reportsMock.configure({ ai: false });
    await expect(reportsApi.ask("open orders that are late")).rejects.toMatchObject({ kind: "ai_disabled" });
  });
});
