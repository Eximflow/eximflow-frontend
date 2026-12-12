// Synthetic demo data only (CLAUDE.md rule 5). Times are relative to now.
import type { Money, Quantity } from "@/lib/api/core/types";
import { DAY, HOUR, fromNow } from "@/lib/api/core/mock";
import { dayKey } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { add, multiply } from "./decimal";
import type { AnalysisField, OrderAction, OrderDates, OrderDetail, OrderRow, OrdersKpis, QuoteLine, SuggestedQuotation } from "./types";

const usd = (amount: string): Money => ({ amount, currency: "USD" });
const qty = (value: string, unit: string): Quantity => ({ value, unit });

/** A priced line: amount = quantity × unit price, exactly. */
function line(description: string, quantity: Quantity, unitPrice: string, note?: string): QuoteLine {
  return { description, quantity, unit_price: usd(unitPrice), unit_price_note: note, amount: usd(multiply(quantity.value, unitPrice)) };
}

/** A lump-sum line (insurance, fees). */
function lump(description: string, amount: string): QuoteLine {
  return { description, amount: usd(amount) };
}

function quotation(basis: string, totalLabel: string, lines: QuoteLine[]): SuggestedQuotation {
  return { basis, lines, total_label: totalLabel, total: usd(add(lines.map((l) => l.amount.amount))) };
}

function field(key: string, label: string, value: string, confidence: number | null, quote?: string, source = "Buyer email"): AnalysisField {
  return { key, label, value, confidence, gap: false, evidence: quote ? { quote, source_label: source } : undefined };
}

function gap(key: string, label: string, value: string): AnalysisField {
  return { key, label, value, confidence: null, gap: true };
}

const QUOTES = {
  "RFQ-0231": quotation("Last sold $9.40/kg (Aug) · input cost +2.8%", "Total CIF Rotterdam", [
    line("Paracetamol API EP, 25 kg drums", qty("10000", "kg"), "9.60"),
    line("Ocean freight, 2 × 20′ (MSC)", qty("2", "× 20′"), "1075.00"),
    lump("Insurance 0.11%", "108.00"),
  ]),
  "RFQ-0232": quotation("Unjha mandi rate today + 6% margin", "Total CFR Jebel Ali", [
    line("Cumin seeds SQ 99%, 25 kg PP", qty("19000", "kg"), "2.98"),
    line("Ocean freight, 2 × 20′ (ONE)", qty("2", "× 20′"), "640.00"),
  ]),
  "RFQ-0229": quotation("Supplier quote from Rajkot Forge, 26 Nov", "Total FOB Mundra", [
    line("2″ to 6″ flanges, A105", qty("6400", "pcs"), "6.40", "avg"),
  ]),
};

type Raw = {
  ref: string;
  previous_refs?: string[];
  stage: OrderRow["stage"];
  party_id: string;
  customer: string;
  product: string;
  quantity: Quantity;
  value: Money;
  value_estimated?: boolean;
  status: OrderRow["status"];
  next_step: OrderRow["next_step"];
  priority: OrderRow["priority"];
  channel: OrderRow["channel"];
  ai_note?: string;
  age: number;
  /** Milestones in days from now (negative = past). */
  d: { received: number; sent?: number; valid?: number; po?: number; pi?: number; delivery: number; follow?: number; piDue?: number; advance?: number };
};

const RAW: Raw[] = [
  { ref: "RFQ-0231", stage: "requirement", party_id: "veldhuis-pharma", customer: "Demo Pharma BV", product: "Paracetamol API EP", quantity: qty("10", "MT"), value: QUOTES["RFQ-0231"].total, value_estimated: true, status: { label: "Parsed · 1 gap", tone: "warn" }, next_step: "needs_you", priority: "high", channel: "email", ai_note: "Read by AI", age: 2 * HOUR, d: { received: -2 / 24, delivery: 61 } },
  { ref: "RFQ-0232", stage: "requirement", party_id: "al-noor-foodstuff", customer: "Demo Noor Foodstuff LLC", product: "Cumin seeds 99%", quantity: qty("2", "× 20′"), value: QUOTES["RFQ-0232"].total, value_estimated: true, status: { label: "Parsed · ready", tone: "ok" }, next_step: "on_track", priority: "none", channel: "whatsapp", ai_note: "Read by AI", age: 5 * HOUR, d: { received: -5 / 24, delivery: 38 } },
  { ref: "RFQ-0229", stage: "requirement", party_id: "savannah-auto-parts", customer: "Demo Auto Parts Inc.", product: "Forged flanges, 4 sizes", quantity: qty("6400", "pcs"), value: QUOTES["RFQ-0229"].total, value_estimated: true, status: { label: "Drawing needs you", tone: "warn" }, next_step: "needs_you", priority: "high", channel: "email", ai_note: "AI read drawing FL-2207", age: 1 * DAY, d: { received: -1, delivery: 75, follow: 1 } },
  { ref: "QT-26-114", previous_refs: ["RFQ-0219"], stage: "quotation_sent", party_id: "nordtex", customer: "Demo Nordtex GmbH", product: "Cotton yarn Ne 40/1", quantity: qty("3", "× 40′"), value: usd("118200.00"), status: { label: "Follow-up drafted", tone: "warn" }, next_step: "needs_you", priority: "high", channel: "email", ai_note: "Follow-up waiting", age: 3 * DAY, d: { received: -16, sent: -9, valid: 5, delivery: 50, follow: 2 / 24 } },
  { ref: "QT-26-111", previous_refs: ["RFQ-0216"], stage: "quotation_sent", party_id: "casa-nova", customer: "Casa Nova Revestimentos", product: "Porcelain tiles 600×600", quantity: qty("4", "× 20′"), value: usd("45900.00"), status: { label: "Viewed by buyer", tone: "ok" }, next_step: "on_track", priority: "none", channel: "email", age: 1 * DAY, d: { received: -12, sent: -6, valid: 8, delivery: 45, follow: 3 } },
  { ref: "QT-26-109", previous_refs: ["RFQ-0211"], stage: "quotation_sent", party_id: "busan-textile", customer: "Demo Textile Co.", product: "Cotton yarn Ne 30/1", quantity: qty("2", "× 40′"), value: usd("71650.00"), status: { label: "Revised price sent", tone: "ok" }, next_step: "on_track", priority: "none", channel: "email", age: 4 * DAY, d: { received: -20, sent: -10, valid: 2, delivery: 40, follow: 1 } },
  { ref: "PO 4500-8812", previous_refs: ["RFQ-0204", "QT-26-102"], stage: "po_received", party_id: "rhein-chemie", customer: "Demo Chemie Handels GmbH", product: "Ethyl acetate, DG 3", quantity: qty("320", "drums"), value: usd("102340.00"), status: { label: "PI to issue", tone: "warn" }, next_step: "needs_you", priority: "high", channel: "email", ai_note: "PI drafted", age: 2 * DAY, d: { received: -30, sent: -22, po: -2, delivery: 35, piDue: 1 } },
  { ref: "PO RS-2219", previous_refs: ["RFQ-0208", "QT-26-105"], stage: "po_received", party_id: "red-sea-trading", customer: "Red Sea Trading Est.", product: "Turmeric fingers", quantity: qty("1", "× 20′"), value: usd("32780.00"), status: { label: "PI to issue", tone: "warn" }, next_step: "needs_you", priority: "high", channel: "whatsapp", ai_note: "PI drafted", age: 1 * DAY, d: { received: -25, sent: -18, po: -1, delivery: 28, piDue: 2 } },
  { ref: "PI/26-27/088", previous_refs: ["RFQ-0198", "QT-26-097", "PO SC-7741"], stage: "pi_issued", party_id: "scheldt-chemicals", customer: "Scheldt Chemicals NV", product: "Isopropyl alcohol, DG 3", quantity: qty("4", "ISO tanks"), value: usd("86900.00"), status: { label: "30% advance awaited", tone: "neutral" }, next_step: "waiting_on_buyer", priority: "none", channel: "email", age: 5 * DAY, d: { received: -40, sent: -31, po: -12, pi: -5, delivery: 24, advance: 2 } },
];

/** Stable id from the first reference the order had. */
export function orderId(firstRef: string): string {
  return "ord-" + firstRef.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

const at = (days: number | undefined) => (days === undefined ? null : fromNow(days * DAY));
const day = (days: number | undefined) => (days === undefined ? null : dayKey(Date.now() + days * DAY));

function dates(d: Raw["d"]): OrderDates {
  return {
    received_at: fromNow(d.received * DAY),
    quote_sent_at: at(d.sent),
    quote_valid_until: day(d.valid),
    po_received_at: at(d.po),
    pi_issued_at: at(d.pi),
    requested_delivery: day(d.delivery),
    follow_up_due: at(d.follow),
    pi_due: day(d.piDue),
    advance_due: day(d.advance),
  };
}

function row(r: Raw): OrderRow {
  const first = r.previous_refs?.[0] ?? r.ref;
  return {
    id: orderId(first),
    ref: r.ref,
    previous_refs: r.previous_refs ?? [],
    stage: r.stage,
    party_id: r.party_id,
    customer: r.customer,
    product: r.product,
    quantity: r.quantity,
    value: r.value,
    value_estimated: r.value_estimated ?? false,
    status: r.status,
    next_step: r.next_step,
    priority: r.priority,
    channel: r.channel,
    ai_note: r.ai_note ?? null,
    updated_at: fromNow(-r.age),
    dates: dates(r.d),
    stage_blocker: null,
  };
}

type Requirement = { message: string; attachment?: { name: string; pages: number }; fields: AnalysisField[]; checks: OrderDetail["analysis"]["checks"]; actions: OrderAction[] };

const REQUIREMENTS: Record<string, Requirement> = {
  "RFQ-0231": {
    message:
      "Dear team,\nPlease quote for Paracetamol API, EP 10.0 grade, 10 MT in 25 kg fibre drums, delivery CIF Rotterdam by end of January. We need CoA per batch, GMP certificate and a DMF letter of access. Payment 60 days from BL.\nKindly also confirm the retest period.\n\nMarloes de Vries · Purchasing, Demo Pharma BV",
    fields: [
      field("product", "Product", "Paracetamol API · HS 2924.29", 0.96, "Please quote for Paracetamol API"),
      field("grade", "Grade", "EP 10.0", 0.98, "EP 10.0 grade"),
      field("quantity", "Quantity & packing", "10 MT · 400 × 25 kg fibre drums", 0.99, "10 MT in 25 kg fibre drums"),
      field("incoterm", "Incoterm", "CIF Rotterdam (NLRTM)", 0.99, "delivery CIF Rotterdam"),
      field("delivery", "Delivery", "By 31 Jan 2027", 0.92, "by end of January"),
      field("payment", "Payment", "60 days from BL date", 0.97, "Payment 60 days from BL."),
      field("documents", "Documents asked", "CoA per batch, GMP, DMF letter of access", 0.95, "We need CoA per batch, GMP certificate and a DMF letter of access."),
      gap("not_stated", "Not stated", "Target price; retest period wording"),
    ],
    checks: [
      { tone: "ok", text: "Rule pack Pharma API → EU applies: Written Confirmation from CDSCO and 5 more documents" },
      { tone: "ok", text: "Buyer credit limit: 58% used after this order" },
      { tone: "warn", text: "60-day terms are longer than your usual 45 for this buyer" },
    ],
    actions: [
      { key: "quotation", kind: "quotation_draft", label: "Create quotation QT-26-118", draft_ref: "QT-26-118" },
      { key: "clarify", kind: "message_draft", label: "Ask buyer about retest period", purpose: "clarify_retest_period", done_text: "Question about the retest period drafted · waiting in Approvals" },
    ],
  },
  "RFQ-0232": {
    message:
      "Salam bhai, need cumin Singapore quality 99% purity, 2 container 20 feet, packing 25 kg PP bag. CNF Jebel Ali, shipment January first half. Send best price. LC at sight.\n\nYousef · Demo Noor Foodstuff",
    fields: [
      field("product", "Product", "Cumin seeds · HS 0909.31", 0.97, "need cumin", "WhatsApp message"),
      field("quality", "Quality", "Singapore quality, 99% purity", 0.95, "Singapore quality 99% purity", "WhatsApp message"),
      field("quantity", "Quantity & packing", "2 × 20′ · 25 kg PP bags (~19 MT)", 0.93, "2 container 20 feet, packing 25 kg PP bag", "WhatsApp message"),
      field("incoterm", "Incoterm", "CFR Jebel Ali (AEJEA)", 0.99, "CNF Jebel Ali", "WhatsApp message"),
      field("shipment", "Shipment", "1–15 Jan 2027", 0.94, "shipment January first half", "WhatsApp message"),
      field("payment", "Payment", "LC at sight", 0.99, "LC at sight.", "WhatsApp message"),
    ],
    checks: [
      { tone: "ok", text: "Rule pack Spices → GCC applies: phytosanitary, CoO, health certificate" },
      { tone: "ok", text: "Pesticide residue test due 7 days before shipment" },
    ],
    actions: [
      { key: "quotation", kind: "quotation_draft", label: "Create quotation QT-26-119", draft_ref: "QT-26-119" },
      { key: "reply", kind: "link", label: "Reply on WhatsApp", href: "/inbox" },
    ],
  },
  "RFQ-0229": {
    message:
      "Hi Demo team,\nAttached is drawing FL-2207 rev C for four flange sizes (2″, 3″, 4″, 6″), ASTM A105, class 150 RF. Quantity 1,600 of each. Please quote FOB Mundra with lead time.\n\nDana Whitfield · Demo Auto Parts",
    attachment: { name: "FL-2207_revC.pdf", pages: 4 },
    fields: [
      field("product", "Product", "Forged flanges · HS 7307.91", 0.95, "four flange sizes (2″, 3″, 4″, 6″)"),
      field("material", "Material", "ASTM A105, class 150 RF", 0.9, "ASTM A105, class 150 RF", "Drawing FL-2207 rev C, page 1"),
      field("quantity", "Quantity", "4 sizes × 1,600 pcs", 0.98, "Quantity 1,600 of each."),
      field("incoterm", "Incoterm", "FOB Mundra (INMUN)", 0.99, "Please quote FOB Mundra"),
      gap("drawing", "Drawing", "Bore tolerance on 6″ unclear"),
    ],
    checks: [
      { tone: "warn", text: "Confirm bore tolerance with the supplier before quoting" },
      { tone: "ok", text: "Rule pack Engineering → USA applies" },
    ],
    actions: [
      { key: "ask_supplier", kind: "message_draft", label: "Ask supplier about tolerance", purpose: "supplier_tolerance", done_text: "Question to Rajkot Forge drafted · waiting in Approvals" },
      { key: "drawing", kind: "link", label: "Open drawing", href: "/documents" },
    ],
  },
};

const STAGE_LABEL: Record<OrderRow["stage"], string> = {
  requirement: "Requirement",
  quotation_sent: "Quotation sent",
  po_received: "PO received",
  pi_issued: "PI issued",
};

const NEXT_PI: Record<string, string> = { "PO 4500-8812": "PI/26-27/089", "PO RS-2219": "PI/26-27/090" };

function summaryActions(r: OrderRow): OrderAction[] {
  const thread: OrderAction = { key: "thread", kind: "link", label: "Open thread", href: "/inbox" };
  switch (r.stage) {
    case "quotation_sent":
      return [{ key: "follow_up", kind: "message_draft", label: "Send follow-up", purpose: "quotation_follow_up", done_text: "Follow-up drafted · waiting in Approvals" }, thread];
    case "po_received":
      return [{ key: "pi", kind: "pi_draft", label: "Review and send PI", draft_ref: NEXT_PI[r.ref] ?? "PI/26-27/091" }, thread];
    case "pi_issued":
      return [{ key: "advance", kind: "message_draft", label: "Remind buyer about advance", purpose: "advance_reminder", done_text: "Reminder drafted · waiting in Approvals" }, thread];
    default:
      return [thread];
  }
}

const NEXT_STEP_TEXT: Record<string, string> = { quotation_sent: "Send follow-up", po_received: "Review and send PI", pi_issued: "Remind buyer about advance" };

export function detailFor(r: OrderRow): OrderDetail {
  const req = REQUIREMENTS[r.ref];
  if (req) {
    return {
      ...r,
      source: { label: "Original requirement", received_at: r.updated_at, message: req.message, attachment: req.attachment ?? null },
      analysis: { kind: "requirement", title: "AI analysis", fields: req.fields, quotation: QUOTES[r.ref as keyof typeof QUOTES] ?? null, checks: req.checks },
      actions: req.actions,
      drafts: [],
    };
  }
  const plain = (key: string, label: string, value: string): AnalysisField => ({ key, label, value, confidence: null, gap: false });
  return {
    ...r,
    source: {
      label: STAGE_LABEL[r.stage],
      received_at: r.updated_at,
      message: `Thread with ${r.customer} is linked. Purser can summarise it, compare it with the last order, or draft the next message.`,
      attachment: null,
    },
    analysis: {
      kind: "summary",
      title: "Order summary",
      fields: [
        plain("customer", "Customer", r.customer),
        plain("product", "Product", r.product),
        plain("quantity", "Quantity", `${Number(r.quantity.value).toLocaleString("en-US")} ${r.quantity.unit}`),
        plain("value", "Value", formatMoney(r.value, { decimals: 0 })),
        plain("status", "Status", r.status.label),
        plain("next_step", "Next step", NEXT_STEP_TEXT[r.stage] ?? "Not stated"),
      ],
      quotation: null,
      checks: [],
    },
    actions: summaryActions(r),
    drafts: [],
  };
}

export function ordersFixture(): OrderDetail[] {
  return RAW.map((r) => detailFor(row(r)));
}

export const winRateFixture: OrdersKpis["win_rate_90d"] = { pct: 38, previous_pct: 31 };
