// The sales order's side of "Draft with AI" (backend kind `sales_order`) in the Attach buyer PO dialog: what the
// order and the dialog already hold goes out in `current`, and only the PO number and PO date come back in.
import type { DraftField } from "@/lib/api/ai-drafts";
import type { SalesOrder } from "@/lib/api/sales";

/** The only paths the Attach buyer PO dialog takes. */
export const BUYER_PO_PATHS = ["customer_po_number", "customer_po_date"] as const;

const text = (v: string | null | undefined) => (v ?? "").trim() || null;

/**
 * Every filled value of the order plus the dialog's own inputs, in the create-body shape, so the backend offers
 * only what is still blank. Lines go out as they are: `lines.N` is the order's N-th line.
 */
export function buyerPoCurrent(so: SalesOrder, number: string, date: string | null): Record<string, unknown> {
  return {
    customer_id: so.customer_id,
    customer_po_number: text(number),
    customer_po_date: date || null,
    latest_ship_date: so.latest_ship_date,
    currency: text(so.currency),
    incoterm: so.incoterm,
    incoterm_place: text(so.incoterm_place),
    payment_terms: text(so.payment_terms),
    lines: so.lines.map((l) => ({ product_id: l.product_id, description: text(l.description), quantity: text(l.quantity), unit: text(l.unit), packing: text(l.packing), unit_price: text(l.unit_price) })),
  };
}

/** The subject of the draft: the order's quotation, else its customer. */
export function buyerPoSubject(so: Pick<SalesOrder, "quotation_id" | "customer_id">) {
  return so.quotation_id ? { type: "quotation" as const, id: so.quotation_id } : { type: "party" as const, id: so.customer_id };
}

/** Put the chosen PO number and date into the dialog's inputs; every other offered field is left alone. Form state only. */
export function applyBuyerPoDraft(set: { number: (v: string) => void; date: (v: string) => void }, fields: readonly DraftField[]): DraftField[] {
  const applied: DraftField[] = [];
  for (const f of fields) {
    if (f.path === "customer_po_number") set.number(f.value.trim());
    else if (f.path === "customer_po_date") set.date(f.value.slice(0, 10));
    else continue;
    applied.push(f);
  }
  return applied;
}

/** Keep only the two paths the dialog takes. */
export function onlyBuyerPo<T extends { path: string }>(fields: readonly T[]): T[] {
  return fields.filter((f) => (BUYER_PO_PATHS as readonly string[]).includes(f.path));
}
