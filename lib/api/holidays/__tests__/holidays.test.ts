import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { problemCode } from "@/lib/api/core/errors";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { holidayRows, reasonFor, validateOverride, yearOptions } from "../logic";
import "../mock";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("holidays on the real API (http mode)", () => {
  it("calls the four operations with their method, path and query", async () => {
    setApiMode("http");
    const calls: { path: string; method: string; search: string; body?: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const u = new URL(url, "http://x");
        calls.push({ path: u.pathname.replace(/^\/api\/v1/, ""), method: init.method ?? "GET", search: u.search, body: init.body ? JSON.parse(String(init.body)) : undefined });
        return init.method === "DELETE" ? new Response(null, { status: 204 }) : json({});
      }),
    );
    await callOp("list_calendar_holidays", { query: { country: "AE", year: 2027 } });
    await callOp("add_calendar_holiday_override", { body: { country: "AE", day: "2027-03-10", kind: "add", reason: "Eid" } });
    await callOp("archive_calendar_holiday_override", { path: { override_id: "o1" } });
    await callOp("calendar_business_days", { query: { country: "AE", from: "2027-03-01", days: 5 } });
    expect(calls.map((c) => `${c.method} ${c.path}${c.search}`)).toEqual([
      "GET /calendar/holidays?country=AE&year=2027",
      "POST /calendar/holidays",
      "DELETE /calendar/holidays/o1",
      "GET /calendar/business-days?country=AE&from=2027-03-01&days=5",
    ]);
    expect(calls[1].body).toEqual({ country: "AE", day: "2027-03-10", kind: "add", reason: "Eid" });
  });
});

describe("holidays mock adapter", () => {
  it("lists library holidays, then a workspace addition and a removal, then the undo", async () => {
    const base = await callOp("list_calendar_holidays", { query: { country: "AE", year: 2027 } });
    expect(base.calendar_known).toBe(true);
    expect(base.items.map((h) => h.day)).toEqual(["2027-01-01", "2027-12-02", "2027-12-03"]);

    const eid = await callOp("add_calendar_holiday_override", { body: { country: "ae", day: "2027-03-10", kind: "add", reason: "Eid al-Fitr (announced)" } });
    const gone = await callOp("add_calendar_holiday_override", { body: { country: "AE", day: "2027-12-03", kind: "remove", reason: "Port works" } });
    const after = await callOp("list_calendar_holidays", { query: { country: "AE", year: 2027 } });
    // A removed library holiday stays listed with its library name, source workspace, kind remove and the override id.
    expect(after.items.map((h) => `${h.day}:${h.source}:${h.kind}`)).toEqual(["2027-01-01:library:null", "2027-03-10:workspace:add", "2027-12-02:library:null", "2027-12-03:workspace:remove"]);
    expect(after.items.find((h) => h.kind === "remove")).toMatchObject({ name: "National Day holiday", override_id: gone.id });
    expect(after.overrides.map((o) => o.kind).sort()).toEqual(["add", "remove"]);
    // The addition belongs to its year only.
    expect((await callOp("list_calendar_holidays", { query: { country: "AE", year: 2028 } })).overrides).toEqual([]);

    await callOp("archive_calendar_holiday_override", { path: { override_id: eid.id } });
    await callOp("archive_calendar_holiday_override", { path: { override_id: gone.id } });
    expect((await callOp("list_calendar_holidays", { query: { country: "AE", year: 2027 } })).items).toHaveLength(3);
    expect((await fails(callOp("archive_calendar_holiday_override", { path: { override_id: eid.id } }))).problem.status).toBe(404);
  });

  it("allows one live change per country, subdivision and day, whatever the kind", async () => {
    await callOp("add_calendar_holiday_override", { body: { country: "AE", day: "2027-03-10", kind: "add", reason: "Eid" } });
    const err = await fails(callOp("add_calendar_holiday_override", { body: { country: "AE", day: "2027-03-10", kind: "remove", reason: "Works" } }));
    expect(err.problem.status).toBe(409);
    expect(problemCode(err.problem)).toBe("holiday_override_exists");
    // Another subdivision is another key.
    await callOp("add_calendar_holiday_override", { body: { country: "AE", subdivision: "DU", day: "2027-03-10", kind: "add", reason: "Eid" } });
  });

  it("requires a reason and settings:manage for a write", async () => {
    expect((await fails(callOp("add_calendar_holiday_override", { body: { country: "AE", day: "2027-03-10", kind: "add", reason: "  " } }))).problem.status).toBe(422);
    setCurrentDemo("demo_viewer");
    expect((await fails(callOp("add_calendar_holiday_override", { body: { country: "AE", day: "2027-03-10", kind: "add", reason: "Eid" } }))).problem.status).toBe(403);
    expect((await callOp("list_calendar_holidays", { query: { country: "AE", year: 2027 } })).items.length).toBeGreaterThan(0);
  });

  it("counts business days over weekends and holidays, and tells when there is no calendar", async () => {
    // Thu 24 Dec 2026 in India: Fri 25 Dec is Christmas, 26-27 is the weekend: 1 business day later is Mon 28 Dec.
    expect((await callOp("calendar_business_days", { query: { country: "IN", from: "2026-12-24", days: 1 } })).date).toBe("2026-12-28");
    // The workspace works on Christmas: the next business day is Friday the 25th.
    await callOp("add_calendar_holiday_override", { body: { country: "IN", day: "2026-12-25", kind: "remove", reason: "Port works" } });
    expect((await callOp("calendar_business_days", { query: { country: "IN", from: "2026-12-24", days: 1 } })).date).toBe("2026-12-25");
    expect(await callOp("calendar_business_days", { query: { country: "BR", from: "2026-03-20", days: 3 } })).toEqual({ date: "2026-03-25", calendar_known: false });
    expect((await callOp("calendar_business_days", { query: { country: "IN", from: "2026-03-20", days: 0 } })).date).toBe("2026-03-20");
    // 0 days from a weekend rolls forward to the next business day (Sat 21 Mar 2026 -> Mon 23 Mar).
    expect((await callOp("calendar_business_days", { query: { country: "IN", from: "2026-03-21", days: 0 } })).date).toBe("2026-03-23");
  });
});

describe("holidays logic", () => {
  const list = {
    items: [
      { day: "2027-03-10", name: "Eid al-Fitr (announced)", source: "workspace" as const, kind: "add" as const, override_id: "o1" },
      { day: "2027-01-26", name: "Republic Day", source: "library" as const, kind: null, override_id: null },
    ],
    overrides: [
      { override_id: "o1", day: "2027-03-10", kind: "add" as const, reason: "Eid al-Fitr (announced)", subdivision: null, effective: true },
      { override_id: "o2", day: "2027-08-15", kind: "remove" as const, reason: "Port works", subdivision: null, effective: true },
    ],
  };
  it("merges removals into the day-ordered rows once", () => {
    expect(holidayRows(list).map((r) => `${r.day}:${r.kind}`)).toEqual(["2027-01-26:null", "2027-03-10:add", "2027-08-15:remove"]);
    expect(reasonFor(list, "o2")).toBe("Port works");
    const withItem = { ...list, items: [...list.items, { day: "2027-08-15", name: "Independence Day", source: "library" as const, kind: "remove" as const, override_id: "o2" }] };
    expect(holidayRows(withItem).filter((r) => r.override_id === "o2")).toHaveLength(1);
  });
  it("validates the day (inside the year) and the reason", () => {
    expect(validateOverride({ day: null, reason: "" }, 2027)).toEqual({ day: "dayRequired", reason: "reasonRequired" });
    expect(validateOverride({ day: "2026-03-10", reason: "Eid" }, 2027)).toEqual({ day: "dayYear" });
    expect(validateOverride({ day: "2027-03-10", reason: "Eid" }, 2027)).toEqual({});
  });
  it("offers last year to two years ahead", () => {
    expect(yearOptions(2026)).toEqual([2025, 2026, 2027, 2028]);
  });
});
