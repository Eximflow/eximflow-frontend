import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { etagFor, setApiMode } from "@/lib/api/core";
import { riskApi } from "../index";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function stub(body: unknown = {}, status = 200) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
      return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("risk http adapter", () => {
  it("AC1/AC5: list_screenings with the server's filters and pages; get_screening; list_screening_lists", async () => {
    const calls = stub({ items: [], next_cursor: null });
    await riskApi.listScreenings({ unresolved: true, latest_only: true, party_id: "p1", status: "potential_match" }, { cursor: "50", limit: 25 });
    expect(calls[0].url.pathname).toBe("/api/v1/screenings");
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ unresolved: "true", latest_only: "true", party_id: "p1", status: "potential_match", cursor: "50", limit: "25" });
    await riskApi.getScreening("s 1");
    expect(calls[1].url.pathname).toBe("/api/v1/screenings/s%201");
    await riskApi.listScreeningLists();
    expect(calls[2].url.pathname).toBe("/api/v1/screening-lists");
    await riskApi.listPartyScreenings("p1", { limit: 10 });
    expect(calls[3].url.pathname).toBe("/api/v1/parties/p1/screenings");
    expect(calls[3].url.searchParams.get("limit")).toBe("10");
  });

  it("AC3/AC4: screen_party is a POST with an Idempotency-Key; decide_screening_match sends If-Match and the reference", async () => {
    const calls = stub({});
    await riskApi.runScreening("p1", { idempotencyKey: "idem-1" });
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url.pathname).toBe("/api/v1/parties/p1/screenings");
    expect(calls[0].headers["Idempotency-Key"]).toBe("idem-1");
    await riskApi.decideMatch("m1", { decision: "authorised", reason: "Licence covers these goods.", authorisation_reference: "OFSI INT/2026/123" }, { ifMatch: etagFor(2) });
    expect(calls[1].url.pathname).toBe("/api/v1/screening-matches/m1/decide");
    expect(calls[1].headers["If-Match"]).toBe('W/"2"');
    expect(calls[1].body).toEqual({ decision: "authorised", reason: "Licence covers these goods.", authorisation_reference: "OFSI INT/2026/123" });
  });

  it("AC3: the backend's 403 text reaches the caller", async () => {
    stub({ title: "Forbidden", status: 403, detail: "Only owners can authorise a confirmed match.", code: "authorise_owner_only" }, 403);
    await expect(riskApi.decideMatch("m1", { decision: "authorised", reason: "Licence covers it.", authorisation_reference: "x" }, { ifMatch: etagFor(1) })).rejects.toMatchObject({
      kind: "forbidden",
      message: expect.stringContaining("Only owners"),
    });
  });

  it("insurance policies and declarations: CRUD paths, If-Match, transitions", async () => {
    const calls = stub({});
    await riskApi.updatePolicy("pol1", { notes: "x" }, { ifMatch: etagFor(3) });
    expect(calls[0]).toMatchObject({ method: "PATCH", body: { notes: "x" } });
    expect(calls[0].url.pathname).toBe("/api/v1/insurance-policies/pol1");
    expect(calls[0].headers["If-Match"]).toBe('W/"3"');
    await riskApi.archivePolicy("pol1", { ifMatch: etagFor(4) });
    expect(calls[1].method).toBe("DELETE");
    await riskApi.listDeclarations({ policy_id: "pol1", status: "declared" });
    expect(calls[2].url.search).toBe("?policy_id=pol1&status=declared");
    await riskApi.transitionDeclaration("d1", { to: "cancelled", reason: "Buyer cancelled" }, { ifMatch: etagFor(2) });
    expect(calls[3].url.pathname).toBe("/api/v1/insurance-declarations/d1/transitions");
    expect(calls[3].body).toEqual({ to: "cancelled", reason: "Buyer cancelled" });
  });

  it("turns problem+json into typed errors", async () => {
    stub({ title: "Not allowed now", status: 409, detail: "Held", code: "screening_unresolved" }, 409);
    await expect(riskApi.listScreenings({})).rejects.toMatchObject({ kind: "conflict", code: "screening_unresolved" });
  });
});
