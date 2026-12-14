/**
 * Mock rendering of the supplier purchase order (PO-03) for `POST /documents/generate/preview {type: SUPPLIER_PO}`.
 * The real layout is the print module's template; this stands in so the preview is meaningful in mock mode.
 * Wraps the shared `mockPreview.render`, leaving every other document type to it.
 */
import { mockPreview } from "@/components/patterns/documents/data";
import { partyById } from "@/lib/api/products/parties";
import { mockProduct } from "@/lib/api/products/mock";
import { mockPurchaseOrder } from "./mock";
import { minorUnits, priceOrder } from "./logic";
import { formatDate, formatDecimal } from "@/lib/format";

const longDate = (d: string) => formatDate(`${d.slice(0, 10)}T00:00:00Z`, { day: "numeric", month: "long", year: "numeric" }, "UTC");

const esc = (s: string | null | undefined) => (s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function amount(v: string | null | undefined, currency: string): string {
  if (!v) return "—";
  const mu = minorUnits(currency) ?? 2;
  const [i, f = ""] = v.split(".");
  const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return mu ? `${grouped}.${(f + "0".repeat(mu)).slice(0, mu)}` : grouped;
}

export function renderSupplierPo(poId: string, docDate?: string | null): string | null {
  const o = mockPurchaseOrder(poId);
  if (!o) return null;
  const supplier = partyById(o.supplier_id);
  const priced = priceOrder({ currency: o.currency, incoterm: o.incoterm, lines: o.lines.map((l) => ({ quantity: l.quantity, unit_price: l.unit_price, discount_pct: l.discount_pct })), freight: o.freight_amount, insurance: o.insurance_rate_pct ? null : o.insurance_amount, insurance_rate_pct: o.insurance_rate_pct, insurance_cover_pct: o.insurance_cover_pct, discount_pct: o.discount_pct, discount_amount: o.discount_amount });
  const totals = priced.status === "complete" ? priced.totals : null;
  const rows = o.lines
    .map((l, i) => {
      const net = totals?.lines[i]?.net ?? null;
      return `<tr><td>${i + 1}</td><td><b>${esc(mockProduct(l.product_id)?.sku)}</b><br>${esc(l.description)}${l.packing ? `<br><span class="m">${esc(l.packing)}</span>` : ""}</td><td class="r">${esc(formatDecimal(l.quantity, (l.quantity.split(".")[1] ?? "").replace(/0+$/, "").length))} ${esc(l.unit)}</td><td class="r">${l.unit_price ? esc(formatDecimal(l.unit_price)) : "—"}</td><td class="r">${amount(net, o.currency)}</td></tr>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Purchase order ${esc(o.ref)}</title><style>
  body{font:13px/1.5 Inter,system-ui,sans-serif;color:#1d2433;margin:0;padding:48px 56px;background:#fff}
  h1{font-size:22px;margin:0 0 2px;letter-spacing:-.01em} .m{color:#6b7385;font-size:12px}
  .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #1d2433;padding-bottom:16px;margin-bottom:20px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px 40px;margin-bottom:24px} .lbl{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#6b7385}
  table{width:100%;border-collapse:collapse} th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#6b7385;text-align:left;border-bottom:1px solid #d8dbe2;padding:6px 4px}
  td{border-bottom:1px solid #eceef2;padding:8px 4px;vertical-align:top} .r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .tot{margin-left:auto;width:300px;margin-top:16px} .tot div{display:flex;justify-content:space-between;padding:3px 0} .tot .g{border-top:2px solid #1d2433;font-weight:700;font-size:15px;margin-top:4px;padding-top:6px}
  .warn{background:#fff7e6;border:1px solid #f0c36d;padding:8px 12px;border-radius:6px;margin-bottom:16px}
  </style></head><body>
  <div class="top"><div><div class="lbl">Meridian Exports</div><h1>Purchase order</h1><div class="m">${esc(o.ref)}</div></div><div style="text-align:right"><div class="lbl">Date</div><b>${esc(longDate(docDate ?? o.order_date))}</b></div></div>
  ${totals ? "" : `<div class="warn">Prices are missing on some lines; totals will appear once every line is priced.</div>`}
  <div class="grid"><div><div class="lbl">Supplier</div><b>${esc(supplier?.name)}</b><br><span class="m">${esc(supplier?.country)}</span></div>
  <div><div class="lbl">Terms</div>${esc([o.incoterm, o.incoterm_place].filter(Boolean).join(" ") || "—")}<br><span class="m">${esc(o.payment_terms ?? "")}</span></div>
  <div><div class="lbl">Cargo ready</div>${esc(o.cargo_ready_date ? longDate(o.cargo_ready_date) : "To be confirmed")}</div><div><div class="lbl">Currency</div>${esc(o.currency)}</div></div>
  <table><thead><tr><th>#</th><th>Item</th><th class="r">Quantity</th><th class="r">Unit price</th><th class="r">Amount (${esc(o.currency)})</th></tr></thead><tbody>${rows}</tbody></table>
  ${totals ? `<div class="tot"><div><span>Subtotal</span><span class="r">${amount(totals.subtotal, o.currency)}</span></div>${Number(totals.discount) ? `<div><span>Discount</span><span class="r">−${amount(totals.discount, o.currency)}</span></div>` : ""}${Number(totals.freight) ? `<div><span>Freight</span><span class="r">${amount(totals.freight, o.currency)}</span></div>` : ""}${Number(totals.insurance) ? `<div><span>Insurance</span><span class="r">${amount(totals.insurance, o.currency)}</span></div>` : ""}<div class="g"><span>Total ${esc(o.currency)}</span><span class="r">${amount(totals.total, o.currency)}</span></div></div>` : ""}
  ${o.notes ? `<p class="m" style="margin-top:24px">${esc(o.notes)}</p>` : ""}
  </body></html>`;
}

let installed = false;
export function installSupplierPoPreview(): void {
  if (installed) return;
  installed = true;
  const base = mockPreview.render;
  mockPreview.render = (req) => (req.type === "SUPPLIER_PO" && req.purchase_order_id ? (renderSupplierPo(req.purchase_order_id, req.doc_date) ?? base(req)) : base(req));
}
