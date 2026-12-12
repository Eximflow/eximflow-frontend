import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { hasMockOp } from "@/lib/api/core/ops";
import { ownerDashboardFixture } from "@/lib/api/owner-dashboard/fixtures";
import { setMockActor } from "@/lib/api/setup/mock-kit";
import { setTokenSource } from "@/lib/auth/token";
import { dayKey } from "@/lib/dates";
import { governmentOwedApi, groupsFromParams, paramsForView, paramsWithGroups, toggleGroup, viewFromParams } from "..";
import { governmentOwedBlockFixture, governmentOwedFixture } from "../fixtures";
import { governmentOwedKeys } from "../keys";
import "../hooks"; // registers the mock operation, as a screen does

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
  release();
  vi.unstubAllGlobals();
});

describe("owed by the government: http", () => {
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    answer = governmentOwedFixture();
    stub();
  });

  it("ac1_query_and_params: GET /money-at-risk/government, the groups repeated, no body and no Idempotency-Key", async () => {
    await governmentOwedApi.list();
    expect(calls[0]).toMatchObject({ method: "GET" });
    expect(new URL(calls[0].url).pathname).toMatch(/\/money-at-risk\/government$/);
    expect(new URL(calls[0].url).searchParams.has("group")).toBe(false);

    await governmentOwedApi.list(["RODTEP", "SCRIPS"]);
    expect(new URL(calls[1].url).searchParams.getAll("group")).toEqual(["RODTEP", "SCRIPS"]);
    const names = Object.keys(calls[1].headers).map((h) => h.toLowerCase());
    expect(names).not.toContain("idempotency-key");
    expect(names).not.toContain("if-match");

    // The key follows the groups, and sits under the money-at-risk domain so its refresh reaches it.
    expect(governmentOwedKeys.list([])).toEqual(governmentOwedKeys.list());
    expect(governmentOwedKeys.list(["RODTEP"])).not.toEqual(governmentOwedKeys.list([]));
    expect(governmentOwedKeys.list(["RODTEP"])[0]).toBe("money-at-risk");
  });
});

describe("owed by the government: URL rules", () => {
  it("reads and writes ?group= (repeated), keeps other parameters, drops blanks and repeats", () => {
    expect(groupsFromParams(new URLSearchParams("view=government&group=RODTEP&group=&group=SCRIPS&group=RODTEP"))).toEqual(["RODTEP", "SCRIPS"]);
    expect(paramsWithGroups(new URLSearchParams("view=government&group=A"), ["B", "C"])).toBe("view=government&group=B&group=C");
    expect(paramsWithGroups(new URLSearchParams("view=government&group=A"), [])).toBe("view=government");
    expect(toggleGroup(["A"], "B")).toEqual(["A", "B"]);
    expect(toggleGroup(["A", "B"], "A")).toEqual(["B"]);
  });

  it("switches the view: government sets view, all clears it, and the other view's filters go", () => {
    expect(paramsForView(new URLSearchParams("kind=refund_held&order=ai"), "government")).toBe("view=government");
    expect(paramsForView(new URLSearchParams("view=government&group=RODTEP"), "all")).toBe("");
    expect(viewFromParams(new URLSearchParams("view=government"))).toBe("government");
    expect(viewFromParams(new URLSearchParams("view=other"))).toBe("all");
    expect(viewFromParams(new URLSearchParams())).toBe("all");
  });
});

describe("owed by the government: mock", () => {
  beforeEach(() => {
    setApiMode("mock");
    setMockActor({ role: "owner" });
  });

  it("ac6_mock_and_http_agree: the mock serves the five groups, mixed currencies, a missing rate and an item with days left, and matches the wire", async () => {
    expect(hasMockOp("owed_by_government")).toBe(true);
    const fromMock = await governmentOwedApi.list();

    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    calls.length = 0;
    answer = JSON.parse(JSON.stringify(fromMock));
    stub();
    const fromHttp = await governmentOwedApi.list();
    expect(fromHttp).toEqual(fromMock);

    expect(new Set(fromMock.groups.map((g) => g.group))).toEqual(new Set(["RODTEP", "IGST_REFUND", "DRAWBACK", "ROSCTL", "SCRIPS"]));
    expect(fromMock.groups.find((g) => g.group === "SCRIPS")).toMatchObject({ programme_kind: "scrip", label: "Unused duty-credit scrips", count: 1 });
    expect(fromMock.base_currency).toBe("INR");
    expect(new Set(fromMock.items.map((i) => i.currency))).toEqual(new Set(["INR", "USD", "AED"]));
    expect(fromMock.missing_rates).toEqual(["AED"]);
    expect(fromMock.items.filter((i) => i.base_amount === null).map((i) => i.currency)).toEqual(["AED"]);
    expect(fromMock.total.base).toBeNull();
    expect(fromMock.items.some((i) => i.days_left !== null)).toBe(true);
    expect(fromMock.items.some((i) => i.days_waiting === 0)).toBe(true);
    // Oldest first, and `oldest` is the first item; every group has items and a count that adds up.
    const waits = fromMock.items.map((i) => i.days_waiting);
    expect(waits).toEqual([...waits].sort((a, b) => b - a));
    expect(fromMock.oldest).toEqual(fromMock.items[0]);
    expect(fromMock.count).toBe(fromMock.items.length);
    expect(fromMock.groups.reduce((n, g) => n + g.count, 0)).toBe(fromMock.count);
    for (const g of fromMock.groups) expect(g.oldest_days).toBe(Math.max(...fromMock.items.filter((i) => i.group === g.group).map((i) => i.days_waiting)));
    // Dates are the workspace day's, not UTC's.
    expect(fromMock.as_of).toBe(dayKey(Date.now()));
    for (const i of fromMock.items) expect(Math.round((Date.parse(fromMock.as_of) - Date.parse(i.waiting_since)) / 86_400_000)).toBe(i.days_waiting);
    for (const i of fromMock.items) if (i.due_on) expect(Math.round((Date.parse(i.due_on) - Date.parse(fromMock.as_of)) / 86_400_000)).toBe(i.days_left);
    // Like the backend's figures: currencies in code order, in the total and in every group; groups by base total (no base last), items as above.
    const sorted = (xs: string[]) => [...xs].sort();
    expect(fromMock.total.amounts.map((a) => a.currency)).toEqual(sorted(fromMock.total.amounts.map((a) => a.currency)));
    for (const g of fromMock.groups) expect(g.total.amounts.map((a) => a.currency)).toEqual(sorted(g.total.amounts.map((a) => a.currency)));
    const gb = fromMock.groups.map((g) => (g.total.base === null ? -1 : Number(g.total.base)));
    expect(gb).toEqual([...gb].sort((a, b) => b - a));
    expect(fromMock.groups.at(-1)!.group).toBe("ROSCTL"); // the group with a currency without a rate comes last
    // Per-currency totals are sums of that currency's items, never mixed.
    const inr = fromMock.items.filter((i) => i.currency === "INR").reduce((s, i) => s + Number(i.amount), 0);
    expect(Number(fromMock.total.amounts.find((a) => a.currency === "INR")!.amount)).toBeCloseTo(inr);
  });

  it("honours ?group= like the server: items and total follow it, groups[] and the rates do not; an unknown group is empty, not an error", async () => {
    const all = await governmentOwedApi.list();
    const some = await governmentOwedApi.list(["DRAWBACK", "SCRIPS"]);
    expect(some.items.map((i) => i.group).sort()).toEqual(["DRAWBACK", "DRAWBACK", "SCRIPS"]);
    expect(some.count).toBe(3);
    expect(some.groups).toEqual(all.groups);
    expect(some.missing_rates).toEqual(all.missing_rates);
    expect(some.oldest!.group).toBe("SCRIPS");
    const none = await governmentOwedApi.list(["NOPE"]);
    expect(none).toMatchObject({ items: [], count: 0, oldest: null, total: { amounts: [] } });
    expect(none.groups).toEqual(all.groups);
  });

  it("needs finance:read (403 otherwise)", async () => {
    setMockActor({ role: "sales" });
    await expect(governmentOwedApi.list()).rejects.toMatchObject({ status: 403 });
    setMockActor({ role: "finance" });
    await expect(governmentOwedApi.list()).resolves.toBeTruthy();
  });

  it("the dashboard block matches the list; without finance:read the dashboard sends no block", () => {
    const b = governmentOwedBlockFixture();
    const d = governmentOwedFixture();
    expect(b).toMatchObject({ total: d.total, count: d.count, href: "/money-at-risk?view=government" });
    expect(b.oldest).toMatchObject({ group_label: d.oldest!.group_label, days_waiting: d.oldest!.days_waiting, subject: d.oldest!.subject, amount: d.oldest!.amount });
    expect(ownerDashboardFixture("month", true).owed_by_government).toEqual(b);
    expect(ownerDashboardFixture("month", false).owed_by_government).toBeNull();
  });
});
