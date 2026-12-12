/**
 * TPL-04 Template designer: a document layout as an ordered list of blocks.
 *
 * The designer sends the layout to the API as data (`TemplateLayout`: `{ version, page, blocks: [{ id, kind, align,
 * items, options }] }`, full view keys) and the server writes the template source from it (#333), so nothing here
 * writes a source. The editing model below is flatter than the wire (a block carries its `heading`/`text`/`columns`
 * itself, items use the short key the designer's copy is keyed by); `toWire` and `normalizeLayout` convert between
 * the two, using the layout schema the API publishes (`get_template_layout_schema`) for the keys, so only values the
 * server accepts are offered or sent. Templates saved by the old designer (the layout in a source comment, short keys,
 * block-level options) are read by the same `normalizeLayout`. See `layout-source.ts` for the old writer.
 *
 * Wording on the page (labels, declaration text) is document content in the template's language, not app copy:
 * defaults come from `LAYOUT_WORDS` per language (English when a language has none).
 */
import type { ComposeDocType, TemplateLayoutSchema, TemplateLayoutWire } from "../types";
import { AGREEMENT_KEYS } from "./templates";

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
  /** An old save names a value the server no longer prints: shown as "No longer available" and dropped on save. */
  unknown?: true;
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

export interface LayoutPage {
  size: "A4" | "Letter";
  margins_mm: number;
}

export interface Layout {
  v: 1;
  /** The template's language (the wording of labels); not sent, the template has its own locale. */
  lang: string;
  page?: LayoutPage;
  blocks: LayoutBlock[];
}

export const DEFAULT_PAGE: LayoutPage = { size: "A4", margins_mm: 15 };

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
export const NUMERIC_COLUMNS = new Set(["quantity", "packages_count", "net_weight", "gross_weight", "volume", "unit_price", "amount"]);

/* ---------------- the layout schema: which values each block can print ---------------- */

/** The view key the API stores for each short key the designer uses (the backend's allow-list, `layout_renderer.BLOCKS`). */
const FULL_KEYS: Partial<Record<BlockKind, Record<string, string>>> = {
  meta: { number: "doc.number", date: "doc.date" },
  parties: { seller: "seller", buyer: "buyer", consignee: "consignee", notify: "notify" },
  references: { shipment: "refs.shipment", order: "refs.sales_order", pi: "refs.pi_number", buyer_po: "refs.customer_po", lc: "lc.number" },
  route: { pol: "transport.pol", pod: "transport.pod", vessel: "transport.vessel" },
  lines: {
    description: "line.description",
    hs_code: "line.hs_code",
    marks: "line.marks",
    sku: "line.sku",
    origin_country: "line.origin",
    quantity: "line.quantity",
    packages_count: "line.packages",
    net_weight: "line.net_weight",
    gross_weight: "line.gross_weight",
    volume: "line.volume",
    unit_price: "line.unit_price",
    amount: "line.amount",
  },
  totals: { goods: "totals.subtotal", discount: "totals.discount", freight: "totals.freight", insurance: "totals.insurance", total: "totals.amount" },
  packing: { packages: "totals.packages", net: "totals.net_weight_kg", gross: "totals.gross_weight_kg", containers: "containers" },
  terms: { incoterm: "terms.incoterm", payment: "terms.payment_terms" },
};

/** One block kind as the layout schema describes it, in the designer's terms. */
export interface KindCatalogue {
  unique: boolean;
  /** The alignments the kind takes, empty when it can't be aligned. */
  aligns: Align[];
  defaultAlign: Align | null;
  /** The values it can print: `key` is what the API stores, `short` what the designer calls it. */
  items: { key: string; short: string; labels: Record<string, string> }[];
  /** The option names it takes (`heading`, `text`, `stamp`, `columns`). */
  options: string[];
}

export interface LayoutCatalogue {
  languages: string[];
  pageSizes: string[];
  marginsMm: [number, number];
  kinds: Partial<Record<BlockKind, KindCatalogue>>;
}

/** The catalogue of a `get_template_layout_schema` answer. */
export function catalogueOf(schema: TemplateLayoutSchema): LayoutCatalogue {
  const kinds: LayoutCatalogue["kinds"] = {};
  for (const b of schema.blocks) {
    kinds[b.kind as BlockKind] = {
      unique: b.unique,
      aligns: b.aligns as Align[],
      defaultAlign: (b.default_align as Align | null) ?? null,
      items: b.items.map((i) => ({ key: i.key, short: i.legacy_key, labels: i.default_labels })),
      options: b.options,
    };
  }
  return { languages: schema.languages, pageSizes: schema.page_sizes, marginsMm: [schema.margins_mm_min, schema.margins_mm_max], kinds };
}

/** What the API publishes today, written out: the mock serves it, and the designer uses it until the real one arrives (and in tests). */
export function staticLayoutSchema(): TemplateLayoutSchema {
  const languages = Object.keys(LAYOUT_WORDS);
  return {
    version: 1,
    languages,
    page_sizes: ["A4", "Letter"],
    margins_mm_min: 5,
    margins_mm_max: 40,
    blocks: BLOCK_KINDS.map((kind) => {
      const spec = BLOCK_SPECS[kind];
      return {
        kind,
        unique: spec.unique,
        default_align: spec.align ?? null,
        aligns: spec.align ? ["start", "center", "end"] : [],
        items: (spec.items ?? []).map((short) => ({
          key: FULL_KEYS[kind]?.[short] ?? short,
          legacy_key: short,
          default_labels: Object.fromEntries(languages.map((l) => [l, layoutWords(l)[short] ?? short])),
        })),
        options: (["heading", "text", "stamp", "columns"] as const).filter((o) => spec[o]),
      };
    }),
  };
}

let staticCatalogue: LayoutCatalogue | null = null;
/** The catalogue every function below uses unless it is given the API's own. */
export function defaultCatalogue(): LayoutCatalogue {
  return (staticCatalogue ??= catalogueOf(staticLayoutSchema()));
}

/** The block kinds the palette offers: the ones the schema lists. */
export function offeredKinds(cat: LayoutCatalogue = defaultCatalogue()): BlockKind[] {
  return BLOCK_KINDS.filter((k) => cat.kinds[k]);
}

/** The short keys of the values a kind can print, in the schema's order. */
function shortKeys(cat: LayoutCatalogue, kind: BlockKind): string[] {
  return (cat.kinds[kind]?.items ?? []).map((i) => i.short);
}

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

export const PRICED = (type: ComposeDocType) => type !== "PL" && type !== "SI" && type !== "VGM" && type !== "COO" && type !== "DGD";

function items(kind: BlockKind, words: Words, on: readonly string[], cat: LayoutCatalogue, lang: string): LayoutItem[] {
  const all = shortKeys(cat, kind);
  const base = lang.slice(0, 2).toLowerCase();
  // Our wording for the value; a value only the API knows takes the API's default label.
  const label = (key: string) => {
    if (words[key] !== undefined) return words[key];
    const labels = cat.kinds[kind]?.items.find((i) => i.short === key)?.labels;
    return labels?.[base] ?? labels?.en ?? key;
  };
  // Shown items first, in the order given; the rest after, switched off.
  return [...on.filter((k) => all.includes(k)), ...all.filter((k) => !on.includes(k))].map((key) => ({ key, label: label(key), on: on.includes(key) }));
}

/** A new block of `kind` with its defaults in the layout's language. */
export function newBlock(kind: BlockKind, lang: string, id: string, type?: ComposeDocType, cat: LayoutCatalogue = defaultCatalogue()): LayoutBlock {
  const w = layoutWords(lang);
  const b: LayoutBlock = { id, kind };
  const align = cat.kinds[kind]?.defaultAlign;
  if (align) b.align = align;
  switch (kind) {
    case "title":
      b.text = "";
      break;
    case "meta":
      b.items = items(kind, w, ["number", "date"], cat, lang);
      break;
    case "parties":
      b.items = items(kind, w, ["seller", "buyer", "consignee", "notify"], cat, lang);
      b.columns = 2;
      break;
    case "references":
      b.items = items(kind, w, ["shipment", "buyer_po", "lc"], cat, lang);
      break;
    case "route":
      b.items = items(kind, w, ["pol", "pod", "vessel"], cat, lang);
      break;
    case "goods":
      b.heading = w.goodsHeading;
      break;
    case "lines":
      b.items = items(kind, w, type && !PRICED(type) ? ["description", "hs_code", "marks", "quantity", "packages_count", "net_weight", "gross_weight"] : ["description", "hs_code", "quantity", "unit_price", "amount"], cat, lang);
      break;
    case "totals":
      b.items = items(kind, w, ["goods", "discount", "freight", "insurance", "total"], cat, lang);
      break;
    case "packing":
      b.items = items(kind, w, ["packages", "net", "gross", "containers"], cat, lang);
      break;
    case "terms":
      b.items = items(kind, w, ["incoterm", "payment"], cat, lang);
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
export function defaultLayout(type: ComposeDocType, lang: string, cat: LayoutCatalogue = defaultCatalogue()): Layout {
  const kinds: BlockKind[] = ["letterhead", "title", "meta", "parties", "references"];
  // The backend's agreement check wants the ports printed on the documents that carry a route.
  if (type === "CI" || type === "PI" || type === "PL") kinds.push("route");
  kinds.push("goods", "lines", PRICED(type) ? "totals" : "packing", "terms");
  if (type === "CI" || type === "COO") kinds.push("declaration");
  kinds.push("signature");
  const blocks = kinds.map((k, i) => newBlock(k, lang, `b${i + 1}`, type, cat));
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

/** The values this type must print (by their agreement key, "doc.number") that the layout leaves off the page. */
export function missingRequired(layout: Layout, type: ComposeDocType): string[] {
  return (AGREEMENT_KEYS[type] ?? []).filter((key) => {
    const home = AGREEMENT_HOME[key];
    if (!home) return false;
    return !layout.blocks.some((b) => b.kind === home.kind && (b.items ?? []).some((i) => i.key === home.item && i.on && !i.unknown));
  });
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
export function availableKinds(layout: Layout, cat: LayoutCatalogue = defaultCatalogue()): BlockKind[] {
  const present = new Set(layout.blocks.map((b) => b.kind));
  return offeredKinds(cat).filter((k) => !(cat.kinds[k]?.unique ?? BLOCK_SPECS[k].unique) || !present.has(k));
}

/* ---------------- edits (pure) ---------------- */

export function addBlock(layout: Layout, kind: BlockKind, at: number, type?: ComposeDocType, cat: LayoutCatalogue = defaultCatalogue()): { layout: Layout; id: string } {
  const id = nextBlockId(layout);
  const blocks = [...layout.blocks];
  blocks.splice(Math.max(0, Math.min(at, blocks.length)), 0, newBlock(kind, layout.lang, id, type, cat));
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

const ALIGNS: Align[] = ["start", "center", "end"];
const BLOCK_ID = /^[A-Za-z0-9_-]{1,40}$/;
const OPTION_NAMES = ["heading", "text", "stamp", "columns"] as const;

/**
 * A layout read from untrusted JSON, in either shape: what the API stores (`{ version, page, blocks: [{ id, kind,
 * align, items, options }] }`, full item keys) or what the old designer saved in the source comment (`{ v, lang,
 * blocks }`, block-level options, short keys). Unknown kinds are dropped; an item the schema doesn't list is kept,
 * flagged `unknown`, so the person can see it go; every field is typed and defaults are filled in.
 */
export function normalizeLayout(raw: unknown, opts: { cat?: LayoutCatalogue; lang?: string } = {}): Layout | null {
  if (!raw || typeof raw !== "object") return null;
  const cat = opts.cat ?? defaultCatalogue();
  const r = raw as Record<string, unknown>;
  if ((r.version !== 1 && r.v !== 1) || !Array.isArray(r.blocks)) return null;
  const given = typeof r.lang === "string" ? r.lang : opts.lang;
  const lang = given && /^[A-Za-z-]{2,10}$/.test(given) ? given : "en";
  const seen = new Set<string>();
  const blocks: LayoutBlock[] = [];
  for (const x of r.blocks) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const kind = o.kind as BlockKind;
    const spec = BLOCK_SPECS[kind];
    const id = typeof o.id === "string" && BLOCK_ID.test(o.id) ? o.id : null;
    const kc = cat.kinds[kind];
    if (!spec || !kc || !id || seen.has(id) || ((kc.unique ?? spec.unique) && blocks.some((b) => b.kind === kind))) continue;
    seen.add(id);
    const b: LayoutBlock = { id, kind };
    const nested = o.options && typeof o.options === "object" ? (o.options as Record<string, unknown>) : {};
    const opt = (name: (typeof OPTION_NAMES)[number]) => nested[name] ?? o[name];
    if (kc.defaultAlign) b.align = ALIGNS.includes(o.align as Align) ? (o.align as Align) : kc.defaultAlign;
    if (kc.items.length) {
      const list: LayoutItem[] = [];
      for (const it of Array.isArray(o.items) ? (o.items as Record<string, unknown>[]) : []) {
        if (!it || typeof it.key !== "string") continue;
        const hit = kc.items.find((i) => i.key === it.key || i.short === it.key);
        const key = hit?.short ?? it.key;
        if (list.some((l) => l.key === key)) continue;
        list.push({ key, label: typeof it.label === "string" ? it.label : key, on: it.on === true, ...(hit ? {} : { unknown: true as const }) });
      }
      const w = layoutWords(lang);
      for (const i of kc.items) if (!list.some((l) => l.key === i.short)) list.push({ key: i.short, label: w[i.short] ?? i.labels[lang.slice(0, 2).toLowerCase()] ?? i.labels.en ?? i.short, on: false });
      b.items = list;
    }
    if (kc.options.includes("heading")) b.heading = typeof opt("heading") === "string" ? (opt("heading") as string) : "";
    if (kc.options.includes("text")) b.text = typeof opt("text") === "string" ? (opt("text") as string) : "";
    if (kc.options.includes("stamp")) b.stamp = opt("stamp") === true;
    if (kc.options.includes("columns")) b.columns = opt("columns") === 4 ? 4 : 2;
    blocks.push(b);
  }
  const page = r.page && typeof r.page === "object" ? (r.page as Record<string, unknown>) : null;
  const out: Layout = { v: 1, lang, blocks };
  if (page) out.page = { size: page.size === "Letter" ? "Letter" : "A4", margins_mm: typeof page.margins_mm === "number" ? page.margins_mm : DEFAULT_PAGE.margins_mm };
  return out;
}

/* ---------------- the wire shape ---------------- */

/** Whether the layout still holds values the server no longer prints (they are dropped on save). */
export function unknownItems(layout: Layout): { blockId: string; kind: BlockKind; key: string; label: string }[] {
  return layout.blocks.flatMap((b) => (b.items ?? []).filter((i) => i.unknown).map((i) => ({ blockId: b.id, kind: b.kind, key: i.key, label: i.label })));
}

/**
 * The layout as the API takes it: `{ version, page, blocks: [{ id, kind, align, items, options }] }` with the full
 * view keys. Only the options a kind takes are sent (the API refuses others), and values it no longer prints are left out.
 */
export function toWire(layout: Layout, cat: LayoutCatalogue = defaultCatalogue()): TemplateLayoutWire {
  const page = layout.page ?? DEFAULT_PAGE;
  return {
    version: 1,
    page: { size: page.size, margins_mm: page.margins_mm },
    blocks: layout.blocks.map((b) => {
      const kc = cat.kinds[b.kind];
      const out: TemplateLayoutWire["blocks"][number] = { id: b.id, kind: b.kind };
      if (kc?.defaultAlign && b.align) out.align = b.align;
      if (b.items && kc?.items.length) out.items = b.items.filter((i) => !i.unknown).map((i) => ({ key: kc.items.find((k) => k.short === i.key)?.key ?? i.key, label: i.label, on: i.on }));
      const options: Record<string, unknown> = {};
      for (const name of OPTION_NAMES) if (kc?.options.includes(name) && b[name] !== undefined) options[name] = b[name];
      if (Object.keys(options).length) out.options = options;
      return out;
    }),
  };
}

/** The layout of a stored template, ready to edit. */
export function layoutOfTemplate(wire: TemplateLayoutWire, lang: string, cat: LayoutCatalogue = defaultCatalogue()): Layout | null {
  return normalizeLayout(wire, { cat, lang });
}

/** Two layouts that the API would store the same. */
export function sameLayout(a: Layout | null, b: Layout | null, cat: LayoutCatalogue = defaultCatalogue()): boolean {
  return !!a && !!b && JSON.stringify(toWire(a, cat)) === JSON.stringify(toWire(b, cat));
}

/* ---------------- what the API says is wrong with a layout ---------------- */

/** One thing the API refused: the block it is about (null when it is about the page as a whole), the field, the value. */
export interface LayoutIssue {
  blockId: string | null;
  /** `options.text`, `items.1.label`, `kind`, `align`…; null for the block as a whole. */
  field: string | null;
  /** The short key of the value, when the issue is about one item. */
  item: string | null;
  message: string;
}

interface ProblemLike {
  detail?: string | null;
  details?: Record<string, unknown> | null;
  errors?: { loc: (string | number)[]; msg: string }[] | null;
}

/**
 * The issues of a 422 on a saved layout, put on the blocks they are about: the API names a block by its place in
 * the list (`body.layout.blocks.2.options.text`, unknown fields and bad values) or by its id (`layout_key_unknown`
 * names the value, the block and the kind). What it says about the page as a whole has no block.
 */
export function layoutIssues(problem: ProblemLike, layout: Layout, cat: LayoutCatalogue = defaultCatalogue()): LayoutIssue[] {
  const out: LayoutIssue[] = [];
  const d = problem.details ?? {};
  if (d.code === "layout_key_unknown") {
    const block = layout.blocks.find((b) => b.id === d.block);
    const kc = block ? cat.kinds[block.kind] : undefined;
    const key = typeof d.key === "string" ? d.key : "";
    out.push({ blockId: block?.id ?? null, field: "items", item: kc?.items.find((i) => i.key === key)?.short ?? (block?.items?.some((i) => i.key === key) ? key : null), message: problem.detail ?? key });
  }
  for (const e of problem.errors ?? []) {
    const at = e.loc.findIndex((p, i) => p === "layout" && e.loc[i + 1] === "blocks");
    if (at < 0) continue;
    const index = e.loc[at + 2];
    const block = typeof index === "number" ? layout.blocks[index] : undefined;
    const rest = e.loc.slice(at + 3);
    let item: string | null = null;
    if (rest[0] === "items" && typeof rest[1] === "number" && block) item = (block.items ?? []).filter((i) => !i.unknown)[rest[1]]?.key ?? null;
    out.push({ blockId: block?.id ?? null, field: rest.length ? rest.join(".") : null, item, message: e.msg });
  }
  // `layout_invalid` names no block, but its reason names the kind ("the meta block takes no 'text' option"): when
  // the layout has one block of that kind, the issue is about that block.
  if (!out.length && d.code === "layout_invalid" && problem.detail) {
    const kind = BLOCK_KINDS.find((k) => new RegExp(`\\b${k} block\\b`).test(problem.detail!));
    const hits = kind ? layout.blocks.filter((b) => b.kind === kind) : [];
    if (hits.length === 1) out.push({ blockId: hits[0].id, field: null, item: null, message: problem.detail });
  }
  if (!out.length && (d.code === "layout_invalid" || d.code === "layout_and_source" || d.code === "layout_or_source") && problem.detail) out.push({ blockId: null, field: null, item: null, message: problem.detail });
  return out;
}

/** Items of a block that print (for the canvas sketch). */
export const shownItems = (b: LayoutBlock) => (b.items ?? []).filter((i) => i.on && !i.unknown);
