import { beforeEach, describe, expect, it } from "vitest";
import { dayFromNow } from "@/lib/api/core/mock";
import { etagFor } from "@/lib/api/core";
import { fixtureId, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { changePct, convert, cross, findRate, fxRatesMock as m, inverse, latestByPair, parseRateRows, suspiciousJump, validateRateForm, type FxRate } from "@/lib/api/fx-rates";

beforeEach(() => resetSetupMocks());

const r = (base: string, quote: string, rate: string, rate_date: string, extra: Partial<FxRate> = {}): FxRate => ({ id: `${base}${quote}${rate_date}`, base, quote, rate, rate_date, source: "bank", created_at: "", archived_at: null, version: 1, ...extra });

describe("fx logic", () => {
  it("converts in exact decimals with the quote currency's minor units", () => {
    expect(convert("12450.00", "83.33", "INR")).toBe("1037458.50");
    expect(convert("0.1", "0.2", "USD")).toBe("0.02");
    expect(convert("1000", "25380", "VND")).toBe("25380000");
    expect(convert("100", "0.30762", "KWD")).toBe("30.762");
  });
  it("inverts and crosses at 8 places", () => {
    expect(inverse("83.33")).toBe("0.01200048");
    expect(cross("1.087", "83.35")).toBe("90.60145000");
    expect(changePct("83.33", "8.333")).toBe("-90.00");
  });
  it("finds the latest rate within the age limit, inverting when needed", () => {
    const rates = [r("USD", "INR", "83.20", "2026-11-20"), r("USD", "INR", "83.30", "2026-11-28"), r("USD", "INR", "83.50", "2026-12-05"), r("EUR", "USD", "1.08", "2026-11-30")];
    expect(findRate(rates, "USD", "INR", "2026-12-02")).toMatchObject({ rate: "83.30", inverted: false });
    expect(findRate(rates, "USD", "INR", "2026-11-27")).toMatchObject({ rate: "83.20" });
    expect(findRate(rates, "USD", "INR", "2026-11-19")).toBeNull();
    expect(findRate([r("USD", "INR", "83.2", "2026-11-01")], "USD", "INR", "2026-12-02")).toBeNull();
    expect(findRate(rates, "USD", "EUR", "2026-12-02")).toMatchObject({ rate: "0.92592593", inverted: true });
    expect(findRate([r("USD", "INR", "83.3", "2026-12-01", { archived_at: "x" })], "USD", "INR", "2026-12-02")).toBeNull();
  });
  it("flags a jump that looks like a typo and validates the form", () => {
    const rates = [r("USD", "INR", "83.33", "2026-11-28")];
    expect(suspiciousJump(rates, { base: "USD", quote: "INR", rate_date: "2026-12-01", rate: "8.333" })).toMatch(/-90.00%/);
    expect(suspiciousJump(rates, { base: "USD", quote: "INR", rate_date: "2026-12-01", rate: "83.9" })).toBeNull();
    expect(validateRateForm({ base: "USD", quote: "USD", rate: "0", rate_date: "2026-12-01" })).toMatchObject({ quote: expect.any(String), rate: expect.stringMatching(/more than zero/) });
  });
  it("parses pasted rows and keeps the latest per pair", () => {
    const p = parseRateRows("date,base,quote,rate\n2026-11-28, usd, inr, 83.33\n28/11/2026,USD,EUR,0.92\n2026-11-29\tEUR\tINR\t90.1");
    expect(p.rows.map((x) => `${x.base}/${x.quote} ${x.rate}`)).toEqual(["USD/INR 83.33000000", "EUR/INR 90.10000000"]);
    expect(p.errors).toEqual([{ line: 3, message: "Write the date as YYYY-MM-DD." }]);
    expect(latestByPair([r("USD", "INR", "1", "2026-11-01"), r("USD", "INR", "2", "2026-11-02")]).map((x) => x.rate)).toEqual(["2"]);
  });
});

describe("fx rates mock adapter", () => {
  it("lists newest first, filters by pair", async () => {
    const page = await m.list({ base: "usd", quote: "inr", limit: 3 });
    expect(page.items.map((x) => x.rate_date)).toEqual([dayFromNow(0), dayFromNow(-2), dayFromNow(-4)]);
    expect(page.next_cursor).toBe("3");
  });
  it("records once per pair, day and source; correcting updates the same row", async () => {
    const a = await m.record({ base: "GBP", quote: "INR", rate: "105.2", rate_date: "2026-12-01" });
    expect(a.rate).toBe("105.20000000");
    const b = await m.record({ base: "GBP", quote: "INR", rate: "105.25", rate_date: "2026-12-01" });
    expect(b).toMatchObject({ id: a.id, rate: "105.25000000", version: 2 });
    expect((await fails(m.record({ base: "GBP", quote: "GBP", rate: "1", rate_date: "2026-12-01" }))).code).toBe("fx_same_currency");
    expect((await fails(m.record({ base: "GBP", quote: "INR", rate: "-1", rate_date: "2026-12-01" }))).code).toBe("fx_rate_not_positive");
  });
  it("refuses changing a rate that priced a payment match", async () => {
    const usedId = fixtureId(42, 7);
    const e = await fails(m.update(usedId, { rate: "84" }, etagFor(1)));
    expect(e.code).toBe("fx_rate_in_use");
    expect(e.message).toMatch(/RCP-0231/);
    expect((await fails(m.archive(usedId, etagFor(1)))).code).toBe("fx_rate_in_use");
  });
  it("corrects and archives an unused rate with versions; finance only", async () => {
    const id = fixtureId(42, 8);
    const u = await m.update(id, { rate: "83.40" }, etagFor(1));
    expect(u.version).toBe(2);
    expect((await fails(m.update(id, { rate: "83.41" }, etagFor(1)))).status).toBe(412);
    expect((await m.archive(id, etagFor(2))).archived_at).toBeTruthy();
    setMockActor({ role: "admin" });
    expect((await fails(m.record({ base: "USD", quote: "INR", rate: "83", rate_date: "2026-12-01" }))).status).toBe(403);
  });
});

describe("paste rates preview", () => {
  it("accepts leap days and flags impossible dates on their original lines", () => {
    const p = parseRateRows("date,base,quote,rate\n2028-02-29,USD,INR,84.1\n2027-02-29,USD,INR,84.1\n2027-02-30,USD,INR,84.1\n0000-01-01,USD,INR,84.1");
    expect(p.errors.map((e) => e.line)).toEqual([3, 4, 5]);
    expect(p.rows.map((r) => r.rate_date)).toEqual(["2028-02-29"]);
  });

  it("flags repeated pair and day across case changes but keeps distinct dates and directions", () => {
    const p = parseRateRows("2027-02-01,USD,INR,84.10\n2027-02-01,usd,inr,84.12\n2027-02-02,USD,INR,84.12\n2027-02-01,INR,USD,0.012");
    expect(p.errors.map((e) => e.line)).toEqual([2]);
    expect(p.rows).toHaveLength(3);
  });
});
