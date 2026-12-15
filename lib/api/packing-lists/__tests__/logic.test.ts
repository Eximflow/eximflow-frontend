import { describe, expect, it } from "vitest";
import {
  assessPacking,
  hasOverride,
  nextPackageNumber,
  overlappingRanges,
  packageGaps,
  packingTotals,
  perPackage,
  renumber,
  rowTotals,
  rowsFromSuggestion,
  splitRow,
  toReadRow,
  toWriteRow,
  validatePackingList,
  validateRow,
} from "../logic";
import type { ShipmentLine } from "@/lib/api/containers/types";
import type { PackageRowWrite } from "../types";

const line: ShipmentLine = {
  id: "l1",
  shipment_id: "s1",
  line_no: 1,
  product_id: "p1",
  sales_order_line_id: null,
  description: "Ethyl acetate",
  hs_code: null,
  origin_country: "IN",
  quantity: "14400",
  quantity_unit: "KGM",
  packages_count: 80,
  package_type: "DR",
  net_weight: "14400",
  gross_weight: "15600",
  weight_unit: "KGM",
  volume: null,
  volume_unit: null,
  value_amount: null,
  value_currency: null,
  marks_and_numbers: null,
};

const row = (over: Partial<PackageRowWrite> = {}): PackageRowWrite => ({
  shipment_line_id: "l1",
  container_id: "c1",
  package_from: 1,
  package_to: 40,
  quantity_per_package: "180",
  quantity_unit: "KGM",
  net_weight_per_package: "180",
  gross_weight_per_package: "195",
  weight_unit: "KGM",
  ...over,
});

describe("row totals", () => {
  it("multiplies per-package figures exactly, converting to kg and m³", () => {
    expect(rowTotals(row({ volume_per_package: "0.22", volume_unit: "MTQ" }))).toEqual({ count: 40, quantity: "7200.0000", netKg: "7200.0000", grossKg: "7800.0000", volumeM3: "8.8000" });
    expect(rowTotals(row({ length: "40", width: "40", height: "60", dimension_unit: "CMT" })).volumeM3).toBe("3.8400");
    expect(rowTotals(row({ net_weight_per_package: "50", gross_weight_per_package: "55", weight_unit: "LBR", package_to: 1 })).grossKg).toBe("24.9476");
  });
});

describe("assessment (backend packing.assess)", () => {
  const contents = [
    { container_id: "c1", shipment_line_id: "l1", packages_count: 40 },
    { container_id: "c2", shipment_line_id: "l1", packages_count: 40 },
  ];

  it("a consistent list can be finalized", () => {
    const a = assessPacking([row(), row({ container_id: "c2", package_from: 41, package_to: 80 })], [line], contents);
    expect(a.computed).toEqual({ packages: 80, net_weight_kg: "14400.0000", gross_weight_kg: "15600.0000", volume_m3: null });
    expect(a.checks).toEqual([]);
    expect(a.canFinalize).toBe(true);
  });

  it("an empty list is blocked", () => {
    const a = assessPacking([], [line], []);
    expect(a.checks.map((c) => c.code)).toEqual(["no_packages"]);
    expect(a.canFinalize).toBe(false);
  });

  it("reports package, weight, quantity, container and gap findings", () => {
    const a = assessPacking([row({ package_from: 1, package_to: 40, container_id: null }), row({ container_id: "c2", package_from: 45, package_to: 80, quantity_per_package: "100" })], [line], contents, {}, { c2: "HLXU2340127" });
    const codes = a.checks.map((c) => c.code);
    expect(codes).toEqual(expect.arrayContaining(["line_packages_mismatch", "line_weight_mismatch", "line_quantity_differs", "package_unallocated", "container_contents_mismatch", "package_number_gap"]));
    expect(a.checks.find((c) => c.code === "package_number_gap")?.data).toEqual({ missing: ["41-44"] });
    expect(a.checks.find((c) => c.code === "line_quantity_differs")?.blocking).toBe(false);
    expect(a.canFinalize).toBe(false);
  });

  it("blocks either override when the effective gross is below net, allowing equality", () => {
    const rows = [row(), row({ package_from: 41, package_to: 80 })];
    for (const override of [{ gross_kg: "14399.9999" }, { net_kg: "15600.0001" }]) {
      const a = assessPacking(rows, [line], [], override);
      expect(a.canFinalize).toBe(false);
      expect(a.checks.filter((c) => c.blocking).map((c) => c.code)).toEqual(["gross_total_below_net"]);
    }
    expect(assessPacking(rows, [line], [], { gross_kg: "14400" }).canFinalize).toBe(true);
  });

  it("declared totals override computed ones and are flagged (warning only)", () => {
    const a = assessPacking([row(), row({ container_id: "c2", package_from: 41, package_to: 80 })], [line], contents, { gross_kg: "15650" });
    expect(a.declared.gross_weight_kg).toBe("15650.0000");
    expect(a.checks).toEqual([expect.objectContaining({ code: "total_overridden", blocking: false })]);
    expect(a.canFinalize).toBe(true);
  });

  it("a line with no rows is blocking once the list has rows", () => {
    const other = { ...line, id: "l2", line_no: 2 };
    const a = assessPacking([row(), row({ package_from: 41, package_to: 80 })], [line, other], []);
    expect(a.checks.find((c) => c.code === "line_packages_mismatch")?.data).toMatchObject({ line_no: 2, packed: 0 });
  });
});

describe("validation", () => {
  it("row rules (PackageRowWrite)", () => {
    expect(validateRow(row({ package_from: 5, package_to: 4 })).package_to).toBe("range_reversed");
    expect(validateRow(row({ quantity_unit: null })).quantity_unit).toBe("quantity_needs_unit");
    expect(validateRow(row({ weight_unit: null })).weight_unit).toBe("weight_needs_unit");
    expect(validateRow(row({ weight_unit: "MTQ" })).weight_unit).toBe("weight_unit_not_mass");
    expect(validateRow(row({ gross_weight_per_package: "100" })).gross_weight_per_package).toBe("gross_below_net");
    expect(validateRow(row({ length: "1" })).length).toBe("dimensions_incomplete");
    expect(validateRow(row({ length: "1", width: "1", height: "1", dimension_unit: "CMT", volume_per_package: "1", volume_unit: "MTQ" })).volume_per_package).toBe("dimensions_and_volume");
    expect(validateRow(row({ volume_per_package: "1" })).volume_unit).toBe("volume_needs_unit");
    expect(validateRow(row({ volume_per_package: "1", volume_unit: "CBM" })).volume_unit).toBe("volume_unit_invalid");
    expect(validateRow(row())).toEqual({});
  });

  it("list rules (PackingListWrite)", () => {
    expect(validatePackingList({ packages: [row(), row({ package_from: 35, package_to: 60 })] })).toEqual([{ code: "ranges_overlap", a: "1-40", b: "35-60" }]);
    expect(validatePackingList({ packages: [], total_gross_weight_kg: "1" }).map((i) => i.code)).toEqual(["override_reason_required"]);
    expect(validatePackingList({ packages: [], total_gross_weight_kg: "1", total_net_weight_kg: "2", override_reason: "Scale ticket" }).map((i) => i.code)).toEqual(["gross_total_below_net"]);
    expect(hasOverride({ total_net_weight_kg: null, total_gross_weight_kg: "", total_volume_m3: undefined })).toBe(false);
  });
});

describe("editing helpers", () => {
  it("gaps, overlaps and next number", () => {
    expect(packageGaps([row({ package_from: 3, package_to: 5 }), row({ package_from: 9, package_to: 9 })])).toEqual(["1-2", "6-8"]);
    expect(overlappingRanges([row({ package_from: 1, package_to: 1 }), row({ package_from: 2, package_to: 2 })])).toBeNull();
    expect(nextPackageNumber([row(), row({ package_to: 90 })])).toBe(91);
  });

  it("split and renumber", () => {
    expect(splitRow(row(), 21)?.map((r) => [r.package_from, r.package_to])).toEqual([
      [1, 20],
      [21, 40],
    ]);
    expect(splitRow(row(), 1)).toBeNull();
    expect(renumber([row({ package_from: 5, package_to: 6 }), row({ package_from: 10, package_to: 12 })]).map((r) => [r.package_from, r.package_to])).toEqual([
      [1, 2],
      [3, 5],
    ]);
    expect(perPackage("1000", 3)).toBe("333.3333");
  });

  it("rows from a product-packing suggestion, with a last part package", () => {
    const rows = rowsFromSuggestion(
      { shipment_line_id: "l1", line_no: 1, product_packing_id: "pp1", packing_name: "Bag 25 kg", package_type: "BG", packages: 5, full_packages: 4, last_package_quantity: "10", pallets: null, quantity: "110", quantity_unit: "KGM", net_weight: null, gross_weight: null, weight_unit: null, volume_cbm: null },
      11,
    );
    expect(rows.map((r) => [r.package_from, r.package_to, r.quantity_per_package])).toEqual([
      [11, 14, "25"],
      [15, 15, "10"],
    ]);
  });

  it("read/write mappers round-trip", () => {
    const read = toReadRow(row({ marks: "M" }), 0, "r1", [line], { c1: "CSQU3054383" });
    expect(read).toMatchObject({ seq: 1, line_no: 1, container_number: "CSQU3054383", package_count: 40, gross_weight_kg: "7800.0000" });
    expect(toWriteRow(read)).toMatchObject({ shipment_line_id: "l1", package_from: 1, package_to: 40, marks: "M", gross_weight_per_package: "195" });
  });
});

describe("product packing weights in the builder", () => {
  const bags = { shipment_line_id: "l1", line_no: 1, product_packing_id: "pp1", packing_name: "QA 25 kg bag", package_type: "BG", packages: 400, full_packages: 400, last_package_quantity: null, pallets: null, quantity: "10000", quantity_unit: "KGM", net_weight: "10000.0000", gross_weight: "10200.0000", weight_unit: "KGM", volume_cbm: null };
  it("retains 25 kg net and 25.5 kg gross on all 400 bags", () => {
    const [r] = rowsFromSuggestion(bags, 1, "c1");
    expect(r).toMatchObject({ package_from: 1, package_to: 400, container_id: "c1", net_weight_per_package: "25", gross_weight_per_package: "25.5", weight_unit: "KGM" });
    expect(packingTotals([rowTotals(r)])).toMatchObject({ net_weight_kg: "10000.0000", gross_weight_kg: "10200.0000" });
  });
  it("keeps tare constant on a partially filled last bag", () => {
    const rows = rowsFromSuggestion({ ...bags, packages: 5, full_packages: 4, quantity: "110", last_package_quantity: "10", net_weight: "110", gross_weight: "112.5" }, 11);
    expect(rows.map((r) => [r.net_weight_per_package, r.gross_weight_per_package])).toEqual([["25", "25.5"], ["10", "10.5"]]);
  });
  it("keeps non-kg units and does not invent unknown net weight", () => {
    const [r] = rowsFromSuggestion({ ...bags, net_weight: null, weight_unit: "LBR" }, 1);
    expect(r.net_weight_per_package).toBeNull();
    expect(r).toMatchObject({ gross_weight_per_package: "25.5", weight_unit: "LBR" });
  });
});
