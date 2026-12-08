import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { setApiMode } from "@/lib/api/core/config";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock } from "@/lib/api/sales/mock/db";
import { quotationsApi } from "../mock";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiError);
  return err as ApiError;
}

/** An export draft with three lines at a known price, so each line gets a different pack status. */
async function threeLineDraft() {
  const line = (n: number) => ({ product_id: sid("p", 4), description: `Item ${n}`, quantity: "100", unit: "kg", unit_price: "10.00", unit_cost: "7.00", discount_pct: "0" });
  return quotationsApi.create({ customer_id: sid("c", 4), currency: "USD", incoterm: "FOB", incoterm_place: "Nhava Sheva", trade_direction: "export", insurance_cover_pct: "110", lines: [line(1), line(2), line(3)] });
}

async function pack(confirm: boolean, extra: { code: string; source: "pack" | "manual"; rate_pct?: string; confirm_unverified: boolean }[] = []) {
  const q = await threeLineDraft();
  const blank = await quotationsApi.costSheet(q.id);
  const body = {
    apply_to_quotation: false,
    margin_pct: "20",
    lines: blank.lines.map((l) => ({ quotation_line_id: l.quotation_line_id, unit_cost: "7.00", packing_cost: "0" })),
    incentives: [{ code: "RODTEP", source: "pack" as const, confirm_unverified: confirm }, ...extra],
  };
  return { q, saved: () => quotationsApi.saveCostSheet(q.id, body, 0) };
}

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
});
afterEach(() => setApiMode(null));

describe("incentive rates in the mock (ADR 0138)", () => {
  it("previews each line's pack status by line number", async () => {
    const q = await threeLineDraft();
    const p = await quotationsApi.incentiveRates(q.id);
    expect(p.programmes).toEqual([{ code: "RODTEP", name: "RoDTEP" }]);
    expect(p.rates.map((r) => [r.programme, r.line_no, r.status])).toEqual([["RODTEP", 1, "unverified"], ["RODTEP", 2, "applied"], ["RODTEP", 3, "no_code"]]);
    expect(p.rates[0]).toMatchObject({ rate_pct: "0.9000", verified: false, confirmed: false, applied: false, matched_prefix: "290544", valid_to: null });
    expect(p.rates[1]).toMatchObject({ rate_pct: "1.2000", verified: true, cap_amount: "4.2000", cap_currency: "USD", cap_unit: "KGM", applied: true });
    expect(p.rates[2]).toMatchObject({ rate_pct: null, verified: null, tariff_code: null });
    expect(p.rates_on).toBe(new Date().toISOString().slice(0, 10));
  });

  it("saves a pack programme without confirming: only the applied line counts", async () => {
    const { saved } = await pack(false);
    const sheet = await saved();
    expect(sheet.incentives[0]).toMatchObject({ code: "RODTEP", source: "pack", confirm_unverified: false });
    expect(sheet.incentives[0]).not.toHaveProperty("rate_pct");
    const fob = sheet.result!.ladder.find((t) => t.incoterm === "FOB")!;
    // Line 2: 100 kg x about 10 = 1000 FOB, at 1.2%.
    expect(fob.incentives[0]).toMatchObject({ code: "RODTEP", rate_pct: null });
    expect(fob.incentives[0].lines).toHaveLength(1);
    expect(fob.incentives[0].lines![0].rate_pct).toBe("1.2000");
    expect(sheet.result!.incentive_rates!.find((r) => r.line_no === 1)).toMatchObject({ status: "unverified", confirmed: false });
    expect(sheet.result!.ladder.find((t) => t.incoterm === "EXW")!.incentives).toEqual([]);
  });

  it("counts the unchecked line once confirmed, and says so on the row", async () => {
    const without = await (await pack(false)).saved();
    const { saved } = await pack(true);
    const sheet = await saved();
    const fob = sheet.result!.ladder.find((t) => t.incoterm === "FOB")!;
    expect(fob.incentives[0].lines).toHaveLength(2);
    expect(Number(fob.incentives_total)).toBeGreaterThan(Number(without.result!.ladder.find((t) => t.incoterm === "FOB")!.incentives_total));
    expect(sheet.result!.incentive_rates!.find((r) => r.line_no === 1)).toMatchObject({ confirmed: true, applied: true });
    expect(sheet.incentives[0]).toMatchObject({ source: "pack", confirm_unverified: true });
    expect(sheet.result!.rates_on).toBeTruthy();
  });

  it("refuses a pack rate for DBK (no pack data) with 422 incentive_pack_no_data", async () => {
    const { saved } = await pack(false, [{ code: "DBK", source: "pack", confirm_unverified: false }]);
    const err = await fails(saved());
    expect(err.status).toBe(422);
    expect(err.code).toBe("incentive_pack_no_data");
  });
});
