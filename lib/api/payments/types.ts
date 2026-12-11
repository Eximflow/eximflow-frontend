/**
 * Money types. Contract types are aliases of the generated schema (`lib/api/schema.d.ts`); the P1 resources that
 * aren't in openapi.json yet (forward contracts, vendor bills, shipment margin) are written here in the backend's
 * style (decimal strings, ISO codes, `version`, `*_label`) and served by the mock adapter (`// MOCK:` in http.ts).
 */
import type { QueryOf, Schema } from "@/lib/api/core/typed";

// ---------------------------------------------------------------- contract (openapi.json)

export type PaymentsSummary = Schema<"PaymentsSummary">;
export type CurrencyAmount = Schema<"app__schemas__payments__CurrencyAmount">;
export type BucketTotal = Schema<"BucketTotal">;
export type AgeingBucket = Schema<"AgeingBucket">;
export type AgeingReport = Schema<"AgeingReport">;
export type AgeingGroup = Schema<"AgeingGroup">;
export type AgeingCurrency = Schema<"AgeingCurrency">;
export type AgeingAmount = Schema<"AgeingAmount">;
export type AgeingBase = Schema<"AgeingBase">;
export type AgeingRateUsed = Schema<"AgeingRateUsed">;
export type AgeingQuery = QueryOf<"/payments/ageing">;
export type FxRateSource = Schema<"FxRateSource">;
export type FxRate = Schema<"FxRateRead">;
export type PaymentSettings = Schema<"PaymentSettingsRead">;
export type PaymentSettingsUpdate = Schema<"PaymentSettingsUpdate">;
export type LabelledCode = Schema<"LabelledCode">;

/** A decimal amount with its ISO 4217 currency (what `lib/format.ts` formats). */
export interface Money {
  amount: string;
  currency: string;
}

// ---------------------------------------------------------------- P1

/** FX-02, from the contract (`/fx-contracts`, backend #236 and #240). */
export type ForwardStatus = Schema<"FxContractStatus">;
export type ForwardUtilisation = Schema<"FxContractUtilisationRead">;
export type ForwardRollover = Schema<"FxContractRolloverRead">;
/**
 * The API always sends these four; they are optional here only so the mock and existing fixtures can omit them.
 * TODO(#87 follow-up): make them required once the logic.test.ts fixture carries them.
 */
type ForwardOptional = "bank_party_id" | "bank_ref" | "archived_at" | "cancel_spot_rate";
export type ForwardContract = Omit<Schema<"FxContractRead">, ForwardOptional> & Partial<Pick<Schema<"FxContractRead">, ForwardOptional>>;
/** Amounts and rates go out as decimal strings (the contract also accepts numbers; we never send them). */
type DecimalStrings<T, K extends keyof T> = Omit<T, K> & { [P in K]: string };
export type ForwardCreate = DecimalStrings<Schema<"FxContractCreate">, "amount" | "rate">;
export type ForwardUpdate = Schema<"FxContractUpdate">;
export type ForwardUtilise = DecimalStrings<Schema<"FxContractUtilise">, "amount" | "spot_rate">;
export type ForwardRolloverRequest = DecimalStrings<Schema<"FxContractRollover">, "to_rate">;
export type ForwardCancel = DecimalStrings<Schema<"FxContractCancel">, "spot_rate">;
/** A forward utilisation as the receipt detail lists it. */
export type ReceiptForwardUtilisation = Schema<"ForwardUtilisationRead">;
export type ForwardQuery = QueryOf<"/fx-contracts">;

export interface Page<T> {
  items: T[];
  next_cursor?: string | null;
}

/** CST-01/02: shipment-cost (service) bills on `/vendor-bills`; the screens' view of the backend's `VendorBillRead` (see `real-bills.ts`). */
export type VendorBillCategory = "freight" | "customs_broker" | "transport" | "inspection" | "bank" | "insurance" | "port" | "other";
export type VendorBillStatus = "unpaid" | "partly_paid" | "paid" | "disputed";

export interface VendorBillLine {
  id: string;
  category: VendorBillCategory;
  description: string;
  amount: string;
  tax_amount: string;
  // --- #79
  /** What this line charges to shipments (a detail carries them per line; the mock leaves them off). */
  allocations?: VendorBillAllocation[];
  // --- end #79
}

export interface VendorBillAllocation {
  id: string;
  shipment_id: string;
  shipment_ref: string | null;
  amount: string;
}

export interface VendorBill {
  id: string;
  vendor_id: string;
  vendor_name: string | null;
  bill_no: string;
  bill_date: string;
  due_date: string | null;
  currency: string;
  lines: VendorBillLine[];
  subtotal: string;
  tax_total: string;
  total: string;
  paid_amount: string;
  outstanding_amount: string;
  allocations: VendorBillAllocation[];
  allocated_amount: string;
  status: VendorBillStatus;
  status_label: string;
  notes: string | null;
  archived_at: string | null;
  amounts_visible: boolean;
  /** Set by the real list adapter: the one cost category the list was filtered by (list rows carry no lines). */
  listed_category?: VendorBillCategory | null;
  // --- #79
  /** Set by the real list adapter: the shipment the list was filtered by (list rows carry no allocations). */
  listed_shipment_id?: string | null;
  /** The backend's own status (draft, approved, partially_paid, paid, cancelled); absent in mock mode. */
  api_status?: "draft" | "approved" | "partially_paid" | "paid" | "cancelled";
  /** Total less what is allocated to shipments (tax is never allocated); absent in mock mode. */
  unallocated_amount?: string | null;
  // --- end #79
  version: number;
  created_at: string;
}

export interface VendorBillLineInput {
  category: VendorBillCategory;
  description: string;
  amount: string;
  tax_amount?: string | null;
  // --- #79
  /** The saved line this is (edits); lines of a saved service bill can't change, only what they are charged to. */
  id?: string;
  /** Part of this line's amount charged to a shipment each; together never more than the line. */
  allocations?: VendorBillAllocationInput[];
  // --- end #79
}

export interface VendorBillAllocationInput {
  shipment_id: string;
  amount: string;
}

export interface VendorBillCreate {
  vendor_id: string;
  bill_no: string;
  bill_date: string;
  due_date?: string | null;
  currency: string;
  lines: VendorBillLineInput[];
  allocations?: VendorBillAllocationInput[];
  notes?: string | null;
}

export type VendorBillUpdate = Partial<Omit<VendorBillCreate, "vendor_id">> & { status?: VendorBillStatus; paid_amount?: string };

export interface VendorBillQuery {
  // --- #79
  /** `service` for the shipment-costs list (the real API lists goods bills too). */
  kind?: "service" | "goods" | null;
  // --- end #79
  vendor_id?: string | null;
  shipment_id?: string | null;
  category?: VendorBillCategory | null;
  status?: VendorBillStatus[] | null;
  q?: string | null;
  include_archived?: boolean;
  cursor?: string | null;
  limit?: number | null;
}

// --- #79
/** `POST /vendor-bills/{id}/transitions`. */
export interface VendorBillTransitionInput {
  to: "approved" | "draft" | "cancelled";
  reason?: string | null;
}
// --- end #79

/** MRG-01. `// MOCK: GET /shipments/{id}/margin` (API_PLAN §11, status "new"). */
export type MarginLineKey =
  | "revenue"
  | "product_cost"
  | "freight"
  | "customs_broker"
  | "inland"
  | "insurance"
  | "inspection"
  | "bank_charges"
  | "fx"
  | "incentives"
  | "other";

export interface MarginLine {
  key: MarginLineKey;
  label: string;
  /** Revenue and incentives add; costs subtract. Amounts are positive in base currency. */
  kind: "income" | "cost";
  costed: string | null;
  actual: string | null;
}

export interface ShipmentMargin {
  shipment_id: string;
  currency: string;
  lines: MarginLine[];
  costed_margin: string | null;
  actual_margin: string | null;
  costed_margin_pct: string | null;
  actual_margin_pct: string | null;
  amounts_visible: boolean;
  /** "Actual" isn't final while bills or receipts are still to come. */
  provisional: boolean;
}
