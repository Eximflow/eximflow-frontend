/** Bank guarantees (GTE-01, GTE-02): the interface both adapters implement. Screens use the hooks. */
import type { BankGuarantee, BankGuaranteeCreate, BankGuaranteePage, BankGuaranteeQuery, BankGuaranteeUpdate, GuaranteeEventCreate, GuaranteeTransitionBody } from "./types";

export interface WriteOptions {
  idempotencyKey?: string;
}

export interface GuaranteesApi {
  /** GTE-01: `GET /bank-guarantees` (`direction`, `status`, `expiring_within_days`, `linked_record`). */
  list(query?: BankGuaranteeQuery): Promise<BankGuaranteePage>;
  get(id: string): Promise<BankGuarantee>;
  /** Starts as a draft. `POST /bank-guarantees`. */
  create(body: BankGuaranteeCreate, opts?: WriteOptions): Promise<BankGuarantee>;
  /** Draft or active only; once active the amount, currency and issue date are fixed. */
  update(id: string, body: BankGuaranteeUpdate, version: number): Promise<BankGuarantee>;
  /** Reduction, claim, extension or release. */
  addEvent(id: string, body: GuaranteeEventCreate, version: number): Promise<BankGuarantee>;
  /** active, released, cancelled (with a reason). */
  transition(id: string, body: GuaranteeTransitionBody, version: number): Promise<BankGuarantee>;
}
