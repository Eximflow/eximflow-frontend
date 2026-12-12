/** Refund account status (#366): http request shapes, the mock's server rules, the banner decision. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, etagOf, setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { dayKey } from "@/lib/dates";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { bankAccountsHttp, bankAccountsMock as m, MOCK_REFUND_RULE, refundBannerState, refundBannerStateAcrossEntities, refundStatusReset, ruleForAccount, type BankAccount } from "@/lib/api/bank-accounts";
import { setMockRefundRules } from "@/lib/api/bank-accounts/mock";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
function stubFetch(respond: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), headers: Object.fromEntries(new Headers(init?.headers).entries()), body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      return new Response(JSON.stringify(respond(call)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a failure");
}

const inr = async () => (await m.list()).items.find((a) => a.currency === "INR")!;
const usd = async () => (await m.list()).items.find((a) => a.currency === "USD")!;

beforeEach(() => {
  resetSetupMocks();
  setMockRefundRules(null);
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("http adapter and mock agree on request shapes", () => {
  it("PUTs the status with If-Match and reads the rules with an optional entity", async () => {
    setApiMode("http");
    const account = await (async () => {
      setApiMode("mock");
      const a = await inr();
      setApiMode("http");
      return a;
    })();
    const calls = stubFetch((c) => (c.url.includes("refund-account-rules") ? [MOCK_REFUND_RULE] : { ...account, refund_account_status: "validated" }));
    await bankAccountsHttp.setRefundStatus(account.id, { status: "validated", checked_on: "2026-12-01", note: "PFMS ok" }, etagOf(account));
    await bankAccountsHttp.refundRules("0190f0d4-7c1a-7000-9000-0000000e0001");
    const put = calls[0];
    expect(put.method).toBe("PUT");
    expect(new URL(put.url, "http://x").pathname).toBe(`/api/v1/bank-accounts/${account.id}/refund-status`);
    expect(put.headers["if-match"]).toBe(`W/"${account.version}"`);
    expect(put.body).toEqual({ status: "validated", checked_on: "2026-12-01", note: "PFMS ok" });
    expect(calls[1].method).toBe("GET");
    expect(new URL(calls[1].url, "http://x").searchParams.get("entity_id")).toBe("0190f0d4-7c1a-7000-9000-0000000e0001");
  });
});

describe("mock: set_bank_account_refund_status follows the server", () => {
  it("AC1 sets validated on an INR account, bumps the version and keeps the checked date and note", async () => {
    const a = await inr();
    const saved = await m.setRefundStatus(a.id, { status: "validated", checked_on: dayKey(Date.now()), note: "Seen on the portal" }, etagOf(a));
    expect(saved.refund_account_status).toBe("validated");
    expect(saved.refund_account_checked_on).toBe(dayKey(Date.now()));
    expect(saved.refund_account_note).toBe("Seen on the portal");
    expect(saved.version).toBe(a.version + 1);
  });

  it("the same body again is a 200 without a new version", async () => {
    const a = await inr();
    const body = { status: "registered" as const, checked_on: null, note: null };
    const first = await m.setRefundStatus(a.id, body, etagOf(a));
    const again = await m.setRefundStatus(a.id, body, etagOf(first));
    expect(again.version).toBe(first.version);
  });

  it("AC5 refuses a stale version (412), a missing If-Match (428) and a future date (422 on checked_on)", async () => {
    const a = await inr();
    expect((await fails(m.setRefundStatus(a.id, { status: "validated" }, `W/"${a.version + 5}"`))).status).toBe(412);
    expect((await fails(m.setRefundStatus(a.id, { status: "validated" }, ""))).status).toBe(428);
    const future = await fails(m.setRefundStatus(a.id, { status: "validated", checked_on: "2999-01-01" }, etagOf(a)));
    expect(future.status).toBe(422);
    expect(future.code).toBe("refund_account_checked_on");
    expect(future.message).toMatch(/can't be after today/);
  });

  it("AC5 refuses a status other than none on an account in another currency (422 refund_account_currency)", async () => {
    const a = await usd();
    const e = await fails(m.setRefundStatus(a.id, { status: "validated" }, etagOf(a)));
    expect(e.status).toBe(422);
    expect(e.code).toBe("refund_account_currency");
    expect(e.message).toMatch(/Only a INR account/);
    expect((await m.setRefundStatus(a.id, { status: "none" }, etagOf(a))).refund_account_status).toBe("none");
  });

  it("AC5 refuses any status in a country whose pack has no rule (422 refund_account_not_in_pack)", async () => {
    setMockRefundRules([]);
    const a = await inr();
    expect((await fails(m.setRefundStatus(a.id, { status: "registered" }, etagOf(a)))).code).toBe("refund_account_not_in_pack");
    expect(await m.refundRules()).toEqual([]);
  });

  it("N3 refuses a note over 500 characters (422 on note)", async () => {
    const a = await inr();
    const e = await fails(m.setRefundStatus(a.id, { status: "registered", note: "x".repeat(501) }, etagOf(a)));
    expect(e.status).toBe(422);
    expect(e.fieldErrors.note).toBeTruthy();
  });

  it("needs finance:write", async () => {
    const a = await inr();
    setMockActor({ role: "sales" });
    expect((await fails(m.setRefundStatus(a.id, { status: "validated" }, etagOf(a)))).status).toBe(403);
  });

  it("changing the account's details sends validated back to registered", async () => {
    const a = await inr();
    const ok = await m.setRefundStatus(a.id, { status: "validated", checked_on: dayKey(Date.now()) }, etagOf(a));
    const edited = await m.update(a.id, { bank_name: "HDFC Bank Ltd" }, etagOf(ok));
    expect(edited.refund_account_status).toBe("registered");
    expect(refundStatusReset(ok, edited)).toBe(true);
    const harmless = await m.update(a.id, { label: "Main INR" }, etagOf(edited));
    expect(harmless.refund_account_status).toBe("registered");
  });
});

describe("rules per entity (S5)", () => {
  it("judges each entity on its own accounts and rules", () => {
    const acc = (entity_id: string, refund_account_status: string) => ({ entity_id, currency: "INR", archived_at: null, refund_account_status }) as unknown as BankAccount;
    const rulesFor = (a: { entity_id?: string | null }) => (a.entity_id === "in" ? [MOCK_REFUND_RULE] : []);
    // an INR account of an entity without the rule neither blocks nor warns
    expect(refundBannerStateAcrossEntities([acc("ae", "not_validated")], rulesFor)).toBe("none");
    // a validated account of another entity does not clear this entity's block
    expect(refundBannerStateAcrossEntities([acc("in", "not_validated"), acc("ae", "validated")], rulesFor)).toBe("block");
    expect(refundBannerStateAcrossEntities([acc("in", "registered")], rulesFor)).toBe("warn");
  });
});

describe("rules and the banner decision", () => {
  const acc = (over: Partial<BankAccount>) => ({ currency: "INR", archived_at: null, refund_account_status: "none", ...over }) as BankAccount;
  it("picks the rule whose currency fits the account", () => {
    expect(ruleForAccount([MOCK_REFUND_RULE], { currency: "INR" })).toBe(MOCK_REFUND_RULE);
    expect(ruleForAccount([MOCK_REFUND_RULE], { currency: "USD" })).toBeNull();
    expect(ruleForAccount([{ ...MOCK_REFUND_RULE, currency: null }], { currency: "USD" })).not.toBeNull();
  });
  it("AC2 to AC4 and AC6: block, warn, hidden", () => {
    const rules = [MOCK_REFUND_RULE];
    expect(refundBannerState([acc({ refund_account_status: "not_validated" })], rules)).toBe("block");
    expect(refundBannerState([acc({ refund_account_status: "registered" })], rules)).toBe("warn");
    expect(refundBannerState([acc({})], rules)).toBe("warn");
    expect(refundBannerState([acc({ refund_account_status: "not_validated" }), acc({ refund_account_status: "validated" })], rules)).toBe("none");
    expect(refundBannerState([acc({ currency: "USD" })], rules)).toBe("none");
    expect(refundBannerState([acc({ refund_account_status: "not_validated", archived_at: "2026-01-01T00:00:00Z" })], rules)).toBe("none");
    expect(refundBannerState([acc({})], [])).toBe("none");
  });
});
