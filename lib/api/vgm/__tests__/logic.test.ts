import { describe, expect, it } from "vitest";
import { convert } from "@/lib/api/shipment-ops/units";
import { plain } from "@/lib/api/shipment-ops/decimal";
import { displayMass, computeVgm, contentsGross, signatoryPrintName, toVgmDeclare, tryComputeVgm, validateVgmForm, vgmProgress, VgmError } from "../logic";

describe("VGM computation (SOLAS VI/2, MSC.1/Circ.1475)", () => {
  it("method 1: the weighed figure, with the difference to tare + contents reported, not corrected", () => {
    const r = computeVgm({ method: "method_1", unit: "KGM", verified_gross_mass: "10050", container_tare: "2230", contents_gross: "7800" });
    expect(r).toMatchObject({ verified_gross_mass: "10050", tare_mass: "2230", expected_gross_mass: "10030", difference: "20" });
  });

  it("method 1 without enough facts has no expected figure", () => {
    expect(computeVgm({ method: "method_1", unit: "KGM", verified_gross_mass: "10050" })).toMatchObject({ expected_gross_mass: null, difference: null });
  });

  it("method 2: cargo + packing + tare, from master data when not given", () => {
    expect(computeVgm({ method: "method_2", unit: "KGM", tare_mass: "2210", cargo_mass: "12960", packing_mass: "140" }).verified_gross_mass).toBe("15310");
    expect(computeVgm({ method: "method_2", unit: "KGM", container_tare: "2210", contents_gross: "12960" }).verified_gross_mass).toBe("15170");
  });

  it("method 2 refuses a given VGM that doesn't add up", () => {
    const r = tryComputeVgm({ method: "method_2", unit: "KGM", tare_mass: "2210", cargo_mass: "12960", verified_gross_mass: "15000" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("vgm_sum_mismatch");
      expect(r.error.data.computed).toBe("15170");
    }
    expect(computeVgm({ method: "method_2", unit: "KGM", tare_mass: "2210", cargo_mass: "12960", verified_gross_mass: "15170.000" }).verified_gross_mass).toBe("15170");
  });

  it("method 2 needs tare and cargo", () => {
    expect(() => computeVgm({ method: "method_2", unit: "KGM", cargo_mass: "100" })).toThrow(VgmError);
    expect(tryComputeVgm({ method: "method_2", unit: "KGM", cargo_mass: "100" })).toMatchObject({ ok: false, error: { code: "vgm_tare_required" } });
    expect(tryComputeVgm({ method: "method_2", unit: "KGM", tare_mass: "2200" })).toMatchObject({ ok: false, error: { code: "vgm_cargo_required" } });
  });

  it("refuses a VGM not above the tare or above the CSC maximum", () => {
    expect(tryComputeVgm({ method: "method_1", unit: "KGM", verified_gross_mass: "2200", tare_mass: "2200" })).toMatchObject({ ok: false, error: { code: "vgm_not_above_tare" } });
    expect(tryComputeVgm({ method: "method_1", unit: "KGM", verified_gross_mass: "30481", max_gross_mass: "30480" })).toMatchObject({ ok: false, error: { code: "vgm_exceeds_max_gross" } });
    expect(tryComputeVgm({ method: "method_1", unit: "KGM", verified_gross_mass: "30480", max_gross_mass: "30480" }).ok).toBe(true);
  });

  it("sums contents in the declaration's unit, null when one lacks a weight", () => {
    expect(contentsGross([{ gross_weight: "1000", weight_unit: "LBR" }], "KGM")).toBe("453.5924");
    expect(contentsGross([{ gross_weight: null, weight_unit: "KGM" }], "KGM")).toBeNull();
  });
});

describe("VGM form", () => {
  const now = Date.parse("2026-12-02T10:00:00Z");
  it("method rules, signatory and times", () => {
    const e = validateVgmForm({ method: "method_1", method_approval_reference: "X", signatory: { name: "A" }, weighed_at: "2026-12-02T12:00:00Z" }, now);
    expect(e).toMatchObject({ verified_gross_mass: "method1_requires_vgm", method_approval_reference: "approval_ref_method2_only", signatory_name: "signatory_required", weighed_at: "not_in_future" });
    expect(validateVgmForm({ method: "method_2", tare_mass: "0", signatory: { name: "Priya" } }, now)).toEqual({ tare_mass: "must_be_positive" });
  });

  it("builds the body and prints the signatory in capitals", () => {
    const body = toVgmDeclare({ method: "method_1", verified_gross_mass: "10050", method_approval_reference: "M2", tare_mass: "", signatory: { name: " Priya Kulkarni " } });
    expect(body).toMatchObject({ method: "method_1", mass_unit: "KGM", method_approval_reference: null, tare_mass: null, signatory: { name: "Priya Kulkarni", position: null } });
    expect(signatoryPrintName("Priya Kulkarni")).toBe("PRIYA KULKARNI");
  });

  it("progress across containers", () => {
    expect(
      vgmProgress([
        { container_number: "A", vgm_declaration: { submitted_at: "x" }, vgm_submitted_at: "x" },
        { container_number: null, vgm_declaration: null, vgm_submitted_at: null },
      ]),
    ).toEqual({ containers: 2, declared: 1, submitted: 1, complete: false, unnumbered: 1 });
  });
});

it("limits visible pound decimals without using rounded fields for the VGM", () => {
  const lb = (kg: string) => plain(convert(kg, "KGM", "LBR"));
  const result = computeVgm({ unit: "LBR", method: "method_2", cargo_mass: lb("10200"), tare_mass: lb("2250") });
  for (const value of [lb("10200"), lb("2250"), result.verified_gross_mass]) {
    expect(displayMass(value)).toMatch(/^\d+(\.\d{1,4})?$/);
  }
  expect(displayMass(plain(convert(result.verified_gross_mass, "LBR", "KGM")))).toBe("12450");
});
