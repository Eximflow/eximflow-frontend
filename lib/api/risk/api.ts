/**
 * The risk data interface (Group R: SCR-01 screening log, INS-01 insurance policies and declarations). One method
 * per backend operation; the http adapter calls the backend, the mock adapter serves the in-memory demo with the
 * same rules. Both call the generated operations by id.
 */
import type {
  DeclarationCreate,
  DeclarationFilters,
  DeclarationTransition,
  DeclarationUpdate,
  InsuranceDeclaration,
  InsurancePolicy,
  ListOpts,
  MatchDecide,
  Page,
  PolicyCreate,
  PolicyFilters,
  PolicyUpdate,
  Screening,
  ScreeningDetail,
  ScreeningFilters,
  ScreeningLists,
  ScreeningMatch,
  WriteOpts,
} from "./types";

export interface RiskApi {
  /* screening (SCR-01; PTY-03 Screenings tab shows a party's slice) */
  /** list_screening_lists: GET /screening-lists — lists, which are on, their current versions and a notice. */
  listScreeningLists(opts?: { signal?: AbortSignal }): Promise<ScreeningLists>;
  /** list_screenings: GET /screenings — every run across parties, newest first. */
  listScreenings(filters: ScreeningFilters, opts?: ListOpts): Promise<Page<Screening>>;
  /** get_screening: GET /screenings/{screening_id} — with its matches. */
  getScreening(screeningId: string, opts?: { signal?: AbortSignal }): Promise<ScreeningDetail>;
  /** list_party_screenings: GET /parties/{party_id}/screenings — one party's runs, newest first. */
  listPartyScreenings(partyId: string, opts?: ListOpts): Promise<Page<Screening>>;
  /** screen_party: POST /parties/{party_id}/screenings — screen now against the current lists (master:write). */
  runScreening(partyId: string, opts?: WriteOpts): Promise<ScreeningDetail>;
  /** decide_screening_match: POST /screening-matches/{id}/decide — clear, confirm or authorise with a reason (If-Match). */
  decideMatch(matchId: string, body: MatchDecide, opts: WriteOpts): Promise<ScreeningMatch>;

  /* insurance policies (INS-01) */
  listPolicies(filters: PolicyFilters, opts?: ListOpts): Promise<Page<InsurancePolicy>>;
  getPolicy(policyId: string, opts?: { signal?: AbortSignal }): Promise<InsurancePolicy>;
  createPolicy(body: PolicyCreate, opts?: WriteOpts): Promise<InsurancePolicy>;
  updatePolicy(policyId: string, body: PolicyUpdate, opts: WriteOpts): Promise<InsurancePolicy>;
  /** DELETE archives; 409 has_dependents while live declarations or open claims use it. */
  archivePolicy(policyId: string, opts: WriteOpts): Promise<void>;
  /** restore_insurance_policy: POST /insurance-policies/{policy_id}/restore — brings an archived policy back (no If-Match; finance:read + records:archived). */
  restorePolicy(policyId: string): Promise<InsurancePolicy>;

  /* per-shipment declarations (INS-01, SHP insurance panel, PRN-16) */
  listDeclarations(filters: DeclarationFilters, opts?: ListOpts): Promise<Page<InsuranceDeclaration>>;
  getDeclaration(declarationId: string, opts?: { signal?: AbortSignal }): Promise<InsuranceDeclaration>;
  createDeclaration(body: DeclarationCreate, opts?: WriteOpts): Promise<InsuranceDeclaration>;
  /** Drafts only. */
  updateDeclaration(declarationId: string, body: DeclarationUpdate, opts: WriteOpts): Promise<InsuranceDeclaration>;
  /** Drafts only; a declared one is cancelled with a transition. */
  archiveDeclaration(declarationId: string, opts: WriteOpts): Promise<void>;
  /** declare (records it as declared: EximFlow sends nothing to the insurer) · certify · cancel. */
  transitionDeclaration(declarationId: string, body: DeclarationTransition, opts: WriteOpts): Promise<InsuranceDeclaration>;
}
