import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, etagFor, setApiMode } from "@/lib/api/core";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { receiptsMock } from "../mock";
import { disputeBody, disputeIssues, disputesHttp, disputesMock as m, type DisputeFormValues } from "../disputes";

// #364 RCP-01: the bank's answer to a charge dispute. The mock answers like backend #876 (order and codes).

const NIL = "00000000-0000-4000-8000-000000000000";
const CTX = { charges: "45.00", currency: "USD", today: "2026-12-12" };
const form = (over: Partial<DisputeFormValues> = {}): DisputeFormValues => ({ outcome: "refunded", refunded_amount: "21.35", answered_on: "2026-12-05", bank_reference: "", notes: "", ...over });

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a failure");
}

async function receiptIds() {
  const page = await receiptsMock.list({});
  const withCharges = page.items.find((p) => p.bank_reference === "CHIPS 0336-7781")!;
  const without = page.items.find((p) => !p.bank_charges || Number(p.bank_charges) === 0)!;
  return { withCharges: withCharges.id, without: without.id };
}

beforeEach(() => {
  setApiMode("mock");
  resetSetupMocks();
  resetAllMoneyMocks();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("browser checks", () => {
  it("dispute_issues", () => {
    const keys = (f: Partial<DisputeFormValues>, ctx = CTX) => disputeIssues(form(f), ctx).map((i) => `${i.field}:${i.key}`);
    expect(keys({})).toEqual([]);
    expect(keys({ refunded_amount: "45.00" })).toEqual([]);
    expect(keys({ refunded_amount: "45.01" })).toEqual(["refunded_amount:above_charges"]);
    expect(keys({ refunded_amount: "0" })).toEqual(["refunded_amount:not_positive"]);
    expect(keys({ refunded_amount: "-1" })).toEqual(["refunded_amount:not_positive"]);
    expect(keys({ refunded_amount: "" })).toEqual(["refunded_amount:amount_required"]);
    expect(keys({ refunded_amount: "x" })).toEqual(["refunded_amount:number"]);
    expect(keys({ refunded_amount: "21.355" })).toEqual(["refunded_amount:precision"]);
    expect(keys({ refunded_amount: "10.5" }, { charges: "100", currency: "JPY", today: CTX.today })).toEqual(["refunded_amount:precision"]);
    expect(keys({ answered_on: null })).toEqual(["answered_on:date_required"]);
    expect(keys({ answered_on: "2026-12-13" })).toEqual(["answered_on:date_future"]);
    expect(keys({ answered_on: "2026-12-12" })).toEqual([]);
    // A declined answer has no amount to check.
    expect(keys({ outcome: "declined", refunded_amount: "999" })).toEqual([]);
    expect(keys({ bank_reference: "x".repeat(121), notes: "y".repeat(501) })).toEqual(["bank_reference:reference_long", "notes:notes_long"]);
  });

  it("a declined body has no refunded_amount key", () => {
    expect(disputeBody(form({ outcome: "declined", refunded_amount: "5" }))).toEqual({ outcome: "declined", answered_on: "2026-12-05" });
    expect(disputeBody(form({ bank_reference: " REF-1 ", notes: "n" }))).toEqual({ outcome: "refunded", refunded_amount: "21.35", answered_on: "2026-12-05", bank_reference: "REF-1", notes: "n" });
  });
});

describe("mock", () => {
  it("mock_create_check_order", async () => {
    const { withCharges, without } = await receiptIds();
    const ok = { outcome: "refunded" as const, refunded_amount: "21.35", answered_on: "2026-12-05" };
    setCurrentDemo("demo_viewer");
    expect((await fails(m.create(withCharges, ok))).status).toBe(403);
    setCurrentDemo("demo_owner");
    // 422 on the body (loc ["body"]) before the receipt is read.
    const none = await fails(m.create(NIL, { outcome: "refunded", answered_on: "2026-12-05" }));
    expect(none.status).toBe(422);
    expect(none.problem.errors?.[0]).toMatchObject({ loc: ["body"], msg: "Enter the amount the bank refunded." });
    const declinedWithAmount = await fails(m.create(NIL, { outcome: "declined", refunded_amount: "1", answered_on: "2026-12-05" }));
    expect(declinedWithAmount.problem.errors?.[0]).toMatchObject({ loc: ["body"], msg: "A declined dispute has no refunded amount." });
    // 404 receipt, then no_bank_charges, then refund_above_charges, then amount_precision, then dispute_exists.
    expect((await fails(m.create(NIL, ok))).status).toBe(404);
    expect((await fails(m.create(without, ok))).code).toBe("no_bank_charges");
    expect((await fails(m.create(withCharges, { ...ok, refunded_amount: "45.01" }))).code).toBe("refund_above_charges");
    expect((await fails(m.create(withCharges, { ...ok, refunded_amount: "21.355" }))).code).toBe("amount_precision");
    const made = await m.create(withCharges, { ...ok, bank_reference: "REF-88123" });
    expect(made).toMatchObject({ outcome: "refunded", currency: "USD", refunded_amount: "21.3500", answered_on: "2026-12-05", bank_reference: "REF-88123", version: 1, archived_at: null });
    expect((await fails(m.create(withCharges, ok))).code).toBe("dispute_exists");
    // A declined answer stores no amount.
    await m.archive(withCharges, made.id, etagFor(made.version));
    expect((await m.create(withCharges, { outcome: "declined", answered_on: "2026-12-06" })).refunded_amount).toBeNull();
  });

  it("mock_archive_check_order", async () => {
    const { withCharges } = await receiptIds();
    const made = await m.create(withCharges, { outcome: "declined", answered_on: "2026-12-06" });
    setCurrentDemo("demo_viewer");
    expect((await fails(m.archive(withCharges, made.id, etagFor(1)))).status).toBe(403);
    setCurrentDemo("demo_owner");
    expect((await fails(m.archive(withCharges, made.id, ""))).status).toBe(428);
    expect((await fails(m.archive(withCharges, made.id, "bad"))).status).toBe(412);
    expect((await fails(m.archive(NIL, made.id, etagFor(1)))).status).toBe(404);
    expect((await fails(m.archive(withCharges, NIL, etagFor(1)))).status).toBe(404);
    const stale = await fails(m.archive(withCharges, made.id, etagFor(7)));
    expect(stale.status).toBe(412);
    expect(stale.problem.details?.current_version).toBe(1);
    await m.archive(withCharges, made.id, etagFor(1));
    expect(await m.list(withCharges)).toEqual([]);
    expect((await fails(m.archive(withCharges, made.id, etagFor(7)))).code).toBe("already_archived");
    expect((await m.list(withCharges, { includeArchived: true })).length).toBe(1);
  });
});

describe("http", () => {
  it("http_paths_and_headers", async () => {
    setApiMode("http");
    const calls: { method: string; path: string; search: string; body: unknown; ifMatch: string | null; idem: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string, init: RequestInit = {}) => {
        const url = new URL(String(u), "http://x");
        const h = new Headers(init.headers);
        calls.push({ method: init.method ?? "GET", path: url.pathname.replace(/^.*\/api\/v1/, ""), search: url.search, body: init.body ? JSON.parse(String(init.body)) : undefined, ifMatch: h.get("if-match"), idem: h.get("idempotency-key") });
        const status = init.method === "DELETE" ? 204 : 200;
        return new Response(status === 204 ? null : JSON.stringify(init.method === "GET" ? [] : { id: "d1", version: 1 }), { status, headers: { "content-type": "application/json" } });
      }),
    );
    await disputesHttp.list("p1");
    await disputesHttp.create("p1", { outcome: "refunded", refunded_amount: "21.35", answered_on: "2026-12-05" });
    await disputesHttp.archive("p1", "d1", etagFor(3));
    expect(calls[0]).toMatchObject({ method: "GET", path: "/payments/p1/charge-disputes", search: "?include_archived=false" });
    expect(calls[1]).toMatchObject({ method: "POST", path: "/payments/p1/charge-disputes", body: { outcome: "refunded", refunded_amount: "21.35", answered_on: "2026-12-05" }, idem: null });
    expect(calls[2]).toMatchObject({ method: "DELETE", path: "/payments/p1/charge-disputes/d1", ifMatch: 'W/"3"' });
  });
});
