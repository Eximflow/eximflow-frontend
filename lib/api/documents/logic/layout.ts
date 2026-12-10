/**
 * TPL-04 Template designer: a document layout as an ordered list of blocks, and the template source it writes.
 *
 * The designer saves an ordinary template `source` (the same `{{ value }}` / `{% for %}` / `{% if %}` language the
 * API renders), so nothing downstream knows a designer exists. The layout itself rides along in the first line of
 * the source as an HTML comment (`<!-- eximflow-layout:v1 … -->`, base64 JSON) so the designer can open it again.
 * If someone edits the source by hand afterwards, `readLayout` notices (the source no longer equals what the
 * layout writes) and the designer says so instead of silently throwing the edit away.
 *
 * Wording on the page (labels, declaration text) is document content in the template's language, not app copy:
 * defaults come from `LAYOUT_WORDS` per language (English when a language has none).
 */
import type { ComposeDocType } from "../types";
import { AGREEMENT_KEYS, escapeHtml } from "./templates";

export type BlockKind =
  | "letterhead"
  | "title"
  | "meta"
  | "parties"
  | "references"
  | "route"
  | "goods"
  | "lines"
  | "totals"
  | "packing"
  | "terms"
  | "declaration"
  | "note"
  | "signature"
  | "footer";

export type Align = "start" | "center" | "end";

/** One value a block prints (a party, a column, a total…): shown or not, under a label, in order. */
export interface LayoutItem {
  key: string;
  label: string;
  on: boolean;
}

export interface LayoutBlock {
  id: string;
  kind: BlockKind;
  align?: Align;
  items?: LayoutItem[];
  heading?: string;
  text?: string;
  stamp?: boolean;
  columns?: 2 | 4;
}

export interface Layout {
  v: 1;
  lang: string;
  blocks: LayoutBlock[];
}

/* ---------------- the block catalogue ---------------- */

interface BlockSpec {
  /** Values the block can print, in their default order. */
  items?: readonly string[];
  align?: Align;
  heading?: boolean;
  text?: boolean;
  stamp?: boolean;
  columns?: boolean;
  /** Only one per page (all but notes). */
  unique: boolean;
  /** Which palette group it sits in. */
  group: "header" | "parties" | "goods" | "closing";
}

export const BLOCK_SPECS: Record<BlockKind, BlockSpec> = {
  letterhead: { align: "start", unique: true, group: "header" },
  title: { align: "start", text: true, unique: true, group: "header" },
  meta: { items: ["number", "date"], unique: true, group: "header" },
  parties: { items: ["seller", "buyer", "consignee", "notify"], columns: true, unique: true, group: "parties" },
  references: { items: ["shipment", "order", "pi", "buyer_po", "lc"], unique: true, group: "parties" },
  route: { items: ["pol", "pod", "vessel"], unique: true, group: "parties" },
  goods: { heading: true, unique: true, group: "goods" },
  lines: { items: ["description", "hs_code", "marks", "sku", "origin_country", "quantity", "packages_count", "net_weight", "gross_weight", "volume", "unit_price", "amount"], unique: true, group: "goods" },
  totals: { items: ["goods", "discount", "freight", "insurance", "total"], unique: true, group: "goods" },
  packing: { items: ["packages", "net", "gross", "containers"], unique: true, group: "goods" },
  terms: { items: ["incoterm", "payment"], unique: true, group: "closing" },
  declaration: { heading: true, text: true, unique: true, group: "closing" },
  note: { heading: true, text: true, unique: false, group: "closing" },
  signature: { align: "end", heading: true, stamp: true, unique: true, group: "closing" },
  footer: { align: "center", text: true, unique: true, group: "closing" },
};

export const BLOCK_KINDS = Object.keys(BLOCK_SPECS) as BlockKind[];
export const BLOCK_GROUPS = ["header", "parties", "goods", "closing"] as const;

/** Columns of the lines table that hold numbers (right-aligned, tabular). */
const NUMERIC_COLUMNS = new Set(["quantity", "packages_count", "net_weight", "gross_weight", "volume", "unit_price", "amount"]);

/* ---------------- wording per language ---------------- */

type Words = Record<string, string>;

const EN: Words = {
  number: "Number", date: "Date", seller: "Seller", buyer: "Buyer", consignee: "Consignee", notify: "Notify party",
  shipment: "Shipment", order: "Order", pi: "Proforma invoice", buyer_po: "Buyer's order", lc: "Letter of credit",
  pol: "Port of loading", pod: "Port of discharge", vessel: "Vessel / voyage",
  description: "Description", hs_code: "HS code", marks: "Marks", sku: "Item code", origin_country: "Origin", quantity: "Quantity",
  packages_count: "Packages", net_weight: "Net (kg)", gross_weight: "Gross (kg)", volume: "Volume (m³)", unit_price: "Unit price", amount: "Amount",
  goods: "Goods", freight: "Freight", insurance: "Insurance", total: "Total",
    discount: "Discount", title_CI: "Commercial invoice", title_PI: "Proforma invoice", title_PL: "Packing list", title_QUOTATION: "Quotation", title_SUPPLIER_PO: "Purchase order", title_COO: "Certificate of origin", title_SI: "Shipping instructions", title_VGM: "VGM declaration", title_DGD: "Dangerous goods declaration", title_INS: "Insurance", title_LC_COVER: "Covering letter", title_DRAFT: "Bill of exchange",
  packages: "Packages", net: "Net weight (kg)", gross: "Gross weight (kg)", containers: "Containers",
  incoterm: "Delivery terms", payment: "Payment",
  goodsHeading: "Description of goods", declarationHeading: "Declaration",
  declaration: "We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.",
  originDeclaration: "We declare that the goods described above originate in the country shown and that the particulars are correct.",
  signed: "For and on behalf of", noteHeading: "Note",
};

export const LAYOUT_WORDS: Record<string, Words> = {
  en: EN,
  es: {
    number: "Número", date: "Fecha", seller: "Vendedor", buyer: "Comprador", consignee: "Consignatario", notify: "Notificar a",
    shipment: "Embarque", order: "Pedido", pi: "Factura proforma", buyer_po: "Orden del comprador", lc: "Carta de crédito",
    pol: "Puerto de carga", pod: "Puerto de descarga", vessel: "Buque / viaje",
    description: "Descripción", hs_code: "Código SA", marks: "Marcas", sku: "Código", origin_country: "Origen", quantity: "Cantidad",
    packages_count: "Bultos", net_weight: "Neto (kg)", gross_weight: "Bruto (kg)", volume: "Volumen (m³)", unit_price: "Precio unitario", amount: "Importe",
    goods: "Mercancía", freight: "Flete", insurance: "Seguro", total: "Total",
    discount: "Descuento", title_CI: "Factura comercial", title_PI: "Factura proforma", title_PL: "Lista de empaque", title_QUOTATION: "Cotización", title_SUPPLIER_PO: "Orden de compra", title_COO: "Certificado de origen", title_SI: "Instrucciones de embarque", title_VGM: "Declaración VGM", title_DGD: "Declaración de mercancías peligrosas", title_INS: "Seguro", title_LC_COVER: "Carta de presentación", title_DRAFT: "Letra de cambio",
    packages: "Bultos", net: "Peso neto (kg)", gross: "Peso bruto (kg)", containers: "Contenedores",
    incoterm: "Condiciones de entrega", payment: "Pago",
    goodsHeading: "Descripción de la mercancía", declarationHeading: "Declaración",
    declaration: "Declaramos que esta factura muestra el precio real de la mercancía descrita y que todos los datos son verdaderos y correctos.",
    originDeclaration: "Declaramos que la mercancía descrita es originaria del país indicado y que los datos son correctos.",
    signed: "Por y en nombre de", noteHeading: "Nota",
  },
  pt: {
    number: "Número", date: "Data", seller: "Vendedor", buyer: "Comprador", consignee: "Consignatário", notify: "Notificar",
    shipment: "Embarque", order: "Pedido", pi: "Fatura proforma", buyer_po: "Pedido do comprador", lc: "Carta de crédito",
    pol: "Porto de embarque", pod: "Porto de descarga", vessel: "Navio / viagem",
    description: "Descrição", hs_code: "Código SH", marks: "Marcas", sku: "Código", origin_country: "Origem", quantity: "Quantidade",
    packages_count: "Volumes", net_weight: "Líquido (kg)", gross_weight: "Bruto (kg)", volume: "Volume (m³)", unit_price: "Preço unitário", amount: "Valor",
    goods: "Mercadorias", freight: "Frete", insurance: "Seguro", total: "Total",
    discount: "Desconto", title_CI: "Fatura comercial", title_PI: "Fatura proforma", title_PL: "Romaneio", title_QUOTATION: "Cotação", title_SUPPLIER_PO: "Pedido de compra", title_COO: "Certificado de origem", title_SI: "Instruções de embarque", title_VGM: "Declaração VGM", title_DGD: "Declaração de mercadorias perigosas", title_INS: "Seguro", title_LC_COVER: "Carta de apresentação", title_DRAFT: "Letra de câmbio",
    packages: "Volumes", net: "Peso líquido (kg)", gross: "Peso bruto (kg)", containers: "Contêineres",
    incoterm: "Condições de entrega", payment: "Pagamento",
    goodsHeading: "Descrição das mercadorias", declarationHeading: "Declaração",
    declaration: "Declaramos que esta fatura mostra o preço real das mercadorias descritas e que todos os dados são verdadeiros e corretos.",
    originDeclaration: "Declaramos que as mercadorias descritas são originárias do país indicado e que os dados estão corretos.",
    signed: "Por e em nome de", noteHeading: "Nota",
  },
  fr: {
    number: "Numéro", date: "Date", seller: "Vendeur", buyer: "Acheteur", consignee: "Destinataire", notify: "Notifier",
    shipment: "Expédition", order: "Commande", pi: "Facture proforma", buyer_po: "Commande de l'acheteur", lc: "Crédit documentaire",
    pol: "Port de chargement", pod: "Port de déchargement", vessel: "Navire / voyage",
    description: "Désignation", hs_code: "Code SH", marks: "Marques", sku: "Référence", origin_country: "Origine", quantity: "Quantité",
    packages_count: "Colis", net_weight: "Net (kg)", gross_weight: "Brut (kg)", volume: "Volume (m³)", unit_price: "Prix unitaire", amount: "Montant",
    goods: "Marchandises", freight: "Fret", insurance: "Assurance", total: "Total",
    discount: "Remise", title_CI: "Facture commerciale", title_PI: "Facture proforma", title_PL: "Liste de colisage", title_QUOTATION: "Devis", title_SUPPLIER_PO: "Bon de commande", title_COO: "Certificat d'origine", title_SI: "Instructions d'expédition", title_VGM: "Déclaration VGM", title_DGD: "Déclaration de marchandises dangereuses", title_INS: "Assurance", title_LC_COVER: "Lettre d'accompagnement", title_DRAFT: "Lettre de change",
    packages: "Colis", net: "Poids net (kg)", gross: "Poids brut (kg)", containers: "Conteneurs",
    incoterm: "Conditions de livraison", payment: "Paiement",
    goodsHeading: "Désignation des marchandises", declarationHeading: "Déclaration",
    declaration: "Nous déclarons que cette facture indique le prix réel des marchandises décrites et que toutes les mentions sont exactes.",
    originDeclaration: "Nous déclarons que les marchandises décrites sont originaires du pays indiqué et que les mentions sont exactes.",
    signed: "Pour et au nom de", noteHeading: "Remarque",
  },
  de: {
    number: "Nummer", date: "Datum", seller: "Verkäufer", buyer: "Käufer", consignee: "Empfänger", notify: "Meldeadresse",
    shipment: "Sendung", order: "Auftrag", pi: "Proformarechnung", buyer_po: "Bestellung des Käufers", lc: "Akkreditiv",
    pol: "Verladehafen", pod: "Löschhafen", vessel: "Schiff / Reise",
    description: "Beschreibung", hs_code: "HS-Code", marks: "Markierung", sku: "Artikelnr.", origin_country: "Ursprung", quantity: "Menge",
    packages_count: "Packstücke", net_weight: "Netto (kg)", gross_weight: "Brutto (kg)", volume: "Volumen (m³)", unit_price: "Einzelpreis", amount: "Betrag",
    goods: "Waren", freight: "Fracht", insurance: "Versicherung", total: "Gesamt",
    discount: "Rabatt", title_CI: "Handelsrechnung", title_PI: "Proformarechnung", title_PL: "Packliste", title_QUOTATION: "Angebot", title_SUPPLIER_PO: "Bestellung", title_COO: "Ursprungszeugnis", title_SI: "Verschiffungsanweisung", title_VGM: "VGM-Erklärung", title_DGD: "Gefahrgutdeklaration", title_INS: "Versicherung", title_LC_COVER: "Begleitschreiben", title_DRAFT: "Wechsel",
    packages: "Packstücke", net: "Nettogewicht (kg)", gross: "Bruttogewicht (kg)", containers: "Container",
    incoterm: "Lieferbedingungen", payment: "Zahlung",
    goodsHeading: "Warenbeschreibung", declarationHeading: "Erklärung",
    declaration: "Wir erklären, dass diese Rechnung den tatsächlichen Preis der beschriebenen Waren ausweist und alle Angaben wahr und richtig sind.",
    originDeclaration: "Wir erklären, dass die oben beschriebenen Waren ihren Ursprung im angegebenen Land haben und die Angaben richtig sind.",
    signed: "Für und im Namen von", noteHeading: "Hinweis",
  },
  ar: {
    number: "الرقم", date: "التاريخ", seller: "البائع", buyer: "المشتري", consignee: "المرسل إليه", notify: "جهة الإخطار",
    shipment: "الشحنة", order: "الطلب", pi: "الفاتورة المبدئية", buyer_po: "أمر شراء المشتري", lc: "خطاب الاعتماد",
    pol: "ميناء الشحن", pod: "ميناء التفريغ", vessel: "السفينة / الرحلة",
    description: "الوصف", hs_code: "رمز النظام المنسق", marks: "العلامات", sku: "رمز الصنف", origin_country: "المنشأ", quantity: "الكمية",
    packages_count: "الطرود", net_weight: "الصافي (كغ)", gross_weight: "الإجمالي (كغ)", volume: "الحجم (م³)", unit_price: "سعر الوحدة", amount: "المبلغ",
    goods: "البضائع", freight: "الشحن", insurance: "التأمين", total: "الإجمالي",
    discount: "الخصم", title_CI: "فاتورة تجارية", title_PI: "فاتورة مبدئية", title_PL: "قائمة التعبئة", title_QUOTATION: "عرض سعر", title_SUPPLIER_PO: "أمر شراء", title_COO: "شهادة المنشأ", title_SI: "تعليمات الشحن", title_VGM: "إقرار الوزن الإجمالي المتحقق", title_DGD: "إقرار البضائع الخطرة", title_INS: "التأمين", title_LC_COVER: "خطاب مرافق", title_DRAFT: "كمبيالة",
    packages: "الطرود", net: "الوزن الصافي (كغ)", gross: "الوزن الإجمالي (كغ)", containers: "الحاويات",
    incoterm: "شروط التسليم", payment: "الدفع",
    goodsHeading: "وصف البضائع", declarationHeading: "إقرار",
    declaration: "نقر بأن هذه الفاتورة تبين السعر الفعلي للبضائع الموصوفة وأن جميع البيانات صحيحة.",
    originDeclaration: "نقر بأن البضائع الموصوفة أعلاه منشؤها البلد المذكور وأن البيانات صحيحة.",
    signed: "بالنيابة عن", noteHeading: "ملاحظة",
  },
  zh: {
    number: "编号", date: "日期", seller: "卖方", buyer: "买方", consignee: "收货人", notify: "通知方",
    shipment: "货运", order: "订单", pi: "形式发票", buyer_po: "买方订单", lc: "信用证",
    pol: "装货港", pod: "卸货港", vessel: "船名 / 航次",
    description: "品名", hs_code: "HS编码", marks: "唛头", sku: "货号", origin_country: "原产地", quantity: "数量",
    packages_count: "件数", net_weight: "净重（千克）", gross_weight: "毛重（千克）", volume: "体积（立方米）", unit_price: "单价", amount: "金额",
    goods: "货值", freight: "运费", insurance: "保险费", total: "合计",
    discount: "折扣", title_CI: "商业发票", title_PI: "形式发票", title_PL: "装箱单", title_QUOTATION: "报价单", title_SUPPLIER_PO: "采购订单", title_COO: "原产地证书", title_SI: "装运指示", title_VGM: "VGM声明", title_DGD: "危险货物申报单", title_INS: "保险", title_LC_COVER: "寄单函", title_DRAFT: "汇票",
    packages: "件数", net: "净重（千克）", gross: "毛重（千克）", containers: "集装箱",
    incoterm: "交货条件", payment: "付款方式",
    goodsHeading: "货物描述", declarationHeading: "声明",
    declaration: "我们声明本发票所列为所述货物的实际价格，所有内容真实无误。",
    originDeclaration: "我们声明上述货物原产于所列国家，所有内容正确无误。",
    signed: "代表", noteHeading: "备注",
  },
};

/** The wording for a language ("pt-BR" → Portuguese), English where a word is missing. */
export function layoutWords(lang: string): Words {
  return { ...EN, ...(LAYOUT_WORDS[lang.slice(0, 2).toLowerCase()] ?? {}) };
}

/* ---------------- defaults ---------------- */

const PRICED = (type: ComposeDocType) => type !== "PL" && type !== "SI" && type !== "VGM" && type !== "COO" && type !== "DGD";

function items(kind: BlockKind, words: Words, on: readonly string[]): LayoutItem[] {
  const all = BLOCK_SPECS[kind].items ?? [];
  // Shown items first, in the order given; the rest after, switched off.
  return [...on.filter((k) => all.includes(k)), ...all.filter((k) => !on.includes(k))].map((key) => ({ key, label: words[key] ?? key, on: on.includes(key) }));
}

/** A new block of `kind` with its defaults in the layout's language. */
export function newBlock(kind: BlockKind, lang: string, id: string, type?: ComposeDocType): LayoutBlock {
  const w = layoutWords(lang);
  const spec = BLOCK_SPECS[kind];
  const b: LayoutBlock = { id, kind };
  if (spec.align) b.align = spec.align;
  switch (kind) {
    case "title":
      b.text = "";
      break;
    case "meta":
      b.items = items(kind, w, ["number", "date"]);
      break;
    case "parties":
      b.items = items(kind, w, ["seller", "buyer", "consignee", "notify"]);
      b.columns = 2;
      break;
    case "references":
      b.items = items(kind, w, ["shipment", "buyer_po", "lc"]);
      break;
    case "route":
      b.items = items(kind, w, ["pol", "pod", "vessel"]);
      break;
    case "goods":
      b.heading = w.goodsHeading;
      break;
    case "lines":
      b.items = items(kind, w, type && !PRICED(type) ? ["description", "hs_code", "marks", "quantity", "packages_count", "net_weight", "gross_weight"] : ["description", "hs_code", "quantity", "unit_price", "amount"]);
      break;
    case "totals":
      b.items = items(kind, w, ["goods", "discount", "freight", "insurance", "total"]);
      break;
    case "packing":
      b.items = items(kind, w, ["packages", "net", "gross", "containers"]);
      break;
    case "terms":
      b.items = items(kind, w, ["incoterm", "payment"]);
      break;
    case "declaration":
      b.heading = w.declarationHeading;
      b.text = type === "COO" ? w.originDeclaration : w.declaration;
      break;
    case "note":
      b.heading = w.noteHeading;
      b.text = "";
      break;
    case "signature":
      b.heading = w.signed;
      b.stamp = true;
      break;
    case "footer":
      b.text = "";
      break;
  }
  return b;
}

/** The layout the designer starts from: the same blocks as the EximFlow standard template of that type. */
export function defaultLayout(type: ComposeDocType, lang: string): Layout {
  const kinds: BlockKind[] = ["letterhead", "title", "meta", "parties", "references"];
  // The backend's agreement check wants the ports printed on the documents that carry a route.
  if (type === "CI" || type === "PI" || type === "PL") kinds.push("route");
  kinds.push("goods", "lines", PRICED(type) ? "totals" : "packing", "terms");
  if (type === "CI" || type === "COO") kinds.push("declaration");
  kinds.push("signature");
  const blocks = kinds.map((k, i) => newBlock(k, lang, `b${i + 1}`, type));
  const title = blocks.find((b) => b.kind === "title");
  if (title) title.text = layoutWords(lang)[`title_${type}`] ?? "";
  return { v: 1, lang, blocks };
}

/** The next free block id ("b7"). */
export function nextBlockId(layout: Layout): string {
  const n = layout.blocks.reduce((m, b) => Math.max(m, Number(/^b(\d+)$/.exec(b.id)?.[1] ?? 0)), 0);
  return `b${n + 1}`;
}

/* ---------------- what a page must print ---------------- */

/** Agreement keys → the block item that prints them. */
const AGREEMENT_HOME: Record<string, { kind: BlockKind; item: string }> = {
  "doc.number": { kind: "meta", item: "number" },
  "doc.date": { kind: "meta", item: "date" },
  "buyer.name": { kind: "parties", item: "buyer" },
  "totals.amount": { kind: "totals", item: "total" },
  "terms.currency": { kind: "totals", item: "total" },
  "totals.packages": { kind: "packing", item: "packages" },
};

/** Items this type must print (the API refuses a template without them), as "kind.item". */
export function requiredItems(type: ComposeDocType): Set<string> {
  return new Set((AGREEMENT_KEYS[type] ?? []).map((k) => AGREEMENT_HOME[k]).filter(Boolean).map((h) => `${h.kind}.${h.item}`));
}

/** Whether a block can be taken off the page: not when it prints something the type must print. */
export function canRemoveBlock(block: LayoutBlock, type: ComposeDocType): { ok: true } | { ok: false; item: string } {
  const req = requiredItems(type);
  const hit = (block.items ?? []).find((i) => req.has(`${block.kind}.${i.key}`));
  if (hit) return { ok: false, item: hit.key };
  // The totals line also prints the currency, the meta line both number and date: covered by the items above.
  return { ok: true };
}

/** Whether one item of a block may be switched off. */
export function canHideItem(kind: BlockKind, key: string, type: ComposeDocType): boolean {
  return !requiredItems(type).has(`${kind}.${key}`);
}

/** Block kinds the palette still offers (unique ones already on the page are gone). */
export function availableKinds(layout: Layout): BlockKind[] {
  const present = new Set(layout.blocks.map((b) => b.kind));
  return BLOCK_KINDS.filter((k) => !BLOCK_SPECS[k].unique || !present.has(k));
}

/* ---------------- edits (pure) ---------------- */

export function addBlock(layout: Layout, kind: BlockKind, at: number, type?: ComposeDocType): { layout: Layout; id: string } {
  const id = nextBlockId(layout);
  const blocks = [...layout.blocks];
  blocks.splice(Math.max(0, Math.min(at, blocks.length)), 0, newBlock(kind, layout.lang, id, type));
  return { layout: { ...layout, blocks }, id };
}

export function moveBlock(layout: Layout, from: number, to: number): Layout {
  if (from === to || from < 0 || from >= layout.blocks.length) return layout;
  const blocks = [...layout.blocks];
  const [b] = blocks.splice(from, 1);
  blocks.splice(Math.max(0, Math.min(to, blocks.length)), 0, b);
  return { ...layout, blocks };
}

export function removeBlock(layout: Layout, id: string): Layout {
  return { ...layout, blocks: layout.blocks.filter((b) => b.id !== id) };
}

export function updateBlock(layout: Layout, id: string, patch: Partial<Omit<LayoutBlock, "id" | "kind">>): Layout {
  return { ...layout, blocks: layout.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) };
}

export function moveLayoutItem(list: readonly LayoutItem[], from: number, to: number): LayoutItem[] {
  if (from === to || from < 0 || from >= list.length) return [...list];
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, x);
  return out;
}

/** Re-word every label and default text for another language, keeping what was customised. */
export function relabel(layout: Layout, lang: string): Layout {
  const from = layoutWords(layout.lang);
  const to = layoutWords(lang);
  const swap = (s: string | undefined) => {
    if (s === undefined) return s;
    const key = Object.keys(from).find((k) => from[k] === s);
    return key ? to[key] : s;
  };
  return {
    ...layout,
    lang,
    blocks: layout.blocks.map((b) => ({ ...b, heading: swap(b.heading), text: swap(b.text), items: b.items?.map((i) => ({ ...i, label: swap(i.label) ?? i.label })) })),
  };
}

/* ---------------- source ---------------- */

/** Text a person typed, made safe for the page and for the template language (no `{{`, no `{%`). */
function text(s: string | undefined): string {
  return escapeHtml(s ?? "").replace(/\{/g, "&#123;").replace(/\}/g, "&#125;");
}

const paragraphs = (s: string | undefined) => text(s).split(/\n{2,}/).map((p) => p.replace(/\n/g, "<br>")).filter(Boolean);

const alignClass = (a: Align | undefined) => (a && a !== "start" ? ` a-${a}` : "");

const shown = (b: LayoutBlock) => (b.items ?? []).filter((i) => i.on);

/** A value the backend's agreement check reads back: `data-field` names it, the element holds exactly the value. */
const field = (key: string, path: string) => `<span class="f" data-field="${key}">{{ ${path} }}</span>`;
/** The same for a value that prints once per line of the table / container list (`lines.0.description`). */
const rowField = (list: "lines" | "containers", key: string, path: string) => `<span class="f" data-field="${list}.{{ loop.index0 }}.${key}">{{ ${path} }}</span>`;
/** A list of text lines printed with a break between them, as one agreed value. */
const textLines = (key: string, path: string) => `<span class="f" data-field="${key}">{% for l in ${path} %}{{ l }}{% if not loop.last %}<br>{% endif %}{% endfor %}</span>`;
const plainLines = (path: string) => `{% for l in ${path} %}{{ l }}{% if not loop.last %}<br>{% endif %}{% endfor %}`;

/** A label and a value that prints only when there is one. */
function optionalPair(label: string, path: string, value = field(path, path)): string {
  return `{% if ${path} %}<span class="kv"><b>${text(label)}</b>${value}</span>{% endif %}`;
}

const VALUE: Record<string, Record<string, string>> = {
  meta: { number: field("doc.number", "doc.number"), date: field("doc.date", "doc.date") },
  parties: {
    seller: `${field("seller.name", "seller.name")}<br>${plainLines("seller.address")}`,
    buyer: `${field("buyer.name", "buyer.name")}<br>${textLines("buyer.address", "buyer.address")}`,
    consignee: textLines("consignee.text", "consignee.lines"),
    notify: `{% if notify.text %}${textLines("notify.text", "notify.lines")}{% endif %}`,
  },
  totals: { goods: "totals.subtotal", discount: "totals.discount", freight: "totals.freight", insurance: "totals.insurance", total: "totals.amount" },
};

/** The cell of one table column: the line's own value, with the unit the backend prints beside it. */
function lineCell(key: string): string {
  const f = (k: string, path = `line.${k}`) => rowField("lines", k, path);
  switch (key) {
    case "quantity":
      return `${f("quantity")} ${f("unit")}`;
    case "packages_count":
      return `${f("packages")} ${f("package_type")}`;
    case "net_weight":
    case "gross_weight":
      return `${f(key)} ${f("weight_unit")}`;
    case "origin_country":
      return f("origin");
    default:
      return f(key);
  }
}

function blockHtml(b: LayoutBlock): string {
  const at = ` data-block="${b.id}"`;
  switch (b.kind) {
    case "letterhead":
      return `<header class="letterhead${alignClass(b.align)}"${at}>{% for l in letterhead.lines %}<div class="lh">{{ l }}</div>{% endfor %}</header>`;
    case "title":
      return `<h1 class="title${alignClass(b.align)}"${at}>${b.text?.trim() ? text(b.text.trim()) : "{{ doc.type }}"}</h1>`;
    case "meta":
      return `<p class="meta row"${at}>${shown(b).map((i) => `<span class="kv"><b>${text(i.label)}</b>${VALUE.meta[i.key]}</span>`).join("")}</p>`;
    case "parties":
      return `<section class="parties c${b.columns ?? 2}"${at}>${shown(b).map((i) => `<div><h3>${text(i.label)}</h3><p>${VALUE.parties[i.key]}</p></div>`).join("")}</section>`;
    case "references":
      return `<p class="references row"${at}>${shown(b)
        .map((i) => {
          if (i.key === "lc") return `{% if lc %}<span class="kv"><b>${text(i.label)}</b>${field("lc.number", "lc.number")}</span>{% endif %}`;
          const path = { shipment: "refs.shipment", order: "refs.sales_order", pi: "refs.pi_number", buyer_po: "refs.customer_po" }[i.key] ?? "refs.shipment";
          return optionalPair(i.label, path, `{{ ${path} }}`);
        })
        .join("")}</p>`;
    case "route":
      return `<p class="route row"${at}>${shown(b)
        .map((i) => {
          if (i.key === "vessel") return optionalPair(i.label, "transport.vessel", "{{ transport.vessel }} {{ transport.voyage }}");
          const k = i.key === "pol" ? "pol" : "pod";
          return optionalPair(i.label, `transport.${k}`, `${field(`transport.${k}`, `transport.${k}`)} {{ transport.${k}_name }}`);
        })
        .join("")}</p>`;
    case "terms":
      return `<p class="terms row"${at}>${shown(b)
        .map((i) =>
          i.key === "incoterm"
            ? optionalPair(i.label, "terms.incoterm", `${field("incoterm", "terms.incoterm")}{% if terms.incoterm_place %} ${field("incoterm.place", "terms.incoterm_place")}{% endif %}`)
            : optionalPair(i.label, "terms.payment_terms", "{{ terms.payment_terms }}"),
        )
        .join("")}</p>`;
    case "goods":
      return `{% if goods.description %}<section class="goods"${at}>${b.heading?.trim() ? `<h3>${text(b.heading)}</h3>` : ""}<p>${field("goods.description", "goods.description")}</p></section>{% endif %}`;
    case "lines": {
      const cols = shown(b);
      const head = cols.map((c) => `<th${NUMERIC_COLUMNS.has(c.key) ? ' class="n"' : ""}>${text(c.label)}</th>`).join("");
      const row = cols.map((c) => `<td${NUMERIC_COLUMNS.has(c.key) ? ' class="n"' : ""}>${lineCell(c.key)}</td>`).join("");
      return `<table class="lines"${at}><thead><tr>${head}</tr></thead><tbody>{% for line in lines %}<tr>${row}</tr>{% endfor %}</tbody></table>`;
    }
    case "totals":
      return `<table class="totals"${at}><tbody>${shown(b)
        .map((i) => {
          const path = VALUE.totals[i.key];
          const value = i.key === "total" ? `${field("invoice.currency", "terms.currency")} ${field("invoice.amount", path)}` : `{{ terms.currency }} ${field(path, path)}`;
          const tr = `<tr${i.key === "total" ? ' class="grand"' : ""}><th>${text(i.label)}</th><td class="n">${value}</td></tr>`;
          return i.key === "total" ? tr : `{% if ${path} %}${tr}{% endif %}`;
        })
        .join("")}</tbody></table>`;
    case "packing":
      return `<p class="packing row"${at}>${shown(b)
        .map((i) => {
          if (i.key === "packages") return `<span class="kv"><b>${text(i.label)}</b>${field("totals.packages", "totals.packages")}</span>`;
          if (i.key === "containers")
            return `{% if containers %}<span class="kv"><b>${text(i.label)}</b>{% for c in containers %}${rowField("containers", "number", "c.number")} ${rowField("containers", "size_type", "c.size_type")} ${rowField("containers", "seals", "c.seals")}{% if not loop.last %}, {% endif %}{% endfor %}</span>{% endif %}`;
          const path = i.key === "net" ? "totals.net_weight_kg" : "totals.gross_weight_kg";
          return optionalPair(i.label, path);
        })
        .join("")}</p>`;
    case "declaration":
    case "note": {
      const body = paragraphs(b.text);
      return `<section class="${b.kind === "declaration" ? "decl" : "note"}"${at}>${b.heading?.trim() ? `<h3>${text(b.heading)}</h3>` : ""}${body.map((p) => `<p>${p}</p>`).join("")}</section>`;
    }
    case "signature":
      return `<footer class="sign${alignClass(b.align)}"${at}>${b.heading?.trim() ? `${text(b.heading)} ` : ""}{{ seller.name }}${b.stamp ? '<div class="stamp"></div>' : "<br>"}{% if signatory %}{{ signatory.name }}{% if signatory.designation %}, {{ signatory.designation }}{% endif %}{% endif %}</footer>`;
    case "footer":
      return `<footer class="foot${alignClass(b.align)}"${at}>${paragraphs(b.text).join("<br>")}</footer>`;
  }
}

/** Print styles for designer layouts (on top of the renderer's base styles). Single braces only. */
const LAYOUT_STYLE =
  "<style>" +
  ".efl .a-center{text-align:center}.efl .a-end{text-align:end}" +
  ".efl .row{display:flex;flex-wrap:wrap;gap:4px 20px;margin:6px 0}" +
  ".efl .kv b{font-weight:600;font-size:10.5px;letter-spacing:.05em;text-transform:uppercase;color:#6b6b63;margin-inline-end:6px}" +
  ".efl .parties.c4{grid-template-columns:repeat(4,minmax(0,1fr))}" +
  ".efl .goods{margin:12px 0}.efl .goods p{margin:0}" +
  ".efl th.n,.efl td.n{text-align:end}" +
  ".efl table.totals{width:auto;min-width:45%;margin:10px 0 0 auto}.efl table.totals th{font-weight:400;color:#55554f}.efl table.totals tr.grand th,.efl table.totals tr.grand td{font-weight:600;border-bottom:0}" +
  ".efl .decl,.efl .note{margin:14px 0;font-size:11.5px}.efl .decl{border:1px solid #e4e4de;border-radius:3px;padding:8px 10px}.efl .decl p,.efl .note p{margin:4px 0 0}" +
  ".efl .sign{margin-top:28px}.efl .stamp{width:132px;height:64px;margin:8px 0 6px;border:1px dashed #b8b8b0;border-radius:4px;display:inline-block}.efl .sign.a-end .stamp,.efl .sign.a-center .stamp{display:block;margin-inline-start:auto}.efl .sign.a-center .stamp{margin-inline-end:auto}" +
  ".efl .foot{margin-top:24px;padding-top:8px;border-top:1px solid #e4e4de;font-size:10.5px;color:#6b6b63}" +
  "</style>";

/* ---------------- layouts saved before the blocks followed the backend's view ---------------- */

/** The page the designer wrote against the mock's invented view (see `LEGACY_SOURCE_NAMES` in template-view.ts), kept only to recognise an unedited old save. */
const LEGACY_VALUE: Record<string, Record<string, string>> = {
  meta: { number: "{{ doc_number }}", date: "{{ doc_date }}" },
  parties: { seller: "{{ seller.name }}<br>{{ seller.address }}", buyer: "{{ buyer.name }}<br>{{ buyer.address }}", consignee: "{{ consignee_lines }}", notify: "{{ notify_lines }}" },
  references: { shipment: "references.shipment", order: "references.order", pi: "references.pi", buyer_po: "references.buyer_po", lc: "references.lc" },
  route: { pol: "route.pol", pod: "route.pod", vessel: "route.vessel" },
  totals: { goods: "totals.goods", freight: "totals.freight", insurance: "totals.insurance", total: "totals.total" },
  packing: { packages: "packing.packages", net: "packing.net", gross: "packing.gross", containers: "packing.containers" },
  terms: { incoterm: "terms.incoterm", payment: "terms.payment" },
};

function legacyPair(label: string, path: string, value = `{{ ${path} }}`): string {
  return `{% if ${path} %}<span class="kv"><b>${text(label)}</b>${value}</span>{% endif %}`;
}

function legacyBlockHtml(b: LayoutBlock): string {
  const at = ` data-block="${b.id}"`;
  switch (b.kind) {
    case "letterhead":
      return `<header class="letterhead${alignClass(b.align)}"${at}>{% for l in letterhead_lines %}<div class="lh">{{ l }}</div>{% endfor %}</header>`;
    case "title":
      return `<h1 class="title${alignClass(b.align)}"${at}>${b.text?.trim() ? text(b.text.trim()) : "{{ title }}"}</h1>`;
    case "meta":
      return `<p class="meta row"${at}>${shown(b).map((i) => `<span class="kv"><b>${text(i.label)}</b>${LEGACY_VALUE.meta[i.key]}</span>`).join("")}</p>`;
    case "parties":
      return `<section class="parties c${b.columns ?? 2}"${at}>${shown(b).map((i) => `<div><h3>${text(i.label)}</h3><p>${LEGACY_VALUE.parties[i.key]}</p></div>`).join("")}</section>`;
    case "references":
    case "route":
    case "terms":
      return `<p class="${b.kind} row"${at}>${shown(b)
        .map((i) => (b.kind === "route" && i.key === "vessel" ? legacyPair(i.label, "route.vessel", "{{ route.vessel }} {{ route.voyage }}") : legacyPair(i.label, LEGACY_VALUE[b.kind][i.key])))
        .join("")}</p>`;
    case "goods":
      return `{% if goods_description %}<section class="goods"${at}>${b.heading?.trim() ? `<h3>${text(b.heading)}</h3>` : ""}<p>{{ goods_description }}</p></section>{% endif %}`;
    case "lines": {
      const cols = shown(b);
      const cell = (k: string) => (k === "quantity" ? "{{ line.quantity }} {{ line.unit }}" : `{{ line.${k} }}`);
      const head = cols.map((c) => `<th${NUMERIC_COLUMNS.has(c.key) ? ' class="n"' : ""}>${text(c.label)}</th>`).join("");
      const row = cols.map((c) => `<td${NUMERIC_COLUMNS.has(c.key) ? ' class="n"' : ""}>${cell(c.key)}</td>`).join("");
      return `<table class="lines"${at}><thead><tr>${head}</tr></thead><tbody>{% for line in lines %}<tr>${row}</tr>{% endfor %}</tbody></table>`;
    }
    case "totals":
      return `<table class="totals"${at}><tbody>${shown(b)
        .map((i) => {
          const path = LEGACY_VALUE.totals[i.key];
          const tr = `<tr${i.key === "total" ? ' class="grand"' : ""}><th>${text(i.label)}</th><td class="n">{{ currency }} {{ ${path} }}</td></tr>`;
          return i.key === "total" ? tr : `{% if ${path} %}${tr}{% endif %}`;
        })
        .join("")}</tbody></table>`;
    case "packing":
      return `<p class="packing row"${at}>${shown(b)
        .map((i) => (i.key === "packages" ? `<span class="kv"><b>${text(i.label)}</b>{{ packing.packages }}</span>` : legacyPair(i.label, LEGACY_VALUE.packing[i.key])))
        .join("")}</p>`;
    case "declaration":
    case "note": {
      const body = paragraphs(b.text);
      return `<section class="${b.kind === "declaration" ? "decl" : "note"}"${at}>${b.heading?.trim() ? `<h3>${text(b.heading)}</h3>` : ""}${body.map((p) => `<p>${p}</p>`).join("")}</section>`;
    }
    case "signature":
      return `<footer class="sign${alignClass(b.align)}"${at}>${b.heading?.trim() ? `${text(b.heading)} ` : ""}{{ seller.name }}${b.stamp ? '<div class="stamp"></div>' : "<br>"}{{ signatory.name }}{% if signatory.designation %}, {{ signatory.designation }}{% endif %}</footer>`;
    case "footer":
      return `<footer class="foot${alignClass(b.align)}"${at}>${paragraphs(b.text).join("<br>")}</footer>`;
  }
}

const MARKER = /^<!-- eximflow-layout:v1 ([A-Za-z0-9+/=]+) -->\n/;

function toBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(s: string): string {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** The template source a layout writes: the layout itself on line 1, then the page. */
export function layoutSource(layout: Layout): string {
  return writeSource(layout, blockHtml);
}

/** The source the designer wrote before it followed the backend's view (see `LEGACY_SOURCE_NAMES` in template-view.ts). */
export function legacyLayoutSource(layout: Layout): string {
  return writeSource(layout, legacyBlockHtml);
}

function writeSource(layout: Layout, block: (b: LayoutBlock) => string): string {
  const lang = layout.lang || "en";
  const dir = lang.slice(0, 2) === "ar" ? ' dir="rtl"' : "";
  return [
    `<!-- eximflow-layout:v1 ${toBase64(JSON.stringify(layout))} -->`,
    LAYOUT_STYLE,
    `<article class="doc efl"${dir} lang="${text(lang)}">`,
    ...layout.blocks.map(block),
    `</article>`,
  ].join("\n");
}

const ALIGNS: Align[] = ["start", "center", "end"];

/** A layout read from untrusted JSON: unknown kinds and items dropped, every field typed, defaults filled. */
export function normalizeLayout(raw: unknown): Layout | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || !Array.isArray(r.blocks)) return null;
  const lang = typeof r.lang === "string" && /^[A-Za-z-]{2,10}$/.test(r.lang) ? r.lang : "en";
  const seen = new Set<string>();
  const blocks: LayoutBlock[] = [];
  for (const x of r.blocks) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const kind = o.kind as BlockKind;
    const spec = BLOCK_SPECS[kind];
    const id = typeof o.id === "string" && /^b\d+$/.test(o.id) ? o.id : null;
    if (!spec || !id || seen.has(id) || (spec.unique && blocks.some((b) => b.kind === kind))) continue;
    seen.add(id);
    const b: LayoutBlock = { id, kind };
    if (spec.align) b.align = ALIGNS.includes(o.align as Align) ? (o.align as Align) : spec.align;
    if (spec.items) {
      const given = Array.isArray(o.items) ? (o.items as Record<string, unknown>[]) : [];
      const list: LayoutItem[] = [];
      for (const it of given) if (it && typeof it.key === "string" && spec.items.includes(it.key) && !list.some((l) => l.key === it.key)) list.push({ key: it.key, label: typeof it.label === "string" ? it.label : it.key, on: it.on === true });
      const w = layoutWords(lang);
      for (const k of spec.items) if (!list.some((l) => l.key === k)) list.push({ key: k, label: w[k] ?? k, on: false });
      b.items = list;
    }
    if (spec.heading || kind === "goods") b.heading = typeof o.heading === "string" ? o.heading : "";
    if (spec.text) b.text = typeof o.text === "string" ? o.text : "";
    if (spec.stamp) b.stamp = o.stamp === true;
    if (spec.columns) b.columns = o.columns === 4 ? 4 : 2;
    blocks.push(b);
  }
  return { v: 1, lang, blocks };
}

export type LayoutRead =
  /** The source is exactly what this layout writes. `legacy`: what the designer wrote before it followed the backend's view; saving writes the new names. */
  | { state: "layout"; layout: Layout; legacy?: true }
  /** Made in the designer, then edited by hand: opening the layout would drop the hand edits. */
  | { state: "edited"; layout: Layout }
  /** Written by hand (or the EximFlow standard): no layout in it. */
  | { state: "none" };

/**
 * An old save made ready for the backend: the route block (ports are agreed values on CI, PI and PL), the packing
 * list's HS code and quantity columns, the totals' discount and the document's title. Saving it then passes the
 * backend's agreement check. Only done for a layout that was written the old way and not edited since.
 */
export function upgradeLegacyLayout(layout: Layout, type: ComposeDocType): Layout {
  let out = layout;
  if ((type === "CI" || type === "PI" || type === "PL") && !out.blocks.some((b) => b.kind === "route")) {
    const after = Math.max(out.blocks.findIndex((b) => b.kind === "references"), out.blocks.findIndex((b) => b.kind === "parties"));
    out = addBlock(out, "route", after + 1, type).layout;
  }
  const on = (kind: BlockKind, keys: string[]) => {
    const block = out.blocks.find((b) => b.kind === kind);
    if (block?.items) out = updateBlock(out, block.id, { items: block.items.map((i) => (keys.includes(i.key) ? { ...i, on: true } : i)) });
  };
  if (!PRICED(type)) {
    if (type === "PL") on("lines", ["hs_code", "quantity"]);
  } else on("totals", ["discount"]);
  const title = out.blocks.find((b) => b.kind === "title");
  const named = layoutWords(out.lang)[`title_${type}`];
  if (title && !title.text?.trim() && named) out = updateBlock(out, title.id, { text: named });
  return out;
}

export function readLayout(source: string, type?: ComposeDocType): LayoutRead {
  const m = MARKER.exec(source);
  if (!m) return { state: "none" };
  let layout: Layout | null = null;
  try {
    layout = normalizeLayout(JSON.parse(fromBase64(m[1])));
  } catch {
    layout = null;
  }
  if (!layout) return { state: "none" };
  // The page, not the stored layout line: a save from before an item existed lacks it in the JSON (it is read back switched off).
  const page = (src: string) => src.replace(MARKER, "");
  if (page(layoutSource(layout)) === page(source)) return { state: "layout", layout };
  if (page(legacyLayoutSource(layout)) === page(source)) return { state: "layout", layout: type ? upgradeLegacyLayout(layout, type) : layout, legacy: true };
  return { state: "edited", layout };
}

/** Items of a block that print (for the canvas sketch). */
export const shownItems = shown;
