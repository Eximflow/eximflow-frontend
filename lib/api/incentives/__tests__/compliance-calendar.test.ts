import { afterEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { incentivesApi } from "../mock";
import { incentivesHttp } from "../http";

const item = {
  id: "registration_renewal:1",
  kind: "registration_renewal",
  kind_label: "Registration renewal",
  title: "LUT AD2704260012345 expires",
  due_on: "2027-03-31",
  subject_type: "company_registration",
  subject_id: "00000000-0000-4000-8000-000000000001",
  href: "/settings/registrations",
  pack_code: "IN",
  done: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
  setApiMode(null);
});

describe("incentivesHttp.calendar", () => {
  it("calls GET /compliance/calendar with from, to and kind and returns the items", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ items: [item] }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    setApiMode("http");
    const res = await incentivesHttp.calendar({ from: "2027-01-01", to: "2027-06-30", kind: ["registration_renewal", "claim_deadline"] });
    expect(res.items).toEqual([item]);
    const calls = fetchMock.mock.calls as unknown as [unknown, unknown?][];
    const first = calls[0]![0];
    const url = new URL(first instanceof Request ? first.url : String(first), "http://localhost");
    expect(url.pathname.endsWith("/compliance/calendar")).toBe(true);
    expect(url.searchParams.get("from")).toBe("2027-01-01");
    expect(url.searchParams.get("to")).toBe("2027-06-30");
    expect(url.searchParams.getAll("kind")).toEqual(["registration_renewal", "claim_deadline"]);
  });

  it("sends exactly from and to, and no kind, when no kind is filtered", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    setApiMode("http");
    await incentivesHttp.calendar({ from: "2026-09-11", to: "2027-06-08" });
    const calls = fetchMock.mock.calls as unknown as [unknown, unknown?][];
    const first = calls[0]![0];
    const url = new URL(first instanceof Request ? first.url : String(first), "http://localhost");
    expect([...url.searchParams.entries()]).toEqual([
      ["from", "2026-09-11"],
      ["to", "2027-06-08"],
    ]);
  });

  it("mock mode still serves the calendar through the switchable adapter", async () => {
    setApiMode("mock");
    const res = await incentivesApi.calendar({ kind: ["registration_renewal"] });
    expect(res.items.length).toBeGreaterThan(0);
    expect(res.items.every((i) => i.kind === "registration_renewal" && i.pack_code)).toBe(true);
  });
});
