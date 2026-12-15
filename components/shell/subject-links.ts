import type { SubjectType } from "@/lib/api/core/keys";
import type { ShellIconName } from "./nav-icons";

/**
 * Where a record opens. Record pages own their routes; this is the one map every shell surface uses.
 * Some records need a parent ID unavailable in a search hit. Leave those non-interactive.
 */
const ROUTE: Partial<Record<SubjectType | "approval", (id: string) => string>> = {
  party: (id) => `/parties/${id}`,
  product: (id) => `/products/${id}`,
  lot: (id) => `/stock/lots/${id}`,
  job_work_order: (id) => `/purchasing/job-work/${id}`,
  vendor_bill: (id) => `/payments/costs?segment=supplier&id=${id}`,
  fx_contract: (id) => `/payments/forwards?id=${id}`,
  case: (id) => `/cases/${id}`,
  claim: (id) => `/claims/${id}`,
  return: (id) => `/returns/${id}`,
  requirement: (id) => `/sales/enquiries/${id}`,
  quotation: (id) => `/sales/quotations/${id}`,
  sales_order: (id) => `/sales/orders/${id}`,
  purchase_order: (id) => `/purchasing/orders/${id}`,
  shipment: (id) => `/shipments/${id}`,
  document: (id) => `/documents/${id}`,
  letter_of_credit: (id) => `/letters-of-credit/${id}`,
  invoice: (id) => `/payments/invoices/${id}`,
  payment: (id) => `/payments/receipts?id=${id}`,
  message_thread: (id) => `/inbox?thread=${id}`,
  task: (id) => `/tasks?id=${id}`,
  company_registration: (id) => `/settings/registrations?id=${id}`,
  invoice_note: (id) => `/payments/invoices?note=${id}`,
  inward_remittance: (id) => `/payments/realisation/irm?id=${id}`,
  customs_declaration: (id) => `/customs/${id}`,
  bank_submission: (id) => `/bank-submissions/${id}`,
  price_list: (id) => `/price-lists/${id}`,
  bank_guarantee: (id) => `/guarantees/${id}`,
  approval: (id) => `/approvals?id=${id}`,
};

// These registers search by the displayed reference, not the UUID or the original search term.
const REGISTER: Partial<Record<SubjectType, string>> = {
  goods_receipt: "/purchasing/receipts",
  supplier_rfq: "/purchasing/rfqs",
  realisation_certificate: "/payments/realisation/certificates",
  scrip: "/payments/incentives/scrips",
};

export function subjectHref(type: string | null | undefined, id: string | null | undefined, label?: string): string | null {
  if (!type || !id) return null;
  if (Object.hasOwn(REGISTER, type)) {
    return label?.trim() ? `${REGISTER[type as SubjectType]}?q=${encodeURIComponent(label.trim())}` : null;
  }
  if (!Object.hasOwn(ROUTE, type)) return null;
  const fn = ROUTE[type as SubjectType | "approval"];
  return fn ? fn(encodeURIComponent(id)) : null;
}

/** The icon a record type shows in search results, the palette and lookups. */
export const SUBJECT_ICON: Partial<Record<SubjectType, ShellIconName>> = {
  shipment: "ship",
  quotation: "quote",
  sales_order: "order",
  purchase_order: "po",
  party: "parties",
  product: "product",
  document: "doc",
  invoice: "invoice",
  letter_of_credit: "lc",
  price_list: "price",
  customs_declaration: "customs",
  requirement: "enquiry",
  payment: "cash",
  message_thread: "inbox",
  task: "tasks",
  bank_submission: "bank",
  bank_guarantee: "bank",
};
