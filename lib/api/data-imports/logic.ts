/**
 * Import wizard (IMX-02, ONB-04; backend `services/imports/*`): choose kind → upload → map columns (by hand
 * or suggested) → fix invalid rows → confirm → result. This module holds the kinds' columns, header synonyms
 * for the mapping proposal, CSV parsing for the client preview, and the per-row checks.
 */
import type { Schema } from "@/lib/api/core/typed";

export type ImportRecord = Schema<"ImportRead">;
/**
 * The kinds these screens import today. The backend also accepts price lists and open records (see `PLANNED_KINDS`,
 * not wired here yet). Known drift: `PLANNED_KINDS` says `open_realisation_entries` where the contract's
 * `ImportKind` says `open_realisations`; onboarding's message keys use the old name, so it is renamed with them.
 */
export type ImportKind = Extract<Schema<"ImportKind">, "parties" | "products" | "contacts" | "open_shipments">;
/** An import of one of those kinds (what the mock creates and stores). */
export type ImportRecordOfKind = ImportRecord & { kind: ImportKind };
export function isImportKind(kind: Schema<"ImportKind">): kind is ImportKind {
  return kind === "parties" || kind === "products" || kind === "contacts" || kind === "open_shipments";
}
export type ImportField = Schema<"ImportField">;
export type ImportStatus = Schema<"ImportStatus">;
export type ImportTemplate = Schema<"ImportTemplate">;
export type ImportTemplateField = Schema<"ImportTemplateField">;
export type ColumnProposal = Schema<"ColumnProposal">;
export type ColumnChoice = Schema<"ColumnChoice">;
export type ImportRow = Schema<"ImportRowRead">;
export type ImportRowStatus = Schema<"ImportRowStatus">;
export type RowError = Schema<"RowError">;
export type ImportSummary = Schema<"ImportSummary">;

export const KIND_LABELS: Record<ImportKind, string> = { parties: "Parties (buyers and suppliers)", products: "Products", contacts: "Contacts", open_shipments: "Open shipments" };

/** Kinds the inventory lists that the backend doesn't import yet (API_PLAN §14 "change"): shown as coming soon. */
export const PLANNED_KINDS = ["price_lists", "open_orders", "open_invoices", "open_realisation_entries", "open_lcs"] as const;
export const PLANNED_LABELS: Record<(typeof PLANNED_KINDS)[number], string> = { price_lists: "Price lists", open_orders: "Open orders", open_invoices: "Open invoices", open_realisation_entries: "Open realisation entries", open_lcs: "Open letters of credit" };

/** Labels for the fields of the kinds above (the backend's `ImportField` also lists the planned kinds' fields). */
export const FIELD_LABELS: Partial<Record<ImportField, string>> = {
  ignore: "Don't import",
  legal_name: "Legal name",
  display_name: "Short name",
  roles: "Type (customer, supplier…)",
  country: "Country",
  tax_id: "Tax id",
  email: "Email",
  website: "Website",
  phone: "Phone",
  whatsapp: "WhatsApp",
  contact_name: "Contact person",
  address_line1: "Address",
  address_line2: "Address line 2",
  city: "City",
  region: "State or region",
  postal_code: "Postal code",
  default_currency: "Currency",
  payment_terms_days: "Payment terms (days)",
  notes: "Notes",
  sku: "SKU / item code",
  name: "Product name",
  description: "Description",
  category: "Category",
  hs_code: "HS code",
  unit: "Unit",
  net_weight_per_unit: "Net weight per unit",
  weight_unit: "Weight unit",
  origin_country: "Country of origin",
  default_packing: "Packing",
  is_dg: "Dangerous goods",
  title: "Job title",
  is_primary: "Primary contact",
};

const fieldLabel = (field: ImportField): string => FIELD_LABELS[field] ?? field;
const f = (field: ImportField, example: string, required = false, note = ""): ImportTemplateField => ({ field, header: fieldLabel(field), example, required, note });

/** The kinds' columns (backend `imports/kinds.py`). */
export const TEMPLATES: Record<ImportKind, ImportTemplate> = {
  parties: {
    kind: "parties",
    ai_mapping: true,
    mapping_required: ["legal_name"],
    mapping_one_of: [],
    fields: [f("legal_name", "Example Buyer Synthetic GmbH", true), f("display_name", "Example Buyer"), f("roles", "Customer", false, "Customer, supplier, forwarder, CHA, bank, or several separated by commas"), f("country", "Germany", true, "Country name or ISO code"), f("tax_id", "DE000000000"), f("contact_name", "Anna Example"), f("email", "anna@buyer.example.com"), f("phone", "+49 30 12345678"), f("whatsapp", ""), f("website", "https://buyer.example.com"), f("address_line1", "Musterstrasse 1"), f("address_line2", ""), f("city", "Hamburg"), f("region", "Hamburg"), f("postal_code", "20095"), f("default_currency", "EUR"), f("payment_terms_days", "60"), f("notes", "Example row: replace it with your data")],
  },
  products: {
    kind: "products",
    ai_mapping: true,
    mapping_required: ["sku", "name"],
    mapping_one_of: [],
    fields: [f("sku", "EXAMPLE-SKU-1", true), f("name", "Example cumin seeds", true), f("description", "Machine cleaned, 99% purity"), f("category", "Food"), f("hs_code", "0909.31", false, "6 to 10 digits; dots allowed"), f("unit", "kg"), f("net_weight_per_unit", "1"), f("weight_unit", "kg"), f("origin_country", "India"), f("default_packing", "25 kg bags"), f("is_dg", "No", false, "Yes or No")],
  },
  open_shipments: {
    kind: "open_shipments",
    ai_mapping: false,
    mapping_required: ["shipment_number", "destination_country", "incoterm", "payment_method", "ops_state"],
    mapping_one_of: [["buyer", "buyer_tax_id"]],
    fields: [
      f("shipment_number", "SHP-001", true), f("trade_direction", "Export"), f("buyer", "Example Buyer Synthetic GmbH"),
      f("buyer_tax_id", ""), f("order_number", ""), f("mode", "Sea"), f("pol", "INNSA"), f("pod", "DEHAM"),
      f("origin_country", "India"), f("destination_country", "Germany", true), f("incoterm", "FOB", true),
      f("incoterm_place", "Nhava Sheva"), f("payment_method", "CAD", true), f("etd", ""), f("eta", ""),
      f("container_numbers", ""), f("bl_number", ""), f("ops_state", "Sailed", true), f("documents_state", "In progress"),
      f("money_state", "Invoiced"), f("regulatory_state", "Post shipment"), f("sku", ""), f("quantity", ""), f("unit", ""), f("notes", ""),
    ],
  },
  contacts: {
    kind: "contacts",
    ai_mapping: false,
    mapping_required: ["contact_name"],
    mapping_one_of: [["legal_name", "tax_id"]],
    fields: [f("legal_name", "Example Buyer Synthetic GmbH", false, "The party this person works for"), f("tax_id", ""), f("country", "Germany"), f("contact_name", "Max Example", true), f("title", "Purchasing manager"), f("email", "max@buyer.example.com"), f("phone", "+49 30 12345679"), f("whatsapp", ""), f("is_primary", "No"), f("notes", "")],
  },
};

/** Header synonyms (a subset of the backend's multilingual list) for the local proposal and tests. */
const SYNONYMS: Partial<Record<ImportField, string[]>> = {
  legal_name: ["company name", "company", "legal name", "party name", "customer name", "supplier name", "buyer name", "vendor name", "firm name", "business name", "registered name", "organisation", "organization", "razon social", "empresa", "raison sociale", "firmenname", "nome da empresa", "公司名称"],
  display_name: ["short name", "display name", "trading name", "trade name", "alias", "nombre comercial"],
  roles: ["type", "party type", "role", "roles", "relationship", "tipo"],
  country: ["country", "country name", "country code", "pais", "pays", "land", "国家"],
  tax_id: ["tax id", "tax no", "tax number", "vat", "vat no", "vat number", "gstin", "gst", "ein", "tin", "eori", "trn", "cnpj", "rfc", "nif", "税号"],
  email: ["email", "e mail", "email id", "email address", "mail", "correo", "courriel"],
  website: ["website", "web", "url", "site", "homepage"],
  phone: ["phone", "telephone", "tel", "mobile", "mobile no", "contact no", "phone number", "telefono", "telefon"],
  whatsapp: ["whatsapp", "whatsapp no", "whatsapp number", "wa number"],
  contact_name: ["contact person", "contact name", "attention", "attn", "person", "contacto", "ansprechpartner"],
  address_line1: ["address", "address 1", "address line 1", "street", "street address", "direccion", "adresse", "endereco"],
  address_line2: ["address 2", "address line 2", "address2"],
  city: ["city", "town", "ciudad", "ville", "stadt", "cidade"],
  region: ["state", "region", "province", "county", "estado"],
  postal_code: ["postal code", "pin code", "pincode", "zip", "zip code", "postcode", "cep", "plz"],
  default_currency: ["currency", "ccy", "moneda", "devise", "währung"],
  payment_terms_days: ["payment terms", "credit days", "terms days", "payment days"],
  notes: ["notes", "remarks", "comments", "note"],
  sku: ["sku", "item code", "product code", "code", "article no", "part no", "material code"],
  name: ["product name", "item name", "product", "item", "name", "description of goods"],
  description: ["description", "details", "specification", "spec"],
  category: ["category", "product category", "group"],
  hs_code: ["hs code", "hsn", "hsn code", "hs", "tariff code", "itc hs", "ncm", "schedule b"],
  unit: ["unit", "uom", "unit of measure"],
  net_weight_per_unit: ["net weight", "net wt", "weight per unit"],
  weight_unit: ["weight unit", "wt unit"],
  origin_country: ["country of origin", "origin", "made in"],
  default_packing: ["packing", "packaging", "pack"],
  is_dg: ["dg", "dangerous goods", "hazardous", "haz"],
  title: ["title", "designation", "job title", "position"],
  is_primary: ["primary", "primary contact", "main contact"],
};

/** Lowercase, accents and punctuation dropped, spaces collapsed (backend `normalize_header`). */
export function normaliseHeader(h: string): string {
  return h
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[_\-./()#:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Propose a field per column: exact synonym (confident), else a value shape (email, URL, HS code), else none. */
export function proposeMapping(headers: readonly string[], kind: ImportKind, sample: readonly (readonly (string | null)[])[] = []): ColumnProposal[] {
  const allowed = new Set(TEMPLATES[kind].fields.map((x) => x.field));
  const used = new Set<ImportField>();
  return headers.map((header, column) => {
    const n = normaliseHeader(header);
    // "GSTIN / VAT", "Phone or Mobile": try each alternative too.
    const names = [n, ...header.split(/\/|\|| or /i).map(normaliseHeader).filter((x) => x && x !== n)];
    const examples = sample.map((r) => r[column] ?? "").filter(Boolean).slice(0, 3) as string[];
    const hits = (Object.entries(SYNONYMS) as [ImportField, string[]][]).filter(([field, syns]) => allowed.has(field) && names.some((x) => syns.includes(x))).map(([field]) => field);
    let field: ImportField | null = TEMPLATES[kind].fields.find((f) => !used.has(f.field) && normaliseHeader(f.header) === n)?.field ?? hits.find((h) => !used.has(h)) ?? null;
    let source: ColumnProposal["source"] = field ? "synonym" : "none";
    let confidence = field ? 0.98 : 0;
    if (!field && examples.length) {
      const all = (re: RegExp) => examples.every((v) => re.test(v));
      const guess: ImportField | null = all(/^[^\s@]+@[^\s@]+\.[^\s@]+$/) ? "email" : all(/^https?:\/\//i) ? "website" : all(/^\d{4}(\.?\d{2}){1,3}$/) ? "hs_code" : all(/^\+?[\d\s()-]{7,}$/) ? "phone" : null;
      if (guess && allowed.has(guess) && !used.has(guess)) {
        field = guess;
        source = "values";
        confidence = 0.8;
      }
    }
    if (field) used.add(field);
    return { column, header, field, source, confidence, ambiguous: hits.length > 1, alternatives: hits.slice(1), examples, note: null, model: null, prompt_version: null };
  });
}

/** Null when the mapping covers the kind's required columns (backend `missing_required` / `missing_one_of`). */
export function mappingProblem(kind: ImportKind, columns: readonly ColumnChoice[]): string | null {
  const t = TEMPLATES[kind];
  const mapped = new Set<ImportField>(columns.map((c) => c.field).filter((x) => x !== "ignore"));
  const missing = t.mapping_required.filter((x) => !mapped.has(x));
  if (missing.length) return `Map a column to ${missing.map(fieldLabel).join(", ")} before importing.`;
  for (const group of t.mapping_one_of) if (!group.some((x) => mapped.has(x))) return `Map a column to one of ${group.map(fieldLabel).join(", ")} before importing.`;
  const dup = [...mapped].find((x) => columns.filter((c) => c.field === x).length > 1);
  if (dup) return `Two columns are mapped to ${fieldLabel(dup)}.`;
  return null;
}

/** The mapping the screen starts from: the proposal's fields, unmatched columns ignored. */
export function choicesFrom(proposal: readonly ColumnProposal[]): ColumnChoice[] {
  return proposal.map((p) => ({ column: p.column, field: p.field ?? "ignore" }));
}

/** RFC 4180 CSV (quotes, doubled quotes, CRLF), for the upload preview and the mock. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const COUNTRY_NAMES: Record<string, string> = { germany: "DE", deutschland: "DE", india: "IN", "united arab emirates": "AE", uae: "AE", brazil: "BR", brasil: "BR", kenya: "KE", vietnam: "VN", "viet nam": "VN", "united states": "US", usa: "US", "united kingdom": "GB", uk: "GB", netherlands: "NL", france: "FR", spain: "ES", italy: "IT", china: "CN", japan: "JP", mexico: "MX", "south africa": "ZA", nigeria: "NG", egypt: "EG", turkey: "TR", "saudi arabia": "SA" };

/** "Germany" / "de" / "DEU"-less names → ISO alpha-2, or null. */
export function countryCode(v: string): string | null {
  const t = v.trim();
  if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase();
  return COUNTRY_NAMES[t.toLowerCase()] ?? null;
}

const err = (field: ImportField | null, code: string, message: string): RowError => ({ field, code, message, column: null });

/** Per-row validation for a kind's values (subset of the backend's `values.py`). */
export function validateRow(kind: ImportKind, values: Record<string, string>): RowError[] {
  const v = (k: ImportField) => (values[k] ?? "").trim();
  const out: RowError[] = [];
  for (const field of TEMPLATES[kind].fields.filter((x) => x.required).map((x) => x.field)) if (!v(field)) out.push(err(field, "required", `${fieldLabel(field)} is required.`));
  if (kind === "open_shipments" && !v("buyer") && !v("buyer_tax_id")) out.push(err(null, "buyer_required", "Give the buyer name or tax ID."));
  if (kind === "contacts" && !v("legal_name") && !v("tax_id")) out.push(err(null, "party_required", "Give the company name or tax id of the party this contact belongs to."));
  if (v("country") && !countryCode(v("country"))) out.push(err("country", "country_unknown", `We don't recognise the country "${v("country")}".`));
  if (v("origin_country") && !countryCode(v("origin_country"))) out.push(err("origin_country", "country_unknown", `We don't recognise the country "${v("origin_country")}".`));
  if (v("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v("email"))) out.push(err("email", "contact.email_invalid", "This email address isn't valid."));
  if (v("hs_code") && !/^\d{6,10}$/.test(v("hs_code").replace(/[.\s]/g, ""))) out.push(err("hs_code", "hs_invalid", "An HS code has 6 to 10 digits."));
  if (v("default_currency") && !/^[A-Za-z]{3}$/.test(v("default_currency"))) out.push(err("default_currency", "currency_invalid", "Use a 3-letter currency code like USD."));
  if (v("payment_terms_days") && !/^\d{1,3}$/.test(v("payment_terms_days"))) out.push(err("payment_terms_days", "days_invalid", "Enter the number of days, like 60."));
  if (v("is_dg") && !/^(yes|no|y|n|true|false|1|0)$/i.test(v("is_dg"))) out.push(err("is_dg", "bool_invalid", "Write Yes or No."));
  if (v("roles") && !v("roles").split(/[,;/]/).every((r) => /^(customer|buyer|supplier|vendor|forwarder|cha|broker|bank|carrier|other)$/i.test(r.trim()))) out.push(err("roles", "role_unknown", "Use customer, supplier, forwarder, CHA, bank or carrier."));
  return out;
}

/** The wizard's step for an import's status. */
export function wizardStep(status: ImportStatus): "map" | "fix" | "done" | "failed" {
  return status === "mapping_proposed" ? "map" : status === "validated" ? "fix" : status === "completed" ? "done" : "failed";
}

/**
 * What a past import's row offers: reopen it, import its failed rows again, or nothing. An unfinished import of a
 * kind these screens don't offer yet (e.g. price lists, started through the API) is `unavailable`, never reopened.
 */
export function importRowAction(i: Pick<ImportRecord, "kind" | "status" | "summary">): "continue" | "import_again" | "unavailable" | null {
  const step = wizardStep(i.status);
  const open = step === "map" || step === "fix";
  if (!isImportKind(i.kind)) return open ? "unavailable" : null;
  if (open) return "continue";
  return step === "done" && (i.summary.invalid ?? 0) > 0 ? "import_again" : null;
}

/** "18 ready, 3 to fix, 2 already exist" (backend `validated_summary`). */
export function summaryText(s: ImportSummary, status: ImportStatus): string {
  return status === "completed" ? `${s.created ?? 0} imported, ${s.invalid ?? 0} to fix, ${s.duplicate ?? 0} already exist` : `${s.valid ?? 0} rows ready, ${s.invalid ?? 0} to fix, ${s.duplicate ?? 0} already exist`;
}

export function canConfirm(i: Pick<ImportRecord, "status" | "summary">): boolean {
  return i.status === "validated" && (i.summary.valid ?? 0) > 0;
}
