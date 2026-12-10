/** Bank submissions (BNK-01…BNK-05, LC-03f): the interface both adapters implement. Screens use the hooks. */
import type {
  AcceptanceIn,
  BankDiscrepancy,
  BankFacility,
  BankFacilityCreate,
  BankFacilityPage,
  BankFacilityQuery,
  BankFacilityUpdate,
  BankSubmission,
  BankSubmissionCreateInput,
  BankSubmissionPage,
  BankSubmissionQuery,
  BankSubmissionUpdate,
  DiscrepancyCreate,
  DiscrepancyUpdate,
  DrawdownCreate,
  DrawdownRepay,
  SubmissionTransitionIn,
} from "./types";

export interface WriteOptions {
  idempotencyKey?: string;
}

export interface BankSubmissionsApi {
  /** BNK-01 / LC-03f: `GET /bank-submissions` (`route`, `status`, `lc_id`, `shipment_id`, `overdue`). */
  list(query?: BankSubmissionQuery): Promise<BankSubmissionPage>;
  get(id: string): Promise<BankSubmission>;
  /** BNK-02: a draft bill. `POST /bank-submissions`. */
  create(body: BankSubmissionCreateInput, opts?: WriteOptions): Promise<BankSubmission>;
  /** Drafts take every term; once submitted only the bank's reference, counterparty bank, notes and documents. */
  update(id: string, body: BankSubmissionUpdate, version: number): Promise<BankSubmission>;
  /** submitted (date, FBN), forwarded, settled (date, amount), refused / cancelled (reason). */
  transition(id: string, body: SubmissionTransitionIn, version: number): Promise<BankSubmission>;
  /** BNK-04 usance bills: acceptance date, maturity, reference. */
  accept(id: string, body: AcceptanceIn, version: number): Promise<BankSubmission>;
  /** BNK-03 record a discrepancy. */
  addDiscrepancy(id: string, body: DiscrepancyCreate, opts?: WriteOptions): Promise<BankDiscrepancy>;
  /** BNK-03 waiver sought, then corrected / waived / refused. `version` is the discrepancy's. */
  updateDiscrepancy(id: string, discrepancyId: string, body: DiscrepancyUpdate, version: number): Promise<BankDiscrepancy>;

  /* BNK-05 bank facilities: `/bank-facilities` and its drawdowns. */
  facilities(query?: BankFacilityQuery): Promise<BankFacilityPage>;
  facility(id: string): Promise<BankFacility>;
  createFacility(body: BankFacilityCreate, opts?: WriteOptions): Promise<BankFacility>;
  updateFacility(id: string, body: BankFacilityUpdate, version: number): Promise<BankFacility>;
  archiveFacility(id: string, version: number): Promise<void>;
  addDrawdown(facilityId: string, body: DrawdownCreate, opts?: WriteOptions): Promise<BankFacility>;
  repayDrawdown(facilityId: string, drawdownId: string, body: DrawdownRepay): Promise<BankFacility>;
}
