/** Pure rules for returns (RET-01, RET-02): what is still returnable, which moves the record offers, tones. */
import * as D from "@/lib/api/payments/decimal";
import type { ReturnReason, ReturnResolution, ReturnStatus, TradeReturn } from "./types";

export const RETURN_STATUSES: ReturnStatus[] = ["open", "agreed", "in_transit", "received", "closed", "cancelled"];
export const RETURN_REASONS: ReturnReason[] = ["quality", "damage", "wrong_item", "short_shelf_life", "excess", "other"];
export const RETURN_RESOLUTIONS: ReturnResolution[] = ["credit_note", "replacement", "repair", "discount_kept", "write_off"];

export type ReturnTone = "neutral" | "info" | "ok" | "warn" | "block";

export function returnTone(s: ReturnStatus): ReturnTone {
  switch (s) {
    case "open":
      return "info";
    case "agreed":
    case "in_transit":
      return "warn";
    case "received":
    case "closed":
      return "ok";
    default:
      return "neutral";
  }
}

export type MoveTo = "in_transit" | "received" | "closed" | "cancelled";

/**
 * The moves the server allows from a status (mirrors RETURN_TRANSITIONS; the server stays the judge). A return that has
 * its credit note or its re-import shipment can't be cancelled (`cancel_has_records`): pass those fields to leave it out.
 */
export function nextMoves(r: Pick<TradeReturn, "status" | "physical_return"> & Partial<Pick<TradeReturn, "invoice_note_id" | "reimport_shipment_id">>): MoveTo[] {
  const cancel: MoveTo[] = r.invoice_note_id || r.reimport_shipment_id ? [] : ["cancelled"];
  switch (r.status) {
    case "open":
      return cancel;
    case "agreed":
      return r.physical_return ? ["in_transit", ...cancel] : ["closed", ...cancel];
    case "in_transit":
      return ["received"];
    case "received":
      return ["closed"];
    default:
      return [];
  }
}

/** Agreeing a credit note moves money: it needs `finance:write`; anything else needs `trade:write`. */
export const agreePermission = (resolution: ReturnResolution): "finance:write" | "trade:write" => (resolution === "credit_note" ? "finance:write" : "trade:write");

/** "Create re-import shipment": only for goods that come back, once agreed, and only once. */
export function canCreateReimport(r: Pick<TradeReturn, "physical_return" | "status" | "reimport_shipment_id">): boolean {
  return r.physical_return && !r.reimport_shipment_id && (r.status === "agreed" || r.status === "in_transit" || r.status === "received");
}

export interface LineAllowance {
  shipped: string;
  returned: string;
  available: string;
}

interface ShippedLine {
  id: string;
  quantity: string;
  quantity_unit: string;
}

/**
 * Per shipment line: shipped, already returned (every return of the shipment that isn't cancelled, in the line's own
 * unit) and what is left. Returns counted in another unit (packages) are not subtracted here: the server checks them.
 */
export function allowances(lines: readonly ShippedLine[], returns: readonly Pick<TradeReturn, "status" | "lines">[]): Record<string, LineAllowance> {
  const out: Record<string, LineAllowance> = {};
  for (const l of lines) {
    const returned = D.sum(
      returns
        .filter((r) => r.status !== "cancelled")
        .flatMap((r) => r.lines)
        .filter((x) => x.shipment_line_id === l.id && x.unit === l.quantity_unit)
        .map((x) => x.quantity),
    );
    const left = D.max(D.sub(l.quantity, returned), "0");
    out[l.id] = { shipped: D.normalize(l.quantity), returned: D.normalize(returned), available: D.normalize(left) };
  }
  return out;
}

/** Query params for the new sales order step of a replacement: orders start from a quotation, which takes no prefill. */
export const REPLACEMENT_HREF = "/sales/quotations?new=1";
