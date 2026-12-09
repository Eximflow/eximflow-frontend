/**
 * Cases (CASE-01 list, CASE-02 record): requests and complaints from buyers and suppliers, tracked to resolution.
 * Everything the API sends or takes comes from the generated contract; only view models are declared here.
 */
import type { QueryOf, Schema, Tone } from "@/lib/api/core";

export type CaseRead = Schema<"CaseRead">;
export type CaseCreate = Schema<"CaseCreate">;
export type CaseFromThread = Schema<"CaseFromThread">;
export type CaseUpdate = Schema<"CaseUpdate">;
export type CaseLink = Schema<"CaseLinkRead">;
export type CaseLinkCreate = Schema<"CaseLinkCreate">;
export type CaseTransition = Schema<"CaseTransition">;
export type CaseSettings = Schema<"CaseSettingsRead">;
export type CaseSettingsUpdate = Schema<"CaseSettingsUpdate">;
export type CaseCategory = Schema<"CaseCategory">;
export type CasePriority = Schema<"CasePriority">;
export type CaseStatus = Schema<"CaseStatus">;
export type CaseSource = Schema<"CaseSource">;

/** `GET /cases` query (`q`, `status`, `party_id`, `owner_id`, `priority`, `category`, `overdue`, `cursor`, `limit`). */
export type CaseListQuery = QueryOf<"/cases">;

export interface CasePage {
  items: CaseRead[];
  next_cursor?: string | null;
}

/** A record a case can be linked to: the five kinds the backend accepts (`CASE_LINK_TYPES`). */
export type CaseLinkType = "sales_order" | "purchase_order" | "shipment" | "invoice" | "return";

export interface CaseLinkOption {
  type: CaseLinkType;
  id: string;
  /** "EXP-0418", "SO-26-0231" */
  label: string;
  /** "Rhein Chemie Handel GmbH" */
  line: string;
}

/** The record a person can move a case to from where it is, with what the move needs. */
export interface CaseMove {
  to: CaseStatus;
  /** Resolving needs a note saying what was done. */
  needsNote: boolean;
  primary?: boolean;
}

export interface CaseDue {
  /** "overdue" | "today" | "soon" | "later" | "none" (resolved cases have no clock). */
  kind: "overdue" | "today" | "soon" | "later" | "none";
  tone: Tone;
}
