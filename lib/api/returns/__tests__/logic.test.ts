import { describe, expect, it } from "vitest";
import { agreePermission, allowances, canCreateReimport, nextMoves, returnTone } from "../logic";

const ret = (status: string, lines: { shipment_line_id: string; quantity: string; unit: string }[]) => ({ status, lines }) as never;

describe("returns logic", () => {
  it("allowances: shipped minus earlier returns of the shipment, cancelled ones and other units ignored", () => {
    const a = allowances(
      [{ id: "l1", quantity: "20", quantity_unit: "DR" }, { id: "l2", quantity: "5", quantity_unit: "KGM" }],
      [
        ret("open", [{ shipment_line_id: "l1", quantity: "2", unit: "DR" }]),
        ret("closed", [{ shipment_line_id: "l1", quantity: "1.5", unit: "DR" }]),
        ret("cancelled", [{ shipment_line_id: "l1", quantity: "10", unit: "DR" }]),
        ret("open", [{ shipment_line_id: "l2", quantity: "9", unit: "PK" }]),
      ],
    );
    expect(a.l1).toEqual({ shipped: "20", returned: "3.5", available: "16.5" });
    expect(a.l2).toEqual({ shipped: "5", returned: "0", available: "5" });
  });

  it("nextMoves follows the server's table", () => {
    expect(nextMoves({ status: "open", physical_return: true })).toEqual(["cancelled"]);
    expect(nextMoves({ status: "agreed", physical_return: true })).toEqual(["in_transit", "cancelled"]);
    expect(nextMoves({ status: "agreed", physical_return: false })).toEqual(["closed", "cancelled"]);
    expect(nextMoves({ status: "in_transit", physical_return: true })).toEqual(["received"]);
    expect(nextMoves({ status: "received", physical_return: true })).toEqual(["closed"]);
    expect(nextMoves({ status: "closed", physical_return: true })).toEqual([]);
  });

  it("re-import only for physical, agreed returns without one", () => {
    expect(canCreateReimport({ physical_return: true, status: "agreed", reimport_shipment_id: null })).toBe(true);
    expect(canCreateReimport({ physical_return: false, status: "agreed", reimport_shipment_id: null })).toBe(false);
    expect(canCreateReimport({ physical_return: true, status: "open", reimport_shipment_id: null })).toBe(false);
    expect(canCreateReimport({ physical_return: true, status: "agreed", reimport_shipment_id: "s" })).toBe(false);
  });

  it("agreeing a credit note needs finance:write, anything else trade:write", () => {
    expect(agreePermission("credit_note")).toBe("finance:write");
    expect(agreePermission("replacement")).toBe("trade:write");
    expect(returnTone("cancelled")).toBe("neutral");
  });
});

describe("nextMoves: cancelling", () => {
  it("is left out once the return has its credit note or its re-import shipment (cancel_has_records)", () => {
    expect(nextMoves({ status: "agreed", physical_return: true })).toEqual(["in_transit", "cancelled"]);
    expect(nextMoves({ status: "agreed", physical_return: true, invoice_note_id: "n1" })).toEqual(["in_transit"]);
    expect(nextMoves({ status: "agreed", physical_return: false, reimport_shipment_id: "s1" })).toEqual(["closed"]);
    expect(nextMoves({ status: "open", physical_return: false, invoice_note_id: "n1" })).toEqual([]);
    expect(nextMoves({ status: "open", physical_return: false, invoice_note_id: null, reimport_shipment_id: null })).toEqual(["cancelled"]);
  });
});
