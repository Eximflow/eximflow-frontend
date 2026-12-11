/** Payments overview, ageing, settings (PAY-01, AGE-01) and the P1 money resources (FX-02, CST-01/02, MRG-01). */
import type {
  AgeingQuery,
  AgeingReport,
  ForwardCancel,
  ForwardContract,
  ForwardCreate,
  ForwardQuery,
  ForwardRolloverRequest,
  ForwardUtilise,
  Page,
  PaymentSettings,
  PaymentSettingsUpdate,
  PaymentsSummary,
  ShipmentMargin,
  VendorBill,
  VendorBillCreate,
  VendorBillQuery,
  VendorBillTransitionInput,
  VendorBillUpdate,
} from "./types";

export interface WriteOptions {
  idempotencyKey?: string;
}

export interface PaymentsApi {
  summary(): Promise<PaymentsSummary>;
  ageing(query?: AgeingQuery): Promise<AgeingReport>;
  settings(): Promise<PaymentSettings>;
  /** If-Match optional on the API (the settings' version). */
  updateSettings(body: PaymentSettingsUpdate, version?: number): Promise<PaymentSettings>;
  // FX-02 /fx-contracts
  forwards(query?: ForwardQuery): Promise<Page<ForwardContract>>;
  forward(id: string): Promise<ForwardContract>;
  bookForward(body: ForwardCreate, opts?: WriteOptions): Promise<ForwardContract>;
  utiliseForward(id: string, body: ForwardUtilise, version: number): Promise<ForwardContract>;
  rolloverForward(id: string, body: ForwardRolloverRequest, version: number): Promise<ForwardContract>;
  cancelForward(id: string, body: ForwardCancel, version: number): Promise<ForwardContract>;
  /** Take a utilisation back (the amount returns to the contract's balance); the reason is required. */
  undoForwardUtilisation(id: string, utilisationId: string, reason: string, version: number): Promise<ForwardContract>;
  // CST-01/02 `/vendor-bills` (create, update, archive and transition are real in http mode)
  vendorBills(query?: VendorBillQuery): Promise<Page<VendorBill>>;
  vendorBill(id: string): Promise<VendorBill>;
  createVendorBill(body: VendorBillCreate, opts?: WriteOptions): Promise<VendorBill>;
  updateVendorBill(id: string, body: VendorBillUpdate, version: number): Promise<VendorBill>;
  archiveVendorBill(id: string, version: number): Promise<VendorBill>;
  // --- #79
  transitionVendorBill(id: string, body: VendorBillTransitionInput, version: number): Promise<VendorBill>;
  // --- end #79
  // MRG-01 / SHP-03i / SO-02f
  shipmentMargin(shipmentId: string): Promise<ShipmentMargin>;
  salesOrderMargin(salesOrderId: string): Promise<ShipmentMargin>;
}
