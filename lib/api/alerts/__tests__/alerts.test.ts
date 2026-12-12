import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { memberUserId, setMockActor } from "@/lib/api/setup/mock-kit";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { addDays, dayKey } from "@/lib/dates";
import { setTokenSource } from "@/lib/auth/token";
import { ALERT_KINDS, alertsApi, checkSnoozeDay, dueState, filtersFromParams, instantAt, NO_FILTERS, paramsWithFilters, type AlertKind } from "..";
import { alertKeys } from "../keys";
import { resetAlertsMock } from "../mock";

const calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
let answer: unknown = {};
function stub() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", headers: (init.headers ?? {}) as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(answer), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

let release: () => void = () => {};
afterEach(() => {
  setApiMode(null);
  setMockActor(null);
  resetAlertsMock();
  release();
  vi.unstubAllGlobals();
});

const KEY = "lot_expiring_unallocated:lot:0b1c0000-0000-4000-8000-000000000042";

describe("alerts: http", () => {
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    answer = { items: [], next_cursor: null, counts: { total: 0, critical: 0, warning: 0, info: 0, assigned_to_me: 0, snoozed: 0 } };
    stub();
  });

  it("ac1_list_query_and_cursor: GET /alerts with limit 50, the filters repeated and the cursor", async () => {
    await alertsApi.list({}, { limit: 50 });
    const first = new URL(calls[0].url);
    expect(calls[0].method).toBe("GET");
    expect(first.pathname).toMatch(/\/alerts$/);
    expect(first.searchParams.get("limit")).toBe("50");
    for (const p of ["kind", "severity", "assignee", "due_before", "include_snoozed", "cursor"]) expect(first.searchParams.has(p)).toBe(false);

    await alertsApi.list({ kinds: ["ebrc_missing", "scrip_expiring"], severities: ["critical", "warning"], assignee: "me", dueBefore: "2026-12-31", includeSnoozed: true }, { cursor: "WzJd", limit: 50 });
    const q = new URL(calls[1].url).searchParams;
    expect(q.getAll("kind")).toEqual(["ebrc_missing", "scrip_expiring"]);
    expect(q.getAll("severity")).toEqual(["critical", "warning"]);
    expect(q.get("assignee")).toBe("me");
    expect(q.get("due_before")).toBe("2026-12-31");
    expect(q.get("include_snoozed")).toBe("true");
    expect(q.get("cursor")).toBe("WzJd");

    await alertsApi.list({ assignee: "none" });
    expect(new URL(calls[2].url).searchParams.get("assignee")).toBe("none");
    await alertsApi.count();
    expect(new URL(calls[3].url).pathname).toMatch(/\/alerts\/count$/);
  });

  it("snooze is a POST with days or until, unsnooze a DELETE, assign a PUT; the key is URL-encoded; no Idempotency-Key, no If-Match", async () => {
    await alertsApi.snooze(KEY, { days: 3 });
    await alertsApi.snooze(KEY, { until: "2026-12-20T03:30:00.000Z" });
    await alertsApi.unsnooze(KEY);
    await alertsApi.assign(KEY, "11111111-1111-4111-8111-111111111111");
    await alertsApi.assign(KEY, null);
    expect(calls.map((c) => c.method)).toEqual(["POST", "POST", "DELETE", "PUT", "PUT"]);
    expect(calls.map((c) => new URL(c.url).pathname.split("/alerts/")[1])).toEqual([
      `${encodeURIComponent(KEY)}/snooze`,
      `${encodeURIComponent(KEY)}/snooze`,
      `${encodeURIComponent(KEY)}/snooze`,
      `${encodeURIComponent(KEY)}/assignee`,
      `${encodeURIComponent(KEY)}/assignee`,
    ]);
    expect(calls[0].body).toEqual({ days: 3 });
    expect(calls[1].body).toEqual({ until: "2026-12-20T03:30:00.000Z" });
    expect(calls[2].body).toBeUndefined();
    expect(calls[3].body).toEqual({ assignee_user_id: "11111111-1111-4111-8111-111111111111" });
    expect(calls[4].body).toEqual({ assignee_user_id: null });
    for (const c of calls) {
      const names = Object.keys(c.headers).map((h) => h.toLowerCase());
      expect(names).not.toContain("idempotency-key");
      expect(names).not.toContain("if-match");
    }
  });
});

describe("alerts: mock", () => {
  beforeEach(() => {
    setApiMode("mock");
  });

  it("ac8_mock_and_http_agree: all 15 kinds with relative dates, in the server's order, the same shape as the wire", async () => {
    const fromMock = await alertsApi.list();
    expect(await alertsApi.count()).toEqual(fromMock.counts);

    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    calls.length = 0;
    answer = JSON.parse(JSON.stringify(fromMock));
    stub();
    expect(await alertsApi.list()).toEqual(fromMock);

    expect(new Set(fromMock.items.map((i) => i.kind))).toEqual(new Set<AlertKind>(ALERT_KINDS));
    // Severity first, then due date (no date last).
    const rank = { critical: 0, warning: 1, info: 2 } as const;
    const sorted = [...fromMock.items].sort((a, b) => rank[a.severity] - rank[b.severity] || (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999"));
    expect(fromMock.items.map((i) => i.key)).toEqual(sorted.map((i) => i.key));
    // days_left is the distance from the workspace day, not the UTC day.
    const today = dayKey(Date.now());
    for (const i of fromMock.items) if (i.due_on) expect(i.days_left).toBe(Math.round((Date.parse(i.due_on) - Date.parse(today)) / 86_400_000));
    expect(fromMock.items.some((i) => i.days_left === 0 || i.due_on === null)).toBe(true);
    // Keys follow {kind}:{subject_type}:{uuid}; amounts are decimal strings or null.
    for (const i of fromMock.items) {
      expect(i.key).toMatch(/^[a-z_]+:[a-z_]+:[0-9a-f-]{36}$/);
      expect(i.key.startsWith(`${i.kind}:${i.subject.type}:`)).toBe(true);
      if (i.amount?.amount != null) expect(i.amount.amount).toMatch(/^\d+\.\d{4}$/);
    }
    expect(new Set(fromMock.items.map((i) => i.kind)).size).toBe(15);
    expect(fromMock.counts).toEqual({ total: 15, critical: 3, warning: 8, info: 4, assigned_to_me: 0, snoozed: 0 });
  });

  it("pages with an opaque cursor and filters like the server (counts follow the filters, not the paging)", async () => {
    const one = await alertsApi.list({}, { limit: 5 });
    expect(one.items).toHaveLength(5);
    expect(one.next_cursor).not.toBeNull();
    const two = await alertsApi.list({}, { limit: 5, cursor: one.next_cursor });
    expect(two.items.map((i) => i.key).filter((k) => one.items.some((o) => o.key === k))).toEqual([]);
    expect(two.counts).toEqual(one.counts);

    const some = await alertsApi.list({ kinds: ["ebrc_missing", "scrip_expiring"], severities: ["critical", "warning"] });
    expect(some.items.map((i) => i.kind).sort()).toEqual(["ebrc_missing", "scrip_expiring"]);
    expect(some.counts).toMatchObject({ total: 2, critical: 1, warning: 1, info: 0 });
    const due = await alertsApi.list({ dueBefore: addDays(dayKey(Date.now()), 1) });
    const edge = addDays(dayKey(Date.now()), 1);
    expect(due.items.every((i) => i.due_on !== null && i.due_on <= edge)).toBe(true);
    // Inclusive like the server: an alert due on the bound day stays; alerts without a date are left out.
    expect(due.items.some((i) => i.due_on === edge)).toBe(true);
    expect((await alertsApi.list({ dueBefore: dayKey(Date.now()) })).items.some((i) => i.due_on === edge)).toBe(false);
  });

  it("snooze removes the alert from the list (until Show snoozed) and unsnooze brings it back; assign sets and clears the member", async () => {
    const before = await alertsApi.list();
    const snoozed = await alertsApi.snooze(before.items[0].key, { days: 3 });
    expect(Date.parse(snoozed.snoozed_until!) - Date.now()).toBeGreaterThan(2.9 * 86_400_000);
    const hidden = await alertsApi.list();
    expect(hidden.items.map((i) => i.key)).not.toContain(before.items[0].key);
    expect(hidden.counts).toMatchObject({ total: 14, snoozed: 1 });
    expect((await alertsApi.list({ includeSnoozed: true })).items).toHaveLength(15);
    await alertsApi.unsnooze(before.items[0].key);
    expect((await alertsApi.list()).items.map((i) => i.key)).toEqual(before.items.map((i) => i.key));

    const sales = DEMO_IDENTITIES.demo_sales;
    const mine = await alertsApi.assign(before.items[1].key, sales.userId);
    expect(mine).toMatchObject({ assignee_user_id: sales.userId, assignee_name: sales.name });
    expect((await alertsApi.list({ assignee: sales.userId })).items.map((i) => i.key)).toEqual([before.items[1].key]);
    expect((await alertsApi.list({ assignee: "none" })).items).toHaveLength(14);
    expect((await alertsApi.assign(before.items[1].key, null)).assignee_user_id).toBeNull();
  });

  it("answers the server's errors: snooze_range, assignee_not_member, alert_not_found, 403 without write", async () => {
    const [a] = (await alertsApi.list()).items;
    await expect(alertsApi.snooze(a.key, { days: 120 })).rejects.toMatchObject({ status: 422, code: "snooze_range" });
    await expect(alertsApi.snooze(a.key, { until: new Date(Date.now() + 10 * 60_000).toISOString() })).rejects.toMatchObject({ code: "snooze_range" });
    await expect(alertsApi.snooze(a.key, { until: new Date(Date.now() + 91 * 86_400_000).toISOString() })).rejects.toMatchObject({ code: "snooze_range" });
    await expect(alertsApi.assign(a.key, memberUserId(12))).rejects.toMatchObject({ status: 422, code: "assignee_not_member" });
    await expect(alertsApi.assign(a.key, "nobody")).rejects.toMatchObject({ status: 422, code: "assignee_not_member" });
    await expect(alertsApi.snooze("ebrc_missing:shipping_bill:00000000-0000-4000-8000-000000000000", { days: 1 })).rejects.toMatchObject({ status: 404, code: "alert_not_found" });
  });

  it("follows each kind's source permissions: the list leaves out unreadable kinds, hides amounts and actions, and writes check read, then not-found, then write", async () => {
    const all = await alertsApi.list();
    expect(all.items).toHaveLength(15);
    const finance = all.items.find((i) => i.kind === "ebrc_missing")!;
    const trade = all.items.find((i) => i.kind === "lc_presentation_closing")!;
    const registration = all.items.find((i) => i.kind === "registration_expiring")!;

    // viewer: trade:read and tenant:read kinds only, open only, no money.
    setMockActor({ role: "viewer" });
    const viewer = await alertsApi.list();
    expect(viewer.items.map((i) => i.kind).sort()).toEqual(["documents_incomplete", "lc_amendment_pending", "lc_presentation_closing", "lc_shipment_date_near", "lot_expiring_unallocated", "quotation_below_margin_floor", "registration_expiring"]);
    expect(viewer.items.every((i) => i.actions.map((x) => x.code).join() === "open" && i.amount === null)).toBe(true);
    await expect(alertsApi.snooze(trade.key, { days: 1 })).rejects.toMatchObject({ status: 403 });
    await expect(alertsApi.assign(trade.key, null)).rejects.toMatchObject({ status: 403 });
    await expect(alertsApi.snooze(finance.key, { days: 1 })).rejects.toMatchObject({ status: 404, code: "alert_not_found" });

    // finance: proceeds alerts are theirs to snooze; registration alerts need settings:manage, so they stay read-only.
    setMockActor({ role: "finance" });
    const fin = await alertsApi.list();
    expect(fin.items.find((i) => i.key === finance.key)!.actions.map((x) => x.code)).toContain("snooze");
    expect(fin.items.find((i) => i.key === registration.key)!.actions.map((x) => x.code)).toEqual(["open"]);
    await expect(alertsApi.snooze(finance.key, { days: 1 })).resolves.toMatchObject({ key: finance.key });

    // admin has finance:read but not finance:write, and does manage settings.
    setMockActor({ role: "admin" });
    const adm = await alertsApi.list({ includeSnoozed: true });
    expect(adm.items.find((i) => i.key === finance.key)!.actions.map((x) => x.code)).toEqual(["open"]);
    expect(adm.items.find((i) => i.key === registration.key)!.actions.map((x) => x.code)).toContain("snooze");
    await expect(alertsApi.snooze(finance.key, { days: 1 })).rejects.toMatchObject({ status: 403 });
  });
});

describe("alerts: rules", () => {
  it("reads the filters from the URL in the server's order, drops unknown values, and writes them back", () => {
    const sp = new URLSearchParams("kind=scrip_expiring&kind=nope&kind=ebrc_missing&severity=info&severity=critical&assignee=me&due_before=2026-12-31&include_snoozed=true&x=1");
    const f = filtersFromParams(sp);
    expect(f).toEqual({ kinds: ["ebrc_missing", "scrip_expiring"], severities: ["critical", "info"], assignee: "me", dueBefore: "2026-12-31", includeSnoozed: true });
    expect(paramsWithFilters(sp, f)).toBe("x=1&kind=ebrc_missing&kind=scrip_expiring&severity=critical&severity=info&assignee=me&due_before=2026-12-31&include_snoozed=true");
    expect(paramsWithFilters(sp, NO_FILTERS)).toBe("x=1");
    expect(filtersFromParams(new URLSearchParams("assignee=bogus&due_before=soon&include_snoozed=1"))).toEqual(NO_FILTERS);
    expect(filtersFromParams(new URLSearchParams("assignee=none")).assignee).toBe("none");
    expect(filtersFromParams(new URLSearchParams("assignee=11111111-1111-4111-8111-111111111111")).assignee).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("keys differ by filters and by limit, so the card and the page never share an entry", () => {
    expect(JSON.stringify(alertKeys.list({}, 5))).not.toBe(JSON.stringify(alertKeys.list({}, 50)));
    expect(JSON.stringify(alertKeys.list({ kinds: ["ebrc_missing"] }, 50))).not.toBe(JSON.stringify(alertKeys.list({}, 50)));
  });

  it("works out the due state from days_left", () => {
    expect(dueState({ days_left: -9, due_on: "2026-11-30" })).toEqual({ state: "overdue", days: 9 });
    expect(dueState({ days_left: 0, due_on: "2026-12-09" })).toEqual({ state: "today", days: 0 });
    expect(dueState({ days_left: 5, due_on: "2026-12-14" })).toEqual({ state: "upcoming", days: 5 });
    expect(dueState({ days_left: null, due_on: null })).toBeNull();
  });

  it("checks a custom snooze day: 09:00 workspace time, at least an hour and at most 90 days away", () => {
    const zone = "Asia/Kolkata";
    expect(instantAt("2026-12-20", 9, zone)).toBe("2026-12-20T03:30:00.000Z");
    expect(instantAt("2026-07-01", 9, "America/New_York")).toBe("2026-07-01T13:00:00.000Z");
    const now = Date.parse("2026-12-10T05:00:00Z"); // 10:30 in Kolkata
    expect(checkSnoozeDay("2026-12-10", zone, now)).toEqual({ ok: false, reason: "tooSoon" });
    expect(checkSnoozeDay("2026-12-11", zone, now)).toEqual({ ok: true, until: "2026-12-11T03:30:00.000Z" });
    expect(checkSnoozeDay("2027-03-10", zone, now)).toMatchObject({ ok: true });
    expect(checkSnoozeDay("2027-03-12", zone, now)).toEqual({ ok: false, reason: "tooFar" });
    expect(checkSnoozeDay(null, zone, now)).toEqual({ ok: false, reason: "invalid" });
  });
});
