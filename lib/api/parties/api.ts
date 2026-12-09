/**
 * The parties data interface (Group D). One method per backend operation (operationId in the comment); the
 * `http` adapter calls the backend, the `mock` adapter serves the in-memory demo with the same rules.
 *
 * Writes to versioned records take `ifMatch` (the record's ETag, `etagOf(record)`): a stale one is a 412
 * ConflictError, a missing one a 428. Creates take an `idempotencyKey` so a retry after a network error
 * creates the record once.
 */
import type {
  Address,
  AddressCreate,
  AddressUpdate,
  BankVerify,
  Contact,
  ContactCreate,
  ContactUpdate,
  DocumentRequirement,
  DocumentRequirementCreate,
  DocumentRequirementUpdate,
  DocumentRequirementWrite,
  LearnedFact,
  Party,
  PartyBankAccount,
  PartyBankAccountCreate,
  PartyBankAccountUpdate,
  PartyBoard,
  PartyCreate,
  PartyCreditLimit,
  PartyCreditLimitCreate,
  PartyCreditLimitUpdate,
  PartyDetail,
  PartyExposure,
  PartyFilters,
  PartyGroupBy,
  PartyMergePreview,
  PartyMergeRequest,
  PartyMergeResult,
  PartyPage,
  PartyScreening,
  PartyScreeningCreate,
  PartySummary,
  PartyUpdate,
} from "./types";

export interface WriteOpts {
  ifMatch?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export interface ListOpts {
  cursor?: string | null;
  limit?: number;
  signal?: AbortSignal;
}

export interface PartiesApi {
  /* parties (PTY-01, PTY-02, PTY-03) */
  /** list_parties: GET /parties (cursor page, sorted by legal name). */
  list(filters: PartyFilters, opts?: ListOpts): Promise<PartyPage>;
  /** list_parties with group_by: the board (counts per group, first 20 per group). */
  board(groupBy: PartyGroupBy, filters: PartyFilters & { show_empty?: boolean }, opts?: { signal?: AbortSignal }): Promise<PartyBoard>;
  /** get_party: GET /parties/{party_id} (with addresses and live contacts; archived parties stay readable). */
  get(partyId: string, opts?: { signal?: AbortSignal }): Promise<PartyDetail>;
  /** create_party: POST /parties. */
  create(body: PartyCreate, opts?: WriteOpts): Promise<Party>;
  /** update_party: PATCH /parties/{party_id} (If-Match). */
  update(partyId: string, body: PartyUpdate, opts: WriteOpts): Promise<Party>;
  /** delete_party: DELETE /parties/{party_id} — archives; 409 has_dependents lists the open work. */
  archive(partyId: string, opts: WriteOpts): Promise<void>;
  /** restore_party: POST /parties/{party_id}/restore (owners and admins). */
  restore(partyId: string): Promise<Party>;
  /** get_party_summary: GET /parties/{party_id}/summary (PTY-03a/g/h). */
  summary(partyId: string, opts?: { signal?: AbortSignal }): Promise<PartySummary>;

  /* contacts (PTY-03b, PTY-04) */
  listContacts(partyId: string, opts?: { signal?: AbortSignal }): Promise<Contact[]>;
  getContact(partyId: string, contactId: string): Promise<Contact>;
  addContact(partyId: string, body: ContactCreate, opts?: WriteOpts): Promise<Contact>;
  updateContact(partyId: string, contactId: string, body: ContactUpdate): Promise<Contact>;
  /** delete_contact: archives (clears the primary flag). */
  archiveContact(partyId: string, contactId: string): Promise<void>;
  restoreContact(partyId: string, contactId: string): Promise<Contact>;

  /* addresses (PTY-03c, PTY-05) */
  listAddresses(partyId: string, opts?: { signal?: AbortSignal }): Promise<Address[]>;
  getAddress(partyId: string, addressId: string): Promise<Address>;
  addAddress(partyId: string, body: AddressCreate, opts?: WriteOpts): Promise<Address>;
  updateAddress(partyId: string, addressId: string, body: AddressUpdate): Promise<Address>;
  archiveAddress(partyId: string, addressId: string): Promise<void>;

  /* bank accounts (PTY-03d, PTY-06, PTY-07) */
  listBankAccounts(partyId: string, opts?: { signal?: AbortSignal }): Promise<PartyBankAccount[]>;
  getBankAccount(partyId: string, accountId: string): Promise<PartyBankAccount>;
  createBankAccount(partyId: string, body: PartyBankAccountCreate, opts?: WriteOpts): Promise<PartyBankAccount>;
  /** Any change to the details resets verification. */
  updateBankAccount(partyId: string, accountId: string, body: PartyBankAccountUpdate, opts: WriteOpts): Promise<PartyBankAccount>;
  archiveBankAccount(partyId: string, accountId: string, opts: WriteOpts): Promise<void>;
  /** verify_party_bank_account: the second person confirms the call-back. */
  verifyBankAccount(partyId: string, accountId: string, body: BankVerify): Promise<PartyBankAccount>;

  /* document requirements (PTY-03f, PTY-08) */
  listDocumentRequirements(partyId: string, opts?: { includeArchived?: boolean; signal?: AbortSignal }): Promise<DocumentRequirement[]>;
  createDocumentRequirement(partyId: string, body: DocumentRequirementCreate, opts?: WriteOpts): Promise<DocumentRequirementWrite>;
  updateDocumentRequirement(partyId: string, ruleId: string, body: DocumentRequirementUpdate, opts: WriteOpts): Promise<DocumentRequirementWrite>;
  archiveDocumentRequirement(partyId: string, ruleId: string, opts: WriteOpts): Promise<void>;

  /* learned facts (PTY-12) */
  /** party_memory: GET /parties/{party_id}/memory. */
  listFacts(partyId: string, opts?: { signal?: AbortSignal }): Promise<LearnedFact[]>;
  /** confirm_memory: POST /memory/{memory_id}/confirm. */
  confirmFact(factId: string, note?: string | null): Promise<LearnedFact>;
  /** reject_memory: POST /memory/{memory_id}/reject. */
  rejectFact(factId: string, note?: string | null): Promise<LearnedFact>;

  /* merge (PTY-09) */
  /** preview_party_merge: GET /parties/{party_id}/merge-preview (`partyId` is the duplicate). */
  mergePreview(partyId: string, params: { intoPartyId: string; takeFromDuplicate?: string[] }, opts?: { signal?: AbortSignal }): Promise<PartyMergePreview>;
  /** merge_party: POST /parties/{party_id}/merge. */
  merge(partyId: string, body: PartyMergeRequest, opts?: WriteOpts): Promise<PartyMergeResult>;

  /* screenings (PTY-10) — MOCK: not in openapi.json yet */
  /** MOCK: GET /parties/{party_id}/screenings (PTY-10). */
  listScreenings(partyId: string, opts?: { signal?: AbortSignal }): Promise<PartyScreening[]>;
  /** MOCK: POST /parties/{party_id}/screenings. */
  recordScreening(partyId: string, body: PartyScreeningCreate, opts?: WriteOpts): Promise<PartyScreening>;

  /* credit limits and exposure (PTY-11, PTY-03e, SO-08) */
  /** list_credit_limits: GET /parties/{party_id}/credit-limits. */
  listCreditLimits(partyId: string, opts?: { includeArchived?: boolean; signal?: AbortSignal }): Promise<PartyCreditLimit[]>;
  /** create_credit_limit: POST /parties/{party_id}/credit-limits. */
  createCreditLimit(partyId: string, body: PartyCreditLimitCreate, opts?: WriteOpts): Promise<PartyCreditLimit>;
  /** update_credit_limit: PATCH /parties/{party_id}/credit-limits/{credit_limit_id} (If-Match). */
  updateCreditLimit(partyId: string, limitId: string, body: PartyCreditLimitUpdate, opts: WriteOpts): Promise<PartyCreditLimit>;
  /** delete_credit_limit: DELETE …/{credit_limit_id} (If-Match); archives the limit. */
  archiveCreditLimit(partyId: string, limitId: string, opts: WriteOpts): Promise<void>;
  /** get_exposure: GET /parties/{party_id}/exposure. */
  exposure(partyId: string, opts?: { signal?: AbortSignal }): Promise<PartyExposure>;
}
