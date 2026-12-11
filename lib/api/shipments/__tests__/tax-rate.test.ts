import { afterEach, describe, expect, it } from "vitest";
import { etagFor } from "@/lib/api/core/etag";
import { resetShipmentsMock, shipmentsApi as api } from "..";
import { isTaxRate, taxRateText, validateLine } from "../logic";
import { shipmentId } from "../mock/ids";

const S5 = shipmentId(5);
const base = { description: "Acetone", quantity: "10", quantity_unit: "KGM" };
const codes = (rate: string | null) => validateLine({ ...base, tax_rate_pct: rate }, []).filter((i) => i.field === "tax_rate_pct").map((i) => i.code);

afterEach(() => resetShipmentsMock());

describe("tax rate on a cargo line", () => {
  it("validate_line_rate_range: 0 to 100 with up to 4 decimals; blank is fine", () => {
    for (const ok of [null, "0", "0.0000", "18", "5.5", "12.1234", "100", "100.0000"]) expect(codes(ok), String(ok)).toEqual([]);
    for (const bad of ["-1", "100.5", "12.12345", "101", "abc"]) expect(codes(bad), bad).toEqual(["tax_rate_range"]);
    expect(isTaxRate("18")).toBe(true);
    expect(isTaxRate("100.0001")).toBe(false);
  });

  it("shows blank as not stated and trims trailing zeros", () => {
    expect(taxRateText("18.0000")).toBe("18%");
    expect(taxRateText("5.5000")).toBe("5.5%");
    expect(taxRateText("0.0000")).toBe("0%");
    expect(taxRateText(null)).toBeNull();
    expect(taxRateText(undefined)).toBeNull();
  });

  it("mock_round_trip: the mock stores and returns the rate, null clears it, omitting keeps it, zero stays zero", async () => {
    const d = await api.get(S5);
    const line = await api.addLine(S5, { ...base, tax_rate_pct: "18" }, { ifMatch: etagFor(d.version) });
    expect(line.tax_rate_pct).toBe("18.0000");
    expect((await api.getLine(S5, line.id)).tax_rate_pct).toBe("18.0000");

    let v = (await api.get(S5)).version;
    const kept = await api.updateLine(S5, line.id, { description: "Acetone 99.5%" }, { ifMatch: etagFor(v) });
    expect(kept.tax_rate_pct).toBe("18.0000");

    v = (await api.get(S5)).version;
    const zero = await api.updateLine(S5, line.id, { tax_rate_pct: "0" }, { ifMatch: etagFor(v) });
    expect(zero.tax_rate_pct).toBe("0.0000");

    v = (await api.get(S5)).version;
    const cleared = await api.updateLine(S5, line.id, { tax_rate_pct: null }, { ifMatch: etagFor(v) });
    expect(cleared.tax_rate_pct).toBeNull();

    const plain = await api.addLine(S5, base, {});
    expect(plain.tax_rate_pct ?? null).toBeNull();
  });

  it("the mock refuses an out-of-range rate with a field error", async () => {
    await expect(api.addLine(S5, { ...base, tax_rate_pct: "100.5" }, {})).rejects.toMatchObject({ status: 422 });
  });

  it("fixtures carry rates on some lines and leave others blank", async () => {
    const rates = (await Promise.all([1, 2, 5, 8].map((n) => api.listLines(shipmentId(n))))).flat().map((l) => l.tax_rate_pct ?? null);
    expect(rates.some((r) => r === "18.0000")).toBe(true);
    expect(rates.some((r) => r === "0.0000")).toBe(true);
    expect(rates.some((r) => r === null)).toBe(true);
  });
});
