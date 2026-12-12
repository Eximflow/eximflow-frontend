import { describe, expect, it } from "vitest";
import { agrees, applicableRules, countOpen, evaluate, fingerprint, humanSource, matrix, reconcile, similarity, type CheckRuleDef, type CheckSource } from "../logic/consistency";
import { decimalEquals, difference, parseDecimal, sumDecimals, toString, withinTolerance } from "../logic/decimal";
import type { Discrepancy } from "../types";

describe("exact decimals", () => {
  it("parses, sums and compares without floats", () => {
    expect(toString(parseDecimal("1,234.50")!)).toBe("1234.50");
    expect(parseDecimal("abc")).toBeNull();
    expect(parseDecimal(".5")).toEqual({ int: BigInt(5), scale: 1 });
    expect(sumDecimals(["0.1", "0.2", null, "x"])).toBe("0.3");
    expect(sumDecimals(["18400.000", "184.5"])).toBe("18584.500");
    expect(decimalEquals("18.40", "18.4")).toBe(true);
    expect(difference("100", "99.75")).toBe("-0.25");
    expect(toString(parseDecimal("-0.05")!)).toBe("-0.05");
  });

  it("checks a percentage tolerance exactly at the edge", () => {
    expect(withinTolerance("18584", "18676.92", "0.5")).toBe(true);
    expect(withinTolerance("18584", "18676.93", "0.5")).toBe(false);
    expect(withinTolerance("0", "0", "5")).toBe(true);
    expect(withinTolerance("0", "0.01", "5")).toBe(false);
  });
});

describe("agrees (check operators)", () => {
  it("exact, normalised and fuzzy text", () => {
    expect(agrees({ operator: "exact" }, "INV/1", "INV/1")).toBe(true);
    expect(agrees({ operator: "exact" }, "INV/1", "inv/1")).toBe(false);
    expect(agrees({ operator: "normalized_text" }, "TO THE ORDER OF\nNORDBANK AG", "To the order of Nordbank AG.")).toBe(true);
    expect(agrees({ operator: "fuzzy_text" }, "Demo Exports Private Limited", "Demo Exports Limited Private")).toBe(true);
    expect(agrees({ operator: "fuzzy_text" }, "Demo Exports Private Limited", "Demo Exports Pvt. Ltd.")).toBe(false);
    expect(similarity("a b", "a b")).toBe(1);
  });

  it("numbers within tolerance, sets in any order, dates in order", () => {
    expect(agrees({ operator: "numeric_tolerance" }, "480", "480.0")).toBe(true);
    expect(agrees({ operator: "numeric_tolerance", tolerance_pct: "0.5" }, "24240", "24300")).toBe(true);
    expect(agrees({ operator: "numeric_tolerance", tolerance_pct: "0.5" }, "24240", "24400")).toBe(false);
    expect(agrees({ operator: "as_set" }, ["MSKU4182735", "MSKU4182743"], "msku4182743, MSKU4182735")).toBe(true);
    expect(agrees({ operator: "as_set" }, ["A"], ["A", "B"])).toBe(false);
    expect(agrees({ operator: "date_order" }, "2026-12-14", "2026-12-05T10:00:00Z")).toBe(true);
    expect(agrees({ operator: "date_order" }, "2026-12-14", "2026-12-15")).toBe(false);
  });

  it("blank on both sides agrees; blank on one side doesn't", () => {
    expect(agrees({ operator: "exact" }, null, "")).toBe(true);
    expect(agrees({ operator: "exact" }, "x", null)).toBe(false);
  });
});

const rules: CheckRuleDef[] = [
  { rule_key: "consignee_lc", rule_name: "Consignee as the LC requires", field_key: "consignee.text", label: "Consignee", operator: "normalized_text", severity: "blocking", reference: "LC", subjects: ["BL_DRAFT", "CI"] },
  { rule_key: "consignee_order", rule_name: "Consignee as on the order", field_key: "consignee.text", label: "Consignee", operator: "normalized_text", severity: "blocking", reference: "MASTER", skip_when: "LC" },
  { rule_key: "gross", rule_name: "Gross weight within 0.5%", field_key: "goods.gross_weight_kg", label: "Gross weight (kg)", operator: "numeric_tolerance", severity: "warning", reference: "MASTER", tolerance_pct: "0.5" },
  { rule_key: "bl_number", rule_name: "BL number stated", field_key: "transport.bl_number", label: "BL number", operator: "presence", severity: "info", reference: "MASTER", subjects: ["BL_DRAFT"] },
];

const src = (source: string, values: CheckSource["values"], document_id: string | null = null): CheckSource => ({ source, document_id, document_type_code: source, doc_number: null, values });

describe("evaluate", () => {
  const sources = [
    src("MASTER", { "consignee.text": "TO ORDER OF DEMO NORDBANK", "goods.gross_weight_kg": "18584", "transport.bl_number": "MAEU1" }),
    src("LC", { "consignee.text": "TO ORDER OF DEMO NORDBANK" }),
    src("BL_DRAFT", { "consignee.text": "Demo Chemie Handel GmbH", "goods.gross_weight_kg": "18590" }, "doc-bl"),
    src("CI", { "consignee.text": "to order of Demo Nordbank", "goods.gross_weight_kg": "18900" }, "doc-ci"),
  ];

  it("uses the LC rule where an LC exists and skips the order rule it replaces", () => {
    expect(applicableRules(rules, sources).map((r) => r.rule_key)).toEqual(["consignee_lc", "gross", "bl_number"]);
    expect(applicableRules(rules, sources.filter((s) => s.source !== "LC")).map((r) => r.rule_key)).toEqual(["consignee_order", "gross", "bl_number"]);
  });

  it("finds each mismatch once per subject, blocking first, with an explanation and a fix", () => {
    const out = evaluate(rules, sources);
    expect(out.map((f) => [f.rule_key, f.subject_source, f.severity])).toEqual([
      ["consignee_lc", "BL_DRAFT", "blocking"],
      ["gross", "CI", "warning"],
      ["bl_number", "BL_DRAFT", "info"],
    ]);
    expect(out[0]).toMatchObject({ fingerprint: fingerprint("consignee_lc", "consignee.text", "BL_DRAFT"), subject_document_id: "doc-bl", reference_value: "TO ORDER OF DEMO NORDBANK" });
    expect(out[0].explanation).toContain("BL draft");
    expect(out[0].suggested_fix).toBe('Change it to "TO ORDER OF DEMO NORDBANK".');
    expect(out[2].explanation).toContain("missing");
    expect(humanSource("LC")).toBe("letter of credit");
  });
});

describe("reconcile across runs", () => {
  const row = (fp: string, status: Discrepancy["status"]) => ({ fingerprint: fp, status });
  const finding = (fp: string) => ({ fingerprint: fp }) as ReturnType<typeof evaluate>[number];

  it("adds new findings, fixes the ones gone, reopens the ones back, keeps decisions", () => {
    const existing = [row("a", "open"), row("b", "open"), row("c", "fixed"), row("d", "accepted"), row("e", "dismissed")];
    const { added, changed } = reconcile(existing, [finding("a"), finding("c"), finding("d"), finding("new")]);
    expect(added.map((f) => f.fingerprint)).toEqual(["new"]);
    expect(changed.map((c) => [c.row.fingerprint, c.status])).toEqual([
      ["c", "open"],
      ["b", "fixed"],
    ]);
  });

  it("counts open discrepancies by severity", () => {
    expect(countOpen([{ status: "open", severity: "blocking" }, { status: "fixed", severity: "blocking" }, { status: "open", severity: "info" }])).toEqual({ blocking: 1, warning: 0, info: 1 });
  });
});

describe("matrix (DOC-09)", () => {
  const build = (discrepancies: Discrepancy[] = [{ id: "d1", field_key: "consignee.text", subject_source: "BL_DRAFT", rule_key: "consignee_lc", status: "open" } as Discrepancy]) =>
    matrix(
      { id: "shp", ref: "EXP-1" },
      rules,
      [
        src("MASTER", { "consignee.text": "TO ORDER OF DEMO NORDBANK", "goods.gross_weight_kg": "18584", "transport.bl_number": "MAEU1" }),
        src("LC", { "consignee.text": "TO ORDER OF DEMO NORDBANK" }),
        src("BL_DRAFT", { "consignee.text": "Demo Chemie", "goods.gross_weight_kg": "18590", "transport.bl_number": null }, "doc-bl"),
      ],
      discrepancies,
      { id: "run-1", at: "2026-12-02T00:00:00Z" },
      new Date("2026-12-02T10:00:00Z"),
    );

  it("columns: the sources in order, then the core documents nothing was received for", () => {
    const m = build();
    expect(m.columns.map((c) => [c.source, c.kind, c.present, c.core])).toEqual([
      ["MASTER", "master", true, false],
      ["BOOKING", "booking", true, false],
      ["CI", "document", false, true],
      ["PL", "document", false, true],
      ["BL_DRAFT", "document", true, true],
      ["LC", "letter_of_credit", true, true],
      ["EXPORT_DECL", "customs_declaration", false, true],
    ]);
    expect(m.columns[4]).toMatchObject({ document_id: "doc-bl", label: "BL draft" });
  });

  it("rows per field, one cell per column in column order, with status, flags and the recorded discrepancy", () => {
    const m = build();
    expect(m.rows.map((r) => [r.field_key, r.status, r.severity])).toEqual([
      ["consignee.text", "mismatch", "blocking"],
      ["goods.gross_weight_kg", "ok", null],
      ["transport.bl_number", "info", "info"],
    ]);
    for (const r of m.rows) expect(r.cells.map((c) => c.source)).toEqual(m.columns.map((c) => c.source));
    const [consignee, gross, bl] = m.rows;
    const bld = consignee.cells[4];
    expect(bld).toMatchObject({ status: "mismatch", value: "Demo Chemie", evidence_ref: "doc-bl:consignee.text", severity: "blocking" });
    expect(bld.flags).toEqual([expect.objectContaining({ role: "subject", rule_key: "consignee_lc", discrepancy_id: "d1", decision: "open" })]);
    expect(consignee.cells[5].flags).toEqual([expect.objectContaining({ role: "reference", rule_key: "consignee_lc", discrepancy_id: "d1", decision: "open" })]);
    expect(consignee.cells[5].status).toBe("ok");
    expect(consignee.cells[6]).toMatchObject({ status: "empty", value: null });
    expect(gross.cells[5]).toMatchObject({ status: "empty", value: null, flags: [] });
    expect(gross.cells[4].status).toBe("ok");
    // a value the check asks for and the document doesn't state
    expect(bl.cells[4]).toMatchObject({ status: "missing", value: null, severity: "info" });
  });

  it("summary counts subject findings; unrecorded ones have no discrepancy yet", () => {
    expect(build().summary).toEqual({ fields: 3, mismatched_fields: 1, blocking: 1, warnings: 0, info: 1, unrecorded: 1, open_discrepancies: 1 });
    expect(build([]).summary).toMatchObject({ unrecorded: 2, open_discrepancies: 0 });
  });

  it("a decided finding keeps its card and isn't unrecorded; an open one wins over a decided one", () => {
    const accepted = { id: "d2", field_key: "consignee.text", subject_source: "BL_DRAFT", rule_key: "consignee_lc", status: "accepted", fingerprint: "old" } as Discrepancy;
    const m = build([{ ...accepted, fingerprint: fingerprint("consignee_lc", "consignee.text", "BL_DRAFT") }]);
    const flag = m.rows[0].cells[4].flags![0];
    expect(flag).toMatchObject({ discrepancy_id: "d2", decision: "accepted" });
    expect(m.summary).toMatchObject({ unrecorded: 1, open_discrepancies: 0 });
    const open = { ...accepted, id: "d3", status: "open", fingerprint: "other" } as Discrepancy;
    expect(build([accepted, open]).rows[0].cells[4].flags![0]).toMatchObject({ discrepancy_id: "d3", decision: "open" });
  });

  it("header facts: starter rules, as-of date, last run and a stable opaque digest", () => {
    const m = build();
    expect(m).toMatchObject({ shipment_id: "shp", shipment_ref: "EXP-1", rules_source: "starter", as_of: "2026-12-02", computed_at: "2026-12-02T10:00:00.000Z", last_check_run_id: "run-1", last_check_run_at: "2026-12-02T00:00:00Z" });
    expect(m.matrix_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(build().matrix_sha256).toBe(m.matrix_sha256);
    expect(build([]).matrix_sha256).not.toBe(m.matrix_sha256);
  });
});
