import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, etagOf, setApiMode } from "@/lib/api/core";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { agreedCharge, groupTariffs, tariffBody, tariffInEffect, tariffIssues, tariffsHttp, tariffsMock as m, type BankChargeTariff, type TariffFormValues } from "../tariffs";

// #364 SET-04: agreed bank charges. The mock answers like backend #672 (permission, 422, account 404, archived, not latest).

const USD = "00000040-0000-4000-8000-000000000002"; // default USD account
const INR = "00000040-0000-4000-8000-000000000001";
const NIL = "00000000-0000-4000-8000-000000000000";

const form = (over: Partial<TariffFormValues> = {}): TariffFormValues => ({ currency: "USD", flat_amount: "", percent: "", min_amount: "", max_amount: "", tax_percent: "", effective_from: "2026-12-01", notes: "", ...over });

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a failure");
}

beforeEach(() => {
  setApiMode("mock");
  resetSetupMocks();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const row = (over: Partial<BankChargeTariff>): BankChargeTariff => ({ id: "t", bank_account_id: USD, currency: "USD", flat_amount: "0", percent: null, min_amount: null, max_amount: null, tax_percent: "0", effective_from: "2026-01-01", notes: null, archived_at: null, version: 1, created_at: "2026-01-01T00:00:00Z", ...over });

describe("agreedCharge", () => {
  it("agreed_charge_matches_backend", () => {
    const t = (flat: string, percent: string | null, min: string | null, max: string | null, tax: string) => ({ flat_amount: flat, percent, min_amount: min, max_amount: max, tax_percent: tax });
    expect(agreedCharge(t("15", null, null, null, "0"), "10000", "45")).toBe("15.00");
    expect(agreedCharge(t("0", "0.125", "10", "50", "18"), "10000", "45")).toBe("14.82");
    expect(agreedCharge(t("0", "0.125", "20", "50", "18"), "1000", "5")).toBe("23.60");
    expect(agreedCharge(t("0", "1", "0", "50", "0"), "10000", "0")).toBe("50.00");
  });
});

describe("browser checks", () => {
  it("tariff_issues", () => {
    expect(tariffIssues(form({ flat_amount: "15" }), [])).toEqual([]);
    const keys = (f: Partial<TariffFormValues>, live: BankChargeTariff[] = []) => tariffIssues(form(f), live).map((i) => `${i.field}:${i.key}`);
    expect(keys({ min_amount: "20", max_amount: "10" })).toEqual(["max_amount:min_above_max"]);
    expect(keys({ percent: "101" })).toEqual(["percent:percent_range"]);
    expect(keys({ percent: "-1" })).toEqual(["percent:negative"]);
    expect(keys({ tax_percent: "18.123" })).toEqual(["tax_percent:tax_decimals"]);
    expect(keys({ flat_amount: "-5" })).toEqual(["flat_amount:negative"]);
    expect(keys({ flat_amount: "1.23456" })).toEqual(["flat_amount:decimals"]);
    expect(keys({ flat_amount: "abc" })).toEqual(["flat_amount:number"]);
    expect(keys({ effective_from: null })).toEqual(["effective_from:required"]);
    const latest = tariffIssues(form({ effective_from: "2026-04-01" }), [row({ effective_from: "2026-04-01" })]);
    expect(latest).toEqual([{ field: "effective_from", key: "start_after", date: "2026-04-01" }]);
    // Another currency's tariff and an archived one don't count.
    expect(keys({ effective_from: "2026-04-01" }, [row({ currency: "EUR", effective_from: "2026-04-01" }), row({ effective_from: "2026-05-01", archived_at: "2026-06-01T00:00:00Z" })])).toEqual([]);
  });

  it("the body leaves empty optional fields out", () => {
    expect(tariffBody(form({ flat_amount: "", tax_percent: "" }))).toEqual({ currency: "USD", flat_amount: "0", tax_percent: "0", effective_from: "2026-12-01" });
    expect(tariffBody(form({ percent: "0.125", min_amount: "10", max_amount: "50", tax_percent: "18", notes: " Oct schedule " }))).toEqual({ currency: "USD", flat_amount: "0", percent: "0.125", min_amount: "10", max_amount: "50", tax_percent: "18", effective_from: "2026-12-01", notes: "Oct schedule" });
  });

  it("tariff_in_effect_picks_latest_started", () => {
    const list = [row({ id: "a", effective_from: "2026-01-01" }), row({ id: "b", effective_from: "2026-06-01" }), row({ id: "c", effective_from: "2027-01-01" }), row({ id: "d", effective_from: "2026-08-01", archived_at: "2026-09-01T00:00:00Z" }), row({ id: "e", currency: "EUR", effective_from: "2026-07-01" })];
    expect(tariffInEffect(list, "USD", "2026-12-12")?.id).toBe("b");
    expect(tariffInEffect(list, "USD", "2026-06-01")?.id).toBe("b");
    expect(tariffInEffect(list, "USD", "2025-12-31")).toBeNull();
    expect(tariffInEffect(list, "EUR", "2026-12-12")?.id).toBe("e");
    expect(groupTariffs(list).map(([c, l]) => [c, l.map((x) => x.id)])).toEqual([["EUR", ["e"]], ["USD", ["c", "d", "b", "a"]]]);
  });
});

describe("mock", () => {
  it("lists the seeded USD tariff and nothing on the other accounts", async () => {
    expect((await m.list(USD)).map((t) => t.flat_amount)).toEqual(["15.0000"]);
    expect(await m.list(INR)).toEqual([]);
  });

  it("mock_create_check_order", async () => {
    const body = { currency: "USD", flat_amount: "0", percent: "0.125", min_amount: "10", max_amount: "50", tax_percent: "18", effective_from: "2026-12-01", notes: "Oct 2026" };
    // 403 first (a viewer), before any 422 or 404.
    setCurrentDemo("demo_viewer");
    expect((await fails(m.create(NIL, { ...body, min_amount: "60" }))).status).toBe(403);
    setCurrentDemo("demo_owner");
    // 422 before the account lookup.
    const bad = await fails(m.create(NIL, { ...body, min_amount: "60" }));
    expect(bad.status).toBe(422);
    expect(bad.fieldErrors).toHaveProperty("body"); // the model validator reports min above max on the body, not on a field
    // 404 account.
    expect((await fails(m.create(NIL, body))).status).toBe(404);
    // 409 tariff_not_latest (the seed starts on 2026-04-01; same day or earlier is refused).
    expect((await fails(m.create(USD, { ...body, effective_from: "2026-04-01" }))).code).toBe("tariff_not_latest");
    // Created: Decimal4 strings, version 1, newest first.
    const made = await m.create(USD, body);
    expect(made).toMatchObject({ currency: "USD", flat_amount: "0.0000", percent: "0.1250", min_amount: "10.0000", max_amount: "50.0000", tax_percent: "18.0000", version: 1, archived_at: null });
    expect((await m.list(USD)).map((t) => t.id)[0]).toBe(made.id);
    // Another currency on the same account starts from scratch.
    expect((await m.create(USD, { ...body, currency: "EUR", effective_from: "2026-01-01" })).currency).toBe("EUR");
  });

  it("an archived account refuses a tariff (409 bank_account_archived)", async () => {
    const { bankAccountsMock } = await import("../index");
    const a = await bankAccountsMock.get(INR);
    await bankAccountsMock.archive(INR, etagOf(a));
    const e = await fails(m.create(INR, { currency: "INR", flat_amount: "1", tax_percent: "0", effective_from: "2026-12-01" }));
    expect(e.code).toBe("bank_account_archived");
  });

  it("mock_archive_check_order", async () => {
    const [t] = await m.list(USD);
    setCurrentDemo("demo_viewer");
    expect((await fails(m.archive(USD, t.id, etagOf(t)))).status).toBe(403);
    setCurrentDemo("demo_owner");
    expect((await fails(m.archive(USD, t.id, ""))).status).toBe(428);
    expect((await fails(m.archive(USD, t.id, "nope"))).status).toBe(412);
    expect((await fails(m.archive(NIL, t.id, etagOf(t)))).status).toBe(404);
    expect((await fails(m.archive(USD, NIL, etagOf(t)))).status).toBe(404);
    const stale = await fails(m.archive(USD, t.id, 'W/"9"'));
    expect(stale.status).toBe(412);
    expect(stale.problem.details?.current_version).toBe(1);
    await m.archive(USD, t.id, etagOf(t));
    expect(await m.list(USD)).toEqual([]);
    // Already archived is checked before the version.
    expect((await fails(m.archive(USD, t.id, 'W/"9"'))).code).toBe("already_archived");
    // Archived rows are listed only with records:archived.
    expect((await m.list(USD, { includeArchived: true })).length).toBe(1);
    setCurrentDemo("demo_finance");
    expect((await fails(m.list(USD, { includeArchived: true }))).status).toBe(403);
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
        return new Response(status === 204 ? null : JSON.stringify(init.method === "GET" ? [] : { id: "t1", version: 1 }), { status, headers: { "content-type": "application/json" } });
      }),
    );
    await tariffsHttp.list("b1");
    await tariffsHttp.create("b1", { currency: "USD", flat_amount: "15", tax_percent: "0", effective_from: "2026-12-01" });
    await tariffsHttp.archive("b1", "t1", 'W/"2"');
    expect(calls[0]).toMatchObject({ method: "GET", path: "/bank-accounts/b1/charge-tariffs", search: "?include_archived=false" });
    expect(calls[1]).toMatchObject({ method: "POST", path: "/bank-accounts/b1/charge-tariffs", body: { currency: "USD", flat_amount: "15", tax_percent: "0", effective_from: "2026-12-01" }, idem: null });
    expect(calls[2]).toMatchObject({ method: "DELETE", path: "/bank-accounts/b1/charge-tariffs/t1", ifMatch: 'W/"2"' });
  });
});
