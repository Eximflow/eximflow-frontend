import { describe, expect, it } from "vitest";
import { evaluateOrigin, MOCK_AGREEMENTS } from "../evaluate";
import { blankInputRow, findingKind, heading, rowIssues, rowsReady, toInputs, trimDecimal, type InputRow } from "../logic";

const fta = MOCK_AGREEMENTS[0];
const input = (over: Partial<{ description: string; hs_code: string; origin: string; value: string }> = {}) => ({ description: "Feed", hs_code: "27011900", origin: "DE", value: "300", currency: "USD", ...over });

describe("origin result (mock rule engine)", () => {
  it("AC1: a non-originating input that changes heading qualifies under CTH, with the RVC %", () => {
    const r = evaluateOrigin(fta, "29051220", "1000", [input({ value: "400" }), input({ origin: "IN", value: "200" })]);
    expect(r.status).toBe("pass");
    expect(r.rule).toBe("CTH_OR_RVC");
    expect(r.tariff_shift_ok).toBe(true);
    expect(r.rvc_pct).toBe("60.0");
    expect(findingKind(r.inputs[0])).toBe("shift_ok");
    expect(findingKind(r.inputs[1])).toBe("originating");
    expect(r.explanation).toContain("2701 → 2905");
  });

  it("AC2: an input that keeps the heading fails the shift", () => {
    const r = evaluateOrigin(fta, "29051220", "1000", [input({ hs_code: "29051100", value: "700" })]);
    expect(r.tariff_shift_ok).toBe(false);
    expect(r.status).toBe("fail");
    expect(findingKind(r.inputs[0])).toBe("fails");
  });

  it("a small same-heading input fits the de minimis share", () => {
    const r = evaluateOrigin(fta, "29051220", "1000", [input({ hs_code: "29051100", value: "80" })]);
    expect(r.de_minimis_used).toBe(true);
    expect(r.status).toBe("pass");
    expect(findingKind(r.inputs[0])).toBe("de_minimis");
  });

  it("an RVC-only agreement fails below its threshold", () => {
    const r = evaluateOrigin(MOCK_AGREEMENTS[1], "29051220", "1000", [input({ value: "500" })]);
    expect(r.rule).toBe("RVC");
    expect(r.rvc_pct).toBe("50.0");
    expect(r.status).toBe("fail");
  });
});

describe("input rows", () => {
  const row = (over: Partial<InputRow> = {}): InputRow => ({ ...blankInputRow("USD"), description: "Feed", hs_code: "2701.19", origin: "de", value: "12.5", ...over });

  it("checks each column and ignores blank rows", () => {
    expect(rowIssues(row())).toEqual({});
    expect(rowIssues(row({ hs_code: "27" })).hs_code).toBe("hs_format");
    expect(rowIssues(row({ value: "1,5" })).value).toBe("value_format");
    expect(rowIssues(row({ origin: "" })).origin).toBe("origin_required");
    expect(rowsReady([row(), blankInputRow("USD")])).toBe(true);
    expect(rowsReady([row({ description: "" })])).toBe(false);
  });

  it("sends clean inputs: digits-only HS, upper-case country, the row's currency", () => {
    expect(toInputs([row(), blankInputRow("USD")])).toEqual([{ description: "Feed", hs_code: "270119", origin: "DE", value: "12.5", currency: "USD", supplier_party_id: null, evidence_document_id: null }]);
    expect(heading("2905.12.20")).toBe("2905");
    expect(trimDecimal("1000.0000")).toBe("1000");
    expect(trimDecimal("12.5000")).toBe("12.5");
    expect(trimDecimal("7")).toBe("7");
  });
});
