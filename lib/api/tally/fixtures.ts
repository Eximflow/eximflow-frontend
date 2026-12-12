/** Synthetic Tally fixtures (Demo Exports, the demo workspace), typed as the schema shapes. */
import { DAY, fromNow, HOUR, MIN } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/setup/mock-kit";
import type { BridgeKey, MappingsRead, SyncItem, TallyReview, TallyStatus } from "./api";

const COMPANY = "Demo Exports Pvt Ltd (2026-27)";

export function bridgesFixture(): TallyStatus["bridges"] {
  return [
    { id: fixtureId(51, 1), machine_name: "ACCOUNTS-PC-02", bridge_version: "1.4.2", tally_version: "TallyPrime 5.1", companies: [COMPANY, "Demo Exports Pvt Ltd (2025-26)"], registered_at: fromNow(-18 * DAY), last_seen_at: fromNow(-1 * MIN), company_open: true },
    { id: fixtureId(51, 2), machine_name: "CA-LAPTOP", bridge_version: "1.3.0", tally_version: null, companies: ["Demo Exports (old)", "demo exports pvt ltd (2026-27)"], registered_at: fromNow(-60 * DAY), last_seen_at: fromNow(-6 * DAY), company_open: false },
  ];
}

/** The status fields the mock doesn't compute from its tables (counts, keys and connection are computed). */
export function statusBaseFixture(): Pick<TallyStatus, "enabled" | "company" | "bridges" | "last_success_at" | "masters_synced_at" | "missing_mappings"> {
  return {
    enabled: true,
    company: COMPANY,
    bridges: bridgesFixture(),
    last_success_at: fromNow(-14 * MIN),
    masters_synced_at: fromNow(-1 * DAY),
    missing_mappings: ["Choose the bank charges ledger in Tally settings, then this is sent by itself."],
  };
}

const n = (name: string, parent: string | null = null) => ({ name, parent });

export function mappingsFixture(): MappingsRead {
  return {
    version: 4,
    enabled: true,
    company_name: COMPANY,
    sync_from: "2026-04-01",
    sales_ledger: "Export Sales (LUT)",
    credit_note_ledger: null,
    debit_note_ledger: null,
    bank_ledger: "HDFC Bank EEFC",
    bank_ledgers: { [fixtureId(30, 1)]: "HDFC Bank EEFC", [fixtureId(30, 2)]: "ICICI Bank Current" },
    bank_charges_ledger: null,
    forex_gain_loss_ledger: "Exchange Fluctuation",
    round_off_ledger: "Round Off",
    tax_ledger: null,
    sales_voucher_type: "Sales",
    receipt_voucher_type: "Receipt",
    credit_note_voucher_type: "Credit Note",
    debit_note_voucher_type: "Debit Note",
    party_ledger_template: "{legal_name}",
    customer_group: "Sundry Debtors",
    party_ledgers: { [fixtureId(20, 1)]: "Demo Hanseatic Chemie GmbH", [fixtureId(20, 2)]: "Demo Gulf Star Trading LLC", [fixtureId(20, 3)]: "Demo Pacific Rim Imports" },
    currency_mode: "base",
    rate_source: "any",
    rate_max_age_days: 31,
    purchase_ledger: "Purchases",
    expense_ledger: "Freight & Services",
    input_tax_ledger: null,
    input_igst_ledger: "Input IGST",
    input_cgst_ledger: "Input CGST",
    input_sgst_ledger: "Input SGST",
    purchase_voucher_type: "Purchase",
    payment_voucher_type: "Payment",
    supplier_group: "Sundry Creditors",
    tax_label: "GST ledger",
    base_currency: "INR",
    masters_synced_at: fromNow(-1 * DAY),
    updated_at: fromNow(-3 * DAY),
    tally: {
      ledgers: [n("Export Sales (LUT)", "Sales Accounts"), n("Domestic Sales", "Sales Accounts"), n("Sales Returns", "Sales Accounts"), n("HDFC Bank EEFC", "Bank Accounts"), n("ICICI Bank Current", "Bank Accounts"), n("Bank Charges", "Indirect Expenses"), n("Exchange Fluctuation", "Indirect Incomes"), n("Round Off", "Indirect Expenses"), n("IGST Output", "Duties & Taxes"), n("Purchases", "Purchase Accounts"), n("Freight & Services", "Indirect Expenses"), n("Input IGST", "Duties & Taxes"), n("Input CGST", "Duties & Taxes"), n("Input SGST", "Duties & Taxes")],
      groups: [n("Sundry Debtors"), n("Export Debtors", "Sundry Debtors"), n("Sundry Creditors")],
      voucher_types: [n("Sales"), n("Receipt"), n("Credit Note"), n("Debit Note"), n("Export Sales", "Sales"), n("Purchase"), n("Payment")],
      stock_items_count: 42,
    },
  };
}

function item(i: number, o: Partial<SyncItem> & Pick<SyncItem, "kind" | "kind_label" | "status" | "status_label" | "source_type">, ago: number): SyncItem {
  const at = fromNow(-ago);
  return {
    id: fixtureId(52, i),
    source_id: fixtureId(53, i),
    source_ref: null,
    party_id: null,
    attempts: 1,
    generation: 1,
    next_attempt_at: null,
    depends_on_id: null,
    error_code: null,
    error_message: null,
    tally_errors: [],
    tally_id: null,
    voucher_type: null,
    voucher_number: null,
    voucher_date: null,
    sent: null,
    last_attempt_at: at,
    succeeded_at: null,
    created_at: at,
    updated_at: at,
    can_retry: false,
    ...o,
  };
}

/** One item per status, including an `in_doubt` one whose outcome the bridge never heard. */
export function syncLogFixtures(): SyncItem[] {
  return [
    item(1, { kind: "sales_voucher", kind_label: "Sales voucher", source_type: "invoice", source_ref: "INV/26-27/0212", status: "succeeded", status_label: "In Tally", voucher_type: "Sales", voucher_number: "INV/26-27/0212", voucher_date: "2026-12-07", tally_id: "1201", succeeded_at: fromNow(-14 * MIN) }, 14 * MIN),
    item(2, { kind: "receipt_voucher", kind_label: "Receipt voucher", source_type: "payment_allocation", source_ref: "RCP-0233", status: "pending", status_label: "Waiting", attempts: 0, voucher_type: "Receipt" }, 5 * MIN),
    item(3, { kind: "credit_note_voucher", kind_label: "Credit note voucher", source_type: "invoice_note", source_ref: "CN/26-27/0007", status: "leased", status_label: "Sending", voucher_type: "Credit Note" }, 2 * MIN),
    item(4, { kind: "ledger", kind_label: "Customer ledger", source_type: "party", source_ref: "Demo Hanseatic Chemie GmbH", status: "failed", status_label: "Failed", attempts: 5, error_code: "tally_rejected", error_message: "Tally refused this: the group “Export Debtors ” doesn't exist.", tally_errors: ["Group 'Export Debtors ' does not exist"], can_retry: true }, 2 * HOUR),
    item(5, { kind: "sales_voucher", kind_label: "Sales voucher", source_type: "invoice", source_ref: "INV/26-27/0211", status: "needs_attention", status_label: "Needs attention", error_code: "in_doubt", error_message: "The bridge sent INV/26-27/0211 to Tally but never got an answer. Look for it in Tally's Day Book: if it's there, mark it as already in Tally; if not, retry.", voucher_type: "Sales", voucher_number: "INV/26-27/0211", voucher_date: "2026-12-06", can_retry: true }, 3 * HOUR),
    item(6, { kind: "receipt_voucher", kind_label: "Receipt voucher", source_type: "payment_allocation", source_ref: "RCP-0229", status: "needs_attention", status_label: "Needs attention", error_code: "mapping_missing", error_message: "Choose the bank charges ledger in Tally settings, then this is sent by itself.", voucher_type: "Receipt", can_retry: false }, 5 * HOUR),
    item(7, { kind: "sales_voucher", kind_label: "Sales voucher", source_type: "invoice", source_ref: "INV/26-27/0205", status: "cancelled", status_label: "Cancelled", voucher_type: "Sales" }, 2 * DAY),
    item(8, { kind: "sales_voucher", kind_label: "Sales voucher", source_type: "invoice", source_ref: "INV/26-27/0209", status: "superseded", status_label: "Replaced by a newer version", voucher_type: "Sales", generation: 1 }, 1 * DAY),
    item(9, { kind: "export_masters", kind_label: "Names from Tally", source_type: "workspace", source_ref: null, status: "succeeded", status_label: "In Tally", succeeded_at: fromNow(-1 * DAY) }, 1 * DAY),
    // Buy side. Counted statuses (waiting, needs attention, failed, in Tally) stay as they were; see `supplierGstinMissingFixture`.
    item(10, { kind: "purchase_voucher", kind_label: "Purchase voucher", source_type: "vendor_bill", source_ref: "BILL-0040", status: "cancelled", status_label: "Cancelled", voucher_type: "Purchase", voucher_number: "BILL-0040", voucher_date: "2026-12-03" }, 3 * DAY),
    item(11, { kind: "payment_voucher", kind_label: "Payment voucher", source_type: "outgoing_payment", source_ref: "OPAY-0017", status: "cancelled", status_label: "Cancelled", voucher_type: "Payment", voucher_number: "OPAY-0017", voucher_date: "2026-12-05" }, 2 * DAY),
  ];
}

/** A supplier bill Tally can't take yet: the problem text is the server's (`supplier_gstin_missing`). */
export function supplierGstinMissingFixture(): SyncItem {
  return item(12, { kind: "purchase_voucher", kind_label: "Purchase voucher", source_type: "vendor_bill", source_ref: "BILL-0042", status: "needs_attention", status_label: "Needs attention", error_code: "supplier_gstin_missing", error_message: "Sunrise Packaging has no GSTIN: add it to the supplier, or post this bill in Tally by hand.", voucher_type: "Purchase", can_retry: true }, 2 * HOUR);
}

const review = (i: number, o: Partial<TallyReview> & Pick<TallyReview, "kind" | "reason" | "tally_name">): TallyReview => ({
  id: fixtureId(55, i),
  tally_parent: null,
  candidates: [],
  party_id: null,
  product_id: null,
  status: "open",
  resolved_by: null,
  resolved_at: null,
  created_at: fromNow(-i * HOUR),
  ...o,
});

/** One ambiguous ledger (two candidates), one missing stock item, one already linked. */
export function reviewFixtures(): TallyReview[] {
  return [
    review(1, { kind: "ledger", reason: "ambiguous", tally_name: "Patel Traders", tally_parent: "Sundry Debtors", candidates: [{ id: fixtureId(20, 4), name: "Patel Traders" }, { id: fixtureId(20, 5), name: "PATEL TRADERS" }] }),
    review(2, { kind: "stock_item", reason: "missing", tally_name: "Cumin Seed 1kg", tally_parent: "Spices", product_id: fixtureId(21, 3) }),
    review(3, { kind: "ledger", reason: "ambiguous", tally_name: "Gulf Star", tally_parent: "Sundry Debtors", candidates: [{ id: fixtureId(20, 2), name: "Demo Gulf Star Trading LLC" }], status: "linked", party_id: fixtureId(20, 2), resolved_by: fixtureId(1, 1), resolved_at: fromNow(-1 * HOUR) }),
  ];
}

/** Two keys: one active, one expiring after a rotation. */
export function bridgeKeyFixtures(): BridgeKey[] {
  return [
    { id: fixtureId(54, 2), label: "Accounts PC", hint: `eftb_${fixtureId(54, 2).slice(0, 8)}`, state: "active", created_at: fromNow(-2 * DAY), created_by: fixtureId(1, 1), expires_at: null, revoked_at: null, last_used_at: fromNow(-1 * MIN), last_used_ip: "10.0.4.21", bridge_id: fixtureId(51, 1), replaced_by_id: null },
    { id: fixtureId(54, 1), label: "Accounts PC (old)", hint: `eftb_${fixtureId(54, 1).slice(0, 8)}`, state: "expiring", created_at: fromNow(-90 * DAY), created_by: fixtureId(1, 1), expires_at: fromNow(20 * HOUR), revoked_at: null, last_used_at: fromNow(-2 * DAY), last_used_ip: "10.0.4.21", bridge_id: fixtureId(51, 1), replaced_by_id: fixtureId(54, 2) },
  ];
}
