import { describe, expect, it } from "vitest";
import { createMockStore, fromNow, dayFromNow, mockPage, mockResponse, HOUR } from "@/lib/api/core/mock";
import { ConflictError, isApiError } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";

type Row = { id: string; name: string; country: string; version?: number; archived_at?: string | null };
const seed: Row[] = [
  { id: "p1", name: "Demo Chemie Handel GmbH", country: "DE", version: 1 },
  { id: "p2", name: "Demo Noor Foodstuff LLC", country: "AE", version: 3 },
  { id: "p3", name: "Demo Auto Parts Inc.", country: "US", version: 1 },
];

describe("mock helpers", () => {
  it("returns deep copies after latency", async () => {
    const v = { a: { b: 1 } };
    const out = await mockResponse(v, 0);
    out.a.b = 2;
    expect(v.a.b).toBe(1);
  });
  it("makes times relative to now", () => {
    expect(Math.abs(Date.parse(fromNow(HOUR)) - (Date.now() + HOUR))).toBeLessThan(50);
    expect(dayFromNow(0)).toBe(new Date().toISOString().slice(0, 10));
  });
  it("pages with opaque cursors", () => {
    const items = Array.from({ length: 5 }, (_, i) => i);
    const first = mockPage(items, { limit: 2 });
    expect(first).toEqual({ items: [0, 1], next_cursor: "2" });
    expect(mockPage(items, { limit: 2, cursor: "4" })).toEqual({ items: [4], next_cursor: null });
  });
});

describe("createMockStore", () => {
  it("lists with search, filter and pages", () => {
    const s = createMockStore(seed, { idPrefix: "pty", label: "Party" });
    expect(s.list({ q: "noor", searchIn: ["name"] }).map((r) => r.id)).toEqual(["p2"]);
    expect(s.list({ filter: (r) => r.country === "US" }).map((r) => r.id)).toEqual(["p3"]);
    expect(s.page({ limit: 2 }).next_cursor).toBe("2");
  });

  it("creates, updates with versions and rejects stale If-Match with a 412", () => {
    const s = createMockStore(seed, { idPrefix: "pty" });
    const created = s.create({ name: "Demo Pharma BV", country: "NL" });
    expect(created.id).toMatch(/^pty_mock_/);
    expect(created.version).toBe(1);
    const updated = s.update("p2", { name: "Demo Noor Foodstuff Trading LLC" }, etagFor(3));
    expect(updated.version).toBe(4);
    let err: unknown;
    try {
      s.update("p2", { name: "stale" }, etagFor(3));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).serverVersion).toBe(4);
  });

  it("archives, refuses edits while archived, restores", () => {
    const s = createMockStore(seed);
    s.archive("p1");
    expect(s.list().map((r) => r.id)).not.toContain("p1");
    expect(s.list({ includeArchived: true }).map((r) => r.id)).toContain("p1");
    expect(() => s.update("p1", { name: "x" })).toThrow();
    try {
      s.update("p1", { name: "x" });
    } catch (e) {
      expect(isApiError(e, "archived")).toBe(true);
    }
    s.restore("p1");
    expect(s.get("p1").archived_at).toBeNull();
  });

  it("404s on unknown ids, notifies subscribers and resets", () => {
    const s = createMockStore(seed, { label: "Party" });
    expect(() => s.get("nope")).toThrow(/Party was not found/);
    let n = 0;
    const off = s.subscribe(() => n++);
    s.remove("p3");
    s.reset();
    off();
    expect(n).toBe(2);
    expect(s.has("p3")).toBe(true);
  });
});
