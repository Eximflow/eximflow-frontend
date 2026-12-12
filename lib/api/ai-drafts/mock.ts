/**
 * Mock adapters for the three real draft operations (`list_ai_draft_kinds`, `create_ai_draft`,
 * `record_ai_draft_outcome`): synthetic, backend-shaped data and the backend's 403/404/409/422 rules.
 */
import { defineMockOp, type OpResult } from "@/lib/api/core/ops";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import { requireAi, requirePermission, validationError } from "@/lib/api/ai-admin/mock-gates";
import { newUuid } from "@/lib/api/ai-admin/ids";
import { isFilledValue } from "./paths";

type Kind = "quotation" | "party" | "contact" | "message" | "sales_order" | "purchase_order";

type Field = OpResult<"create_ai_draft">["fields"][number];
type Missing = OpResult<"create_ai_draft">["missing"][number];
type Evidence = Field["evidence"][number];

const KINDS: OpResult<"list_ai_draft_kinds"> = [
  {
    kind: "quotation",
    label: "Quotation",
    fields: [
      { path: "customer_id", label: "Customer" },
      { path: "requirement_id", label: "Enquiry" },
      { path: "currency", label: "Currency" },
      { path: "incoterm", label: "Incoterm" },
      { path: "incoterm_place", label: "Named place" },
      { path: "valid_until", label: "Valid until" },
      { path: "payment_terms", label: "Payment terms" },
      { path: "lines.*.product_id", label: "Product" },
      { path: "lines.*.description", label: "Description" },
      { path: "lines.*.quantity", label: "Quantity" },
      { path: "lines.*.unit", label: "Unit" },
      { path: "lines.*.packing", label: "Packing" },
      { path: "lines.*.unit_price", label: "Unit price" },
      { path: "lines.*.price_source", label: "Price source" },
      { path: "lines.*.price_source_ref", label: "Price source reference" },
    ],
  },
  {
    kind: "party",
    label: "Party",
    fields: [
      { path: "legal_name", label: "Legal name" },
      { path: "display_name", label: "Display name" },
      { path: "country", label: "Country" },
      { path: "website", label: "Website" },
      { path: "tax_ids.*.type", label: "Registration type" },
      { path: "tax_ids.*.value", label: "Registration number" },
      { path: "email_domains.*", label: "Email domain" },
    ],
  },
  {
    kind: "contact",
    label: "Contact",
    fields: [
      { path: "name", label: "Name" },
      { path: "title", label: "Title" },
      { path: "email", label: "Email" },
      { path: "phone", label: "Phone" },
      { path: "whatsapp", label: "WhatsApp" },
    ],
  },
  {
    kind: "message",
    label: "Message",
    fields: [
      { path: "subject", label: "Subject" },
      { path: "body", label: "Message" },
    ],
  },
  // --- 259 sales_order, purchase_order
  {
    kind: "sales_order",
    label: "Sales order",
    fields: [
      { path: "customer_id", label: "Customer" },
      { path: "customer_po_number", label: "Buyer PO number" },
      { path: "customer_po_date", label: "Buyer PO date" },
      { path: "latest_ship_date", label: "Latest ship date" },
      { path: "currency", label: "Currency" },
      { path: "incoterm", label: "Incoterm" },
      { path: "incoterm_place", label: "Named place" },
      { path: "payment_terms", label: "Payment terms" },
      { path: "lines.*.product_id", label: "Product" },
      { path: "lines.*.description", label: "Description" },
      { path: "lines.*.quantity", label: "Quantity" },
      { path: "lines.*.unit", label: "Unit" },
      { path: "lines.*.packing", label: "Packing" },
      { path: "lines.*.unit_price", label: "Unit price" },
    ],
  },
  {
    kind: "purchase_order",
    label: "Purchase order",
    fields: [
      { path: "supplier_id", label: "Supplier" },
      { path: "sales_order_id", label: "Sales order" },
      { path: "order_date", label: "Order date" },
      { path: "cargo_ready_date", label: "Cargo ready" },
      { path: "currency", label: "Currency" },
      { path: "incoterm", label: "Incoterm" },
      { path: "incoterm_place", label: "Named place" },
      { path: "payment_terms", label: "Payment terms" },
      { path: "lines.*.product_id", label: "Product" },
      { path: "lines.*.description", label: "Description" },
      { path: "lines.*.quantity", label: "Quantity" },
      { path: "lines.*.unit", label: "Unit" },
      { path: "lines.*.packing", label: "Packing" },
      { path: "lines.*.unit_price", label: "Unit price" },
    ],
  },
  // --- end 259
];

type Src = { label: string; make: (quote: string) => Omit<Evidence, "verified"> };

const f = (path: string, label: string, value: string, confidence: number, quote: string, extra: Partial<Field> = {}): Omit<Field, "evidence"> & { quote: string } => ({ path, label, value, confidence, quote, display: null, reasoning: null, from_source: false, ...extra });

const FIXTURES: Record<Kind, { fields: ReturnType<typeof f>[]; missing: Missing[] }> = {
  quotation: {
    fields: [
      f("incoterm_place", "Named place", "Hamburg", 0.95, "please quote CIF Hamburg"),
      f("valid_until", "Valid until", new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10), 0.9, "valid for 14 days"),
      f("payment_terms", "Payment terms", "30% advance, balance against documents", 0.82, "30% advance, balance against documents"),
      f("lines.0.description", "Description", "Guar gum powder", 0.96, "Guar gum powder, 200 mesh"),
      f("lines.0.quantity", "Quantity", "18.400", 0.93, "approx. 18.4 MT net", { display: "18.400 MT" }),
      f("lines.0.unit", "Unit", "MT", 0.95, "approx. 18.4 MT net"),
    ],
    missing: [{ path: "lines.0.unit_price", label: "Unit price", reason: "no_list_price" }],
  },
  party: {
    fields: [
      f("legal_name", "Legal name", "Harborline Imports Inc.", 0.97, "Harborline Imports Inc. · Long Beach, CA"),
      f("country", "Country", "US", 0.95, "Long Beach, CA 90802", { display: "United States" }),
      f("website", "Website", "harborline.example", 0.88, "www.harborline.example"),
      f("tax_ids.0.type", "Registration type", "EIN", 0.86, "EIN 84-2219031"),
      f("tax_ids.0.value", "Registration number", "84-2219031", 0.86, "EIN 84-2219031"),
      f("email_domains.0", "Email domain", "harborline.example", 0.98, "dana@harborline.example"),
    ],
    missing: [{ path: "display_name", label: "Display name", reason: "not_stated" }],
  },
  contact: {
    fields: [
      f("name", "Name", "Dana Whitfield", 0.98, "Dana Whitfield"),
      f("title", "Title", "Purchasing manager", 0.9, "Purchasing manager"),
      f("email", "Email", "dana@harborline.example", 0.99, "dana@harborline.example"),
      f("phone", "Phone", "+1 562 555 0147", 0.87, "T +1 562 555 0147"),
    ],
    missing: [{ path: "whatsapp", label: "WhatsApp", reason: "not_stated" }],
  },
  message: {
    fields: [
      f("subject", "Subject", "Shipment SH-26-0412: documents attached", 0.9, "documents for shipment SH-26-0412"),
      f("body", "Message", "Dear Dana,\n\nPlease find the shipping documents for SH-26-0412 attached. The vessel departs on the date in the booking confirmation.\n\nKind regards", 0.92, "documents for shipment SH-26-0412"),
    ],
    missing: [],
  },
  // --- 259 sales_order, purchase_order (synthetic; a price is never read from the source text)
  sales_order: {
    fields: [
      f("customer_po_number", "Buyer PO number", "PO-4471-26", 0.97, "Purchase Order No. PO-4471-26"),
      f("customer_po_date", "Buyer PO date", new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10), 0.93, "dated 5 days ago"),
    ],
    missing: [],
  },
  purchase_order: {
    fields: [
      f("cargo_ready_date", "Cargo ready", new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10), 0.9, "ready in 30 days"),
      f("incoterm", "Incoterm", "FOB", 0.94, "FOB Kandla"),
      f("incoterm_place", "Named place", "Kandla", 0.94, "FOB Kandla"),
      f("payment_terms", "Payment terms", "30 days from invoice", 0.85, "30 days"),
      f("lines.0.description", "Description", "Sorbitol 70%, 250 kg drums", 0.95, "Sorbitol 70% 18,000 KGM in 250 kg drums"),
      f("lines.0.quantity", "Quantity", "18000", 0.96, "18,000 KGM", { display: "18,000 KGM" }),
      f("lines.0.unit", "Unit", "KGM", 0.95, "18,000 KGM"),
      f("lines.0.packing", "Packing", "250 kg drum", 0.92, "250 kg drums"),
    ],
    missing: [
      { path: "supplier_id", label: "Supplier", reason: "supplier_required" },
      { path: "lines.0.product_id", label: "Product", reason: "no_catalogue_match" },
      { path: "lines.0.unit_price", label: "Unit price", reason: "no_cost_price" },
    ],
  },
  // --- end 259
};

interface Offered {
  count: number;
  decided: boolean;
}
const drafts = new Map<string, Offered>();
const outcomes: { draft_id: string; status: "saved" | "discarded"; kept: string[]; changed: string[] }[] = [];

/** Outcomes the mock has accepted (tests). */
export function mockDraftOutcomes() {
  return outcomes.map((o) => ({ ...o }));
}

/** Forget every draft and put the three handlers back (a test may have replaced one). */
export function resetDraftMock(): void {
  drafts.clear();
  outcomes.length = 0;
  if (registered) defineHandlers();
}

function filled(obj: unknown, path: string): boolean {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined || typeof cur !== "object") return false;
    cur = (cur as Record<string, unknown>)[part];
  }
  return isFilledValue(cur);
}

const SUBJECTS = new Set(["requirement", "document", "party", "quotation"]);
// --- 259 per-kind subjects (the backend's _KIND_SUBJECTS): a sales_order draft starts from a quotation, a purchase_order draft from a sales order
const KIND_SUBJECTS: Partial<Record<Kind, Set<string>>> = { sales_order: new Set(["quotation", "party", "document"]), purchase_order: new Set(["sales_order", "party", "document"]) };
// --- end 259


let registered = false;
export function registerDraftMocks(): void {
  if (registered) return;
  registered = true;
  defineHandlers();
}

function defineHandlers(): void {
  defineMockOp("list_ai_draft_kinds", () => {
    requirePermission("trade:write");
    return mockResponse(KINDS);
  });

  defineMockOp("create_ai_draft", async ({ body }) => {
    requirePermission("trade:write");
    requireAi("form_drafts");
    const b = body!;
    if (b.subject && b.kind !== "message" && !(KIND_SUBJECTS[b.kind as Kind] ?? SUBJECTS).has(b.subject.type)) throw mockError(422, "This kind of record can't be a draft source.", { code: "draft_subject_unsupported" }, "Unprocessable");
    const s = b.source;
    const given = s ? [s.message_id, s.document_id, s.text].filter((x) => x !== undefined && x !== null).length : 0;
    if (s && given !== 1) throw validationError({ source: "Give exactly one of message_id, document_id or text." });
    if (s?.text !== undefined && s.text !== null && (s.text.length < 1 || s.text.length > 20000)) throw validationError({ "source.text": "Text must be 1 to 20000 characters." });
    if (!s && b.subject?.type !== "requirement") throw mockError(422, "Choose what to draft from: an enquiry, a document or pasted text.", { code: "draft_source_required" }, "Unprocessable");
    const current = b.current ?? {};
    if (Object.keys(current).length > 200) throw validationError({ current: "At most 200 keys." });
    const src: Src = s?.document_id
      ? { label: "Uploaded document", make: (quote) => ({ kind: "document", document_id: s.document_id, page: 1, quote, source_label: "Uploaded document" }) }
      : s?.message_id
        ? { label: "Email", make: (quote) => ({ kind: "message", message_id: s.message_id, quote, source_label: "Email" }) }
        : s
          ? { label: "Pasted text", make: (quote) => ({ kind: "text", quote, source_label: "Pasted text" }) }
          : { label: "Enquiry", make: (quote) => ({ kind: "record", record_type: "requirement", record_id: b.subject!.id, quote, source_label: "Enquiry" }) };
    // The mock drafts the kinds it lists.
    if (!(b.kind in FIXTURES)) throw mockError(422, "This kind of record can't be drafted yet.", { code: "draft_kind_unsupported" }, "Unprocessable");
    const fx = FIXTURES[b.kind as Kind];
    // A message is email only (no subject on WhatsApp). When the source asks for a price the backend drops the whole
    // text (`unsupported_fact`): the mock does the same when the pasted text says "price".
    const whatsapp = b.kind === "message" && current.channel === "whatsapp";
    const unsupported = b.kind === "message" && /price/i.test(s?.text ?? "");
    const fields: Field[] = fx.fields
      .filter((x) => !filled(current, x.path) && !(whatsapp && x.path === "subject") && !(unsupported && x.path === "body"))
      .map(({ quote, ...rest }) => ({ ...rest, evidence: [{ ...src.make(quote), verified: true }] }));
    const missing = [...fx.missing.filter((m) => !filled(current, m.path)), ...(unsupported && !filled(current, "body") ? [{ path: "body", label: "Message", reason: "unsupported_fact" as const }] : [])];
    const id = newUuid();
    drafts.set(id, { count: fields.length, decided: false });
    return mockResponse({ draft_id: id, kind: b.kind, fields, missing, run: { id: newUuid(), model: "eximflow-drafts", prompt_version: `${b.kind}@1` } });
  });

  defineMockOp("record_ai_draft_outcome", ({ path, body }) => {
    requirePermission("trade:write");
    const id = path!.draft_id;
    const d = drafts.get(id);
    if (!d) throw mockError(404, "That draft was not found.", { code: "ai_draft_not_found" }, "Not found");
    if (d.decided) throw mockError(409, "This draft already has an outcome.", { code: "draft_already_decided" }, "Conflict");
    const kept = body?.kept ?? [];
    const changed = body?.changed ?? [];
    const all = [...kept, ...changed];
    const bad = body?.status === "discarded" ? all.length > 0 : new Set(all).size !== all.length || all.length > d.count;
    if (bad) throw mockError(422, "That outcome doesn't match the draft.", { code: "draft_outcome_invalid" }, "Unprocessable");
    d.decided = true;
    outcomes.push({ draft_id: id, status: body!.status, kept: [...kept], changed: [...changed] });
    return undefined as OpResult<"record_ai_draft_outcome">;
  });
}
