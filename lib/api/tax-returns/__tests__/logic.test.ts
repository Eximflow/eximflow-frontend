import { describe, expect, it } from "vitest";
import { mockError } from "@/lib/api/core/mock";
import type { TaxReturnCheckRow } from "../api";
import { countRows, diffFieldKey, DIFF_FIELD_KEYS, isPeriod, ourIgst, periodFromUrl, previousMonth, rowDeclarationNumber, rowInvoiceNumber, rowKey, shiftMonth, sortRows, uploadErrorKey } from "../logic";

const row = (status: TaxReturnCheckRow["status"], over: Partial<TaxReturnCheckRow> = {}): TaxReturnCheckRow => ({
  status,
  claim_id: null,
  declaration_id: null,
  shipment_id: null,
  invoice_id: null,
  declaration_number: null,
  declaration_date: null,
  invoice_number: null,
  line: null,
  diffs: [],
  ...over,
});

describe("tax-return rules", () => {
  it("sorts and counts rows", () => {
    const rows = [row("matched", { declaration_number: "1" }), row("not_in_records", { declaration_number: "2" }), row("mismatch", { declaration_number: "3" }), row("matched", { declaration_number: "10" }), row("missing_from_return", { declaration_number: "5" }), row("no_return_uploaded", { declaration_number: "7" }), row("mismatch", { declaration_number: "6" }), row("matched", { declaration_number: "4" })];
    // the backend's order: mismatch, missing, no return, not in records, matched; then by shipping bill number
    expect(sortRows(rows).map((r) => r.declaration_number)).toEqual(["3", "6", "5", "7", "2", "1", "4", "10"]);
    expect(countRows(rows)).toEqual({ matched: 3, mismatch: 2, missing_from_return: 1, not_in_records: 1, no_return_uploaded: 1 });
    expect(countRows([])).toEqual({ matched: 0, mismatch: 0, missing_from_return: 0, not_in_records: 0, no_return_uploaded: 0 });
  });

  it("labels diff fields", () => {
    // every field the contract can name has a message key, and an unknown one falls back to "other"
    expect(Object.keys(DIFF_FIELD_KEYS).sort()).toEqual(["declaration_date", "declaration_number", "invoice_date", "invoice_number", "port_code", "tax_amount", "tax_paid"]);
    expect(diffFieldKey("invoice_number")).toBe("invoiceNumber");
    expect(diffFieldKey("tax_amount")).toBe("taxAmount");
    expect(diffFieldKey("something_new")).toBe("other");
  });

  it("falls back to the GSTR-1 line for the shipping bill and invoice of a row we do not have", () => {
    const line = { id: "l1", line_no: 1, tax_paid: true, invoice_number: "EXP/26-27/060", invoice_date: null, currency: "INR", invoice_value: null, taxable_value: null, tax_amount: "42000.0000", cess_amount: null, port_code: null, declaration_number: "7801299", declaration_date: null };
    const r = row("not_in_records", { line });
    expect(rowDeclarationNumber(r)).toBe("7801299");
    expect(rowInvoiceNumber(r)).toBe("EXP/26-27/060");
    expect(rowDeclarationNumber(row("matched", { declaration_number: "7801230", line }))).toBe("7801230");
  });

  it("our IGST is the difference's own value; a matched row (within a rupee) does not claim the GSTR-1 figure as ours", () => {
    const line = { id: "l1", line_no: 1, tax_paid: true, invoice_number: "X", invoice_date: null, currency: "INR", invoice_value: null, taxable_value: null, tax_amount: "180000.0000", cess_amount: null, port_code: null, declaration_number: null, declaration_date: null };
    expect(ourIgst(row("matched", { line }))).toBeNull();
    expect(ourIgst(row("mismatch", { line, diffs: [{ field: "tax_amount", return_value: "180000.0000", our_value: "170000.0000", refund_error: null, fix: "Fix it" }] }))).toBe("170000.0000");
    expect(ourIgst(row("mismatch", { line }))).toBeNull();
    expect(ourIgst(row("missing_from_return"))).toBeNull();
  });

  it("works out months", () => {
    expect(previousMonth("2026-12-12")).toBe("2026-11");
    expect(previousMonth("2027-01-01")).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(isPeriod("2026-11")).toBe(true);
    expect(isPeriod("2026-13")).toBe(false);
    expect(isPeriod("Nov 2026")).toBe(false);
    expect(isPeriod(null)).toBe(false);
    // a month in the URL: kept when it is not in the future, else the default
    expect(periodFromUrl("2026-10", "2026-12-12")).toBe("2026-10");
    expect(periodFromUrl("2026-12", "2026-12-12")).toBe("2026-12");
    expect(periodFromUrl("2031-01", "2026-12-12")).toBe("2026-11");
    expect(periodFromUrl("junk", "2026-12-12")).toBe("2026-11");
    expect(periodFromUrl(null, "2026-12-12")).toBe("2026-11");
  });

  it("keys rows without their place in the list", () => {
    expect(rowKey(row("matched", { claim_id: "c1" }))).toBe("c1");
    expect(rowKey(row("no_return_uploaded", { gstin: "27AAACE9999F1Z2", declaration_number: "7801250" }))).toBe("no_return_uploaded-27AAACE9999F1Z2-7801250");
  });

  it("maps the upload error codes and leaves unknown ones to the backend's own text", () => {
    const err = (code: string, details: Record<string, unknown> = {}) => mockError(422, "text", { code, ...details });
    expect(uploadErrorKey(err("tax_return_too_large"))?.key).toBe("tooLarge");
    expect(uploadErrorKey(err("tax_return_format"))?.key).toBe("format");
    expect(uploadErrorKey(err("tax_return_unreadable"))?.key).toBe("unreadableReason");
    // `reason` is a machine code; what is shown is the problem's own sentence
    expect(uploadErrorKey(err("tax_return_unreadable", { reason: "not_gstr1" }))).toEqual({ key: "unreadableReason", params: { reason: "text", taxId: "" } });
    expect(uploadErrorKey(mockError(422, undefined, { code: "tax_return_unreadable", reason: "empty" }))?.key).toBe("unreadable");
    expect(uploadErrorKey(err("tax_return_kind_unknown"))?.key).toBe("kindUnknown");
    expect(uploadErrorKey(err("tax_return_tax_id_unknown", { tax_id: "27AAACE9999F1Z2" }))).toEqual({ key: "taxIdUnknown", params: { reason: "text", taxId: "27AAACE9999F1Z2" } });
    expect(uploadErrorKey(err("upload_conflict"))?.key).toBe("conflict");
    expect(uploadErrorKey(err("tax_return_tax_id_ambiguous"))?.key).toBe("taxIdAmbiguous");
    expect(uploadErrorKey(err("something_else"))).toBeNull();
    expect(uploadErrorKey(new Error("boom"))).toBeNull();
  });
});
