import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagFor } from "@/lib/api/core/etag";
import type { ApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SHIPMENTS } from "@/lib/api/ai-admin/world";
import {
  chooseBlocker,
  compareOptions,
  exceptionPlannerApi,
  exceptionTone,
  isAiWorded,
  outcomeOf,
  planOptions,
  recommendedOption,
  resetExceptionPlannerMock,
  slip,
  toOptionViews,
  useChooseOption,
  useException,
  useExceptions,
  type PlanInput,
  type RecoveryOption,
} from "@/lib/api/exception-planner";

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

const ship = (ref: string) => SHIPMENTS.find((s) => s.ref === ref)!;

beforeEach(() => {
  setApiMode("mock");
  resetExceptionPlannerMock();
  setCurrentDemo("demo_ops");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const input: PlanInput = {
  kind: "rolled_container",
  ref: "EXP-0421",
  buyerName: "Demo Noor Trading LLC",
  carrier: "Oceanic Line",
  plannedEtd: "2026-12-03T00:00:00Z",
  plannedEta: "2026-12-08T00:00:00Z",
  etd: "2026-12-03T00:00:00Z",
  eta: "2026-12-08T00:00:00Z",
  nextSailingEtd: "2026-12-10T00:00:00Z",
  alternative: { quoteId: "q1", provider: "Demo Kestrel Freight Forwarding", extraCost: "420.00", currency: "USD", delayDays: 2 },
};

describe("planner logic", () => {
  it("builds the options a rolled container gets, with numbers from the facts", () => {
    const opts = planOptions(input);
    expect(opts.map((o) => o.key)).toEqual(["next_sailing", "rebook_other_carrier", "priority_loading", "inform_buyer"]);
    expect(opts[0]).toMatchObject({ delay_days: 7, cost: null, cost_note: "none", buyer_impact: "major", new_eta: "2026-12-15T00:00:00.000Z" });
    expect(opts[1]).toMatchObject({ delay_days: 2, cost: { amount: "420.00", currency: "USD" }, cost_note: "difference", buyer_impact: "minor", quote_id: "q1" });
    expect(opts[1].messages.map((m) => m.action_type)).toEqual(["select_freight_quote", "send_message"]);
    expect(planOptions({ ...input, alternative: null, nextSailingEtd: null }).map((o) => o.key)).toEqual(["priority_loading", "inform_buyer"]);
  });

  it("recommends least buyer impact, then delay, then cost; monitoring last", () => {
    const opts = planOptions(input);
    expect(recommendedOption(opts)).toBe("priority_loading");
    const a = { ...opts[1], buyer_impact: "minor", delay_days: 2, cost: { amount: "500.00", currency: "USD" } } as RecoveryOption;
    const b = { ...a, cost: { amount: "420.00", currency: "USD" } } as RecoveryOption;
    expect(compareOptions(a, b)).toBe(1);
    const eta = planOptions({ ...input, kind: "eta_slip", eta: "2026-12-11T00:00:00Z" });
    expect(eta.map((o) => o.key)).toEqual(["inform_buyer", "expedite_on_arrival", "monitor"]);
    expect(recommendedOption(eta)).toBe("expedite_on_arrival");
  });

  it("makes views with the ETA shift and approvals needed", () => {
    const views = toOptionViews({ options: planOptions(input), facts: { planned_eta: input.plannedEta } });
    expect(views[0]).toMatchObject({ key: "next_sailing", etaShiftDays: 7, costKind: "none", approvalsNeeded: 1, recommended: false });
    expect(views[2]).toMatchObject({ key: "priority_loading", costKind: "unknown", recommended: true });
  });

  it("guards choosing", () => {
    const e = { status: "open" as const, options: planOptions(input) };
    expect(chooseBlocker(e, "next_sailing", false)).toBe("no_permission");
    expect(chooseBlocker({ ...e, status: "resolved" }, "next_sailing", true)).toBe("closed");
    expect(chooseBlocker(e, null, true)).toBe("pick_one");
    expect(chooseBlocker(e, "monitor", true)).toBe("unknown_option");
    expect(chooseBlocker(e, "next_sailing", true)).toBeNull();
  });
});

describe("planner mock", () => {
  it("lists exceptions newest first across shipments with the shipment ref", async () => {
    const page = await exceptionPlannerApi.all();
    const times = page.items.map((x) => Date.parse(x.created_at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(page.items[0]).toMatchObject({ shipment_ref: "EXP-0421", wording: "ai" });
    expect((await exceptionPlannerApi.all({ status: "open" })).items.every((x) => x.status === "open")).toBe(true);
    expect((await exceptionPlannerApi.all({ status: "resolved" })).items).toHaveLength(1);
    const first = page.items[0];
    expect(exceptionTone(first)).toBe("block");
    expect(slip(first)).toEqual({ etdDays: 0, etaDays: 0 });
  });

  it("pages the list and filters by shipment; only wording \"ai\" counts as AI-worded", async () => {
    const p1 = await exceptionPlannerApi.all({ limit: 2 });
    expect(p1.items).toHaveLength(2);
    expect(p1.next_cursor).not.toBeNull();
    const p2 = await exceptionPlannerApi.all({ limit: 2, cursor: p1.next_cursor });
    expect(p2.items[0].id).not.toBe(p1.items[0].id);
    const one = await exceptionPlannerApi.all({ shipmentId: p1.items[0].shipment_id });
    expect(one.items.every((x) => x.shipment_id === p1.items[0].shipment_id)).toBe(true);
    const all = (await exceptionPlannerApi.all()).items;
    expect(all.filter(isAiWorded).length).toBeGreaterThan(0);
    expect(all.some((x) => x.wording === "template" && !isAiWorded(x))).toBe(true);
  });

  it("words new and re-planned rows by AI when AI is on", async () => {
    const s = ship("EXP-0425");
    const e = await exceptionPlannerApi.plan(s.id, { kind: "eta_slip" });
    expect(e.wording).toBe("ai");
    expect((await exceptionPlannerApi.plan(s.id, { kind: "eta_slip" })).wording).toBe("ai");
  });

  it("re-planning an open exception of the same kind refreshes it", async () => {
    const s = ship("EXP-0421");
    const [open] = await exceptionPlannerApi.forShipment(s.id);
    const again = await exceptionPlannerApi.plan(s.id, { kind: "rolled_container", note: "Second container rolled too" });
    expect(again.id).toBe(open.id);
    expect(again.version).toBe(open.version + 1);
    expect(again.note).toBe("Second container rolled too");
    const other = await exceptionPlannerApi.plan(s.id, { kind: "eta_slip" });
    expect(other.id).not.toBe(open.id);
    expect((await failure(exceptionPlannerApi.plan(ship("EXP-0377").id, { kind: "eta_slip" }))).code).toBe("shipment_closed");
  });

  it("choosing drafts approvals, adds tasks and timers, and resolves; then refuses again", async () => {
    const s = ship("EXP-0421");
    const [open] = await exceptionPlannerApi.forShipment(s.id);
    const option = open.options.find((o) => o.key === "rebook_other_carrier")!;
    const done = await exceptionPlannerApi.choose(s.id, open.id, "rebook_other_carrier", etagFor(open.version));
    expect(done).toMatchObject({ status: "resolved", chosen_option: "rebook_other_carrier", version: open.version + 1 });
    const out = outcomeOf(done);
    expect(out.approval_ids).toHaveLength(option.messages.length);
    expect(out.task_ids).toHaveLength(option.tasks.length);
    expect(out.timer_ids).toHaveLength(option.follow_up_hours.length);
    expect((await failure(exceptionPlannerApi.choose(s.id, open.id, "next_sailing", etagFor(done.version)))).code).toBe("exception_closed");
  });

  it("refuses a stale version, an unknown option, and roles without cost access", async () => {
    const s = ship("EXP-0418");
    const [open] = await exceptionPlannerApi.forShipment(s.id);
    expect((await failure(exceptionPlannerApi.choose(s.id, open.id, "late_acceptance", etagFor(open.version + 5)))).kind).toBe("precondition_failed");
    expect((await failure(exceptionPlannerApi.choose(s.id, open.id, "monitor"))).code).toBe("option_unknown");
    setCurrentDemo("demo_viewer");
    expect((await failure(exceptionPlannerApi.forShipment(s.id))).kind).toBe("costs_hidden");
  });

  it("chooses optimistically through the hook", async () => {
    const s = ship("EXP-0409");
    const [open] = await exceptionPlannerApi.forShipment(s.id);
    const { result } = renderHook(() => ({ ex: useException(s.id, open.id), choose: useChooseOption(s.id), list: useExceptions({ status: "open" }) }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.ex.data?.status).toBe("open"));
    expect(result.current.ex.options.some((o) => o.recommended)).toBe(true);
    act(() => result.current.choose.mutate({ exception: result.current.ex.data!, option: "inform_buyer" }));
    await waitFor(() => expect(result.current.ex.data?.status).toBe("resolved"));
    await waitFor(() => expect(result.current.choose.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.list.items.some((x) => x.id === open.id)).toBe(false));
  });

  it("http adapter calls the contract paths with If-Match", async () => {
    setApiMode("http");
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response("{}", { status: 200 }))));
    await exceptionPlannerApi.choose("s1", "e1", "monitor", etagFor(3));
    await exceptionPlannerApi.all({ status: "open", shipmentId: "s1", limit: 5 });
    expect(calls[0].url).toMatch(/\/shipments\/s1\/exceptions\/e1\/choose$/);
    expect((calls[0].init.headers as Record<string, string>)["If-Match"]).toBe('W/"3"');
    expect(calls[1].url).toMatch(/\/api\/v1\/exceptions\?/);
    const q = new URL(calls[1].url, "http://x").searchParams;
    expect(q.get("status")).toBe("open");
    expect(q.get("shipment_id")).toBe("s1");
    expect(q.get("limit")).toBe("5");
  });
});
