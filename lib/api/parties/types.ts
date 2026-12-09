/**
 * Parties domain types (Group D). Everything the backend publishes comes from the generated contract
 * (`lib/api/schema.d.ts`); only the P1 endpoints that aren't in openapi.json yet (merge, screenings, credit
 * limits, exposure) are written by hand below, each marked `// MOCK:` with the endpoint it stands for.
 */
import type { QueryOf, Schema } from "@/lib/api/core/typed";
import type { Dependent } from "@/lib/api/core/errors";
import type { Money } from "@/lib/api/core/types";

/** A create body as callers write it: fields the API defaults are optional (the generated type marks them required). */
type WithDefaults<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

/* ---------------- parties ---------------- */

export type Party = Schema<"PartyRead">;
export type PartyDetail = Schema<"PartyDetail">;
export type PartyCreate = Schema<"PartyCreate">;
export type PartyUpdate = Schema<"PartyUpdate">;
export type PartyRole = Schema<"PartyRole">;
export type PartyGroupBy = Schema<"PartyGroupBy">;
export type PartyBoard = Schema<"PartyBoard">;
export type PartyGroup = Schema<"PartyGroup">;
export type PartyPage = Schema<"Page_PartyRead_">;
export type PartySummary = Schema<"PartySummary">;
export type MoneyTotal = Schema<"app__schemas__party__MoneyTotal">;
export type TaxId = Schema<"TaxId">;
/** A tax id as read back: its pack's check and status are computed on every read. */
export type TaxIdRead = Schema<"TaxIdRead">;
export type Channel = Schema<"Channel">;
export type Incoterm = Schema<"app__core__order_constants__IncotermCode">;

/** `GET /parties` query (list or board). */
export type PartiesQuery = QueryOf<"/parties">;
/** The list filters a screen controls (cursor and limit belong to the infinite list). */
export type PartyFilters = Omit<PartiesQuery, "cursor" | "limit" | "group_by" | "show_empty">;

/* ---------------- contacts and addresses ---------------- */

export type Contact = Schema<"ContactRead">;
export type ContactCreate = WithDefaults<Schema<"ContactCreate">, "is_primary">;
export type ContactUpdate = Schema<"ContactUpdate">;

export type Address = Schema<"AddressRead">;
export type AddressCreate = WithDefaults<Schema<"AddressCreate">, "is_default">;
export type AddressUpdate = Schema<"AddressUpdate">;
export type AddressKind = Schema<"AddressKind">;

/* ---------------- bank accounts ---------------- */

export type PartyBankAccount = Schema<"PartyBankAccountRead">;
export type PartyBankAccountCreate = WithDefaults<Schema<"PartyBankAccountCreate">, "is_default">;
export type PartyBankAccountUpdate = Schema<"PartyBankAccountUpdate">;
export type BankVerify = Schema<"BankVerify">;
export type BankVerificationMethod = Schema<"BankVerificationMethod">;
export type BankVerificationStatus = Schema<"BankVerificationStatus">;

/* ---------------- document requirements ---------------- */

export type DocumentRequirement = Schema<"PartyDocumentRequirementRead">;
export type DocumentRequirementCreate = WithDefaults<Schema<"PartyDocumentRequirementCreate">, "is_active" | "level" | "needed_by_stage" | "provider">;
export type DocumentRequirementUpdate = Schema<"PartyDocumentRequirementUpdate">;
export type DocumentRequirementWrite = Schema<"PartyDocumentRequirementWrite">;
export type Legalisation = Schema<"Legalisation">;
export type RequirementLevel = Schema<"RequirementLevel">;
export type RequirementStage = Schema<"RequirementStage">;
export type RuleProvider = Schema<"RuleProvider">;
export type RuleConditions = Schema<"RuleConditions-Output">;

/* ---------------- learned facts (memory) ---------------- */

export type LearnedFact = Schema<"MemoryRead">;
export type MemoryDecision = Schema<"MemoryDecision">;
export type MemoryStatus = Schema<"MemoryStatus">;
export type MemoryKind = Schema<"MemoryKind">;
export type MemorySource = Schema<"MemorySource">;

/* ---------------- P1: merge, screening, credit (not in openapi.json yet) ---------------- */

/** MOCK: POST /parties/{party_id}/merge not in openapi.json. Merges `party_id` (the duplicate) into `into_party_id`. */
export interface PartyMergeRequest {
  into_party_id: string;
  /**
   * Fields the surviving record takes from the duplicate instead of keeping its own (PTY-09 field compare).
   * Lists (roles, tax ids, email domains) are unioned regardless.
   */
  take_from_duplicate?: MergeableField[];
}

export type MergeableField =
  | "legal_name"
  | "display_name"
  | "website"
  | "default_currency"
  | "default_incoterm"
  | "default_incoterm_place"
  | "payment_terms_days"
  | "preferred_channel"
  | "language"
  | "notes";

/** MOCK: response of POST /parties/{party_id}/merge. */
export interface PartyMergeResult {
  party: Party;
  /** The duplicate, now archived with a pointer to the survivor. */
  merged_party_id: string;
  /** Records re-pointed from the duplicate to the survivor. */
  repointed: Dependent[];
  contacts_moved: number;
  addresses_moved: number;
  bank_accounts_moved: number;
}

export type ScreeningResult = "clear" | "potential_match" | "match";

/**
 * A hand-recorded sanctions check (the old PTY-10 form; `logic/screening.ts` still validates it). The party record
 * now shows the backend's screenings (`@/lib/api/risk`: list_party_screenings, screen_party).
 */
export interface PartyScreening {
  id: string;
  party_id: string;
  /** Lists checked, e.g. "UN consolidated", "OFAC SDN", "EU consolidated", "UK OFSI". */
  lists: string[];
  screened_at: string;
  result: ScreeningResult;
  /** Required for a potential match or a match: what was found and why it is (not) the party. */
  note: string | null;
  /** Provider or tool reference for the check, when there is one. */
  reference: string | null;
  reviewer_id: string;
  reviewer_name: string;
  created_at: string;
}

export interface PartyScreeningCreate {
  lists: string[];
  screened_at: string;
  result: ScreeningResult;
  note?: string | null;
  reference?: string | null;
}

export type CreditLimitSource = "internal" | "credit_insurer" | "export_credit_agency" | "bank";
export type CreditLimitStatus = "active" | "scheduled" | "expired" | "superseded";

/** MOCK: GET/POST /parties/{party_id}/credit-limits, PATCH …/{credit_limit_id} not in openapi.json (PTY-11). */
export interface PartyCreditLimit {
  id: string;
  party_id: string;
  /** Decimal string, never a float. */
  amount: string;
  currency: string;
  source: CreditLimitSource;
  /** Insurer or agency name (e.g. a credit insurer or export credit agency) when the source isn't internal. */
  provider: string | null;
  policy_ref: string | null;
  valid_from: string;
  valid_to: string | null;
  conditions: string | null;
  status: CreditLimitStatus;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface PartyCreditLimitCreate {
  amount: string;
  currency: string;
  source: CreditLimitSource;
  provider?: string | null;
  policy_ref?: string | null;
  valid_from: string;
  valid_to?: string | null;
  conditions?: string | null;
}

export type PartyCreditLimitUpdate = Partial<PartyCreditLimitCreate>;

export type ExposureStatus = "no_limit" | "ok" | "near" | "over";

/** MOCK: GET /parties/{party_id}/exposure not in openapi.json. Open orders + receivables against the active limit. */
export interface PartyExposure {
  party_id: string;
  currency: string;
  limit: Money | null;
  open_orders: Money;
  receivables: Money;
  overdue: Money;
  exposure: Money;
  available: Money | null;
  /** "62.40" (percent, 2 decimals) or null without a limit. */
  utilisation_pct: string | null;
  status: ExposureStatus;
}
