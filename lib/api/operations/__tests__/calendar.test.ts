import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { operationsApi } from "..";
import type { CalendarEvent, CalendarRange } from "../types";

const event: CalendarEvent = {
  id: "cutoff:si:b1",
  kind: "cutoff",
  label: "SI cut-off",
  at: "2026-12-03T09:30:00Z",
  all_day: false,
  time_zone: "Asia/Kolkata",
  subject_type: "shipment",
  subject_id: "7d0f1d3e-0000-4000-8000-000000000001",
  ref: "EXP-0418",
  detail: "Hapag-Lloyd · Nhava Sheva",
  done: false,
};

function stubFetch(body: CalendarRange) {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  return urls;
}

describe("calendar over list_calendar_events", () => {
  beforeEach(() => setApiMode("http"));
  afterEach(() => {
    setApiMode(null);
    vi.unstubAllGlobals();
  });

  it("calls GET /calendar with from, to and repeated kind filters, and returns the events", async () => {
    const urls = stubFetch({ items: [event] });
    const res = await operationsApi.calendar({ from: "2026-12-01T00:00:00Z", to: "2026-12-08T00:00:00Z", kinds: ["cutoff", "eta"] });
    const u = new URL(urls[0]);
    expect(u.pathname.replace(/^\/api\/v1/, "")).toBe("/calendar");
    expect(u.searchParams.get("from")).toBe("2026-12-01T00:00:00Z");
    expect(u.searchParams.get("to")).toBe("2026-12-08T00:00:00Z");
    expect(u.searchParams.getAll("kind")).toEqual(["cutoff", "eta"]);
    expect(res.items).toEqual([event]);
  });

  it("omits kind when no filter is chosen and passes an empty range through", async () => {
    const urls = stubFetch({ items: [] });
    const res = await operationsApi.calendar({ from: "2026-12-01T00:00:00Z", to: "2026-12-08T00:00:00Z" });
    expect(new URL(urls[0]).searchParams.has("kind")).toBe(false);
    expect(res.items).toEqual([]);
  });
});
