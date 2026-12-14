import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import * as D from "@/lib/api/payments/decimal";
import type { SalesOrderRow } from "@/lib/api/sales/types";
import type { PaymentDetail } from "./api";

const eligible = ["confirmed", "pi_issued", "partially_shipped", "shipped"];

export function canReserve(p: PaymentDetail) {
  return !!p.payer_party_id && Number.isSafeInteger(p.version) && p.version > 0 &&
    ["unallocated", "partially_allocated"].includes(p.status) &&
    D.isPositiveAmount(p.unallocated_amount) && D.fitsMinorUnit(p.unallocated_amount, p.currency);
}

export function matchesAdvance(p: PaymentDetail, o: SalesOrderRow) {
  return canReserve(p) && !!o.id && !o.archived_at && eligible.includes(o.status) &&
    o.customer_id === p.payer_party_id && o.currency === p.currency &&
    !!o.advance_amount && D.isPositiveAmount(o.advance_amount) && D.eq(o.advance_amount, p.unallocated_amount);
}

// No partial reservation, FX conversion or implied proforma settlement. Recheck the
// order at confirmation time. The payment version guards repeat/stale submissions.
export async function holdAdvance(p: PaymentDetail, o: SalesOrderRow) {
  if (!matchesAdvance(p, o)) return null;
  const fresh = await callOp("get_sales_order_money", { path: { sales_order_id: o.id } });
  if (!fresh.amounts_visible || fresh.sales_order_id !== o.id || fresh.customer_id !== p.payer_party_id ||
      fresh.currency !== p.currency || !eligible.includes(fresh.status) ||
      !fresh.advance_requested || !D.isPositiveAmount(fresh.advance_requested) ||
      !D.eq(fresh.advance_requested, p.unallocated_amount) ||
      fresh.advances.some((a) => a.status !== "released")) return null;
  return callOp("hold_payment_advance", {
    path: { payment_id: p.id },
    body: { sales_order_id: o.id, amount: D.money(p.unallocated_amount, p.currency) },
    ifMatch: etagFor(p.version),
  });
}
