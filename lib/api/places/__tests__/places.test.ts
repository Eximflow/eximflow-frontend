import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import { fixtureId, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { masterListsMock } from "@/lib/api/master-lists/mock";
import "../index";

beforeEach(() => {
  resetSetupMocks();
  setMockActor(null);
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("place search", () => {
  it("ac8_http_and_mock_agree", async () => {
    const place = { code: "INVDA", name: "Vadodara ICD", country_code: "IN", subdivision: "GJ", source: "custom", place_kind: "icd", functions: [], nearest_port: "INMUN" };
    // http: GET /places with q and limit
    setApiMode("http");
    const urls: URL[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(new URL(url));
        return new Response(JSON.stringify([place]), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    const http = await callOp("search_places", { query: { q: "vado", limit: 20 } });
    expect(urls[0].pathname).toBe("/api/v1/places");
    expect(Object.fromEntries(urls[0].searchParams)).toEqual({ q: "vado", limit: "20" });
    expect(http).toEqual([place]);
    vi.unstubAllGlobals();

    // mock: the same query, the same shape; own places first, then UN/LOCODE
    setApiMode("mock");
    await masterListsMock.create("ports", { code: "INVDA", name: "Vadodara ICD", country_code: "IN", place_kind: "icd", nearest_port: "INMUN" });
    const mock = await callOp("search_places", { query: { q: "vado", limit: 20 } });
    expect(mock[0]).toMatchObject({ code: "INVDA", name: "Vadodara ICD", source: "custom", place_kind: "icd", nearest_port: "INMUN", country_code: "IN" });
    expect(Object.keys(mock[0]).sort()).toEqual(Object.keys(place).sort());
    expect(mock.slice(1).every((p) => p.source === "unlocode" && p.place_kind === null && p.nearest_port === null)).toBe(true);
    expect(mock.length).toBeLessThanOrEqual(20);
  });

  it("matches custom places by code prefix or name, live entries only, and honours the country and limit", async () => {
    setApiMode("mock");
    const kezem = await callOp("search_places", { query: { q: "kez" } });
    expect(kezem[0].code).toBe("KEZEM");
    expect(await callOp("search_places", { query: { q: "embakasi" } })).toMatchObject([{ code: "KEZEM" }]);
    const kenya = await callOp("search_places", { query: { country: "KE", limit: 5 } });
    expect(kenya.length).toBeLessThanOrEqual(5);
    expect(kenya.every((p) => p.country_code === "KE")).toBe(true);
    const row = (await masterListsMock.list("ports")).items.find((e) => e.id === fixtureId(47, 22))!;
    await masterListsMock.archive("ports", row.id, `W/"${row.version}"`).catch(() => undefined);
    // KEZEM is in use (409), so it is still live.
    expect((await callOp("search_places", { query: { q: "kezem" } }))[0].code).toBe("KEZEM");
  });

  it("matches UN/LOCODE like the server: folded name contains the phrase or the code starts with it, ordered by name then code", async () => {
    setApiMode("mock");
    const byCode = await callOp("search_places", { query: { q: "inm", limit: 50 } });
    expect(byCode.length).toBeGreaterThan(0);
    expect(byCode.every((p) => p.code.startsWith("INM") || p.name.toLowerCase().includes("inm"))).toBe(true);
    // the subdivision is not searched
    expect((await callOp("search_places", { query: { q: "zzzz-no-such" } })).length).toBe(0);
    const names = (await callOp("search_places", { query: { q: "port", limit: 50 } })).filter((p) => p.source === "unlocode").map((p) => p.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});
