/** Synthetic accounting fixtures (Meridian Exports, the demo workspace), typed as the schema shapes. */
import { DAY, fromNow, HOUR, MIN } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/setup/mock-kit";
import type { AccountingMappings, AccountingOptions, AccountingProvider, AccountingSyncItem } from "./logic";

export interface ConnectionFixture {
  status: "not_connected" | "connected" | "needs_reconnect" | "disconnected";
  external_org_name: string | null;
  connected_at: string | null;
}

/** Xero is the workspace's books; the other two are not connected. */
export function connectionFixtures(): Record<AccountingProvider, ConnectionFixture> {
  return {
    xero: { status: "connected", external_org_name: "Meridian Exports Ltd", connected_at: fromNow(-20 * DAY) },
    quickbooks: { status: "not_connected", external_org_name: null, connected_at: null },
    zoho_books: { status: "not_connected", external_org_name: null, connected_at: null },
  };
}

const ORG: Record<AccountingProvider, string> = { xero: "Meridian Exports Ltd", quickbooks: "Meridian Exports Inc (sandbox)", zoho_books: "Meridian Exports Pvt Ltd" };
export const orgNameFor = (p: AccountingProvider) => ORG[p];

export function optionsFixture(p: AccountingProvider): AccountingOptions {
  return {
    accounts: [
      { external_id: `${p}-acc-200`, code: "200", name: "Export sales", type: "Revenue" },
      { external_id: `${p}-acc-210`, code: "210", name: "Domestic sales", type: "Revenue" },
      { external_id: `${p}-acc-220`, code: "220", name: "Sales returns", type: "Revenue" },
      { external_id: `${p}-acc-230`, code: "230", name: "Debit adjustments", type: "Revenue" },
      { external_id: `${p}-acc-404`, code: "404", name: "Bank fees", type: "Expense" },
      { external_id: `${p}-acc-090`, code: "090", name: "HDFC Bank EEFC", type: "Bank" },
      { external_id: `${p}-acc-091`, code: "091", name: "ICICI Bank Current", type: "Bank" },
    ],
    tax_rates: [
      { external_id: `${p}-tax-zero`, name: "Zero rated exports", rate: "0" },
      { external_id: `${p}-tax-igst18`, name: "IGST 18%", rate: "18" },
      { external_id: `${p}-tax-none`, name: "No tax", rate: "0" },
    ],
    items: [
      { external_id: `${p}-item-goods`, code: "GOODS", name: "Goods sold" },
      { external_id: `${p}-item-freight`, code: "FRT", name: "Freight recharged" },
    ],
  };
}

export function mappingsFixture(p: AccountingProvider): AccountingMappings {
  const ref = (id: string, name: string) => ({ external_id: `${p}-${id}`, external_name: name });
  return {
    provider: p,
    version: p === "xero" ? 3 : 0,
    accounts: p === "xero" ? { export_sales: ref("acc-200", "Export sales"), domestic_sales: ref("acc-210", "Domestic sales") } : {},
    taxes: p === "xero" ? { default: ref("tax-none", "No tax") } : {},
    items: {},
    bank_accounts: {},
    missing: [],
    updated_at: p === "xero" ? fromNow(-3 * DAY) : null,
  };
}

const row = (n: number, over: Partial<AccountingSyncItem>, ageMs: number): AccountingSyncItem => ({
  id: fixtureId(61, n),
  provider: "xero",
  record_type: "invoice",
  record_id: fixtureId(62, n),
  record_ref: null,
  action: "create",
  status: "done",
  attempts: 1,
  external_id: `XRO-${1000 + n}`,
  error_code: null,
  error_message: null,
  next_attempt_at: null,
  done_at: fromNow(-ageMs),
  created_at: fromNow(-ageMs - 2 * MIN),
  updated_at: fromNow(-ageMs),
  ...over,
});

/** Done, queued, waiting on a mapping, failed and cancelled: every row the screen distinguishes. */
export function syncLogFixtures(): AccountingSyncItem[] {
  return [
    row(1, { record_ref: "INV/26-27/0212", status: "done" }, 14 * MIN),
    row(2, { record_ref: "RCP-0233", record_type: "payment", status: "pending", external_id: null, done_at: null, attempts: 0, next_attempt_at: fromNow(2 * MIN) }, 5 * MIN),
    row(3, { record_ref: "CN/26-27/0007", record_type: "credit_note", status: "waiting", external_id: null, done_at: null, attempts: 0, error_code: "mapping_missing", error_message: "Map the 'credit_notes' account to a Xero account." }, 40 * MIN),
    row(4, { record_ref: "Hanseatic Chemie GmbH", record_type: "contact", status: "failed", external_id: null, done_at: null, attempts: 5, error_code: "provider_rejected", error_message: "Xero refused this: the contact name already exists." }, 2 * HOUR),
    row(5, { record_ref: "INV/26-27/0205", status: "cancelled", external_id: null, done_at: null, attempts: 0, error_code: "cancelled_before_sent", error_message: "Invoice INV/26-27/0205 was cancelled in EximFlow before it reached Xero; nothing was sent." }, 2 * DAY),
    row(6, { record_ref: "INV/26-27/0209", status: "done", action: "update" }, 1 * DAY),
    row(7, { record_ref: "INV/26-27/0210", status: "done" }, 30 * MIN),
  ];
}
