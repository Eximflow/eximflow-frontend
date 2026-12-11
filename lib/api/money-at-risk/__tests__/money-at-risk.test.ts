import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setMockActor } from "@/lib/api/setup/mock-kit";
import { setTokenSource } from "@/lib/auth/token";
import { moneyAtRiskApi, moneyAtRiskFixture, MONEY_AT_RISK_KINDS, dueState, kindsFromParams, paramsWithKinds, toggleKind } from "..";
import { moneyAtRiskBlockFixture } from "../fixtures";
import { resetMoneyAtRiskMock } from "../mock";

const calls: { url: string; method: string; headers: Record<string, string> }[] = [];
let answer: unknown = {};
function stub() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", headers: (init.headers ?? {}) as Record<string, string> });
      return new Response(JSON.stringify(answer), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

let release: () => void = () => {};
afterEach(() => {
  setApiMode(null);
  setMockActor(null);
  resetMoneyAtRiskMock();
  release();
  vi.unstubAllGlobals();
});

describe("money at risk: http", () => {
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    answer = moneyAtRiskFixture();
    stub();
  });

  it("ac1_list_query: GET /money-at-risk with the kinds repeated, and refresh is a bodiless POST", async () => {
    await moneyAtRiskApi.list();
    expect(calls[0]).toMatchObject({ method: "GET" });
    expect(new URL(calls[0].url).pathname).toMatch(/\/money-at-risk$/);
    expect(new URL(calls[0].url).searchParams.has("kind")).toBe(false);

    await moneyAtRiskApi.list(["scrip_expiring", "refund_held"]);
    expect(new URL(calls[1].url).searchParams.getAll("kind")).toEqual(["scrip_expiring", "refund_held"]);

    await moneyAtRiskApi.refresh(["ebrc_missing"]);
    expect(calls[2].method).toBe("POST");
    expect(new URL(calls[2].url).pathname).toMatch(/\/money-at-risk\/refresh$/);
    expect(new URL(calls[2].url).searchParams.getAll("kind")).toEqual(["ebrc_missing"]);
    // No Idempotency-Key and no If-Match on a refresh.
    const names = Object.keys(calls[2].headers).map((h) => h.toLowerCase());
    expect(names).not.toContain("idempotency-key");
    expect(names).not.toContain("if-match");
  });
});

describe("money at risk: mock", () => {
  beforeEach(() => {
    setApiMode("mock");
  });

  it("ac7_mock_and_http_agree: the mock serves every kind, mixed currencies and a missing rate, and matches the wire", async () => {
    const fromMock = await moneyAtRiskApi.list();

    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    calls.length = 0;
    answer = JSON.parse(JSON.stringify(fromMock));
    stub();
    const fromHttp = await moneyAtRiskApi.list();
    expect(fromHttp).toEqual(fromMock);

    // All nine kinds, in the server's order, each with an item; the items are in the server's order (base amount, largest first).
    expect(fromMock.kinds.map((k) => k.kind)).toEqual([...MONEY_AT_RISK_KINDS]);
    expect(new Set(fromMock.items.map((i) => i.kind)).size).toBe(9);
    const bases = fromMock.items.map((i) => (i.base_amount === null ? -1 : Number(i.base_amount)));
    expect(bases).toEqual([...bases].sort((a, b) => b - a));
    // INR base, INR and USD items, one AED item with no rate (base null, listed in missing_rates).
    expect(fromMock.base_currency).toBe("INR");
    expect(new Set(fromMock.items.map((i) => i.currency))).toEqual(new Set(["INR", "USD", "AED"]));
    expect(fromMock.items.filter((i) => i.base_amount === null).map((i) => i.currency)).toEqual(["AED"]);
    expect(fromMock.missing_rates).toEqual(["AED"]);
    expect(fromMock.total.base).toBeNull();
    // Per-currency totals are the sum of that currency's items, never mixed.
    const usd = fromMock.items.filter((i) => i.currency === "USD").reduce((s, i) => s + Number(i.amount), 0);
    expect(Number(fromMock.total.amounts.find((a) => a.currency === "USD")!.amount)).toBeCloseTo(usd);
    // Days left agree with the due date (workspace days).
    for (const i of fromMock.items) if (i.due_on) expect(Math.round((Date.parse(i.due_on) - Date.parse(fromMock.as_of)) / 86_400_000)).toBe(i.days_left);
    expect(fromMock.items.some((i) => i.days_left === null)).toBe(true);
    expect(fromMock.recovered_since).toMatch(/^\d{4}-04-01$/);
    expect(fromMock.truncated).toBe(false);
  });

  it("filters by kind, keeps every kind in kinds[], and a refresh answers the same shape with a new generated_at", async () => {
    const all = await moneyAtRiskApi.list();
    const some = await moneyAtRiskApi.list(["scrip_expiring", "bank_overcharge"]);
    expect(some.items.map((i) => i.kind).sort()).toEqual(["bank_overcharge", "scrip_expiring"]);
    expect(some.kinds).toEqual(all.kinds.map((k) => ({ ...k })));
    await new Promise((r) => setTimeout(r, 5));
    const again = await moneyAtRiskApi.refresh();
    expect(again.generated_at > all.generated_at).toBe(true);
    expect(again.items).toEqual(all.items);
    expect((await moneyAtRiskApi.list()).generated_at).toBe(again.generated_at);
  });

  it("list needs finance:read and refresh needs finance:write (403 otherwise)", async () => {
    setMockActor({ role: "sales" });
    await expect(moneyAtRiskApi.list()).rejects.toMatchObject({ status: 403 });
    setMockActor({ role: "admin" });
    await expect(moneyAtRiskApi.refresh()).rejects.toMatchObject({ status: 403 });
    setMockActor({ role: "finance" });
    await expect(moneyAtRiskApi.refresh()).resolves.toBeTruthy();
  });

  it("the dashboard block carries total, recovered, count and the link; amounts are null without finance:read", () => {
    const b = moneyAtRiskBlockFixture();
    expect(b).toMatchObject({ count: 9, href: "/money-at-risk" });
    expect(b.recovered).not.toBeNull();
    const hidden = moneyAtRiskBlockFixture(false);
    expect(hidden.total.amounts.every((a) => a.amount === null)).toBe(true);
    expect(hidden.count).toBe(9);
  });
});

describe("money at risk: rules", () => {
  it("reads kinds from the URL in the server's order, drops unknown and repeated values, and writes them back", () => {
    const sp = new URLSearchParams("kind=refund_held&kind=nope&kind=incentive_unclaimed&kind=refund_held&period=month");
    expect(kindsFromParams(sp)).toEqual(["incentive_unclaimed", "refund_held"]);
    expect(paramsWithKinds(sp, ["scrip_expiring", "ebrc_missing"])).toBe("period=month&kind=scrip_expiring&kind=ebrc_missing");
    expect(paramsWithKinds(sp, [])).toBe("period=month");
    expect(toggleKind(["scrip_expiring"], "incentive_unclaimed")).toEqual(["incentive_unclaimed", "scrip_expiring"]);
    expect(toggleKind(["scrip_expiring"], "scrip_expiring")).toEqual([]);
  });

  it("works out the due state from days_left", () => {
    expect(dueState({ days_left: -9 })).toEqual({ state: "overdue", days: 9 });
    expect(dueState({ days_left: 0 })).toEqual({ state: "today", days: 0 });
    expect(dueState({ days_left: 12 })).toEqual({ state: "upcoming", days: 12 });
    expect(dueState({ days_left: null })).toBeNull();
  });
});
