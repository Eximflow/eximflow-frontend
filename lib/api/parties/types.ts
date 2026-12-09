/**
 * Parties domain types (Group D). Everything the backend publishes comes from the generated contract
 * (`lib/api/schema.d.ts`); only the screenings (not in openapi.json yet) are written by hand below, marked `// MOCK:`.
 */
import type { QueryOf, Schema } from "@/lib/api/core/typed";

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

/* ---------------- merge (PTY-09) ---------------- */

/** POST /parties/{party_id}/merge: `party_id` (the duplicate) goes into `into_party_id`; `fields` picks "source" (the duplicate) per profile field. */
export type PartyMergeRequest = Schema<"MergeRequest">;
export type PartyMergeResult = Schema<"MergeResult">;
/** GET /parties/{party_id}/merge-preview: what moves, what conflicts and what blocks the merge. */
export type PartyMergePreview = Schema<"MergePreview">;
export type MergeMove = Schema<"MergeMove">;
export type MergeConflict = Schema<"MergeConflict">;

/** Profile fields the person can take from the duplicate instead of keeping the survivor's value. */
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

export type ScreeningResult = "clear" | "potential_match" | "match";

/** MOCK: GET/POST /parties/{party_id}/screenings not in openapi.json. One sanctions / denied-party check (PTY-10). */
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

/* ---------------- credit limits and exposure (PTY-11, PTY-03e) ---------------- */

export type CreditLimitSource = Schema<"CreditLimitSource">;
/** active, upcoming (starts later) or expired; the backend computes it. */
export type CreditLimitStatus = Schema<"CreditLimitState">;
export type PartyCreditLimit = Schema<"CreditLimitRead">;
export type PartyCreditLimitCreate = Schema<"CreditLimitCreate">;
export type PartyCreditLimitUpdate = Schema<"CreditLimitUpdate">;
export type ExposureStatus = Schema<"ExposureStatus">;
/** GET /parties/{party_id}/exposure: live exposure in the workspace base currency; amounts that can't be converted are listed apart in `unconverted`. */
export type PartyExposure = Schema<"ExposureRead">;
export type ExposureAmount = Schema<"ExposureAmount">;
export type ExposureLimit = Schema<"ExposureLimit">;
