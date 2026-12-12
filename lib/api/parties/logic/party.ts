/**
 * Party master data: form validation (mirrors PartyCreate/PartyUpdate), list helpers (search, board groups),
 * duplicate detection for "New party" and Merge (PTY-02, PTY-09), and mappers from API shapes to the view
 * models the list, record header and overview use.
 */
import { compareDecimal, isPositive, sumMoney } from "./decimal";
import { validateTaxIds, type TaxIdIssue } from "./tax-ids";
import type { Money } from "@/lib/api/core/types";
import type { Party, PartyCreate, PartyGroupBy, PartyRole, PartySummary, PartyUpdate, TaxId } from "../types";

export const PARTY_ROLES: readonly PartyRole[] = [
  "customer",
  "supplier",
  "shipping_line",
  "freight_forwarder",
  "customs_broker",
  "certifying_body",
  "inspection_agency",
  "bank",
  "insurer",
  "notify_party",
  "consignee",
  "trucker",
  "other",
  "agent",
];

/** The role of a sales representative: the party commission agreements belong to (the contract's `agent`). */
export const REPRESENTATIVE_ROLE: PartyRole = "agent";

/** Roles you trade with (orders, invoices, receivables); the others provide services on shipments. */
export const TRADE_ROLES: ReadonlySet<PartyRole> = new Set(["customer", "supplier", "consignee", "notify_party"]);

export function isCustomer(p: Pick<Party, "roles">): boolean {
  return p.roles.includes("customer");
}

/** Document rules (PTY-03f) are kept for customers. */
export function canHaveDocumentRules(p: Pick<Party, "roles">): boolean {
  return isCustomer(p);
}

/** The name people use: display name if set, else the legal name. */
export function partyName(p: Pick<Party, "legal_name" | "display_name">): string {
  return p.display_name?.trim() || p.legal_name;
}

export type PartyStatus = "active" | "inactive" | "archived";
export function partyStatus(p: Pick<Party, "is_active" | "archived_at">): PartyStatus {
  if (p.archived_at) return "archived";
  return p.is_active ? "active" : "inactive";
}

/* ---------------- validation ---------------- */

export type PartyIssueCode =
  | "legal_name_required"
  | "legal_name_too_long"
  | "roles_required"
  | "country_required"
  | "currency_invalid"
  | "credit_limit_pair"
  | "credit_limit_positive"
  | "payment_terms_range"
  | "email_domain_invalid"
  | "website_invalid"
  | "language_invalid"
  | "too_many_tax_ids"
  | "too_many_email_domains";

export interface PartyIssue {
  field: string;
  code: PartyIssueCode | TaxIdIssue["code"];
  params?: Record<string, string>;
}

const DOMAIN = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** "@Rhein-Chemie.de " → "rhein-chemie.de"; an email gives its domain. */
export function normalizeEmailDomain(raw: string): string {
  const v = raw.trim().toLowerCase();
  const at = v.lastIndexOf("@");
  return (at >= 0 ? v.slice(at + 1) : v).replace(/^www\./, "").replace(/\.$/, "");
}

const CONTACT_EMAIL = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;
const CONTACT_PHONE = /^\+[1-9]\d{6,14}$/;

/** Public mail providers (mirror of the backend's FREE_MAIL_DOMAINS, app/services/intake/screening.py). An address there says
 * nothing about the company, and the backend routes inbound mail to the earliest party owning a domain, so never prefill one. */
export const FREE_MAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com", "aol.com",
  "proton.me", "protonmail.com", "gmx.de", "gmx.net", "web.de", "yandex.ru", "mail.ru", "qq.com", "163.com", "126.com", "rediffmail.com", "zoho.com", "naver.com",
]);

/** The company domain of an email address, or "" when it is not an address or the domain is a public mail provider. */
export function companyEmailDomain(email: string): string {
  const v = email.trim();
  if (!CONTACT_EMAIL.test(v)) return "";
  const domain = normalizeEmailDomain(v);
  return FREE_MAIL_DOMAINS.has(domain) ? "" : domain;
}

/** A lead's email and phone as contact fields: each is kept only when the backend would accept it (E.164 phone; `00` and
 * separators are tidied first). `dropped` is true when something was given but not usable. */
export function contactFromLead(emailRaw: string | null | undefined, phoneRaw: string | null | undefined): { email: string | null; phone: string | null; dropped: boolean } {
  const e = (emailRaw ?? "").trim().toLowerCase();
  const ph = (phoneRaw ?? "").trim().replace(/[\s().-]/g, "").replace(/^00/, "+");
  const email = CONTACT_EMAIL.test(e) ? e : null;
  const phone = CONTACT_PHONE.test(ph) ? ph : null;
  return { email, phone, dropped: (!!e && !email) || (!!ph && !phone) };
}

/** "rhein-chemie.example" → "https://rhein-chemie.example"; null when it can't be a URL. */
export function normalizeWebsite(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    return u.hostname.includes(".") ? withScheme.replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

/**
 * Validate a party form. `create` checks the required fields; an update checks only what it sends (but a country
 * change re-checks the tax ids, which the caller passes as the party's current list when the form didn't touch them).
 */
export function validateParty(input: PartyCreate | PartyUpdate, mode: "create" | "update", current?: Pick<Party, "country" | "tax_ids">): { value: PartyCreate | PartyUpdate; issues: PartyIssue[]; warnings: PartyIssue[] } {
  const issues: PartyIssue[] = [];
  const warnings: PartyIssue[] = [];
  const out: Record<string, unknown> = { ...input };
  const has = (k: string) => mode === "create" || k in input;

  if (has("legal_name")) {
    const name = (input.legal_name ?? "").trim();
    if (!name) issues.push({ field: "legal_name", code: "legal_name_required" });
    else if (name.length > 300) issues.push({ field: "legal_name", code: "legal_name_too_long" });
    out.legal_name = name;
  }
  if (has("roles")) {
    const roles = [...new Set(input.roles ?? [])];
    if (roles.length === 0) issues.push({ field: "roles", code: "roles_required" });
    out.roles = roles;
  }
  if (has("country")) {
    const c = (input.country ?? "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(c)) issues.push({ field: "country", code: "country_required" });
    out.country = c;
  }
  for (const f of ["default_currency", "credit_limit_currency"] as const) {
    const v = input[f];
    if (v) {
      if (!/^[A-Z]{3}$/.test(v.toUpperCase())) issues.push({ field: f, code: "currency_invalid" });
      out[f] = v.toUpperCase();
    }
  }
  const touchesLimit = "credit_limit_amount" in input || "credit_limit_currency" in input;
  if (touchesLimit) {
    const amount = input.credit_limit_amount;
    const currency = input.credit_limit_currency;
    if ((amount === null || amount === undefined || amount === "") !== !currency) issues.push({ field: "credit_limit_amount", code: "credit_limit_pair" });
    else if (amount !== null && amount !== undefined && amount !== "" && !isPositive(String(amount))) issues.push({ field: "credit_limit_amount", code: "credit_limit_positive" });
    else if (amount !== null && amount !== undefined && amount !== "") out.credit_limit_amount = String(amount);
  }
  if (input.payment_terms_days !== undefined && input.payment_terms_days !== null) {
    const d = input.payment_terms_days;
    if (!Number.isInteger(d) || d < 0 || d > 365) issues.push({ field: "payment_terms_days", code: "payment_terms_range" });
  }
  if (input.email_domains) {
    const domains = [...new Set(input.email_domains.map(normalizeEmailDomain).filter(Boolean))];
    domains.forEach((d) => {
      if (!DOMAIN.test(d)) issues.push({ field: "email_domains", code: "email_domain_invalid", params: { domain: d } });
    });
    if (domains.length > 20) issues.push({ field: "email_domains", code: "too_many_email_domains" });
    out.email_domains = domains;
  }
  if (input.website) {
    const w = normalizeWebsite(input.website);
    if (!w) issues.push({ field: "website", code: "website_invalid" });
    else out.website = w;
  }
  if (input.language && !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(input.language)) issues.push({ field: "language", code: "language_invalid" });

  const country = (out.country as string | undefined) || current?.country;
  const taxIds = input.tax_ids ?? (has("country") && current ? current.tax_ids : undefined);
  if (taxIds && country) {
    if (taxIds.length > 10) issues.push({ field: "tax_ids", code: "too_many_tax_ids" });
    const r = validateTaxIds(country, taxIds);
    r.issues.forEach((i) => issues.push({ field: `tax_ids.${i.index}.${i.field}`, code: i.code, params: i.params }));
    r.warnings.forEach((i) => warnings.push({ field: `tax_ids.${i.index}.${i.field}`, code: i.code, params: i.params }));
    if (r.ok) out.tax_ids = r.taxIds;
  }
  return { value: out as PartyCreate | PartyUpdate, issues, warnings };
}

export const PARTY_ISSUE_TEXT: Record<PartyIssueCode, string> = {
  legal_name_required: "Enter the legal name.",
  legal_name_too_long: "The legal name can have up to 300 characters.",
  roles_required: "Choose at least one role.",
  country_required: "Choose the country.",
  currency_invalid: "Choose a currency.",
  credit_limit_pair: "Set the credit limit amount and its currency together.",
  credit_limit_positive: "The credit limit must be more than zero.",
  payment_terms_range: "Payment terms are 0 to 365 days.",
  email_domain_invalid: "This isn't an email domain.",
  website_invalid: "This isn't a website address.",
  language_invalid: "Choose a language.",
  too_many_tax_ids: "A party can have up to 10 registrations.",
  too_many_email_domains: "A party can have up to 20 email domains.",
};

/* ---------------- list, search, board ---------------- */

/** The backend's search: legal name, display name, tax id values and email domains (case-insensitive substring). */
export function matchesQuery(p: Pick<Party, "legal_name" | "display_name" | "tax_ids" | "email_domains">, q: string | null | undefined): boolean {
  const s = (q ?? "").trim().toLowerCase();
  if (!s) return true;
  const hay = [p.legal_name, p.display_name ?? "", ...p.tax_ids.map((t) => t.value), ...p.email_domains].join(" ").toLowerCase();
  const compact = s.replace(/[\s\-./]/g, "");
  return hay.includes(s) || (compact.length >= 4 && hay.replace(/[\s\-./]/g, "").includes(compact));
}

/** List order: legal name, then id (the backend's cursor order). */
export function comparePartiesByName(a: Pick<Party, "legal_name" | "id">, b: Pick<Party, "legal_name" | "id">): number {
  return a.legal_name.localeCompare(b.legal_name, "en", { sensitivity: "base" }) || a.id.localeCompare(b.id);
}

/** Group keys a party falls in for a board (a party with two roles shows in both role columns). */
export function groupKeys(p: Pick<Party, "roles" | "country" | "is_active">, by: PartyGroupBy): string[] {
  if (by === "role") return p.roles;
  if (by === "country") return [p.country];
  return [p.is_active ? "active" : "inactive"];
}

/** The backend's group label: "Freight forwarder", country name for countries (caller localises), "Active". */
export function groupLabel(by: PartyGroupBy, key: string, countryName: (code: string) => string = (c) => c): string {
  if (by === "country") return countryName(key);
  const s = key.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/* ---------------- duplicates (PTY-02 warning, PTY-09 merge) ---------------- */

const LEGAL_SUFFIXES = /\b(gmbh|ag|kg|bv|nv|sa|sas|sarl|srl|spa|sl|ltd|limited|llc|inc|corp|corporation|co|company|plc|pte|pvt|private|llp|fze|fzco|jsc|oy|ab|as|kk|pt|tbk|sdn|bhd|ltda|eireli|sab|cv|de|the|and|&)\b/g;

/** Comparable form of a company name: lower-case, accents and legal suffixes dropped, punctuation removed. */
export function nameKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.,'’"()\-/]/g, " ")
    .replace(LEGAL_SUFFIXES, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type DuplicateReason = "same_tax_id" | "same_name" | "similar_name" | "same_email_domain";
export interface DuplicateMatch<P> {
  party: P;
  reasons: DuplicateReason[];
  /** 0–100; ≥ 80 is shown as "Probably the same party". */
  score: number;
}

function bigrams(s: string): Set<string> {
  const t = s.replace(/\s/g, "");
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

/** Dice coefficient of character bigrams (0–1). */
export function nameSimilarity(a: string, b: string): number {
  const x = bigrams(nameKey(a));
  const y = bigrams(nameKey(b));
  if (x.size === 0 || y.size === 0) return nameKey(a) === nameKey(b) ? 1 : 0;
  let common = 0;
  x.forEach((g) => y.has(g) && common++);
  return (2 * common) / (x.size + y.size);
}

/** Parties that look like `candidate` (same tax id, same or similar name in the same country, shared email domain). */
export function findDuplicates<P extends Pick<Party, "id" | "legal_name" | "display_name" | "country" | "email_domains" | "archived_at"> & { tax_ids: readonly TaxId[] }>(
  candidate: Pick<Party, "legal_name" | "country" | "email_domains"> & { tax_ids: readonly TaxId[]; id?: string },
  parties: readonly P[],
): DuplicateMatch<P>[] {
  const ids = new Set(candidate.tax_ids.map((t) => `${t.type}:${t.value}`.toUpperCase()));
  const domains = new Set(candidate.email_domains.map(normalizeEmailDomain));
  const key = nameKey(candidate.legal_name);
  const out: DuplicateMatch<P>[] = [];
  for (const p of parties) {
    if (p.id === candidate.id || p.archived_at) continue;
    const reasons: DuplicateReason[] = [];
    let score = 0;
    if (p.tax_ids.some((t) => ids.has(`${t.type}:${t.value}`.toUpperCase()))) {
      reasons.push("same_tax_id");
      score = Math.max(score, 100);
    }
    const sameCountry = p.country === candidate.country;
    if (key && nameKey(p.legal_name) === key) {
      reasons.push("same_name");
      score = Math.max(score, sameCountry ? 90 : 60);
    } else {
      const sim = Math.max(nameSimilarity(p.legal_name, candidate.legal_name), p.display_name ? nameSimilarity(p.display_name, candidate.legal_name) : 0);
      if (sim >= 0.75) {
        reasons.push("similar_name");
        score = Math.max(score, Math.round(sim * (sameCountry ? 85 : 55)));
      }
    }
    if (p.email_domains.some((d) => domains.has(normalizeEmailDomain(d)))) {
      reasons.push("same_email_domain");
      score = Math.max(score, 70);
    }
    if (reasons.length) out.push({ party: p, reasons, score: Math.min(100, score + (reasons.length - 1) * 5) });
  }
  return out.sort((a, b) => b.score - a.score);
}

/* ---------------- view models ---------------- */

export interface PartyRowView {
  id: string;
  name: string;
  legalName: string;
  roles: PartyRole[];
  country: string;
  /** First registration printed on documents, e.g. "VAT DE811204556". */
  primaryTaxId: { type: string; value: string } | null;
  status: PartyStatus;
  preferredChannel: Party["preferred_channel"];
  currency: string | null;
  incoterm: string | null;
  paymentTermsDays: number | null;
  creditLimit: Money | null;
}

export function toPartyRow(p: Party): PartyRowView {
  return {
    id: p.id,
    name: partyName(p),
    legalName: p.legal_name,
    roles: p.roles,
    country: p.country,
    primaryTaxId: p.tax_ids[0] ?? null,
    status: partyStatus(p),
    preferredChannel: p.preferred_channel,
    currency: p.default_currency,
    incoterm: p.default_incoterm ? [p.default_incoterm, p.default_incoterm_place].filter(Boolean).join(" ") : null,
    paymentTermsDays: p.payment_terms_days,
    creditLimit: p.credit_limit_amount && p.credit_limit_currency ? { amount: p.credit_limit_amount, currency: p.credit_limit_currency } : null,
  };
}

export interface PartyOverviewView {
  openQuotations: number;
  openSalesOrders: number;
  openPurchaseOrders: number;
  activeShipments: number;
  inTransit: number;
  openInvoices: number;
  overdueInvoices: number;
  lastContactAt: string | null;
  /** Null when the role can't see money ("Hidden for your role"). */
  receivables: Money[] | null;
  overdue: Money[] | null;
  openOrderValue: Money[] | null;
  bankAccounts: number;
  unverifiedBankAccounts: number;
  /** Tabs that have something to show, for counts on tabs. */
  attention: ("overdue_invoices" | "unverified_bank_accounts")[];
}

export function toOverview(s: PartySummary): PartyOverviewView {
  const visible = s.receivables_visible;
  const m = (t: PartySummary["receivables"], field: "amount" | "overdue_amount") => t.map((x) => ({ amount: x[field], currency: x.currency }));
  const attention: PartyOverviewView["attention"] = [];
  if (s.overdue_invoices > 0) attention.push("overdue_invoices");
  if (s.unverified_bank_accounts > 0) attention.push("unverified_bank_accounts");
  return {
    openQuotations: s.open_quotations,
    openSalesOrders: s.open_sales_orders,
    openPurchaseOrders: s.open_purchase_orders,
    activeShipments: s.active_shipments,
    inTransit: s.shipments_in_transit,
    openInvoices: s.open_invoices,
    overdueInvoices: s.overdue_invoices,
    lastContactAt: s.last_contact_at,
    receivables: visible ? m(s.receivables, "amount") : null,
    overdue: visible ? m(s.receivables, "overdue_amount").filter((x) => compareDecimal(x.amount, "0") > 0) : null,
    openOrderValue: visible ? s.open_sales_order_value.map((x) => ({ amount: x.amount, currency: x.currency })) : null,
    bankAccounts: s.bank_accounts,
    unverifiedBankAccounts: s.unverified_bank_accounts,
    attention,
  };
}

/** Total of Money in one currency (e.g. receivables already converted), exact. */
export function totalIn(items: readonly Money[], currency: string): Money {
  return sumMoney(items, currency);
}

