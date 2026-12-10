/**
 * The data a template renders against: the backend's template view (`app/services/compose/context.py::build_view`).
 * The backend's view is the contract. The designer's blocks (`layout.ts`) and the mock's `templateView`
 * (`mock/compose.ts`) both use this one type, so a template that previews in the demo previews against the API.
 *
 * Every value is pre-formatted text; templates print values, they never compute. Parts no designer block reads yet
 * (the certificate, the bill of exchange, the LC terms sheet …) are typed loosely and are `null` in the demo.
 */

export interface PartyView {
  name: string;
  /** Address lines, name excluded. */
  address: string[];
  /** Name and address lines, in one list. */
  block: string[];
  country: string;
  country_name: string;
  tax_ids: { type: string; value: string }[];
}

export interface LineView {
  no: number;
  sku: string;
  description: string;
  hs_code: string;
  quantity: string;
  unit: string;
  packages: string;
  package_type: string;
  net_weight: string;
  gross_weight: string;
  weight_unit: string;
  volume: string;
  volume_unit: string;
  unit_price: string;
  amount: string;
  origin: string;
  marks: string;
  dg: Record<string, unknown> | null;
}

export interface ContainerView {
  number: string;
  size_type: string;
  seals: string;
  tare_weight: string;
  cargo_weight: string;
  vgm_weight: string;
  weight_unit: string;
  vgm_method: string;
  packages: string;
  net_weight: string;
  gross_weight: string;
  content_weight_unit: string;
}

export interface LcView {
  number: string;
  issue_date: string;
  issuing_bank: string;
  applicant: string;
  beneficiary: string;
  amount: string;
  currency: string;
  expiry_date: string;
  expiry_place: string;
  latest_shipment_date: string;
  goods_description: string;
  presentation_days: string;
  required_documents: string[];
}

export type TemplateView = {
  doc: { type: string; number: string; date: string; lang: string; dir: string; font_faces: unknown[]; statements: string[]; tax: Record<string, unknown> | null; export_control: Record<string, unknown> | null };
  letterhead: { lines: string[]; logo: string | null; image: string | null };
  bank: Record<string, unknown> | null;
  signatory: { name: string; designation: string; signature: string | null } | null;
  seller: PartyView;
  buyer: PartyView;
  consignee: { lines: string[]; text: string };
  notify: { lines: string[]; text: string };
  refs: {
    shipment: string;
    sales_order: string;
    pi_number: string;
    pi_date: string;
    customer_po: string;
    customer_po_date: string;
    quotation: string;
    revision: string;
    valid_until: string;
    purchase_order: string;
    cargo_ready_date: string;
    invoice_number: string;
    invoice_date: string;
  };
  terms: { incoterm: string; incoterm_place: string; payment_terms: string; payment_method: string; currency: string; latest_ship_date: string; partial_shipment: string; transhipment: string };
  transport: {
    mode: string;
    pol: string;
    pod: string;
    pol_name: string;
    pod_name: string;
    place_of_receipt: string;
    place_of_delivery: string;
    origin_country: string;
    destination_country: string;
    vessel: string;
    voyage: string;
    booking_number: string;
    etd: string;
    eta: string;
    si_cutoff: string;
    vgm_cutoff: string;
    doc_cutoff: string;
    carrier: PartyView | null;
    forwarder: PartyView | null;
  };
  goods: { description: string };
  lines: LineView[];
  containers: ContainerView[];
  totals: {
    subtotal: string;
    discount: string;
    freight: string;
    insurance: string;
    advance: string;
    amount: string;
    advance_received: string;
    amount_due: string;
    amount_drawn: string;
    net_weight_kg: string;
    gross_weight_kg: string;
    packages: string;
    container_count: string;
    volume_m3: string;
  };
  packages: Record<string, string>[];
  packing: { shipping_marks: string } | null;
  vgm: Record<string, unknown> | null;
  declarations: { code: string; text: string }[];
  certificate: Record<string, unknown> | null;
  advice: Record<string, unknown> | null;
  analysis: Record<string, unknown> | null;
  load_plan: Record<string, unknown> | null;
  bill: Record<string, unknown> | null;
  enclosures: Record<string, string>[];
  lc_terms: Record<string, unknown> | null;
  lc: LcView | null;
  si: Record<string, unknown> | null;
  dg_declaration: Record<string, unknown> | null;
  labels: Record<string, unknown> | null;
  origin_certificate: Record<string, unknown> | null;
};

/**
 * The names the designer's blocks used before they followed the backend's view (the mock's invented one), and what
 * each is now. A layout the designer saved then still opens: `legacyLayoutSource` (layout.ts) writes the page the old
 * way so `readLayout` can tell "saved by the designer, not edited" from a hand edit, and the next save writes the new
 * names. Items that read per line (`line.*`) never changed; `line.packages_count` and `line.origin_country` did.
 */
export const LEGACY_SOURCE_NAMES: Readonly<Record<string, string>> = {
  title: "doc.type",
  doc_number: "doc.number",
  doc_date: "doc.date",
  letterhead_lines: "letterhead.lines",
  consignee_lines: "consignee.lines",
  notify_lines: "notify.lines",
  goods_description: "goods.description",
  currency: "terms.currency",
  "references.shipment": "refs.shipment",
  "references.order": "refs.sales_order",
  "references.pi": "refs.pi_number",
  "references.buyer_po": "refs.customer_po",
  "references.lc": "lc.number",
  "route.pol": "transport.pol",
  "route.pod": "transport.pod",
  "route.vessel": "transport.vessel",
  "route.voyage": "transport.voyage",
  "terms.payment": "terms.payment_terms",
  "totals.goods": "totals.subtotal",
  "totals.total": "totals.amount",
  "packing.packages": "totals.packages",
  "packing.net": "totals.net_weight_kg",
  "packing.gross": "totals.gross_weight_kg",
  "packing.containers": "containers",
  "line.packages_count": "line.packages",
  "line.origin_country": "line.origin",
};
