/**
 * Risk domain types (Group R): sanctions / denied-party screening (SCR-01) and insurance policies with
 * per-shipment declarations (INS-01).
 *
 * Screening uses the generated types (openapi.json; ADRs 0234, 0235). Insurance keeps hand-written shapes that
 * match the generated schema field for field (read models use plain strings for enums); generated types are
 * reused wherever one exists (MoneyRead, TransportMode, PartyRole).
 */
import type { Schema } from "@/lib/api/core/typed";

export type Money = Schema<"MoneyRead">;
export type TransportMode = Schema<"app__core__shipment_constants__TransportMode">;

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

export interface ListOpts {
  cursor?: string | null;
  limit?: number;
  signal?: AbortSignal;
}

export interface WriteOpts {
  ifMatch?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

/* ================================================================== */
/* screening (ADR 0234 lists and matching, ADR 0235 screenings/holds)  */
/* ================================================================== */
/* The backend's own shapes (openapi.json): list_screening_lists, list_screenings, get_screening,              */
/* list_party_screenings, screen_party, decide_screening_match.                                                */

/** The official lists screened against (GLOBAL_PLAN §5.5). `fake` exists only outside production. */
export type ScreeningListCode = Schema<"ScreeningListCode">;
export type ListEntityType = Schema<"ListEntityType">;
export type ListNameKind = Schema<"ListNameKind">;
export type ListVersionStatus = Schema<"ListVersionStatus">;
/** How the matcher weighs an alias (the demo matcher's listed names; not part of the API). */
export type AliasStrength = "strong" | "weak";
export type ScreeningTrigger = Schema<"ScreeningTrigger">;
export type ScreeningStatus = Schema<"ScreeningStatus">;
export type MatchType = Schema<"app__core__screening_constants__MatchType">;
/** pending · cleared · confirmed · authorised · superseded (a newer screening replaced it). */
export type MatchStatus = Schema<"app__core__screening_constants__MatchStatus">;
/** cleared (screening:decide) · confirmed (screening:decide) · authorised (screening:authorise + reference). */
export type MatchDecision = Schema<"MatchDecision">;

/** GET /screening-lists: one list, whether it is on, and the version screened against. */
export type ScreeningList = Schema<"ScreeningListRead">;
export type ListVersion = Schema<"ListVersionRead">;
/** GET /screening-lists: the lists and a `notice` (e.g. lists off by default for licence reasons). */
export type ScreeningLists = Schema<"ScreeningListsRead">;
/** A list and the version one screening used. */
export type ScreenedList = Schema<"ScreenedList">;

/** GET /screenings: one run for one party. The party's name is `screened_names[0]` (the API returns no party name). */
export type Screening = Schema<"ScreeningRead">;
/** GET /screenings/{screening_id}, POST /parties/{party_id}/screenings: with its matches. */
export type ScreeningDetail = Schema<"ScreeningDetail">;
/** One potential hit inside a screening. Versioned: deciding sends If-Match. `carried_from_id`: decision carried from an earlier run. */
export type ScreeningMatch = Schema<"ScreeningMatchRead">;
/** Body of POST /screening-matches/{id}/decide. Reason ≥ 10 characters; `authorised` needs `authorisation_reference`. */
export type MatchDecide = Schema<"MatchDecisionRequest">;

/** list_screenings query. */
export interface ScreeningFilters {
  party_id?: string;
  status?: ScreeningStatus;
  /** Only runs with a match that holds (pending, or confirmed without an authorisation). */
  unresolved?: boolean;
  /** Only each party's newest run. */
  latest_only?: boolean;
}

/* ================================================================== */
/* insurance (INS-01)                                                  */
/* ================================================================== */

export type PolicyKind = "marine_open" | "marine_single" | "credit";
/** Computed from validity: upcoming → active → expiring (≤ 30 days) → expired. */
export type PolicyStatus = "upcoming" | "active" | "expiring" | "expired";
export type CoverClause = "icc_a" | "icc_b" | "icc_c" | "icc_air" | "war" | "strikes";
export type BuyerLimitStatus = "approved" | "pending" | "refused" | "cancelled";

export interface Deductible {
  kind: "amount" | "percent";
  /** For kind "amount": the excess per claim, in the policy currency. */
  amount: string | null;
  /** For kind "percent": percent of the insured value (decimal string, "0.5"). */
  percent: string | null;
}

/** Credit insurance: the insurer's limit on one buyer. */
export interface BuyerLimit {
  id: string;
  party_id: string;
  party_name: string;
  country: string;
  limit: Money;
  status: BuyerLimitStatus;
  valid_to: string | null;
}

export interface MarineTerms {
  clauses: CoverClause[];
  modes: TransportMode[];
  /** Largest insured value per shipment ("per bottom" limit). */
  per_shipment_limit: Money;
  /** Total insured value the policy covers in its period (open covers); null = no aggregate. */
  annual_limit: Money | null;
  /** Premium rate in percent of the insured value ("0.0750"). */
  rate_pct: string;
  min_premium: Money | null;
  deductible: Deductible;
  /** Uplift over CIF/CIP value; Incoterms 2020 CIF/CIP minimum is 10. */
  uplift_pct: string;
  /** Days after departure a declaration may still be made; 0 = before departure. */
  declare_within_days: number;
  /** Days from discovery to notify a loss. */
  notice_days: number;
}

export interface CreditTerms {
  /** Percent of an insured loss the insurer pays ("90"). */
  insured_pct: string;
  max_credit_days: number;
  /** Days after the original due date to notify a threatened loss (overdue). */
  notification_days: number;
  /** Days after notification before a claim can be filed (protracted default). */
  waiting_days: number;
  /** Buyers the workspace may cover on its own judgement, up to this amount. */
  discretionary_limit: Money | null;
  buyer_limits: BuyerLimit[];
}

/** get_insurance_policy: GET /insurance-policies/{policy_id}. The server computes `status` and the usage figures. */
export interface InsurancePolicy {
  id: string;
  kind: PolicyKind;
  policy_no: string;
  insurer_party_id: string | null;
  insurer_name: string;
  broker_name: string | null;
  currency: string;
  valid_from: string;
  valid_to: string;
  status: PolicyStatus;
  marine: MarineTerms | null;
  credit: CreditTerms | null;
  notes: string | null;
  /** Usage under the policy (open covers): sum of declared insured values in the period. */
  declared_total: Money;
  declarations_count: number;
  open_claims_count: number;
  version: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PolicyFilters {
  q?: string;
  kind?: PolicyKind;
  status?: PolicyStatus;
  include_archived?: boolean;
}

/** create_insurance_policy body. `status`, usage and audit fields are the server's. */
export interface PolicyCreate {
  kind: PolicyKind;
  policy_no: string;
  insurer_party_id?: string | null;
  insurer_name: string;
  broker_name?: string | null;
  currency: string;
  valid_from: string;
  valid_to: string;
  marine?: MarineTerms | null;
  credit?: Omit<CreditTerms, "buyer_limits"> & { buyer_limits?: Omit<BuyerLimit, "id">[] } | null;
  notes?: string | null;
}

export type PolicyUpdate = Partial<Omit<PolicyCreate, "kind">>;

export type DeclarationStatus = "draft" | "declared" | "certified" | "cancelled";

/** get_insurance_declaration — one shipment declared under an open policy. The server computes cif, insured value, premium and `late`. */
export interface InsuranceDeclaration {
  id: string;
  ref: string;
  policy_id: string;
  policy_no: string;
  shipment_id: string;
  shipment_ref: string;
  buyer_name: string;
  origin: string;
  destination: string;
  mode: TransportMode;
  departure_date: string;
  goods_description: string;
  incoterm: string;
  /** Commercial invoice value (what the Incoterm includes). */
  invoice_value: Money;
  /** Freight when the Incoterm doesn't include it (FOB/FCA/EXW); else null. */
  freight: Money | null;
  /** CIF/CIP value the insured value builds on. */
  cif_value: Money;
  uplift_pct: string;
  insured_value: Money;
  rate_pct: string;
  premium: Money;
  status: DeclarationStatus;
  certificate_no: string | null;
  declared_at: string | null;
  declared_by_name: string | null;
  /** Declared after the policy's window (`declare_within_days`). */
  late: boolean;
  /** The insured value is over a policy limit (the server flags it on save). */
  over_limit: boolean;
  over_limit_kind: "per_shipment" | "annual" | null;
  cancel_reason: string | null;
  version: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeclarationFilters {
  q?: string;
  policy_id?: string;
  shipment_id?: string;
  status?: DeclarationStatus;
}

/** create_insurance_declaration body (values are computed server-side from the policy). */
export interface DeclarationCreate {
  policy_id: string;
  shipment_id: string;
  /** Ignored: the server derives it from the shipment (the http adapter never sends it; the mock uses it as a fallback). */
  shipment_ref?: string;
  buyer_name: string;
  origin: string;
  destination: string;
  mode: TransportMode;
  departure_date: string;
  goods_description: string;
  incoterm: string;
  invoice_value: Money;
  freight?: Money | null;
  /** Defaults to the policy's uplift. */
  uplift_pct?: string | null;
}

export type DeclarationUpdate = Partial<Omit<DeclarationCreate, "policy_id" | "shipment_id">>;

/** transition_insurance_declaration body. */
export type DeclarationTransition =
  | { to: "declared" }
  | { to: "certified"; certificate_no: string }
  | { to: "cancelled"; reason: string };
