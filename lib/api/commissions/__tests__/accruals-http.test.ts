/** Commissions payable (#144, AGT-02): the three operations over http, and the mock's rules in the backend's check order (ADR 0411). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { commissionsHttp, commissionsMock as m, reversalReason, reversingNote, settleBlock } from "../index";
import { commissionAccrualsTable } from "../mock";
import { commissionAccrualFixtures, REP_PARTY_ID } from "../fixtures";
import type { CommissionAccrual } from "../types";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
function stubFetch(respond: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), headers: Object.fromEntries(new Headers(init?.headers).entries()), body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      return new Response(JSON.stringify(respond(call)), { status: call.method === "POST" ? 201 : 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}
const path = (c: Call) => new URL(c.url, "http://x").pathname.replace("/api/v1", "");

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a failure");
}

afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("http: one generated operation each", () => {
  beforeEach(() => {
    setApiMode("http");
    setCurrentDemo("demo_owner");
  });

  it("lists accruals and the summary with their filters and settles with an Idempotency-Key", async () => {
    const calls = stubFetch((c) => (path(c) === "/commissions" ? { items: [], next_cursor: null } : path(c) === "/commissions/summary" ? [] : { outgoing_payment_id: "p1", accruals: [] }));
    await commissionsHttp.listAccruals({ agent_id: REP_PARTY_ID, status: "accrued", sales_order_id: "so1", cursor: "c2", limit: 100 });
    await commissionsHttp.summary({ agent_id: REP_PARTY_ID });
    await commissionsHttp.settle(["a1", "a2"], { idempotencyKey: "k-1" });
    expect(calls.map((c) => `${c.method} ${path(c)}`)).toEqual(["GET /commissions", "GET /commissions/summary", "POST /commissions/settle"]);
    const q = new URL(calls[0].url, "http://x").searchParams;
    expect(Object.fromEntries(q)).toEqual({ agent_id: REP_PARTY_ID, status: "accrued", sales_order_id: "so1", cursor: "c2", limit: "100" });
    expect(new URL(calls[1].url, "http://x").searchParams.get("agent_id")).toBe(REP_PARTY_ID);
    expect(calls[2].body).toEqual({ accrual_ids: ["a1", "a2"] });
    expect(calls[2].headers["idempotency-key"]).toBe("k-1");
  });
});

describe("mock: the backend's rules", () => {
  beforeEach(() => {
    resetSetupMocks();
    setApiMode("mock");
    setCurrentDemo("demo_owner");
  });
  const owed = () => commissionAccrualsTable.all().filter((a) => a.status === "accrued" && a.agent_id === REP_PARTY_ID && a.currency === "USD");

  it("lists newest first, filters and pages, and sums the summary per agent and currency", async () => {
    const all = await m.listAccruals({ limit: 200 });
    expect(all.items.map((i) => i.created_at)).toEqual([...all.items.map((i) => i.created_at)].sort().reverse());
    const accrued = await m.listAccruals({ agent_id: REP_PARTY_ID, status: "accrued" });
    expect(accrued.items.every((i) => i.agent_id === REP_PARTY_ID && i.status === "accrued")).toBe(true);
    const page = await m.listAccruals({ limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.next_cursor).toBe("2");
    const sums = await m.summary({ agent_id: REP_PARTY_ID });
    const usd = sums.find((s) => s.currency === "USD")!;
    expect(Number(usd.accrued)).toBe(950);
    expect(Number(usd.settled)).toBe(1425);
    expect(Number(usd.in_settlement)).toBe(0);
  });

  it("settles owed items of one agent and currency into one payment and moves them to in settlement", async () => {
    const ids = owed().map((a) => a.id);
    const r = await m.settle(ids, { idempotencyKey: "k" });
    expect(r.outgoing_payment_id).toBeTruthy();
    expect(r.accruals.every((a) => a.status === "in_settlement" && a.outgoing_payment_id === r.outgoing_payment_id)).toBe(true);
    const usd = (await m.summary({ agent_id: REP_PARTY_ID })).find((s) => s.currency === "USD")!;
    expect(Number(usd.accrued)).toBe(0);
    expect(Number(usd.in_settlement)).toBe(950);
    const again = await fails(m.settle(ids));
    expect(again.status).toBe(409);
    expect(again.code).toBe("accrual_not_settleable");
  });

  it("refuses in the backend's order: unknown, not owed, agent, currency, total", async () => {
    const [a, b] = owed();
    const eur = commissionAccrualsTable.all().find((x) => x.currency === "EUR" && x.agent_id === REP_PARTY_ID)!;
    const nile = commissionAccrualsTable.all().find((x) => x.agent_id !== REP_PARTY_ID && x.status === "accrued" && x.amount && !x.amount.startsWith("-"))!;
    const settled = commissionAccrualsTable.all().find((x) => x.status === "settled")!;
    const negative = commissionAccrualsTable.all().find((x) => x.amount?.startsWith("-"))!;
    expect(await fails(m.settle([a.id, "00000000-0000-4000-8000-00000000ffff"]))).toMatchObject({ status: 404, code: "accrual_not_found" });
    expect(await fails(m.settle([a.id, settled.id, nile.id]))).toMatchObject({ status: 409, code: "accrual_not_settleable" });
    expect(await fails(m.settle([a.id, nile.id]))).toMatchObject({ status: 422, code: "agent_mismatch" });
    expect(await fails(m.settle([a.id, eur.id]))).toMatchObject({ status: 422, code: "currency_mismatch" });
    expect(await fails(m.settle([negative.id]))).toMatchObject({ status: 422, code: "settlement_not_positive" });
    expect(b).toBeTruthy();
  });

  it("settling needs finance:write", async () => {
    setCurrentDemo("demo_sales");
    expect(await fails(m.settle([owed()[0].id]))).toMatchObject({ status: 403 });
    expect(await fails(m.listAccruals())).toMatchObject({ status: 403 });
  });
});

describe("logic", () => {
  const rows = commissionAccrualFixtures();
  const by = (n: number) => rows[n] as CommissionAccrual;

  it("settleBlock mirrors the server's checks", () => {
    expect(settleBlock([by(0), by(1)])).toBeNull();
    expect(settleBlock([by(0), by(2)])).toBe("currency");
    expect(settleBlock([by(0), by(3)])).toBe("representative");
    expect(settleBlock([by(0), by(6)])).toBe("notOwed");
    expect(settleBlock([by(5)])).toBe("total");
    expect(settleBlock([{ ...by(0), amount: null, costs_visible: false }])).toBe("hidden");
    expect(settleBlock([])).toBe("total");
  });

  it("reversalReason names what took the commission back", () => {
    expect(reversalReason(by(5))).toBe("credit_note");
    expect(reversalReason({ amount: "-1.0000", status: "accrued", source_event: "invoice_cancelled" })).toBe("invoice_cancelled");
    expect(reversalReason({ amount: "-1.0000", status: "accrued", source_event: "allocation_reversed" })).toBe("allocation_reversed");
    expect(reversalReason({ amount: "-1.0000", status: "accrued", source_event: "payment_allocated" })).toBe("other");
    expect(reversalReason(by(0))).toBeNull();
    // hidden amounts: the three always-negative events still name the reason, the two-signed one stays silent
    const hidden = (source_event: string, status: CommissionAccrual["status"] = "accrued") => ({ amount: null, status, source_event });
    expect(reversalReason(hidden("credit_note"))).toBe("credit_note");
    expect(reversalReason(hidden("invoice_cancelled"))).toBe("invoice_cancelled");
    expect(reversalReason(hidden("allocation_reversed"))).toBe("allocation_reversed");
    expect(reversalReason(hidden("credit_note_adjusted"))).toBeNull();
    expect(reversalReason(hidden("payment_allocated"))).toBeNull();
    expect(reversalReason(hidden("payment_allocated", "reversed"))).toBe("other");
    expect(reversalReason({ amount: "30.0000", status: "accrued", source_event: "credit_note_adjusted" })).toBe("credit_note_changed");
    expect(reversalReason({ amount: "3.0000", status: "accrued", source_event: "payment_allocated" })).toBeNull();
  });

  it("reversingNote links to the invoice's notes only when the person can open it and the id is known", () => {
    const n = by(5);
    expect(n.reversed_by_note_number).toBe("CN-26-0004");
    expect(reversingNote(n, true)).toEqual({ number: "CN-26-0004", href: `/payments/invoices/${n.invoice_id}?tab=notes` });
    expect(reversingNote(n, false)).toEqual({ number: "CN-26-0004", href: null });
    expect(reversingNote({ ...n, reversed_by_note_id: null }, true)).toEqual({ number: "CN-26-0004", href: null });
    expect(reversingNote({ ...n, reversed_by_note_id: null, reversed_by_note_number: null }, true)).toBeNull();
    expect(reversingNote(by(0), true)).toBeNull();
  });
});

describe("mock and http agree on the credit note that reversed an item", () => {
  it("both return the same reversed_by_note fields on the credit-note item", async () => {
    resetSetupMocks();
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    const fromMock = (await m.listAccruals({ limit: 200 })).items.find((i) => i.source_event === "credit_note")!;
    expect(fromMock.reversed_by_note_id).toBeTruthy();
    expect(fromMock.reversed_by_note_number).toBe("CN-26-0004");
    setApiMode("http");
    stubFetch(() => ({ items: [fromMock], next_cursor: null }));
    const fromHttp = (await commissionsHttp.listAccruals({})).items[0]!;
    expect(fromHttp.reversed_by_note_id).toBe(fromMock.reversed_by_note_id);
    expect(fromHttp.reversed_by_note_number).toBe(fromMock.reversed_by_note_number);
    // the others carry none
    const others = (await commissionAccrualsTable.all()).filter((i) => i.source_event !== "credit_note");
    expect(others.every((i) => !i.reversed_by_note_id && !i.reversed_by_note_number)).toBe(true);
  });
});
