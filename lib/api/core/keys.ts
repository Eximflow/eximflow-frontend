/**
 * Query keys. One convention so live updates and mutations can invalidate by prefix:
 *   [domain, "list", params]  ·  [domain, "detail", id]  ·  [resource, subjectType, subjectId] for sub-resources.
 * `domain` is the collection path segment ("parties", "shipments"); `DOMAIN_OF` maps a subject type to it.
 */
import type { Schema } from "./typed";

export type SubjectType = Schema<"SubjectType">;

/** A record that generic sub-resources (history, files, comments, tasks) hang off. */
export interface Subject {
  type: SubjectType;
  id: string;
}

export const DOMAIN_OF: Record<SubjectType, string> = {
  party: "parties",
  product: "products",
  requirement: "requirements",
  quotation: "quotations",
  sales_order: "sales-orders",
  purchase_order: "purchase-orders",
  shipment: "shipments",
  document: "documents",
  letter_of_credit: "letters-of-credit",
  invoice: "invoices",
  payment: "payments",
  message_thread: "inbox",
  task: "tasks",
  company_registration: "registrations",
  invoice_note: "invoice-notes",
  inward_remittance: "remittances",
  realisation_certificate: "realisations",
  customs_declaration: "customs",
  bank_submission: "bank-submissions",
  price_list: "price-lists",
  outgoing_payment: "outgoing-payments",
  sample: "samples",
  goods_receipt: "goods-receipts",
  lot: "lots",
  commission_agreement: "commission-agreements",
  supplier_rfq: "purchasing",
  return: "returns",
  case: "cases",
  bank_guarantee: "bank-guarantees",
  job_work_order: "job-work-orders",
  vendor_bill: "vendor-bills",
  product_certificate: "products",
  inspection: "inspections",
  fx_contract: "fx-contracts",
  scrip: "scrips",
  claim: "claims",
};

export type SubResource = "audit" | "files" | "comments" | "tasks";

export const qk = {
  me: ["me"] as const,
  aiFeatures: ["ai-features"] as const,
  members: ["workspace", "members"] as const,
  notifications: ["notifications"] as const,
  approvalsWaiting: ["approvals", "waiting"] as const,
  list: (domain: string, params?: unknown) => (params === undefined ? [domain, "list"] : [domain, "list", params]) as readonly unknown[],
  detail: (domain: string, id: string) => [domain, "detail", id] as const,
  /** Anything about one record: its detail plus summaries etc. (`[domain, "detail", id, …]`). */
  record: (domain: string, id: string, part: string) => [domain, "detail", id, part] as const,
  sub: (resource: SubResource, subject: Subject) => [resource, subject.type, subject.id] as const,
  viewPreference: (page: string) => ["view-preferences", page] as const,
  savedViews: (page: string) => ["saved-views", page] as const,
  search: (q: string) => ["search", q] as const,
  lookup: (ref: string) => ["lookup", ref] as const,
};
