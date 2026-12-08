import { beforeEach, describe, expect, it } from "vitest";
import { etagOf } from "@/lib/api/core";
import { fixtureId, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { masterEntryProblems, masterListsMock as m, packageSize, packageVolumeM3, unitEquation } from "@/lib/api/master-lists";

beforeEach(() => {
  resetSetupMocks();
  setMockActor(null);
});

describe("master list checks", () => {
  const unitKinds = new Map([
    ["KGM", "weight" as const],
    ["LTR", "volume" as const],
  ]);
  it("checks unit codes, base kind and factor", () => {
    expect(masterEntryProblems("units", { code: "bg 50", name: "Bag", unit_kind: "weight", base_code: "KGM", factor_to_base: "50" }, { codes: new Set(["KGM"]), unitKinds })).toEqual({});
    expect(masterEntryProblems("units", { code: "KGM", name: "x", unit_kind: "weight", base_code: "KGM", factor_to_base: "1" }, { codes: new Set(["KGM"]), unitKinds }).code).toBe("code_standard");
    expect(masterEntryProblems("units", { code: "B", name: "", unit_kind: "weight", base_code: "LTR", factor_to_base: "0" }, { unitKinds })).toEqual({ code: "code_format", name: "name_required", base_code: "base_kind", factor_to_base: "factor_positive" });
    expect(masterEntryProblems("units", { code: "AB", name: "x" }).unit_kind).toBe("unit_kind_required");
  });
  it("checks place codes against the country", () => {
    expect(masterEntryProblems("ports", { code: "KEZEM", name: "CFS", country_code: "KE", place_kind: "cfs", nearest_port: "KEMBA" })).toEqual({});
    expect(masterEntryProblems("ports", { code: "INZEM", name: "CFS", country_code: "KE", place_kind: "cfs" }).code).toBe("port_code_country");
    expect(masterEntryProblems("ports", { code: "KE1", name: "CFS", country_code: "KE", place_kind: "cfs", nearest_port: "mombasa" })).toMatchObject({ code: "port_code_format", nearest_port: "nearest_port_format" });
    expect(masterEntryProblems("ports", { code: "KEZEM", name: "CFS" })).toMatchObject({ country_code: "country_required", place_kind: "place_kind_required" });
  });
  it("describes units and packages exactly", () => {
    expect(unitEquation({ code: "BG25", factor_to_base: "25.000", base_code: "KGM" }, "kg")).toBe("1 BG25 = 25 kg");
    expect(packageSize({ length_cm: "120", width_cm: "80", height_cm: "14.40" })).toBe("120 × 80 × 14.4 cm");
    expect(packageVolumeM3({ length_cm: "120", width_cm: "80", height_cm: "14.4" })).toBe("0.138");
    expect(packageVolumeM3({ length_cm: "90", width_cm: "90", height_cm: "110" })).toBe("0.891");
    expect(packageVolumeM3({ length_cm: "90", width_cm: null, height_cm: "110" })).toBeNull();
    expect(masterEntryProblems("package_types", { code: "EPL2", name: "Pallet", tare_kg: "-1" }).tare_kg).toBe("dimension_positive");
  });
});

describe("master lists mock", () => {
  it("adds a unit, refuses standard and taken codes", async () => {
    const created = await m.create("units", { code: "bg50", name: "Bag of 50 kg", unit_kind: "weight", base_code: "KGM", factor_to_base: "50" });
    expect(created.code).toBe("BG50");
    expect((await m.list("units")).items.map((u) => u.code)).toContain("BG50");
    expect((await fails(m.create("units", { code: "KGM", name: "kilo", unit_kind: "weight", base_code: "KGM", factor_to_base: "1" }))).code).toBe("code_standard");
    expect((await fails(m.create("units", { code: "BG50", name: "again", unit_kind: "weight", base_code: "KGM", factor_to_base: "50" }))).code).toBe("code_taken");
  });
  it("refuses a place code that is already in UN/LOCODE", async () => {
    expect((await fails(m.create("ports", { code: "INMUN", name: "Mundra", country_code: "IN", place_kind: "terminal" }))).code).toBe("code_standard");
    const ok = await m.create("ports", { code: "brzsa", name: "Santos dry port", country_code: "br", place_kind: "icd", nearest_port: "brssz" });
    expect(ok).toMatchObject({ code: "BRZSA", country_code: "BR", nearest_port: "BRSSZ" });
  });
  it("protects entries in use; archives and restores the rest", async () => {
    const units = (await m.list("units")).items;
    const bag = units.find((u) => u.id === fixtureId(47, 1))!;
    expect((await fails(m.archive("units", bag.id, etagOf(bag)))).kind).toBe("has_dependents");
    expect((await fails(m.update("units", bag.id, { code: "BG26" }, etagOf(bag)))).code).toBe("code_in_use");
    const carton = units.find((u) => u.code === "CT12")!;
    await m.archive("units", carton.id, etagOf(carton));
    expect((await m.list("units")).items.map((u) => u.code)).not.toContain("CT12");
    await m.restore("units", carton.id);
    expect((await m.list("units")).items.map((u) => u.code)).toContain("CT12");
  });
  it("needs settings rights to change and records:archived to list archived", async () => {
    setMockActor({ role: "sales" });
    expect((await fails(m.create("package_types", { code: "PL2", name: "Pallet" }))).status).toBe(403);
    expect((await fails(m.list("units", { include_archived: true }))).status).toBe(403);
  });
});

describe("master list kinds", () => {
  it("stores the server's singular kind", async () => {
    expect((await m.create("units", { code: "BG50", name: "Bag of 50 kg", unit_kind: "weight", base_code: "KGM", factor_to_base: "50" })).kind).toBe("unit");
    expect((await m.create("package_types", { code: "PL2", name: "Pallet" })).kind).toBe("package_type");
    expect((await m.create("ports", { code: "INZAB", name: "Siding", country_code: "IN", place_kind: "icd" })).kind).toBe("place");
  });
});
