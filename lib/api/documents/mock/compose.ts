/**
 * Drafting documents from master data in the demo: the data a generated document prints (the backend's
 * `ComposeContext` as JSON), the view templates render against, built-in template sources in seven languages, and
 * the HTML the preview and the generated document show. The print module (lib/print) owns the real layouts; this is
 * only what the mock API answers for `preview_document`, `generated_document_html` and `preview_template`.
 */
import { sumDecimals } from "../logic/decimal";
import { renderTemplate } from "../logic/templates";
import type { BuiltinTemplate, ComposeDocType, Json } from "../types";
import { goodsTotal, invoiceTotal, MERIDIAN, type PartySpec, type ShipmentSpec, typeName } from "./world";

const party = (p: PartySpec): Json => ({
  id: null,
  name: p.name,
  country: p.country,
  address: { lines: p.address, city: p.city, region: null, postal_code: p.postal, country: p.country },
  tax_ids: p.tax ? [{ type: p.tax.type, value: p.tax.value }] : [],
});

const day = (d: number, now = new Date()) => new Date(now.getTime() + d * 86_400_000).toISOString().slice(0, 10);

export const LETTERHEAD = ["Meridian Exports Private Limited", "Lotus Corporate Park, Goregaon (E), Mumbai 400063, India", "IEC 0316928471 · GSTIN 27AAJCM4821K1Z7 · exports@meridian-exports.example"];

/** The data a generated document of `type` prints for this shipment (ComposeContext as JSON). */
export function composeContext(s: ShipmentSpec, type: ComposeDocType, docNumber: string, docDate: string, now = new Date()): Record<string, Json> {
  const subject = type === "PI" ? "sales_order" : type === "QUOTATION" ? "quotation" : type === "SUPPLIER_PO" ? "purchase_order" : "shipment";
  const lc = s.lc;
  const master: Record<string, Json> = {
    subject,
    trade_direction: s.direction,
    seller: party(s.seller),
    letterhead_lines: s.seller.key === MERIDIAN.key ? LETTERHEAD : [],
    buyer: party(s.buyer),
    consignee_lines: s.consignee,
    notify_lines: s.notify,
    shipment_ref: s.ref,
    sales_order_ref: s.so_ref,
    pi_number: s.pi_number,
    pi_date: day(-40, now),
    customer_po_number: s.customer_po,
    customer_po_date: day(-45, now),
    incoterm: s.incoterm,
    incoterm_place: s.incoterm_place,
    payment_terms: s.payment_terms,
    payment_method: s.payment_method,
    currency: s.currency,
    mode: s.mode,
    pol: s.pol,
    pod: s.pod,
    pol_name: s.pol_name,
    pod_name: s.pod_name,
    origin_country: s.lines[0]?.origin ?? "IN",
    destination_country: s.buyer.country,
    lines: s.lines.map((l, i) => ({
      line_no: i + 1,
      description: l.description,
      hs_code: l.hs,
      quantity: l.qty,
      unit: l.unit,
      packages_count: l.packages,
      package_type: l.package_type,
      net_weight: l.net_kg,
      gross_weight: l.gross_kg,
      weight_unit: "kg",
      volume: l.cbm,
      volume_unit: "cbm",
      unit_price: l.unit_price,
      discount: null,
      amount: l.amount,
      origin_country: l.origin,
      marks: l.marks,
      sku: l.sku,
      dg: null,
    })),
    containers: s.containers.map((c, i) => ({
      id: null,
      number: c.number,
      size_type: c.size_type,
      seals: c.seals,
      tare_weight: "2200",
      cargo_weight: sumDecimals(s.lines.map((l) => l.gross_kg)),
      vgm_weight: sumDecimals([sumDecimals(s.lines.map((l) => l.gross_kg)), "2200"]),
      weight_unit: "kg",
      vgm_method: "method_2",
      packages_count: i === 0 ? s.lines.reduce((n, l) => n + l.packages, 0) : 0,
      net_weight: null,
      gross_weight: null,
      content_weight_unit: "kg",
    })),
    booking: s.vessel || s.voyage ? { booking_number: `${s.carrier?.slice(0, 3).toUpperCase() ?? "BKG"}${s.ref.slice(4)}261`, carrier: null, forwarder: null, vessel_name: s.vessel, voyage_no: s.voyage, etd: day(s.etd_days, now), eta: day(s.eta_days, now), si_cutoff: null, vgm_cutoff: null, doc_cutoff: null, cy_cutoff: null } : null,
    lc: lc
      ? {
          lc_number: lc.number,
          issue_date: day(-35, now),
          issuing_bank: lc.bank,
          draft_terms: s.payment_method === "lc_usance" ? "90 days from BL date" : "At sight",
          drawee: lc.bank,
          applicant: s.buyer.name,
          beneficiary: s.seller.name,
          currency: s.currency,
          amount: lc.amount,
          tolerance_plus_pct: lc.tolerance_pct,
          tolerance_minus_pct: lc.tolerance_pct,
          latest_shipment_date: day(lc.latest_shipment_days, now),
          expiry_date: day(lc.expiry_days, now),
          expiry_place: lc.bank_city,
          goods_description: lc.goods_description,
          port_of_loading: s.pol_name,
          port_of_discharge: s.pod_name,
          presentation_days: 21,
          required_documents: lc.required,
        }
      : null,
    bank: { currency: s.currency, account_holder: MERIDIAN.name, bank_name: "Konkan Commercial Bank Ltd", bank_address: "Fort, Mumbai 400001", account_number: "XXXXXXXX4417", iban: null, swift_bic: "KCBLINBBXXX", routing_code: null, routing_type: null, ad_code: "0510412", intermediary_bank: null, intermediary_swift: null },
    signatory: { name: "Asha Mehta", designation: "Director", membership_id: null },
    totals: {
      subtotal: goodsTotal(s),
      discount_total: null,
      goods: goodsTotal(s),
      freight: s.freight,
      insurance: s.insurance,
      total: type === "PI" || type === "QUOTATION" ? goodsTotal(s) : invoiceTotal(s),
      advance: s.payment_method === "advance" ? goodsTotal(s) : null,
    },
  };
  return {
    doc_type: type,
    doc_number: docNumber,
    doc_date: docDate,
    master,
    goods_description: lc && (type === "CI" || type === "DRAFT" || type === "LC_COVER") ? lc.goods_description : null,
  };
}

/* ---------------- the view templates render against ---------------- */

/** Flattens the context into the names templates use (`buyer.name`, `totals.total`, `lines`, `packing.packages`…). */
export function templateView(ctx: Record<string, Json>): Record<string, unknown> {
  const m = (ctx.master ?? {}) as Record<string, Json>;
  const lines = (Array.isArray(m.lines) ? m.lines : []) as Record<string, Json>[];
  const partyView = (p: Json | undefined) => {
    const x = (p ?? {}) as Record<string, Json>;
    const a = (x.address ?? {}) as Record<string, Json>;
    return { name: x.name ?? "", country: x.country ?? "", address: [...((a.lines as string[]) ?? []), [a.postal_code, a.city].filter(Boolean).join(" ")].filter(Boolean), tax_ids: x.tax_ids ?? [] };
  };
  const lc = m.lc as Record<string, Json> | null;
  return {
    doc_type: ctx.doc_type,
    title: typeName(String(ctx.doc_type)),
    doc_number: ctx.doc_number,
    doc_date: ctx.doc_date,
    letterhead_lines: m.letterhead_lines ?? [],
    seller: partyView(m.seller),
    buyer: partyView(m.buyer),
    consignee_lines: m.consignee_lines ?? [],
    notify_lines: m.notify_lines ?? [],
    references: { shipment: m.shipment_ref, order: m.sales_order_ref, pi: m.pi_number, buyer_po: m.customer_po_number, lc: lc?.lc_number ?? null },
    terms: { incoterm: `${m.incoterm ?? ""} ${m.incoterm_place ?? ""}`.trim(), payment: m.payment_terms },
    route: { pol: m.pol_name, pod: m.pod_name, vessel: (m.booking as Record<string, Json> | null)?.vessel_name ?? null, voyage: (m.booking as Record<string, Json> | null)?.voyage_no ?? null },
    currency: m.currency,
    lines,
    goods_description: ctx.goods_description,
    totals: m.totals ?? {},
    packing: {
      packages: lines.reduce((n, l) => n + Number(l.packages_count ?? 0), 0),
      net: sumDecimals(lines.map((l) => (l.net_weight as string) ?? null)),
      gross: sumDecimals(lines.map((l) => (l.gross_weight as string) ?? null)),
      containers: ((m.containers as Record<string, Json>[]) ?? []).map((c) => c.number).join(", "),
    },
    signatory: m.signatory ?? {},
  };
}

/* ---------------- built-in template sources ---------------- */

const LABELS: Record<string, Record<string, string>> = {
  en: { number: "Number", date: "Date", seller: "Seller", buyer: "Buyer", consignee: "Consignee", notify: "Notify", description: "Description", hs: "HS code", qty: "Quantity", price: "Unit price", amount: "Amount", total: "Total", packages: "Packages", net: "Net weight (kg)", gross: "Gross weight (kg)", terms: "Terms", signed: "For and on behalf of" },
  es: { number: "Número", date: "Fecha", seller: "Vendedor", buyer: "Comprador", consignee: "Consignatario", notify: "Notificar a", description: "Descripción", hs: "Código SA", qty: "Cantidad", price: "Precio unitario", amount: "Importe", total: "Total", packages: "Bultos", net: "Peso neto (kg)", gross: "Peso bruto (kg)", terms: "Condiciones", signed: "Por y en nombre de" },
  pt: { number: "Número", date: "Data", seller: "Vendedor", buyer: "Comprador", consignee: "Consignatário", notify: "Notificar", description: "Descrição", hs: "Código SH", qty: "Quantidade", price: "Preço unitário", amount: "Valor", total: "Total", packages: "Volumes", net: "Peso líquido (kg)", gross: "Peso bruto (kg)", terms: "Condições", signed: "Por e em nome de" },
  fr: { number: "Numéro", date: "Date", seller: "Vendeur", buyer: "Acheteur", consignee: "Destinataire", notify: "Notifier", description: "Désignation", hs: "Code SH", qty: "Quantité", price: "Prix unitaire", amount: "Montant", total: "Total", packages: "Colis", net: "Poids net (kg)", gross: "Poids brut (kg)", terms: "Conditions", signed: "Pour et au nom de" },
  de: { number: "Nummer", date: "Datum", seller: "Verkäufer", buyer: "Käufer", consignee: "Empfänger", notify: "Meldeadresse", description: "Beschreibung", hs: "HS-Code", qty: "Menge", price: "Einzelpreis", amount: "Betrag", total: "Gesamt", packages: "Packstücke", net: "Nettogewicht (kg)", gross: "Bruttogewicht (kg)", terms: "Bedingungen", signed: "Für und im Namen von" },
  ar: { number: "الرقم", date: "التاريخ", seller: "البائع", buyer: "المشتري", consignee: "المرسل إليه", notify: "جهة الإخطار", description: "الوصف", hs: "رمز النظام المنسق", qty: "الكمية", price: "سعر الوحدة", amount: "المبلغ", total: "الإجمالي", packages: "الطرود", net: "الوزن الصافي (كغ)", gross: "الوزن الإجمالي (كغ)", terms: "الشروط", signed: "بالنيابة عن" },
  zh: { number: "编号", date: "日期", seller: "卖方", buyer: "买方", consignee: "收货人", notify: "通知方", description: "品名", hs: "HS编码", qty: "数量", price: "单价", amount: "金额", total: "合计", packages: "件数", net: "净重（千克）", gross: "毛重（千克）", terms: "条款", signed: "代表" },
};

export const BUILTIN_LANGUAGES = Object.keys(LABELS);

/** A built-in template source for a type in a language: header, parties, lines, totals, signature. */
export function builtinSource(type: ComposeDocType, lang: string): string {
  const t = LABELS[lang] ?? LABELS.en;
  const dir = lang === "ar" ? ' dir="rtl"' : "";
  const priced = type !== "LABELS" && type !== "PL" && type !== "SI" && type !== "VGM" && type !== "COO";
  const lines = priced
    ? `{% for line in lines %}<tr><td>{{ line.description }}</td><td>{{ line.hs_code }}</td><td class="n">{{ line.quantity }} {{ line.unit }}</td><td class="n">{{ line.unit_price }}</td><td class="n">{{ line.amount }}</td></tr>{% endfor %}`
    : `{% for line in lines %}<tr><td>{{ line.description }}</td><td>{{ line.marks }}</td><td class="n">{{ line.packages_count }}</td><td class="n">{{ line.net_weight }}</td><td class="n">{{ line.gross_weight }}</td></tr>{% endfor %}`;
  const head = priced ? `<th>${t.description}</th><th>${t.hs}</th><th>${t.qty}</th><th>${t.price}</th><th>${t.amount}</th>` : `<th>${t.description}</th><th>Marks</th><th>${t.packages}</th><th>${t.net}</th><th>${t.gross}</th>`;
  const totals = priced
    ? `<p class="total">${t.total}: {{ currency }} {{ totals.total }}</p>`
    : `<p class="total">${t.packages}: {{ packing.packages }} · ${t.net}: {{ packing.net }} · ${t.gross}: {{ packing.gross }}</p>`;
  const buyerBlock = `<div><h3>${t.buyer}</h3><p>{{ buyer.name }}<br>{{ buyer.address }}</p></div>`;
  return [
    `<article class="doc"${dir} lang="${lang}">`,
    `<header>{% for l in letterhead_lines %}<div class="lh">{{ l }}</div>{% endfor %}</header>`,
    `<h1>{{ title }}</h1>`,
    `<p class="meta">${t.number}: {{ doc_number }} · ${t.date}: {{ doc_date }}</p>`,
    `<section class="parties"><div><h3>${t.seller}</h3><p>{{ seller.name }}<br>{{ seller.address }}</p></div>${buyerBlock}<div><h3>${t.consignee}</h3><p>{{ consignee_lines }}</p></div><div><h3>${t.notify}</h3><p>{{ notify_lines }}</p></div></section>`,
    `{% if goods_description %}<p class="goods">{{ goods_description }}</p>{% endif %}`,
    `<table><thead><tr>${head}</tr></thead><tbody>${lines}</tbody></table>`,
    totals,
    `<p class="terms">${t.terms}: {{ terms.incoterm }} · {{ terms.payment }}</p>`,
    `<footer>${t.signed} {{ seller.name }}<br>{{ signatory.name }}, {{ signatory.designation }}</footer>`,
    `</article>`,
  ].join("\n");
}

const COMPOSE_LIST: ComposeDocType[] = ["PI", "CI", "PL", "SI", "VGM", "COO", "DGD", "INS", "LC_COVER", "DRAFT", "QUOTATION", "SUPPLIER_PO"];
const LANGS_FOR: Partial<Record<ComposeDocType, string[]>> = { CI: BUILTIN_LANGUAGES, PL: BUILTIN_LANGUAGES, PI: BUILTIN_LANGUAGES, QUOTATION: BUILTIN_LANGUAGES, COO: ["en", "ar", "es"] };

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = COMPOSE_LIST.flatMap((type) =>
  (LANGS_FOR[type] ?? ["en"]).map((locale) => ({ document_type_code: type, variant: "standard", locale, name: `${typeName(type)} — standard (${locale})`, ref: `builtin:${type.toLowerCase()}:standard:${locale}`, source: builtinSource(type, locale) })),
);

const STYLE = `<style>body{font:13px/1.45 system-ui,sans-serif;color:#1d1d1b;margin:0;padding:32px}.lh{font-size:11px;color:#55554f}h1{font-size:20px;margin:16px 0 4px}h3{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#6b6b63;margin:0 0 4px}.meta{color:#55554f}.parties{display:grid;grid-template-columns:1fr 1fr;gap:12px 24px;margin:16px 0}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border-bottom:1px solid #e4e4de;padding:6px 4px;text-align:start;vertical-align:top}td.n{text-align:end;font-variant-numeric:tabular-nums}.total{text-align:end;font-weight:600}.draft{position:fixed;top:40%;left:0;right:0;text-align:center;font-size:72px;color:rgba(180,40,40,.12);transform:rotate(-20deg)}</style>`;

/** Full HTML for a document: the template rendered over the context; a DRAFT mark while not issued. */
export function documentHtml(source: string, ctx: Record<string, Json>, opts: { draft?: boolean } = {}): string {
  const { html } = renderTemplate(source, templateView(ctx), { strict: false });
  return `<!doctype html><html><head><meta charset="utf-8">${STYLE}</head><body>${opts.draft ? '<div class="draft" aria-hidden="true">DRAFT</div>' : ""}${html}</body></html>`;
}

/** The sample data templates are checked against (`preview_template`): a CIF shipment to Hamburg. */
export function sampleContext(type: ComposeDocType, s: ShipmentSpec): Record<string, Json> {
  return composeContext(s, type, "SAMPLE-0001", new Date().toISOString().slice(0, 10));
}
