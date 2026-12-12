import { beforeEach, describe, expect, it } from "vitest";
import { apiErrorFrom, etagOf } from "@/lib/api/core";
import { fixtureId, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { inUseOf, isCodeTooLongError, masterEntryProblems, masterListsMock as m, normaliseCode, type MasterEntry } from "@/lib/api/master-lists";
import { packageTypeChoices, packageTypeFacts } from "../package-options";
import { masterListsTable } from "../mock";

beforeEach(() => {
  resetSetupMocks();
  setMockActor(null);
});

const standard = [
  { code: "BG", name: "Bag" },
  { code: "CT", name: "Carton" },
];
const entry = (code: string, name: string, extra: Partial<MasterEntry> = {}): MasterEntry => ({ ...masterListsTable.all().find((e) => e.kind === "package_type")!, id: `id-${code}`, code, name, archived_at: null, tare_kg: null, length_cm: null, width_cm: null, height_cm: null, ...extra });

describe("custom package types in pickers", () => {
  it("ac1_options_standard_plus_live_custom", () => {
    const crt = entry("CRT-L", "Large crate");
    const old = entry("OLD-X", "Old crate", { archived_at: "2026-01-01T00:00:00Z" });
    const choices = packageTypeChoices(standard, [old, crt]);
    expect(choices.map((c) => [c.code, c.source])).toEqual([["CRT-L", "custom"], ["BG", "standard"], ["CT", "standard"]]);
    // An archived code stays on the record that holds it, flagged, and is never offered otherwise.
    expect(packageTypeChoices(standard, [old, crt], "OLD-X").find((c) => c.code === "OLD-X")).toMatchObject({ archived: true, name: "Old crate" });
    // The standard entry wins a clash; a code over 8 characters is listed but flagged.
    expect(packageTypeChoices(standard, [entry("BG", "Own bag")]).filter((c) => c.code === "BG")).toHaveLength(1);
    expect(packageTypeChoices(standard, [entry("LONG-CODE-0912", "Long")]).find((c) => c.code === "LONG-CODE-0912")?.tooLong).toBe(true);
  });

  it("gives the facts of a live custom type only", () => {
    const crt = entry("CRT-L", "Large crate", { tare_kg: "12.5", length_cm: "120", width_cm: "80", height_cm: "100" });
    expect(packageTypeFacts([crt], "CRT-L")).toMatchObject({ name: "Large crate", tare_kg: "12.5", length_cm: "120" });
    expect(packageTypeFacts([entry("OLD-X", "Old", { archived_at: "2026-01-01T00:00:00Z" })], "OLD-X")).toBeNull();
    expect(packageTypeFacts([crt], "BG")).toBeNull();
  });
});

describe("package type code rule on SET-10", () => {
  it("ac3_code_rule_and_server_422", async () => {
    expect(masterEntryProblems("package_types", { code: "CRATE-L09", name: "x" }).code).toBe("package_code_too_long");
    expect(masterEntryProblems("package_types", { code: "CRT-L", name: "x" })).toEqual({});
    expect(normaliseCode("crt_l")).toBe("CRT_L");
    expect(masterEntryProblems("package_types", { code: "crt_l", name: "x" })).toEqual({});
    expect(masterEntryProblems("package_types", { code: "C", name: "x" }).code).toBe("package_code_format");
    expect(masterEntryProblems("package_types", { code: "-AB", name: "x" }).code).toBe("package_code_format");
    // Units keep their own rule.
    expect(masterEntryProblems("units", { code: "CRT-L", name: "x" }).code).toBe("code_format");

    // The mock answers like the server: 422 on the code, recognised by the screen.
    const err = await fails(m.create("package_types", { code: "CRATE-L09", name: "Too long" }));
    expect(err.status).toBe(422);
    expect(err.fieldErrors.code).toBe("A package type code can be at most 8 characters.");
    expect(isCodeTooLongError(err)).toBe(true);
    expect((await m.create("package_types", { code: "crt_l", name: "Large crate" })).code).toBe("CRT_L");
  });
});

describe("update order and long codes on the mock", () => {
  it("validates before the in-use check, like the server", async () => {
    const dr = (await m.list("units")).items.find((u) => u.id === fixtureId(47, 3))!;
    const err = await fails(m.update("units", dr.id, { factor_to_base: "-1" }, etagOf(dr)));
    expect(err.status).toBe(422);
    expect(inUseOf(err)).toBeNull();
  });
  it("lets an entry with an older long code change its name when the code is not sent", async () => {
    const crf = (await m.list("package_types")).items.find((e) => e.code === "CRF")!;
    masterListsTable.put({ ...crf, code: "CRATE-FUMIGATED" });
    const long = (await m.list("package_types")).items.find((e) => e.code === "CRATE-FUMIGATED")!;
    expect((await m.update("package_types", long.id, { name: "Crate" }, etagOf(long))).name).toBe("Crate");
    const again = (await m.list("package_types")).items.find((e) => e.id === long.id)!;
    expect((await fails(m.update("package_types", long.id, { code: "CRATE-FUMIGATED2" }, etagOf(again)))).status).toBe(422);
  });
});

describe("in use (BE #896) on the mock", () => {
  it("refuses archive and guarded edits of an entry that records use", async () => {
    const jbg = (await m.list("package_types")).items.find((e) => e.id === fixtureId(47, 12))!;
    const a = await fails(m.archive("package_types", jbg.id, etagOf(jbg)));
    expect(a.status).toBe(409);
    expect(inUseOf(a)).toMatchObject({ count: 2, fields: [] });
    expect(a.message).toContain("2 open records use JBG");
    const e = await fails(m.update("package_types", jbg.id, { code: "JBG2" }, etagOf(jbg)));
    expect(inUseOf(e)).toMatchObject({ count: 2, fields: ["code"] });
    // Names and package size are never guarded.
    expect((await m.update("package_types", jbg.id, { name: "Jumbo bag", tare_kg: "3" }, etagOf(jbg))).name).toBe("Jumbo bag");
    const dr = (await m.list("units")).items.find((u) => u.id === fixtureId(47, 3))!;
    expect(inUseOf(await fails(m.update("units", dr.id, { factor_to_base: "0.5" }, etagOf(dr))))?.fields).toEqual(["factor_to_base"]);
  });

  it("reads the 409 shape the server sends", () => {
    const err = apiErrorFrom({ title: "Conflict", status: 409, detail: "3 open records use CRT-L. Finish or change them first, then archive it.", details: { code: "in_use", count: 3 } });
    expect(inUseOf(err)).toEqual({ count: 3, fields: [], detail: "3 open records use CRT-L. Finish or change them first, then archive it." });
    expect(inUseOf(apiErrorFrom({ title: "Conflict", status: 409, detail: "x", details: { code: "code_taken" } }))).toBeNull();
  });
});
