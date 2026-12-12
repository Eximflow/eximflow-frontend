import { describe, expect, it } from "vitest";
import { documentTypeOf, MT700ParseError, parseConditionClause, parseDocumentClause, parseMt700, parseMt707, shipmentTerm, splitClauses, swiftAmount, swiftDate, tryParseMt700 } from "../mt700";

const MT700 = `{1:F01GPBKAEADXXXX0000000000}{2:O7001200261202XXXXN}{4:
:27:1/1
:40A:IRREVOCABLE
:20:GPB/ILC/26/09001
:31C:261115
:40E:UCP LATEST VERSION
:31D:270115INDIA
:51A:GPBKAEADXXX
GULF PEARL BANK PJSC
:50:DEMO NOOR FOODSTUFF TRADING LLC
DUBAI, UAE
:59:MERIDIAN EXPORTS PRIVATE LIMITED
:32B:USD125000,50
:39A:05/05
:41D:ANY BANK IN INDIA
BY NEGOTIATION
:42C:AT SIGHT
:43P:NOT ALLOWED
:43T:ALLOWED
:44E:MUNDRA PORT, INDIA
:44F:JEBEL ALI, UAE
:44C:261231
:45A:40 MT CUMIN SEEDS CFR JEBEL ALI
:46A:+SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS AND 2 COPIES
+FULL SET OF CLEAN ON BOARD BILLS OF LADING MADE OUT TO ORDER OF ISSUING BANK MARKED FREIGHT PREPAID NOTIFY APPLICANT
+INSPECTION CERTIFICATE SIGNED BY APPLICANT
:47A:+ALL DOCUMENTS MUST SHOW THIS L/C NUMBER
+A DISCREPANCY FEE OF USD 75.00 WILL BE DEDUCTED
:71D:ALL CHARGES OUTSIDE UAE FOR BENEFICIARY
:48:15 DAYS AFTER SHIPMENT
:49:WITHOUT
:57A:HRBRINBBXXX
-}`;

describe("MT700", () => {
  it("reads the tags inside the block 4 envelope", () => {
    const lc = parseMt700(MT700);
    expect(lc.lc_number).toBe("GPB/ILC/26/09001");
    expect(lc.issue_date).toBe("2026-11-15");
    expect(lc.expiry_date).toBe("2027-01-15");
    expect(lc.expiry_place).toBe("INDIA");
    expect(lc.currency).toBe("USD");
    expect(lc.amount).toBe("125000.50");
    expect(lc.tolerance_plus_pct).toBe("5");
    expect(lc.tolerance_minus_pct).toBe("5");
    expect(lc.partial_shipments).toBe("not_allowed");
    expect(lc.transhipment).toBe("allowed");
    expect(lc.latest_shipment_date).toBe("2026-12-31");
    expect(lc.presentation_days).toBe(15);
    expect(lc.available_with_by).toBe("ANY BANK IN INDIA\nBY NEGOTIATION");
    expect(lc.issuing_bank).toContain("GULF PEARL BANK PJSC");
    expect(lc.advise_through).toBe("HRBRINBBXXX");
    expect(lc.warnings).toEqual([]);
  });

  it("splits 46A and 47A into typed clauses and spots soft clauses", () => {
    const lc = parseMt700(MT700);
    expect(lc.documents.map((d) => d.document_type_code)).toEqual(["CI", "BL", "INSP"]);
    expect(lc.documents[0]).toMatchObject({ originals: 3, copies: 2, is_risky: false });
    expect(lc.documents[1]).toMatchObject({ full_set: true, required_fields: { consignee: "TO ORDER OF ISSUING BANK", notify: "APPLICANT", freight: "PREPAID", clean_on_board: true } });
    expect(lc.documents[2].is_risky).toBe(true);
    expect(lc.conditions.map((c) => c.kind)).toEqual(["must_show_field", "discrepancy_fee"]);
    expect(lc.conditions[1].params).toEqual({ currency: "USD", amount: "75.00" });
    expect(lc.conditions[0].applies_to).toEqual(["ALL"]);
  });

  it("refuses what isn't an MT700, with the reason", () => {
    expect(() => parseMt700("hello")).toThrow(MT700ParseError);
    expect(() => parseMt700(":31D:270115INDIA\n:32B:USD1,00")).toThrow(/:20:/);
    expect(() => parseMt700(":20:X\n:31D:INDIA\n:32B:USD1,00")).toThrow(/:31D:/);
    expect(() => parseMt700(":20:X\n:31D:270115\n:32B:1000")).toThrow(/:32B:/);
    const r = tryParseMt700(":20:X");
    expect(r.ok).toBe(false);
  });

  it("warns about tags it can't type", () => {
    const lc = parseMt700(":20:X\n:20:Y\n:31D:270115\n:32B:EUR10,\n:39A:ABOUT\n:44C:261301\n:44D:DEC 2026\n:43P:SOMETIMES");
    expect(lc.lc_number).toBe("X");
    expect(lc.amount).toBe("10");
    expect(lc.warnings).toEqual([
      "Tag 20 appears more than once; the first one was used.",
      "Tag 39A isn't in the nn/nn form; no tolerance was applied.",
      "Tag 44C isn't a YYMMDD date.",
      "Both 44C and 44D are present; SWIFT allows only one.",
      "Tag 43P isn't ALLOWED, NOT ALLOWED or CONDITIONAL.",
    ]);
    expect(lc.presentation_days).toBe(21);
  });
});

describe("SWIFT values", () => {
  it("dates, amounts and shipment terms", () => {
    expect(swiftDate("260229")).toBeNull();
    expect(swiftDate("280229")).toBe("2028-02-29");
    expect(swiftAmount("125000,50")).toBe("125000.50");
    expect(swiftAmount("1,000,00")).toBeNull();
    expect(swiftAmount("1.000,00")).toBeNull();
    expect(shipmentTerm("PROHIBITED")).toBe("not_allowed");
    expect(shipmentTerm("PERMITTED")).toBe("allowed");
    expect(shipmentTerm("CONDITIONAL, SEE 47A")).toBe("conditional");
    expect(shipmentTerm("MAYBE")).toBeNull();
  });
});

describe("clauses", () => {
  it("splits items by their markers and joins wrapped lines", () => {
    expect(splitClauses("+ONE\n+TWO\ncontinued")).toEqual(["ONE", "TWO continued"]);
    expect(splitClauses("1. ONE\n2) TWO\n(3) THREE\n- FOUR")).toEqual(["ONE", "TWO", "THREE", "FOUR"]);
    expect(splitClauses("NO MARKER\nSECOND LINE")).toEqual(["NO MARKER SECOND LINE"]);
    expect(splitClauses(null)).toEqual([]);
  });

  it("reads counts, plicates, fractions, insurance and issuers", () => {
    expect(parseDocumentClause(1, "PACKING LIST IN TRIPLICATE")).toMatchObject({ document_type_code: "PL", originals: 1, copies: 2 });
    expect(parseDocumentClause(2, "2/3 ORIGINAL BILLS OF LADING")).toMatchObject({ document_type_code: "BL", originals: 2, full_set: false });
    expect(parseDocumentClause(3, "3/3 ORIGINAL B/L")).toMatchObject({ full_set: true, originals: 3 });
    expect(parseDocumentClause(4, "INSURANCE POLICY FOR 110 PCT OF CIF VALUE COVERING INSTITUTE CARGO CLAUSES (A) ENDORSED IN BLANK").required_fields).toEqual({
      coverage_pct: 110,
      coverage_basis: "CIF",
      cargo_clauses: "A",
      endorsement: "blank",
    });
    expect(parseDocumentClause(5, "CERTIFICATE OF ORIGIN ISSUED BY CHAMBER OF COMMERCE, IN TWO COPIES")).toMatchObject({ issuer: "CHAMBER OF COMMERCE", copies: 2 });
    expect(documentTypeOf("EUR.1 MOVEMENT CERTIFICATE OF ORIGIN")).toBe("COO_PREF");
    expect(documentTypeOf("SOMETHING ELSE")).toBe("OTHER");
  });

  it("classifies conditions", () => {
    expect(parseConditionClause(1, "USD 50 WILL BE CHARGED FOR EACH DISCREPANCY")).toMatchObject({ kind: "discrepancy_fee", params: { currency: "USD", amount: "50" } });
    expect(parseConditionClause(2, "SHIPMENT ON VESSEL NOT MORE THAN 20 YEARS OLD")).toMatchObject({ kind: "vessel_age", params: { max_years: 20 }, is_risky: true });
    expect(parseConditionClause(3, "DOCUMENTS MUST BE ISSUED IN ENGLISH")).toMatchObject({ kind: "language", params: { language: "ENGLISH" } });
    expect(parseConditionClause(4, "CHARTER PARTY B/L NOT ACCEPTABLE")).toMatchObject({ kind: "not_acceptable", applies_to: ["BL"] });
    expect(parseConditionClause(5, "THIRD PARTY DOCUMENTS NOT ACCEPTABLE")).toMatchObject({ kind: "third_party_documents", params: { acceptable: false } });
    expect(parseConditionClause(6, "GOODS APPROVED BY APPLICANT BEFORE SHIPMENT")).toMatchObject({ kind: "applicant_controlled", is_risky: true });
    expect(parseConditionClause(7, "PLEASE RING US")).toMatchObject({ kind: "other", applies_to: ["ALL"] });
  });
});

describe("MT707", () => {
  it("reads the amendable subset", () => {
    const a = parseMt707(":20:GPB/1\n:26E:2\n:30:261120\n:32B:USD10000,\n:31E:270201\n:43P:ALLOWED\n:48:21 DAYS\n:46B:/REPALL/1. INVOICE\n:47B:/ADD/ NEW CONDITION\n:59:NEW NAME\n:45B:/DELETE/ X\n:77U:SOMETHING");
    expect(a.number).toBe(2);
    expect(a.date_of_amendment).toBe("2026-11-20");
    expect(a.amount_increase).toBe("10000");
    expect(a.updates).toMatchObject({ currency: "USD", expiry_date: "2027-02-01", partial_shipments: "allowed", partial_shipments_text: "ALLOWED", presentation_days: 21, documents_required_text: "1. INVOICE" });
    expect(a.unsupported.sort()).toEqual(["45B", "47B", "77U"]);
  });

  it("refuses malformed fields", () => {
    expect(() => parseMt707(":20:X\n:31E:NEVER")).toThrow(/31E/);
    expect(() => parseMt707(":20:X\n:39A:ABOUT")).toThrow(/39A/);
    expect(() => parseMt707(":20:X\n:43T:SOMETIMES")).toThrow(/43T/);
  });
});
