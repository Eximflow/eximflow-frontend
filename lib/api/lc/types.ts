/** Letters of credit (LC-01…LC-06): contract types from openapi.json, plus the view types the screens use. */
import type { OpInit } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";

export type LetterOfCredit = Schema<"LCRead">;
export type LCCreate = Schema<"LCCreate">;
/** `LCCreate` with its server default optional (`status` defaults to "received"). */
export type LCCreateInput = Omit<LCCreate, "status"> & { status?: LCCreate["status"] };
export type LCUpdate = Schema<"LCUpdate">;
export type LCStatus = Schema<"LCStatus">;
export type LCTransitionIn = Schema<"LCTransitionIn">;
export type LCRole = Schema<"LCRole">;
/** Import LC (we are the applicant): the application for an import purchase order. */
export type LCFromPurchaseOrder = Schema<"LCFromPurchaseOrder">;
/** 202 to `applied`: the application went to Approvals; the LC moves when it is approved. */
export type LCApplicationSubmitted = Schema<"LCApplicationSubmitted">;
/** A supplier's presentation our bank notified us of under an import LC (LC-03f, applicant mode). */
export type PresentationReceived = Schema<"LCPresentationReceivedRead">;
export type PresentationReceivedCreate = Schema<"LCPresentationReceivedCreate">;
export type PresentationReceivedStatus = Schema<"LCPresentationReceivedStatus">;
export type PresentationDecision = Schema<"PresentationDecision">;
export type PresentationDiscrepancy = Schema<"PresentationDiscrepancy">;
export type PresentedDocument = Schema<"PresentedDocument">;
/** 202 to `accept` with discrepancies: the `accept_lc_discrepancies` approval that will accept the documents. */
export type PresentationUnderReview = Schema<"LCPresentationUnderReview">;
export type LCPage = Schema<"Page_LCRead_">;
export type LCAmendment = Schema<"LCAmendmentRead">;
export type LCAmendmentCreate = Schema<"LCAmendmentCreate">;
export type LCAmendmentStatus = Schema<"LCAmendmentStatus">;
export type LCLink = Schema<"LCLinkRead">;
export type LCLinkCreate = Schema<"LCLinkCreate">;
export type LCLinkType = Schema<"LCLinkType">;
export type LCCondition = Schema<"LCConditionRead">;
export type LCConditionKind = Schema<"LCConditionKind">;
export type LCRequiredDocument = Schema<"LCRequiredDocumentRead">;
export type ShipmentTerm = Schema<"ShipmentTerm">;
export type Scrutiny = Schema<"ScrutinyRead">;
export type ScrutinyItem = Schema<"ScrutinyItemRead">;
export type ScrutinyItemIn = Schema<"ScrutinyItemIn">;
export type ScrutinyUpdate = Schema<"ScrutinyUpdate">;
export type ScrutinyDecision = Schema<"ScrutinyDecision">;
export type ScrutinySummary = Schema<"ScrutinySummary">;
export type Utilisation = Schema<"UtilisationRead">;
export type Drawing = Schema<"DrawingRead">;

export type LCListQuery = NonNullable<OpInit<"list_letters_of_credit">["query"]>;

export interface WriteOptions {
  idempotencyKey?: string;
}

/** Statuses after which an LC can't change (backend LC_ENDED_STATUSES). */
export const LC_ENDED_STATUSES: readonly LCStatus[] = ["expired", "closed", "cancelled"];
/** Statuses of an import LC's own flow (we apply, the bank issues). */
export const LC_APPLICANT_STATUSES: readonly LCStatus[] = ["application_draft", "applied", "issued"];
/** Every status of an export LC (we are the beneficiary), in the backend's order. */
export const LC_STATUSES: readonly LCStatus[] = ["draft_received", "received", "under_review", "amendment_requested", "accepted", "utilized", "expired", "closed", "cancelled"];
