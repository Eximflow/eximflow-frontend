import { callOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { etagFor } from "@/lib/api/core/etag";
import * as D from "@/lib/api/payments/decimal";
import { splitByWeights } from "@/lib/api/payments/logic";

export type Advance = Schema<"AdvanceRead">;

const valid = (amount: string | null, currency: string): amount is string =>
  !!amount && D.isPositiveAmount(amount) && D.fitsMinorUnit(amount, currency);

export function intact(a: Advance) {
  return a.amounts_visible && a.status === "held" && Number.isSafeInteger(a.version) && a.version > 0 &&
    valid(a.amount, a.currency) && valid(a.remaining_amount, a.currency) &&
    D.eq(a.remaining_amount, a.amount) && D.isDecimal(a.applied_amount) && D.isZero(a.applied_amount);
}

// Only propose a full, unambiguous application. Incomplete shipments, paid
// invoices and partially consumed advances need a separate manual workflow.
export function applicationPlan(a: Advance, order: Schema<"OrderMoney">) {
  if (!intact(a) || !order.amounts_visible || order.sales_order_id !== a.sales_order_id ||
      order.customer_id !== a.customer_id || order.currency !== a.currency ||
      !valid(order.order_total, a.currency) || !valid(a.amount, a.currency)) return null;
  const active = order.advances.filter((row) => row.status !== "released");
  const fresh = active[0];
  if (active.length !== 1 || !fresh || fresh.id !== a.id || fresh.version !== a.version ||
      fresh.payment_id !== a.payment_id || fresh.sales_order_id !== a.sales_order_id ||
      fresh.customer_id !== a.customer_id || fresh.currency !== a.currency ||
      !intact(fresh) || !fresh.amount || !D.eq(fresh.amount, a.amount)) return null;

  const invoices = order.invoices.filter((i) => i.status !== "cancelled" && i.status !== "draft")
    .sort((x, y) => x.id.localeCompare(y.id));
  if (!invoices.length || invoices.length > 10 || new Set(invoices.map((i) => i.id)).size !== invoices.length) return null;
  const weights: { id: string; weight: string }[] = [];
  for (const i of invoices) {
    if (!i.ref || !i.amounts_visible || i.status !== "open" || i.kind !== "commercial" ||
        i.customer_id !== a.customer_id || i.sales_order_id !== a.sales_order_id || i.currency !== a.currency ||
        !valid(i.total_amount, a.currency) || !valid(i.outstanding_amount, a.currency) ||
        !D.eq(i.total_amount, i.outstanding_amount)) return null;
    weights.push({ id: i.id, weight: i.total_amount });
  }
  if (!D.eq(D.sum(weights.map((w) => w.weight)), order.order_total)) return null;
  const shares = splitByWeights(a.amount, a.currency, weights);
  if (shares.some((s, i) => !D.isPositiveAmount(s.amount) || D.gt(s.amount, weights[i].weight)) ||
      !D.eq(D.sum(shares.map((s) => s.amount)), a.amount)) return null;
  return invoices.map((i, n) => ({
    id: i.id, ref: i.ref, version: i.version, outstanding: weights[n].weight, amount: shares[n].amount,
  }));
}

export type ApplicationPlan = NonNullable<ReturnType<typeof applicationPlan>>;

export async function previewApplication(a: Advance) {
  return applicationPlan(a, await callOp("get_sales_order_money", { path: { sales_order_id: a.sales_order_id } }));
}

export async function applyAdvance(a: Advance, reviewed: ApplicationPlan) {
  // Compare references, versions, balances and individual shares immediately
  // before posting. The server locks the advance and invoices, and checks If-Match.
  const fresh = await previewApplication(a);
  if (!fresh || JSON.stringify(fresh) !== JSON.stringify(reviewed)) return null;
  return callOp("apply_advance", {
    path: { advance_id: a.id }, ifMatch: etagFor(a.version),
    body: { lines: fresh.map((i) => ({ invoice_id: i.id, amount: i.amount, bank_charges: "0" })) },
  });
}
