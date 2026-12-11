import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, hasMockOp, setApiMode } from "@/lib/api/core";
import { fixtureId, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { tallyHttp, tallyMock as m, type TallyReview } from "@/lib/api/tally";
import { reviewFixtures } from "@/lib/api/tally/fixtures";

type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];

function stubFetch(respond: (c: Call) => unknown) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const c: Call = { url: String(url), method: init.method ?? "GET", body: init.body === undefined ? undefined : JSON.parse(String(init.body)) };
      calls.push(c);
      return new Response(JSON.stringify(respond(c)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
}

beforeEach(() => resetSetupMocks());
afterEach(() => {
  setApiMode(null);
  setMockActor(null);
  vi.unstubAllGlobals();
});

const ledgerReview = () => reviewFixtures()[0];
const stockReview = () => reviewFixtures()[1];

describe("Tally read-back reviews: http and mock agree (AC6)", () => {
  it("http_and_mock_agree", async () => {
    // http: the two operations on their generated paths, with the query and body the screen sends.
    setApiMode("http");
    stubFetch((c) => (c.method === "GET" ? { items: reviewFixtures(), next_cursor: null } : { ...ledgerReview(), status: "linked" }));
    const listed = await tallyHttp.reviews({ status: "linked", kind: "ledger", cursor: "50", limit: 50 });
    const u = new URL(calls[0].url, "http://x");
    expect(u.pathname).toMatch(/\/integrations\/tally\/reviews$/);
    expect(Object.fromEntries(u.searchParams)).toEqual({ status: "linked", kind: "ledger", cursor: "50", limit: "50" });
    const id = ledgerReview().id;
    await tallyHttp.resolveReview(id, { action: "link", party_id: fixtureId(20, 5) });
    expect(calls[1]).toMatchObject({ method: "POST", body: { action: "link", party_id: fixtureId(20, 5) } });
    expect(calls[1].url).toMatch(new RegExp(`/integrations/tally/reviews/${id}/resolve$`));

    // mock: the same two operations answer with the same shapes (page of TallyReviewRead, then the closed review).
    setApiMode("mock");
    expect(hasMockOp("list_tally_reviews")).toBe(true);
    expect(hasMockOp("resolve_tally_review")).toBe(true);
    const mocked = await callOp("list_tally_reviews");
    expect(Object.keys(mocked).sort()).toEqual(Object.keys(listed).sort());
    const keys = (r: TallyReview) => Object.keys(r).sort();
    expect(keys(mocked.items[0])).toEqual(keys(listed.items[0]));
    // Default is open; the ambiguous ledger has two candidates, the missing stock item is open too, the resolved one is not.
    expect(mocked.items.map((r) => r.status)).toEqual(["open", "open"]);
    expect(mocked.items.find((r) => r.kind === "ledger")!.candidates).toHaveLength(2);
    expect(mocked.items.find((r) => r.kind === "stock_item")!.reason).toBe("missing");
    expect((await callOp("list_tally_reviews", { query: { status: "linked" } })).items).toHaveLength(1);
    expect((await callOp("list_tally_reviews", { query: { kind: "stock_item" } })).items).toHaveLength(1);
    const linked = await callOp("resolve_tally_review", { path: { tally_review_id: id }, body: { action: "link", party_id: fixtureId(20, 5) } });
    expect(keys(linked)).toEqual(keys(listed.items[0]));
    expect(linked).toMatchObject({ status: "linked", party_id: fixtureId(20, 5) });
    expect((await callOp("list_tally_reviews")).items.map((r) => r.id)).toEqual([stockReview().id]);
  });

  it("mock follows the backend's resolve rules", async () => {
    setApiMode("mock");
    const id = ledgerReview().id;
    expect((await fails(callOp("resolve_tally_review", { path: { tally_review_id: id }, body: { action: "link" } }))).code).toBe("resolve_target_required");
    // A stock item's name can't be checked (the web app only gets ledger names); it keeps its Tally name when re-pointed.
    expect((await fails(callOp("resolve_tally_review", { path: { tally_review_id: stockReview().id }, body: { action: "link" } }))).code).toBe("resolve_target_required");
    // A party that already has a Tally ledger link (the resolved fixture's) can't take a second one.
    expect((await fails(callOp("resolve_tally_review", { path: { tally_review_id: id }, body: { action: "link", party_id: fixtureId(20, 2) } }))).code).toBe("party_already_linked");
    await callOp("resolve_tally_review", { path: { tally_review_id: id }, body: { action: "ignore" } });
    expect((await fails(callOp("resolve_tally_review", { path: { tally_review_id: id }, body: { action: "ignore" } }))).code).toBe("review_closed");
    expect((await fails(callOp("resolve_tally_review", { path: { tally_review_id: fixtureId(55, 99) }, body: { action: "ignore" } }))).status).toBe(404);
    // finance:read lists, finance:write resolves.
    setMockActor({ role: "viewer" });
    expect((await fails(m.reviews())).status).toBe(403);
    setMockActor({ role: "admin" });
    expect((await fails(m.resolveReview(stockReview().id, { action: "ignore" }))).status).toBe(403);
  });
});
