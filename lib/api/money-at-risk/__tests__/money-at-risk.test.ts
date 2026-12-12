import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setMockActor } from "@/lib/api/setup/mock-kit";
import { ownerDashboardFixture } from "@/lib/api/owner-dashboard/fixtures";
import { setTokenSource } from "@/lib/auth/token";
import { moneyAtRiskApi, MONEY_AT_RISK_KINDS, countdownHref, dueState, grandTotalCount, inGrandTotal, kindsFromParams, paramsWithKinds, toggleKind } from "..";
import { moneyAtRiskBlockFixture, moneyAtRiskFixture } from "../fixtures";
import { moneyAtRiskKeys } from "../keys";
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

    await moneyAtRiskApi.list({ kinds: ["scrip_expiring", "refund_held"], order: "ai" });
    expect(new URL(calls[1].url).searchParams.getAll("kind")).toEqual(["scrip_expiring", "refund_held"]);
    expect(new URL(calls[1].url).searchParams.get("order")).toBe("ai");
    expect(new URL(calls[0].url).searchParams.has("order")).toBe(false);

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

    // All ten kinds, in the server's order, each with an item; the items are in the server's order (base amount, largest first).
    expect(fromMock.kinds.map((k) => k.kind)).toEqual([...MONEY_AT_RISK_KINDS]);
    expect(new Set(fromMock.items.map((i) => i.kind)).size).toBe(10);
    const bases = fromMock.items.map((i) => (i.base_amount === null ? -1 : Number(i.base_amount)));
    expect(bases).toEqual([...bases].sort((a, b) => b - a));
    // INR base, INR and USD items, one AED item with no rate (base null, listed in missing_rates).
    expect(fromMock.base_currency).toBe("INR");
    expect(new Set(fromMock.items.map((i) => i.currency))).toEqual(new Set(["INR", "USD", "AED", "EUR"]));
    expect(fromMock.items.filter((i) => i.base_amount === null).map((i) => i.currency)).toEqual(["EUR", "AED"]);
    expect(fromMock.missing_rates).toEqual(["AED", "EUR"]); // every line counts here, caution lines too (the server's top-level missing_rates)
    // No-base lines: the original amount, largest first (EUR 6,500 before AED 3,400), like the backend's order_key.
    expect(fromMock.items.filter((i) => i.base_amount === null).map((i) => Number(i.amount))).toEqual([6500, 3400]);
    expect(fromMock.total.base).toBeNull();
    // Per-currency totals are the sum of that currency's items, never mixed.
    const usd = fromMock.items.filter((i) => i.currency === "USD" && i.kind !== "proceeds_caution_risk").reduce((s, i) => s + Number(i.amount), 0); // BE #998: the caution kind is not in the grand total
    expect(Number(fromMock.total.amounts.find((a) => a.currency === "USD")!.amount)).toBeCloseTo(usd);
    // Days left agree with the due date (workspace days).
    for (const i of fromMock.items) if (i.due_on) expect(Math.round((Date.parse(i.due_on) - Date.parse(fromMock.as_of)) / 86_400_000)).toBe(i.days_left);
    expect(fromMock.items.some((i) => i.days_left === null)).toBe(true);
    expect(fromMock.recovered_since).toMatch(/^\d{4}-04-01$/);
    expect(fromMock.truncated).toBe(false);
  });

  it("filters like the server: kinds[], total, recovered and missing_rates are all over the filtered items", async () => {
    const all = await moneyAtRiskApi.list();
    const some = await moneyAtRiskApi.list({ kinds: ["scrip_expiring", "bank_overcharge"] });
    expect(some.items.map((i) => i.kind).sort()).toEqual(["bank_overcharge", "scrip_expiring"]);
    // Every kind is listed, but an unselected one has count 0 and an empty total.
    expect(some.kinds.map((k) => k.kind)).toEqual([...MONEY_AT_RISK_KINDS]);
    expect(some.kinds.filter((k) => k.count > 0).map((k) => k.kind)).toEqual(["scrip_expiring", "bank_overcharge"]);
    expect(some.kinds.find((k) => k.kind === "refund_held")).toMatchObject({ count: 0, total: { amounts: [] } });
    expect(some.total.amounts.map((a) => a.currency).sort()).toEqual(["AED", "INR"]);
    // Recovered follows the filter (it belongs to one kind); missing rates come from the filtered currencies.
    expect(all.recovered!.amounts).toHaveLength(1);
    expect(some.recovered!.amounts).toEqual([]);
    expect(some.missing_rates).toEqual(["AED"]);
    expect((await moneyAtRiskApi.list({ kinds: ["scrip_expiring"] })).missing_rates).toEqual([]);
    expect((await moneyAtRiskApi.list({ kinds: ["incentive_not_credited"] })).recovered!.amounts).toHaveLength(1);
  });

  it("a refresh answers the same shape with a new generated_at", async () => {
    const all = await moneyAtRiskApi.list();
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

  it("the dashboard block carries total, recovered, count and the link; without finance:read the dashboard sends no block", () => {
    const b = moneyAtRiskBlockFixture();
    expect(b).toMatchObject({ count: 9, href: "/money-at-risk" });
    expect(b.recovered).not.toBeNull();
    expect(ownerDashboardFixture("month", false).money_at_risk).toBeNull();
    expect(ownerDashboardFixture("month", true).money_at_risk).toEqual(b);
  });
});

describe("money at risk: the caution kind (BE #998, #1058)", () => {
  it("seeds one caution line per currency, keys ending in :<CURRENCY>, and keeps it out of the grand total", () => {
    const d = moneyAtRiskFixture();
    const caution = d.items.filter((i) => i.kind === "proceeds_caution_risk");
    expect(caution.map((i) => i.key.split(":").at(-1)).sort()).toEqual(["EUR", "USD"]);
    expect(new Set(caution.map((i) => i.suggested_action.code))).toEqual(new Set(["chase_buyer_before_limit"]));
    expect(caution[0].subject.href).toBe(countdownHref(caution[0].subject.id));
    // Kind totals: in_grand_total false only for the caution kind, which still has its own total and count.
    expect(d.kinds.filter((k) => !k.in_grand_total).map((k) => k.kind)).toEqual(["proceeds_caution_risk"]);
    const k = d.kinds.find((x) => x.kind === "proceeds_caution_risk")!;
    expect(k.count).toBe(2);
    expect(k.total.amounts.map((a) => a.currency).sort()).toEqual(["EUR", "USD"]);
    // The grand total is what it was without those lines; the dashboard block count too.
    expect(d.total.amounts.find((a) => a.currency === "USD")!.amount).toBe("52400.0000");
    expect(d.total.amounts.some((a) => a.currency === "EUR")).toBe(false);
    expect(moneyAtRiskBlockFixture().count).toBe(9);
    expect(grandTotalCount(d.kinds)).toBe(9);
    expect([...inGrandTotal(d.kinds)]).not.toContain("proceeds_caution_risk");
  });

  it("filtering by the caution kind leaves a grand total of nothing; the kind is in the server's order, before the scrip sale kind", async () => {
    setMockActor({ role: "finance" });
    const d = await moneyAtRiskApi.list({ kinds: ["proceeds_caution_risk"] });
    expect(d.items).toHaveLength(2);
    expect(d.missing_rates).toEqual(["EUR"]);
    expect(d.total.missing_rates).toEqual([]);
    expect(d.items.every((i) => i.subject.id === "00000000-0000-4000-8061-000000000003" && i.subject.ref === "4410560")).toBe(true);
    expect(d.total.amounts).toEqual([]);
    expect(MONEY_AT_RISK_KINDS.indexOf("proceeds_caution_risk")).toBeLessThan(MONEY_AT_RISK_KINDS.indexOf("scrip_sale_unpaid"));
    expect(countdownHref("abc")).toBe("/payments/realisation/countdown?declaration_id=abc");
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

  it("keys carry kinds and order, the default order is left out", () => {
    expect(moneyAtRiskKeys.list()).toEqual(moneyAtRiskKeys.list({}));
    expect(JSON.stringify(moneyAtRiskKeys.list({ kinds: ["refund_held"], order: "ai" }))).toContain('"order":"ai"');
    expect(JSON.stringify(moneyAtRiskKeys.list({ order: "default" }))).toBe(JSON.stringify(moneyAtRiskKeys.list({})));
    expect(JSON.stringify(moneyAtRiskKeys.list({ kinds: ["refund_held"] }))).not.toBe(JSON.stringify(moneyAtRiskKeys.list({})));
  });

  it("works out the due state from days_left", () => {
    expect(dueState({ days_left: -9 })).toEqual({ state: "overdue", days: 9 });
    expect(dueState({ days_left: 0 })).toEqual({ state: "today", days: 0 });
    expect(dueState({ days_left: 12 })).toEqual({ state: "upcoming", days: 12 });
    expect(dueState({ days_left: null })).toBeNull();
  });
});
