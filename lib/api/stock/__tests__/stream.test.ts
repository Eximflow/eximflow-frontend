import { describe, expect, it } from "vitest";
import { keysForEvent } from "@/lib/api/stream/registry";
import "@/lib/api/products";
import "@/lib/api/price-lists";
import "@/lib/api/purchasing";
import "../index";

const ev = (type: string, subject_type: string | null = null, subject_id: string | null = null, payload: Record<string, unknown> = {}) => ({ id: "1", type, subject_type, subject_id, payload });

describe("stream invalidations for products, price lists, purchasing and stock", () => {
  it("product events refetch products and price lists", () => {
    expect(keysForEvent(ev("product.updated", "product", "p1"))).toEqual(expect.arrayContaining([["products"], ["price-lists"]]));
  });

  it("purchase-order events refetch the narrowed orders keys", () => {
    const keys = keysForEvent(ev("purchase_order.acknowledged", "purchase_order", "po1"));
    expect(keys).toEqual(expect.arrayContaining([["orders", "list_purchase_orders"], ["orders", "get_purchase_order", { path: { purchase_order_id: "po1" } }]]));
  });

  it("stock events and supplier-payment events", () => {
    expect(keysForEvent(ev("goods_receipt.posted"))).toEqual(expect.arrayContaining([["stock"], ["orders", "get_purchase_order"]]));
    // Supplier payments are recorded, never sent: the backend raises no approval on them (FE #15), so their own
    // events refetch them and an approval event does not.
    expect(keysForEvent(ev("outgoing_payment.recorded", "outgoing_payment", "op1"))).toEqual(expect.arrayContaining([["outgoing-payments"]]));
    expect(keysForEvent(ev("approval.decided", null, null, { subject_type: "quotation" }))).not.toEqual(expect.arrayContaining([["outgoing-payments"]]));
  });
});
