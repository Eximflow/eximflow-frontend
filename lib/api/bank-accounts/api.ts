import type { QueryOf, Schema } from "@/lib/api/core/typed";
import type { BankAccount, BankAccountCreate, BankAccountUpdate } from "./logic";
// #366 refund status
import type { RefundAccountRule, RefundStatusUpdate } from "./refund";

export type BankAccountQuery = QueryOf<"/bank-accounts">;
export type BankAccountPage = Schema<"Page_CompanyBankAccountRead_">;

/** Company bank accounts (SET-04, ONB-02). Writes need `finance:write`; full numbers need `bank:reveal`. */
export interface BankAccountsApi {
  list(query?: BankAccountQuery): Promise<BankAccountPage>;
  get(id: string): Promise<BankAccount>;
  create(body: BankAccountCreate, opts?: { idempotencyKey?: string }): Promise<BankAccount>;
  /** `ifMatch` = `etagOf(account)`; 412 when someone saved first. */
  update(id: string, body: BankAccountUpdate, ifMatch: string): Promise<BankAccount>;
  archive(id: string, ifMatch: string): Promise<void>;
  // --- #366 refund account status (SET-04)
  /** `PUT /bank-accounts/{id}/refund-status` (`finance:write`); `ifMatch` = `etagOf(account)`. */
  setRefundStatus(id: string, body: RefundStatusUpdate, ifMatch: string): Promise<BankAccount>;
  /** `GET /refund-account-rules`: empty when the entity's country pays no refund into a registered account. */
  refundRules(entityId?: string): Promise<RefundAccountRule[]>;
  // --- end #366
}
