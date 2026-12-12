// Synthetic demo data only (CLAUDE.md rule 5). Times are relative to now.
import { DAY, HOUR, MIN, fromNow } from "@/lib/api/core/mock";
import type { ApprovalLimit, AuditActor, AuditEntry, Billing, CountryPack, Me, NumberingSeries, TeamUser, Tenant } from "./types";

/** Country packs (backend ADR 0003). Each pack lists its own identifiers; the UI renders them generically. */
export const COUNTRY_PACKS: CountryPack[] = [
  {
    code: "IN",
    name: "India",
    currency: "INR",
    time_zone: "Asia/Kolkata",
    fiscal_year_start_month: 4,
    data_region: "India (Mumbai)",
    tax_ids: [
      { key: "iec", label: "IEC", pattern: "^[A-Z0-9]{10}$", placeholder: "AABCM1234F", hint: "Importer-Exporter Code, 10 characters", required: true },
      { key: "gstin", label: "GSTIN", pattern: "^\\d{2}[A-Z]{5}\\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$", placeholder: "27AABCM1234F1Z5", required: true },
      { key: "pan", label: "PAN", pattern: "^[A-Z]{5}\\d{4}[A-Z]$", placeholder: "AABCM1234F", required: false },
      { key: "ad_code", label: "AD code (bank)", pattern: "^\\d{7}(\\d{7})?$", placeholder: "6390005", hint: "7 or 14 digits from your bank", required: false },
    ],
    ports: [
      { code: "INNSA", name: "Nhava Sheva" },
      { code: "INMUN", name: "Mundra" },
      { code: "INMAA", name: "Chennai" },
      { code: "INPAV", name: "Pipavav" },
    ],
  },
  {
    code: "AE",
    name: "United Arab Emirates",
    currency: "AED",
    time_zone: "Asia/Dubai",
    fiscal_year_start_month: 1,
    data_region: "UAE (Dubai)",
    tax_ids: [
      { key: "trn", label: "TRN", pattern: "^\\d{15}$", placeholder: "100123456700003", hint: "VAT Tax Registration Number, 15 digits", required: true },
      { key: "trade_licence", label: "Trade licence no.", pattern: "^[A-Z0-9-]{4,20}$", placeholder: "DED-845210", required: false },
    ],
    ports: [
      { code: "AEJEA", name: "Jebel Ali" },
      { code: "AEKHL", name: "Khalifa" },
    ],
  },
  {
    code: "US",
    name: "United States",
    currency: "USD",
    time_zone: "America/New_York",
    fiscal_year_start_month: 1,
    data_region: "United States (Virginia)",
    tax_ids: [
      { key: "ein", label: "EIN", pattern: "^\\d{2}-\\d{7}$", placeholder: "12-3456789", hint: "Employer Identification Number", required: true },
    ],
    ports: [
      { code: "USSAV", name: "Savannah" },
      { code: "USNYC", name: "New York" },
      { code: "USLAX", name: "Los Angeles" },
    ],
  },
  {
    code: "DE",
    name: "Germany",
    currency: "EUR",
    time_zone: "Europe/Berlin",
    fiscal_year_start_month: 1,
    data_region: "EU (Frankfurt)",
    tax_ids: [
      { key: "eori", label: "EORI", pattern: "^DE\\d{1,15}$", placeholder: "DE123456789012345", required: true },
      { key: "vat", label: "VAT ID", pattern: "^DE\\d{9}$", placeholder: "DE123456789", required: false },
    ],
    ports: [{ code: "DEHAM", name: "Hamburg" }, { code: "DEBRV", name: "Bremerhaven" }],
  },
];

export const CURRENCIES = ["USD", "EUR", "INR", "AED", "GBP"];

export function meFixture(): Me {
  return { id: "usr_priya", name: "Priya Kapoor", initials: "PK", email: "priya@demo-exports.example", role: "owner" };
}

export function tenantFixture(): Tenant {
  return {
    id: "ten_demo_meridian",
    legal_name: "Demo Exports Pvt Ltd",
    trading_name: "Demo Exports",
    country: "IN",
    tax_ids: { iec: "AABCM1234F", gstin: "27AABCM1234F1Z5", pan: "AABCM1234F", ad_code: "6390005" },
    address: "Guindy, Chennai 600032",
    base_currency: "USD",
    time_zone: "Asia/Kolkata",
    main_ports: ["INMAA", "INNSA", "INMUN"],
    trade_lanes: ["dg-eu", "pharma-eu", "textiles-kr"],
    security: { data_region: "India (Mumbai)", two_step: "required", sso: "planned", model_training: "never", session_timeout_hours: 12 },
  };
}

export function usersFixture(): TeamUser[] {
  return [
    { id: "usr_priya", initials: "PK", name: "Priya Kapoor", email: "priya@demo-exports.example", role: "owner", status: "active" },
    { id: "usr_arjun", initials: "AR", name: "Arjun Rao", email: "arjun@demo-exports.example", role: "ops", status: "active" },
    { id: "usr_neha", initials: "NS", name: "Neha Shah", email: "neha@demo-exports.example", role: "docs", status: "active" },
    { id: "usr_vikram", initials: "VM", name: "Vikram Mehta", email: "vikram@demo-exports.example", role: "finance", status: "active" },
    { id: "usr_rohan", initials: "RG", name: "Rohan Gupta", email: "rohan@demo-exports.example", role: "viewer", status: "active" },
  ];
}

export function approvalLimitsFixture(): ApprovalLimit[] {
  const usd = (amount: string) => ({ amount, currency: "USD" });
  return [
    { role: "owner", kinds: ["messages", "documents", "bookings", "payments"], max_value: null },
    { role: "admin", kinds: ["messages", "documents", "bookings", "payments"], max_value: usd("250000.00") },
    { role: "ops", kinds: ["messages", "documents", "bookings"], max_value: usd("100000.00") },
    { role: "docs", kinds: ["documents"], max_value: usd("50000.00") },
    { role: "finance", kinds: ["payments"], max_value: usd("150000.00") },
    { role: "viewer", kinds: [], max_value: null },
  ];
}

export function numberingFixture(): NumberingSeries[] {
  return [
    { id: "ser_shipment", document: "Shipment", prefix: "EXP", year_format: "none", separator: "-", padding: 4, next_number: 426, last_used: 425, reset: "never" },
    { id: "ser_quotation", document: "Quotation", prefix: "QT", year_format: "yy", separator: "-", padding: 3, next_number: 115, last_used: 114, reset: "yearly" },
    { id: "ser_pi", document: "Proforma invoice", prefix: "PI", year_format: "fy", separator: "/", padding: 3, next_number: 89, last_used: 88, reset: "yearly" },
    { id: "ser_ci", document: "Commercial invoice", prefix: "INV", year_format: "fy", separator: "/", padding: 4, next_number: 342, last_used: 341, reset: "yearly" },
    { id: "ser_pl", document: "Packing list", prefix: "PL", year_format: "fy", separator: "/", padding: 4, next_number: 338, last_used: 337, reset: "yearly" },
    { id: "ser_po", document: "Purchase order", prefix: "PO", year_format: "yyyy", separator: "-", padding: 3, next_number: 57, last_used: 56, reset: "yearly" },
  ];
}

type RawAudit = [number, AuditActor, string | null, string, string | null, string | null];

const AUDIT_RAW: RawAudit[] = [
  [16 * MIN, "ai", null, "Sent WhatsApp follow-up to Ravi (BlueWave)", "EXP-0418", "Priya Kapoor"],
  [29 * MIN, "person", "Priya Kapoor", "Approved BL correction request", "EXP-0409", "Priya Kapoor"],
  [48 * MIN, "ai", null, "Document check found 3 issues on BL draft v2", "EXP-0409", null],
  [1 * HOUR + 2 * MIN, "ai", null, "Filed WhatsApp commitment, set check for 18:15", "EXP-0418", null],
  [1 * HOUR + 55 * MIN, "ai", null, "Held suspicious bank-change email", "EXP-0384", null],
  [2 * HOUR + 8 * MIN, "ai", null, "Sent routine SI reminder (auto rule)", "EXP-0418", "Rule: routine reminders"],
  [2 * HOUR + 20 * MIN, "system", null, "Imported CMA CGM booking confirmation", "EXP-0421", null],
  [3 * HOUR + 5 * MIN, "person", "Arjun Rao", "Changed cut-off owner to Arjun Rao", "EXP-0421", null],
  [4 * HOUR + 40 * MIN, "ai", null, "Read COA from supplier and matched 14 fields", "EXP-0415", null],
  [6 * HOUR, "person", "Neha Shah", "Approved packing list v3", "EXP-0415", "Neha Shah"],
  [9 * HOUR + 12 * MIN, "system", null, "Synced 42 ledgers from Tally", null, null],
  [14 * HOUR, "ai", null, "Drafted payment reminder for Jeddah Home Décor", "EXP-0384", null],
  [15 * HOUR + 30 * MIN, "person", "Vikram Mehta", "Sent payment reminder to Jeddah Home Décor", "EXP-0384", "Vikram Mehta"],
  [20 * HOUR, "ai", null, "Matched FIRA for EXP-0362 · $64,200", "EXP-0362", null],
  [1 * DAY + 2 * HOUR, "person", "Priya Kapoor", "Invited Rohan Gupta as Viewer", null, null],
  [1 * DAY + 5 * HOUR, "ai", null, "Suggested rule: Spices → GCC needs health certificate", null, null],
  [1 * DAY + 7 * HOUR, "person", "Priya Kapoor", "Accepted rule suggestion for Spices → GCC", null, "Priya Kapoor"],
  [1 * DAY + 9 * HOUR, "system", null, "Vessel MSC Aurora departed Mundra", "EXP-0402", null],
  [2 * DAY, "ai", null, "Booked 2 × 40′ with Hapag-Lloyd (approved)", "EXP-0418", "Arjun Rao"],
  [2 * DAY + 3 * HOUR, "person", "Arjun Rao", "Approved booking request", "EXP-0418", "Arjun Rao"],
  [2 * DAY + 6 * HOUR, "ai", null, "Generated commercial invoice INV/26-27/0341", "EXP-0397", null],
  [2 * DAY + 8 * HOUR, "person", "Neha Shah", "Approved commercial invoice INV/26-27/0341", "EXP-0397", "Neha Shah"],
  [3 * DAY, "system", null, "Imported 146 parties from parties_2026.xlsx", null, null],
  [3 * DAY + 4 * HOUR, "person", "Priya Kapoor", "Changed approval limit for Logistics lead", null, null],
  [3 * DAY + 9 * HOUR, "ai", null, "Sorted 31 emails into shipments", null, null],
  [4 * DAY, "person", "Vikram Mehta", "Marked EXP-0384 balance as received", "EXP-0384", "Vikram Mehta"],
];

export function auditFixture(): AuditEntry[] {
  return AUDIT_RAW.map((r, i) => ({
    id: `aud_${String(i + 1).padStart(3, "0")}`,
    at: fromNow(-r[0]),
    actor: r[1],
    actor_name: r[2],
    action: r[3],
    shipment_ref: r[4],
    approved_by: r[5],
  }));
}

export function billingFixture(): Billing {
  const usd = (amount: string) => ({ amount, currency: "USD" });
  return {
    plan: "Fleet",
    price: usd("1490.00"),
    renews_at: "2027-01-01T00:00:00Z",
    shipments_used: 38,
    shipments_included: 60,
    ai_usage: "No per-token charges on your plan",
    invoices: [
      { id: "binv_11", number: "INV-2026-11", issued_at: "2026-11-01T00:00:00Z", amount: usd("1490.00") },
      { id: "binv_10", number: "INV-2026-10", issued_at: "2026-10-01T00:00:00Z", amount: usd("1490.00") },
      { id: "binv_09", number: "INV-2026-09", issued_at: "2026-09-01T00:00:00Z", amount: usd("1490.00") },
    ],
  };
}
