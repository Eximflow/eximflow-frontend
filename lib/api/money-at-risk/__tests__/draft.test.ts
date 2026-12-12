import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { isApiError } from "@/lib/api/core/errors";
import { setMockActor } from "@/lib/api/setup/mock-kit";
import { setTokenSource } from "@/lib/auth/token";
import { moneyAtRiskApi, moneyAtRiskHttp, moneyAtRiskMock, type MoneyAtRiskDraftResult } from "..";
import { moneyAtRiskFixture, SUGGESTED_PARTY } from "../fixtures";
import { moneyAtRiskKeys } from "../keys";
import { mockMoneyAtRiskDrafts, resetMoneyAtRiskMock } from "../mock";

const calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
let answer: unknown = {};
function stub() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", headers: (init.headers ?? {}) as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(answer), { status: init.method === "POST" ? 201 : 200, headers: { "Content-Type": "application/json" } });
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

const KEY = moneyAtRiskFixture().items.find((i) => i.suggested_party_id)!.key;

describe("money at risk: AI order and draft (http)", () => {
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    stub();
  });

  it("ac1_order_param: order=ai is sent with the kinds; the default order leaves it out of the query and the key", async () => {
    answer = moneyAtRiskFixture([], undefined, "ai");
    await moneyAtRiskApi.list({ kinds: ["scrip_expiring"], order: "ai" });
    const url = new URL(calls[0].url);
    expect(url.searchParams.get("order")).toBe("ai");
    expect(url.searchParams.getAll("kind")).toEqual(["scrip_expiring"]);
    await moneyAtRiskApi.list({ order: "default" });
    expect(new URL(calls[1].url).searchParams.has("order")).toBe(false);
    expect(moneyAtRiskKeys.list({ order: "default" })).toEqual(moneyAtRiskKeys.list({}));
    expect(moneyAtRiskKeys.list({ order: "ai" })).not.toEqual(moneyAtRiskKeys.list({}));
  });

  it("draft is POST /money-at-risk/{item_key}/draft with the body as given and no Idempotency-Key", async () => {
    const result: MoneyAtRiskDraftResult = { approval_id: "9c100000-0000-4000-8000-000000000001", summary: "Message to Shah", status: "pending", ai_drafted: true };
    answer = result;
    const body = { party_id: "pty_atlas", contact_id: null, channel: "email" as const, note: null };
    await expect(moneyAtRiskApi.draft(KEY, body)).resolves.toEqual(result);
    expect(calls[0]).toMatchObject({ method: "POST", body });
    expect(decodeURIComponent(new URL(calls[0].url).pathname)).toMatch(new RegExp(`/money-at-risk/${KEY.replace(/[:.]/g, "\\$&")}/draft$`));
    expect(Object.keys(calls[0].headers).map((h) => h.toLowerCase())).not.toContain("idempotency-key");
  });
});

describe("money at risk: mock", () => {
  beforeEach(() => {
    setApiMode("mock");
    setMockActor({ role: "owner" });
  });

  it("ac5_mock_and_http_agree: order=ai puts the ranked items first by rank, unranked after in the default order; both read the same shape", async () => {
    const def = await moneyAtRiskMock.list();
    const ai = await moneyAtRiskMock.list({ order: "ai" });
    expect(ai.items).toHaveLength(def.items.length);
    const ranked = ai.items.filter((i) => i.ai_rank != null);
    expect(ai.items.slice(0, ranked.length)).toEqual(ranked);
    expect(ranked.map((i) => i.ai_rank)).toEqual([...ranked.map((i) => i.ai_rank as number)].sort((a, b) => a - b));
    const unranked = ai.items.filter((i) => i.ai_rank == null);
    expect(unranked.map((i) => i.key)).toEqual(def.items.filter((i) => i.ai_rank == null).map((i) => i.key));
    expect(ai.ai?.items_ranked).toBe(ranked.length);
    // Sentences are at most 240 characters, and only ranked items have one.
    for (const i of ai.items) expect(i.ai_explanation == null || i.ai_explanation.length <= 240).toBe(true);
    expect(unranked.every((i) => i.ai_explanation == null)).toBe(true);
    // The mock and the http client answer the same list: the http client reads the fixture's own JSON back unchanged.
    setApiMode("http");
    const stubbed = moneyAtRiskFixture([], ai.generated_at, "ai");
    answer = stubbed;
    calls.length = 0;
    stub();
    const release2 = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    try {
      expect(await moneyAtRiskHttp.list({ order: "ai" })).toEqual(JSON.parse(JSON.stringify(stubbed)));
    } finally {
      release2();
    }
    expect(JSON.parse(JSON.stringify(stubbed)).items.map((i: { key: string }) => i.key)).toEqual(ai.items.map((i) => i.key));
  });

  it("a draft goes to Approvals as a pending approval and the item stays at risk (module state)", async () => {
    const r = await moneyAtRiskMock.draft(KEY, { party_id: SUGGESTED_PARTY[1], contact_id: null, channel: "email", note: "Please confirm by Friday" });
    expect(r).toMatchObject({ status: "pending", ai_drafted: true });
    expect(r.approval_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.summary).toMatch(/^Message to /);
    expect(mockMoneyAtRiskDrafts()).toHaveLength(1);
    expect(mockMoneyAtRiskDrafts()[0]).toMatchObject({ item_key: KEY, channel: "email", note: "Please confirm by Friday" });
    expect((await moneyAtRiskMock.list()).items.some((i) => i.key === KEY)).toBe(true);
  });

  it("follows the backend's check order: permission, item, party, contact", async () => {
    const code = async (p: Promise<unknown>) => {
      try {
        await p;
        return "ok";
      } catch (e) {
        return isApiError(e) ? `${e.status}:${e.code ?? e.kind}` : "other";
      }
    };
    const body = { party_id: "pty_rheinfeld", contact_id: null, channel: "email" as const, note: null };
    // An unknown item beats a bad party, and a bad party beats a missing contact.
    expect(await code(moneyAtRiskMock.draft("gone:item:1", { ...body, party_id: "nobody" }))).toBe("404:item_not_found");
    expect(await code(moneyAtRiskMock.draft(KEY, { ...body, party_id: "nobody" }))).toBe("422:party_unavailable");
    expect(await code(moneyAtRiskMock.draft(KEY, { ...body, channel: "whatsapp" }))).toBe("422:no_contact");
    expect(await code(moneyAtRiskMock.draft(KEY, { ...body, contact_id: "con_999" }))).toBe("422:no_contact");
    expect(await code(moneyAtRiskMock.draft(KEY, { ...body, party_id: "pty_noor", channel: "whatsapp" }))).toBe("ok");
    // Without finance:write the permission check comes first, even for an unknown item.
    setMockActor({ role: "admin" });
    expect(await code(moneyAtRiskMock.draft("gone:item:1", body))).toMatch(/^403:/);
    expect(mockMoneyAtRiskDrafts()).toHaveLength(1);
  });
});
