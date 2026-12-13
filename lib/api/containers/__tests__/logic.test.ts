import { describe, expect, it } from "vitest";
import {
  allocationByLine,
  allocationComplete,
  archiveDependents,
  containerCheckDigit,
  containerLoad,
  describeContainerType,
  formatContainerNumber,
  overAllocation,
  parseSeals,
  planAllocation,
  proRata,
  shortTypeLabel,
  toContainerCreate,
  totalTeu,
  validateContainerForm,
  validateContainerNumber,
  validateContainerType,
  validateContent,
  validateSeals,
  vgmState,
  withCheckDigit,
} from "../logic";
import type { Container, ContainerContent, ShipmentLine } from "../types";

const line = (over: Partial<ShipmentLine> = {}): ShipmentLine => ({
  id: "l1",
  shipment_id: "s1",
  line_no: 1,
  product_id: "p1",
  sales_order_line_id: null,
  description: "Ethyl acetate",
  hs_code: "2915.31",
  origin_country: "IN",
  quantity: "14400",
  quantity_unit: "KGM",
  packages_count: 80,
  package_type: "DR",
  net_weight: "14400.0000",
  gross_weight: "15600.0000",
  weight_unit: "KGM",
  volume: "17.6000",
  volume_unit: "MTQ",
  value_amount: null,
  value_currency: null,
  marks_and_numbers: null,
  ...over,
});

const content = (over: Partial<ContainerContent> = {}): ContainerContent => ({
  id: "x1",
  container_id: "c1",
  shipment_line_id: "l1",
  packages_count: 40,
  net_weight: "7200",
  gross_weight: "7800",
  weight_unit: "KGM",
  volume: "8.8",
  volume_unit: "MTQ",
  ...over,
});

const box = (over: Partial<Container> = {}): Container => ({
  id: "c1",
  shipment_id: "s1",
  booking_id: null,
  container_number: "CSQU3054383",
  size_type: "22G1",
  seal_numbers: [],
  tare_weight: "2200",
  cargo_weight: null,
  weight_unit: "KGM",
  is_reefer: false,
  reefer_temp_c: null,
  vgm_method: null,
  vgm_weight: null,
  vgm_submitted_at: null,
  contents: [],
  vgm_declaration: null,
  ...over,
});

describe("ISO 6346 container numbers", () => {
  it("computes the check digit (CSQU 305438 3 is the standard's example)", () => {
    expect(containerCheckDigit("CSQU305438")).toBe(3);
    expect(withCheckDigit("csqu 305438")).toBe("CSQU3054383");
  });

  it("validates format, category and check digit, normalising separators", () => {
    expect(validateContainerNumber("csqu-305438 3")).toEqual({ ok: true, value: "CSQU3054383", warning: null });
    expect(validateContainerNumber("CSQU3054384")).toMatchObject({ ok: false, code: "check_digit", expected: 3, actual: 4 });
    expect(validateContainerNumber("CSQX3054383")).toMatchObject({ ok: false, code: "category" });
    expect(validateContainerNumber("CSQ3054383")).toMatchObject({ ok: false, code: "format" });
    expect(validateContainerNumber("")).toMatchObject({ ok: false, code: "required" });
  });

  it("warns when the weighted sum leaves remainder 10 (check digit 0)", () => {
    let found: string | null = null;
    for (let n = 0; n < 2000 && !found; n++) {
      const ten = `ABCU${String(n).padStart(6, "0")}`;
      const number = withCheckDigit(ten);
      const check = validateContainerNumber(number);
      if (check.ok && check.warning) found = number;
    }
    expect(found).not.toBeNull();
    expect(found!.endsWith("0")).toBe(true);
  });

  it("formats the marking layout", () => {
    expect(formatContainerNumber("CSQU3054383")).toBe("CSQU 305438 3");
  });
});

describe("ISO 6346 size/type codes", () => {
  it("decodes codes and trade aliases", () => {
    expect(describeContainerType("45G1")).toMatchObject({ length: "40 ft", height: "9 ft 6 in", teu: "2", isHighCube: true, isReefer: false });
    expect(describeContainerType("40hc")?.code).toBe("45G1");
    expect(describeContainerType("20RF")).toMatchObject({ code: "22R1", isReefer: true });
    expect(describeContainerType("22H5")?.isReefer).toBe(false);
    expect(describeContainerType("99Z9")).toBeNull();
  });

  it("validates with the API's codes", () => {
    expect(validateContainerType("22G")).toMatchObject({ ok: false, code: "type_format" });
    expect(validateContainerType("22Q9")).toMatchObject({ ok: false, code: "type_unknown" });
    expect(validateContainerType("")).toMatchObject({ ok: false, code: "required" });
  });

  it("short labels and TEU totals", () => {
    expect(shortTypeLabel("45G1")).toBe("40′ HC");
    expect(shortTypeLabel("22R1")).toBe("20′ RF");
    expect(totalTeu([{ size_type: "22G1" }, { size_type: "45G1" }, { size_type: "L5G1" }])).toBe("5.25");
  });
});

describe("container dialog (SHP-09)", () => {
  it("reports the expected check digit and duplicates", () => {
    const r = validateContainerForm({ container_number: "CSQU3054384" });
    expect(r.errors.container_number).toBe("check_digit");
    expect(r.expectedCheckDigit).toBe(3);
    expect(validateContainerForm({ container_number: "CSQU3054383" }, [{ id: "c9", container_number: "CSQU3054383" }]).errors.container_number).toBe("container_exists");
  });

  it("checks seals, weights, units and reefer temperature", () => {
    expect(validateSeals(Array.from({ length: 11 }, (_, i) => `S${i}`))).toBe("too_many_seals");
    expect(validateSeals(["A1", "a1"])).toBe("seal_duplicate");
    expect(validateSeals(["x".repeat(41)])).toBe("seal_too_long");
    expect(parseSeals("HL1, HL2\nHL3;")).toEqual(["HL1", "HL2", "HL3"]);
    const r = validateContainerForm({ tare_weight: "2200", is_reefer: true, reefer_temp_c: "-80", size_type: "22G1" });
    expect(r.errors.weight_unit).toBe("weight_unit_required");
    expect(r.errors.reefer_temp_c).toBe("reefer_range");
    expect(r.warnings).toContain("reefer_type_mismatch");
  });

  it("normalises the create body", () => {
    expect(toContainerCreate({ container_number: "csqu 305438-3", size_type: "40rf", seal_numbers: [" S1 ", ""], tare_weight: "" , weight_unit: "kgs"})).toMatchObject({
      container_number: "CSQU3054383",
      size_type: "42R1",
      seal_numbers: ["S1"],
      tare_weight: null,
      weight_unit: "KGM",
      is_reefer: true,
    });
  });
});

describe("allocation (SHP-10)", () => {
  it("tracks packed and remaining per line", () => {
    const rows = allocationByLine([line()], [content(), content({ id: "x2", container_id: "c2", packages_count: 30, gross_weight: "5850", net_weight: "5400" })]);
    expect(rows[0]).toMatchObject({ packed: 70, remaining: 10, grossAllocated: "13650.0000", grossRemaining: "1950.0000", complete: false, over: null });
    expect(allocationComplete(rows)).toBe(false);
  });

  it("flags over-allocation like the backend (packages first, then weights with 1 g slack)", () => {
    expect(overAllocation(line(), [content({ packages_count: 81 })])).toMatchObject({ code: "over_allocated", what: "packages", available: "80", allocated: "81" });
    expect(overAllocation(line(), [content({ packages_count: 80, gross_weight: "15600.001" })])).toBeNull();
    expect(overAllocation(line(), [content({ packages_count: 80, gross_weight: "15600.002" })])).toMatchObject({ what: "gross weight (KGM)", available: "15600", allocated: "15600.002" });
    expect(overAllocation(line(), [content({ packages_count: 80, gross_weight: "34.4", weight_unit: "TNE" })])).toMatchObject({ what: "gross weight (KGM)" });
  });

  it("validates content rows", () => {
    expect(validateContent({ gross_weight: "10", net_weight: "12", weight_unit: "KGM" }).gross_weight).toBe("gross_below_net");
    expect(validateContent({ gross_weight: "10" }).weight_unit).toBe("weight_unit_required");
    expect(validateContent({ volume: "1" }).volume_unit).toBe("volume_unit_required");
    expect(validateContent({ packages_count: -1 }).packages_count).toBe("packages_range");
  });

  it("splits weights pro rata", () => {
    expect(proRata(line(), 40)).toMatchObject({ gross_weight: "7800.0000", net_weight: "7200.0000", volume: "8.8000" });
    expect(proRata(line({ packages_count: 3, gross_weight: "100" }), 1).gross_weight).toBe("33.3333");
  });

  it("plans a fill by typical payload without splitting packages", () => {
    const lines = [line({ packages_count: 20, gross_weight: "40000", net_weight: "38000" })];
    const plan = planAllocation({ lines, containers: [box({ id: "c1" }), box({ id: "c2" })], contents: [] });
    expect(plan.map((p) => [p.container_id, p.packages_count])).toEqual([
      ["c1", 14],
      ["c2", 6],
    ]);
    expect(plan.reduce((n, p) => n + p.packages_count, 0)).toBe(20);
  });

  it("load and utilisation against the typical maximum", () => {
    const load = containerLoad(box(), [content({ gross_weight: "28500" })]);
    expect(load.overweight).toBe(true);
    const cargo = [content({ gross_weight: "10200" })];
    const full = containerLoad(box({ tare_weight: "2250" }), cargo);
    expect(full).toMatchObject({ loadedKg: "12450.0000", maxGrossKg: "30480" });
    expect(full.grossRatio).toBeCloseTo(12450 / 30480);
    expect(containerLoad(box({ tare_weight: "2300" }), cargo).loadedKg).toBe("12500.0000");
    expect(load.grossRatio).toBeGreaterThan(1);
    expect(containerLoad(box(), [content()]).volumeRatio).toBeCloseTo(8.8 / 33.2, 4);
  });
});

describe("archive pre-check and VGM state", () => {
  it("lists what blocks archiving", () => {
    const c = box({ contents: [content()], vgm_declaration: { submitted_at: "2026-01-01T00:00:00Z" } as Container["vgm_declaration"] });
    expect(archiveDependents(c, 2).map((d) => d.subject_type)).toEqual(["container_content", "packing_list_package", "vgm_declaration"]);
    expect(archiveDependents(box(), 0)).toEqual([]);
  });

  it("derives the VGM state", () => {
    expect(vgmState(box())).toBe("missing");
    expect(vgmState(box({ vgm_weight: "10000" }))).toBe("declared");
    expect(vgmState(box({ vgm_submitted_at: "2026-01-01T00:00:00Z" }))).toBe("submitted");
  });
});
