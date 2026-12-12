/**
 * SET-01 Settings home: every settings section (SCOPE_OF_WORK §6 + inventory group Q, P), its route, screen id,
 * the permission that makes it useful, and search words. The shell's nav is written by F0 shell; this list
 * drives the settings index page, its search and the "Settings" group on phones.
 */
import type { Permission } from "@/lib/api/roles/logic";

export type SectionGroup = "company" | "people" | "documents" | "money" | "rules" | "data" | "account";

export interface SettingsSection {
  id: string;
  key: string;
  label: string;
  description: string;
  href: string;
  group: SectionGroup;
  /** Any of these makes the section visible (read access); none = everyone. */
  anyOf?: Permission[];
  keywords: string[];
  phase: "C0" | "C1" | "C2" | "C3" | "C5" | "C6" | "C7" | "P1";
}

export const GROUP_LABELS: Record<SectionGroup, string> = { company: "Company", people: "People and access", documents: "Documents and messages", money: "Money", rules: "Rules and countries", data: "Data and connections", account: "Account" };

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: "SET-02", key: "company", label: "Company", description: "Legal name, address, logo, signatories, currency, financial year, time zone", href: "/settings/company", group: "company", keywords: ["legal name", "address", "logo", "letterhead", "signatory", "fiscal year", "time zone", "base currency"], phase: "C0" },
  { id: "SET-03", key: "registrations", label: "Registrations", description: "Tax and trade ids from your country pack, with expiry reminders", href: "/settings/registrations", group: "company", keywords: ["iec", "gstin", "lut", "rcmc", "aeo", "ad code", "ein", "vat", "eori", "trn", "tax id"], phase: "C0" },
  { id: "SET-04", key: "bank-accounts", label: "Bank accounts", description: "Accounts that receive payment and print on proformas and invoices", href: "/settings/bank-accounts", group: "company", anyOf: ["finance:read"], keywords: ["iban", "swift", "bic", "ifsc", "eefc", "ad code", "bank"], phase: "C0" },
  { id: "SET-05", key: "locations", label: "Branches and locations", description: "Offices, factories and warehouses; tax ids per site", href: "/settings/locations", group: "company", keywords: ["branch", "factory", "warehouse", "office", "gstin per state"], phase: "P1" },
  { id: "SET-21", key: "holidays", label: "Business days and holidays", description: "Holidays per country, your own additions and removals, and a business-day calculator", href: "/settings/holidays", group: "company", anyOf: ["trade:read"], keywords: ["holiday", "calendar", "business day", "working day", "weekend", "eid", "deadline", "public holiday"], phase: "C6" }, // SET-21 business days and holidays (#35)
  { id: "SET-18", key: "entities", label: "Legal entities", description: "The companies your group trades through: profile, numbering, group summary", href: "/settings/entities", group: "company", anyOf: ["tenant:read"], keywords: ["entity", "subsidiary", "group", "inter-company", "intercompany", "company code", "holding"], phase: "P1" },
  { id: "SET-06", key: "users", label: "Users", description: "Invite people, change roles and approval limits, deactivate", href: "/settings/users", group: "people", keywords: ["team", "invite", "members", "deactivate", "remove"], phase: "C0" },
  { id: "SET-06b", key: "outside-people", label: "Outside people", description: "Brokers, forwarders, buyers and suppliers with portal access, and their uploads to review", href: "/settings/outside-people", group: "people", anyOf: ["members:manage"], keywords: ["portal", "broker", "forwarder", "buyer", "supplier", "invite", "external", "upload"], phase: "C3" }, // SET-06b outside people (#435); same gate as its nav entry
  { id: "SET-07", key: "roles", label: "Roles and permissions", description: "What each role can see and do", href: "/settings/roles", group: "people", keywords: ["permissions", "access", "custom role", "hide costs"], phase: "C0" },
  { id: "SET-08", key: "approval-limits", label: "Approval limits", description: "Limits by role, margin floor, payments the owner approves", href: "/settings/approval-limits", group: "people", anyOf: ["settings:manage", "finance:read"], keywords: ["limit", "margin floor", "threshold", "approve"], phase: "C0" },
  { id: "SET-09", key: "numbering", label: "Numbering", description: "Reference series per document with financial-year reset", href: "/settings/numbering", group: "documents", keywords: ["series", "prefix", "invoice number", "reference", "sequence"], phase: "C0" },
  { id: "TPL-01", key: "templates", label: "Document templates", description: "Letterhead, layout and wording per document type and language", href: "/settings/templates", group: "documents", keywords: ["template", "letterhead", "proforma", "invoice layout", "packing list"], phase: "C1" },
  { id: "MSG-02", key: "message-templates", label: "Message templates", description: "Email and WhatsApp wording with merge fields", href: "/settings/message-templates", group: "documents", keywords: ["email template", "whatsapp", "merge fields", "reminder", "shipment advice"], phase: "C3" },
  { id: "SET-10", key: "lists", label: "Payment terms and lists", description: "Payment terms, units, package types, custom ports", href: "/settings/lists", group: "money", keywords: ["payment terms", "advance", "lc", "d/p", "d/a", "units", "ports"], phase: "C1" },
  { id: "FX-01", key: "fx-rates", label: "Exchange rates", description: "Rates by date and source; add or import", href: "/settings/fx-rates", group: "money", anyOf: ["finance:read"], keywords: ["fx", "currency", "rate", "conversion", "exchange"], phase: "C5" },
  { id: "BNK-05", key: "bank-facilities", label: "Bank facilities", description: "Credit lines and limits with your banks, and how much is used", href: "/settings/bank-facilities", group: "money", anyOf: ["finance:read"], keywords: ["facility", "credit line", "limit", "pcfc", "packing credit", "bank", "excess", "utilisation"], phase: "C5" }, // BNK-05 bank facilities (#435); finance:read, as its nav entry
  { id: "INS-01", key: "insurance", label: "Insurance policies", description: "Cargo and other policies: cover, expiry and claims", href: "/settings/insurance", group: "money", anyOf: ["finance:read"], keywords: ["insurance", "policy", "cargo", "marine", "cover", "claim", "expiry", "premium"], phase: "C5" }, // INS-01 insurance (#435); the screen reads with finance:read
  { id: "SET-01", key: "purchasing", label: "Purchasing", description: "Matching tolerances, over-receipt and expiry alerts", href: "/settings/purchasing", group: "rules", anyOf: ["trade:read"], keywords: ["tolerance", "over-receipt", "three-way", "two-way", "match", "goods receipt", "expiry", "lot", "supplier bill"], phase: "P1" }, // SET-01 Purchasing (#168)
  { id: "TSK-03", key: "playbooks", label: "Playbooks", description: "Task templates that add the same steps to every shipment they fit", href: "/settings/playbooks", group: "rules", anyOf: ["settings:manage"], keywords: ["playbook", "task template", "checklist", "steps", "recurring", "shipment tasks"], phase: "C3" }, // TSK-03 playbooks (#435); same gate as its nav entry
  { id: "SET-11", key: "country-packs", label: "Country packs", description: "Countries whose rules you use and their dated parameters", href: "/settings/country-packs", group: "rules", keywords: ["country", "pack", "realisation period", "parameters", "destination"], phase: "C6" },
  { id: "SET-12", key: "rule-packs", label: "Rule packs", description: "Which documents each lane needs; versions; suggestions by AI", href: "/rule-packs", group: "rules", keywords: ["documents required", "rules", "checklist", "lanes", "publish"], phase: "C2" },
  { id: "SET-13", key: "integrations", label: "Integrations", description: "Email, WhatsApp, Tally and more", href: "/integrations", group: "data", anyOf: ["integrations:manage", "tenant:read"], keywords: ["gmail", "outlook", "whatsapp", "tally", "connect"], phase: "C3" },
  { id: "AIA-04", key: "external-systems", label: "External systems", description: "Outside AI tools you let read or draft in your workspace: access and activity", href: "/settings/external-systems", group: "data", anyOf: ["integrations:manage"], keywords: ["mcp", "claude", "chatgpt", "ai tool", "external", "access", "grant", "assistant"], phase: "C3" }, // AIA-04 external systems (#435); same gate as its nav entry
  { id: "SET-19", key: "api-keys", label: "API keys", description: "Keys for your own systems: scopes, rotation and request log", href: "/settings/api-keys", group: "data", anyOf: ["integrations:manage"], keywords: ["api", "key", "token", "developer", "erp", "scopes", "rotate", "revoke"], phase: "C3" }, // SET-19 API keys (#165)
  { id: "SET-20", key: "webhooks", label: "Webhooks", description: "Send events to your own systems: subscriptions, signing secret, deliveries", href: "/settings/webhooks", group: "data", anyOf: ["integrations:manage"], keywords: ["webhook", "events", "endpoint", "callback", "signing secret", "deliveries", "redeliver", "erp"], phase: "C3" }, // SET-20 webhooks (#167)
  { id: "LEAD-01", key: "lead-sources", label: "Lead sources", description: "Web forms and other channels that bring in new leads, with keys and rotation", href: "/settings/lead-sources", group: "data", anyOf: ["settings:manage"], keywords: ["lead", "enquiry", "web form", "channel", "source", "key", "rotate"], phase: "C3" }, // LEAD-01 lead sources (#150, #435); the screen itself needs settings:manage
  { id: "IMX-01", key: "data", label: "Import and export", description: "Bring data in from Excel; past imports and exports", href: "/settings/data", group: "data", keywords: ["import", "export", "excel", "csv", "upload"], phase: "C7" },
  { id: "SET-14", key: "audit", label: "Audit log", description: "Every change: who, when, what", href: "/settings/audit", group: "data", anyOf: ["audit:read"], keywords: ["history", "log", "changes", "who changed"], phase: "C0" },
  { id: "SET-15", key: "security", label: "Security", description: "Two-step sign-in, sessions, sign-in methods, data region", href: "/settings/security", group: "account", keywords: ["2fa", "two factor", "sessions", "sso", "password", "region"], phase: "C0" },
  { id: "SET-16", key: "billing", label: "Usage & credits", description: "AI credits, usage this month and requests", href: "/settings/billing", group: "account", anyOf: ["settings:manage"], keywords: ["plan", "invoice", "seats", "subscription", "payment method", "credits", "usage", "top up"], phase: "C0" },
];

/** Old URLs that redirect to the new routes (the pre-rework screens used tabs on /settings). */
export const LEGACY_REDIRECTS: Record<string, string> = {
  "/settings?tab=company": "/settings/company",
  "/settings?tab=team": "/settings/users",
  "/settings?tab=limits": "/settings/approval-limits",
  "/settings?tab=numbering": "/settings/numbering",
  "/settings?tab=audit": "/settings/audit",
  "/settings?tab=security": "/settings/security",
  "/settings?tab=billing": "/settings/billing",
};

export function visibleSections(perms: ReadonlySet<Permission> | readonly Permission[]): SettingsSection[] {
  const has = (p: Permission) => (perms instanceof Set ? perms.has(p) : (perms as readonly Permission[]).includes(p));
  return SETTINGS_SECTIONS.filter((s) => !s.anyOf || s.anyOf.some(has));
}

/** Search the index: every word must match the label, description or a keyword. */
export function searchSections(sections: readonly SettingsSection[], q: string): SettingsSection[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...sections];
  return sections.filter((s) => {
    const text = [s.label, s.description, ...s.keywords].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export function groupSections(sections: readonly SettingsSection[]): { group: SectionGroup; label: string; items: SettingsSection[] }[] {
  return (Object.keys(GROUP_LABELS) as SectionGroup[]).map((g) => ({ group: g, label: GROUP_LABELS[g], items: sections.filter((s) => s.group === g) })).filter((g) => g.items.length);
}
