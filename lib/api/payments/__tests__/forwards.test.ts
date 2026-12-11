/**
 * Forward contracts (FX-02) on the real operations: the http adapter calls the generated operations with the
 * filters, Idempotency-Key and If-Match the ticket names, and the mock agrees (same shapes, same refusals).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isApiError } from "@/lib/api/core/errors";
import * as ops from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import * as D from "../decimal";
import { addDays } from "../dates";
import { formatRate, forwardServerQuery } from "../logic";
import { db, resetAllMoneyMocks, today } from "../mock";
import { paymentsApi, paymentsHttp } from "../index";
import { receiptsApi } from "@/lib/api/receipts";

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    if (isApiError(err)) return `${err.status} ${err.code ?? err.kind}`;
    throw err;
  }
  return "ok";
}

beforeEach(() => {
  resetAllMoneyMocks();
  setCurrentDemo(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  setCurrentDemo(null);
});

describe("AC1: the list calls list_fx_contracts with the filters", () => {
  it("sends status, base and maturity_before and pages with the cursor", async () => {
    const call = vi.spyOn(ops, "callOp").mockResolvedValue({ items: [], next_cursor: "c2" } as never);
    await paymentsHttp.forwards({ status: ["booked", "partly_utilised"], base: "USD", maturity_before: "2027-01-31", cursor: "c1", limit: 100 });
    expect(call).toHaveBeenLastCalledWith("list_fx_contracts", { query: { status: ["booked", "partly_utilised"], base: "USD", maturity_before: "2027-01-31", cursor: "c1", limit: 100 } });
  });

  it("turns the screen's filter chips into API filters that are never narrower than the chip", () => {
    const clauses = [
      { field: "status", op: "in", values: ["booked", "expired"] },
      { field: "base", op: "eq", values: ["usd"] },
      { field: "maturity_date", op: "next_days", values: ["30"] },
    ];
    expect(forwardServerQuery(clauses, "2026-12-01")).toEqual({ status: ["booked", "expired"], base: "USD", maturity_before: "2027-01-01" });
    expect(forwardServerQuery([{ field: "maturity_date", op: "before", values: ["2027-02-01"] }], "2026-12-01")).toEqual({ maturity_before: "2027-02-01" });
    expect(forwardServerQuery([{ field: "base", op: "contains", values: ["us"] }], "2026-12-01")).toEqual({});
  });

  it("the mock lists the same way: status, base, maturity_before, paging", async () => {
    const all = await paymentsApi.forwards();
    expect(all.items.length).toBeGreaterThanOrEqual(4);
    const usd = await paymentsApi.forwards({ base: "USD" });
    expect(usd.items.every((f) => f.base === "USD")).toBe(true);
    const soon = await paymentsApi.forwards({ maturity_before: addDays(today(), 10) });
    expect(soon.items.every((f) => f.maturity_date < addDays(today(), 10))).toBe(true);
    const first = await paymentsApi.forwards({ limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.next_cursor).toBeTruthy();
    const second = await paymentsApi.forwards({ limit: 2, cursor: first.next_cursor });
    expect(second.items[0].id).not.toBe(first.items[0].id);
  });
});

describe("AC2: booking sends an Idempotency-Key and refusals map to fields", () => {
  it("calls create_fx_contract with the key and decimal strings", async () => {
    const call = vi.spyOn(ops, "callOp").mockResolvedValue({} as never);
    const body = { bank_name: "HDFC Bank", base: "USD", quote: "INR", amount: "100000.00", rate: "84.25", maturity_date: "2027-03-31", bank_ref: "H-1" };
    await paymentsHttp.bookForward(body, { idempotencyKey: "k-1" });
    expect(call).toHaveBeenLastCalledWith("create_fx_contract", { body, idempotencyKey: "k-1" });
  });

  it("the mock refuses a same-currency or backdated booking on the field", async () => {
    expect(await code(paymentsApi.bookForward({ bank_name: "x", base: "USD", quote: "USD", amount: "1", rate: "1", maturity_date: addDays(today(), 5) }))).toBe("422 fx_contract_currencies");
    expect(await code(paymentsApi.bookForward({ bank_name: "x", base: "USD", quote: "INR", amount: "1", rate: "84", maturity_date: addDays(today(), -5) }))).toBe("422 fx_contract_dates");
    const booked = await paymentsApi.bookForward({ bank_name: "HDFC Bank", base: "USD", quote: "INR", amount: "1000", rate: "84.5", maturity_date: addDays(today(), 30), bank_ref: "H-9" });
    expect(booked).toMatchObject({ bank_ref: "H-9", status: "booked", balance_amount: "1000.00", version: 1 });
  });
});

describe("AC3: utilise, roll over and cancel send If-Match", () => {
  it("calls each operation with the contract's version", async () => {
    const call = vi.spyOn(ops, "callOp").mockResolvedValue({} as never);
    await paymentsHttp.utiliseForward("f1", { amount: "40000", spot_rate: "83.90", payment_id: "p1" }, 3);
    expect(call).toHaveBeenLastCalledWith("utilise_fx_contract", { path: { fx_contract_id: "f1" }, body: { amount: "40000", spot_rate: "83.90", payment_id: "p1" }, ifMatch: 'W/"3"' });
    await paymentsHttp.rolloverForward("f1", { to_maturity: "2027-06-30", to_rate: "85" }, 4);
    expect(call).toHaveBeenLastCalledWith("rollover_fx_contract", expect.objectContaining({ path: { fx_contract_id: "f1" }, ifMatch: 'W/"4"' }));
    await paymentsHttp.cancelForward("f1", { reason: "Order cancelled", spot_rate: "84" }, 5);
    expect(call).toHaveBeenLastCalledWith("cancel_fx_contract", expect.objectContaining({ path: { fx_contract_id: "f1" }, ifMatch: 'W/"5"' }));
  });

  it("utilising 40,000 at spot 83.90 under 84.25 is a gain of INR 14,000.00 and leaves 60,000", async () => {
    const f = await paymentsApi.bookForward({ bank_name: "HDFC Bank", base: "USD", quote: "INR", amount: "100000", rate: "84.25", maturity_date: addDays(today(), 60) });
    const used = await paymentsApi.utiliseForward(f.id, { amount: "40000", spot_rate: "83.90" }, f.version);
    expect(used).toMatchObject({ balance_amount: "60000.00", utilised_amount: "40000.00", gain_loss: "14000.00", status: "partly_utilised", version: f.version + 1 });
    expect(used.utilisations[0].gain_loss).toBe("14000.00");
  });

  it("a stale version is refused (412)", async () => {
    const f = (await paymentsApi.forwards()).items[0];
    expect(await code(paymentsApi.cancelForward(f.id, { reason: "x", spot_rate: "84" }, f.version + 5))).toBe("412 precondition_failed");
  });
});

describe("AC3: the backend's refusals for a utilisation land on the amount", () => {
  const book = () => paymentsApi.bookForward({ bank_name: "HDFC Bank", base: "USD", quote: "INR", amount: "100000", rate: "84.25", maturity_date: addDays(today(), 60) });

  it("refuses more than the balance, a receipt in another currency and more than the receipt has", async () => {
    const f = await book();
    expect(await code(paymentsApi.utiliseForward(f.id, { amount: "100000.01", spot_rate: "84" }, f.version))).toBe("422 forward_exceeds_balance");
    const eur = db().payments.find((p) => p.currency !== "USD")!;
    expect(await code(paymentsApi.utiliseForward(f.id, { amount: "10", spot_rate: "84", payment_id: eur.id }, f.version))).toBe("422 payment_currency_mismatch");
    const usd = db().payments.find((p) => p.currency === "USD")!;
    const tooMuch = D.add(usd.amount, "1");
    expect(await code(paymentsApi.utiliseForward(f.id, { amount: tooMuch, spot_rate: "84", payment_id: usd.id }, f.version))).toBe("422 exceeds_payment");
  });
});

describe("AC4: undo a utilisation with a reason", () => {
  it("calls undo_fx_contract_utilisation with the reason in the query and If-Match", async () => {
    const call = vi.spyOn(ops, "callOp").mockResolvedValue({} as never);
    await paymentsHttp.undoForwardUtilisation("f1", "u1", "Wrong receipt", 6);
    expect(call).toHaveBeenLastCalledWith("undo_fx_contract_utilisation", { path: { fx_contract_id: "f1", utilisation_id: "u1" }, query: { reason: "Wrong receipt" }, ifMatch: 'W/"6"' });
  });

  it("the mock gives the amount back, takes the gain off and needs a reason", async () => {
    const f = await paymentsApi.bookForward({ bank_name: "HDFC Bank", base: "USD", quote: "INR", amount: "100000", rate: "84.25", maturity_date: addDays(today(), 60) });
    const used = await paymentsApi.utiliseForward(f.id, { amount: "40000", spot_rate: "83.90" }, f.version);
    const u = used.utilisations[0];
    expect(await code(paymentsApi.undoForwardUtilisation(f.id, u.id, " ", used.version))).toBe("422 cancel_reason_required");
    expect(await code(paymentsApi.undoForwardUtilisation(f.id, "nope", "Wrong", used.version))).toBe("404 forward_utilisation_not_found");
    const undone = await paymentsApi.undoForwardUtilisation(f.id, u.id, "Wrong receipt", used.version);
    expect(undone).toMatchObject({ utilised_amount: "0.00", balance_amount: "100000.00", gain_loss: "0.00", status: "booked", version: used.version + 1 });
    expect(undone.utilisations).toEqual([]);
  });
});

describe("rates for people", () => {
  it("drops trailing zeros down to two decimals", () => {
    expect(formatRate("83.900000")).toBe("83.90");
    expect(formatRate("84")).toBe("84.00");
    expect(formatRate("90.1234")).toBe("90.1234");
  });
});

describe("AC5: the receipt detail lists its forward utilisations", () => {
  it("a utilisation against a receipt shows on that receipt and goes when it is undone", async () => {
    const usd = db().payments.find((p) => p.currency === "USD")!;
    expect((await receiptsApi.get(usd.id)).forward_utilisations).toEqual([]);
    const f = await paymentsApi.bookForward({ bank_name: "HDFC Bank", base: "USD", quote: "INR", amount: "100000", rate: "84.25", maturity_date: addDays(today(), 60) });
    const used = await paymentsApi.utiliseForward(f.id, { amount: "1000", spot_rate: "83.90", payment_id: usd.id }, f.version);
    const detail = await receiptsApi.get(usd.id);
    expect(detail.forward_utilisations).toEqual([{ fx_contract_id: f.id, ref: f.ref, amount: "1000.00", rate: "83.9", gain_loss: "350.00", quote: "INR" }]);
    await paymentsApi.undoForwardUtilisation(f.id, used.utilisations[0].id, "Wrong receipt", used.version);
    expect((await receiptsApi.get(usd.id)).forward_utilisations).toEqual([]);
  });
});
