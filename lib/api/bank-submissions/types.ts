/** Bank submissions (BNK-01…BNK-05, LC-03f): contract types from openapi.json, plus bank facilities (BNK-05). */
import type { OpInit } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";

export type BankSubmission = Schema<"BankSubmissionRead">;
export type BankSubmissionCreate = Schema<"BankSubmissionCreate">;
/** `BankSubmissionCreate` with its server defaults optional (`tenor_days` 0). */
export type BankSubmissionCreateInput = Omit<BankSubmissionCreate, "tenor_days"> & { tenor_days?: number };
export type BankSubmissionUpdate = Schema<"BankSubmissionUpdate">;
export type BankSubmissionStatus = Schema<"BankSubmissionStatus">;
export type BankRoute = Schema<"BankRoute">;
export type SubmissionTransitionIn = Schema<"SubmissionTransitionIn">;
export type SubmissionTarget = SubmissionTransitionIn["to"];
export type AcceptanceIn = Schema<"AcceptanceIn">;
export type BankDiscrepancy = Schema<"app__schemas__bank_submission__DiscrepancyRead">;
export type DiscrepancyCreate = Schema<"DiscrepancyCreate">;
export type DiscrepancyUpdate = Schema<"DiscrepancyUpdate">;
export type DiscrepancyResolution = Schema<"DiscrepancyResolution">;
export type SubmissionDocumentIn = Schema<"SubmissionDocumentIn">;
export type SubmissionDocument = Schema<"SubmissionDocumentRead">;
export type SubmissionWarning = Schema<"SubmissionWarning">;
export type BankSubmissionPage = Schema<"Page_BankSubmissionRead_">;

export type BankSubmissionQuery = NonNullable<OpInit<"list_bank_submissions">["query"]>;

export const BANK_STATUSES: readonly BankSubmissionStatus[] = ["draft", "submitted", "forwarded", "accepted", "settled", "refused", "cancelled"];
export const BANK_ROUTES: readonly BankRoute[] = ["lc", "dp", "da", "direct"];
export const TERMINAL_SUBMISSION_STATUSES: readonly BankSubmissionStatus[] = ["settled", "refused", "cancelled"];
/** Drawings under an LC: what counts against its balance. */
export const DRAWN_STATUSES: readonly BankSubmissionStatus[] = ["submitted", "forwarded", "accepted", "settled"];
/** Not finished yet: blocks closing the LC. */
export const OPEN_DRAWING_STATUSES: readonly BankSubmissionStatus[] = ["submitted", "forwarded", "accepted"];
/** Any drawing that isn't cancelled or refused: blocks cancelling the LC. */
export const LIVE_SUBMISSION_STATUSES: readonly BankSubmissionStatus[] = ["draft", "submitted", "forwarded", "accepted", "settled"];
export const OPEN_DISCREPANCY_STATUSES: readonly DiscrepancyResolution[] = ["open", "waiver_sought"];

/* ------------------------------------------------------------------ */
/* Bank facilities (BNK-05): contract types from openapi.json.         */
/* ------------------------------------------------------------------ */

export type FacilityKind = Schema<"FacilityKind">;
export type DrawdownStatus = Schema<"DrawdownStatus">;
export type BankFacility = Schema<"BankFacilityRead">;
export type FacilityDrawdown = Schema<"FacilityDrawdownRead">;
export type BankFacilityCreate = Schema<"BankFacilityCreate">;
export type BankFacilityUpdate = Schema<"BankFacilityUpdate">;
/** `allow_excess` (default false) records a drawdown above what is available, as an excess the bank allowed. */
export type DrawdownCreate = Omit<Schema<"app__schemas__bank_facility__DrawdownCreate">, "allow_excess"> & { allow_excess?: boolean };
export type DrawdownRepay = Schema<"DrawdownRepay">;
export type BankFacilityPage = Schema<"Page_BankFacilityRead_">;
export type BankFacilityQuery = NonNullable<OpInit<"list_bank_facilities">["query"]>;

/** The jurisdiction-neutral kinds the backend serves; a saved facility shows the server's `kind_label` (pack-named). */
export const FACILITY_KINDS: readonly FacilityKind[] = ["pre_shipment", "pre_shipment_fc", "bill_discounting", "bill_negotiation", "overdraft", "import_loan", "trade_loan"];
