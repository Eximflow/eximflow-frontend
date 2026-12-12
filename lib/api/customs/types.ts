/** Customs and government (CUS-01…CUS-07): contract types from openapi.json. */
import type { OpInit } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";

export type Declaration = Schema<"DeclarationRead">;
export type DeclarationCreate = Schema<"DeclarationCreate-Input">;
export type DeclarationUpdate = Schema<"DeclarationUpdate-Input">;
export type DeclarationStatus = Schema<"CustomsDeclarationStatus">;
export type DeclarationSummary = Schema<"DeclarationSummary">;
export type DeclarationLine = Schema<"DeclarationLineRead">;
export type DeclarationLineIn = Schema<"DeclarationLineIn-Input">;
export type DeclarationEvent = Schema<"DeclarationEventRead">;
export type DeclarationEventIn = Schema<"DeclarationEventIn">;
export type DeclarationTransitionIn = Schema<"DeclarationTransitionIn">;
export type DeclarationType = Schema<"DeclarationTypeRead">;
export type DeclarationIssue = Schema<"app__schemas__customs__IssueRead">;
export type DeclarationPage = Schema<"Page_DeclarationRead_">;
export type FieldSpec = Schema<"FieldSpecRead">;
export type FieldKind = Schema<"FieldKind">;
export type EventKind = Schema<"EventKindRead">;
export type CustomsEffect = Schema<"CustomsEffect">;
export type TradeDirection = Schema<"TradeDirection">;

export type CustomsJob = Schema<"CustomsJobRead">;
export type CustomsJobUpdate = Schema<"CustomsJobUpdate">;
export type CustomsCharge = Schema<"ChargeRead">;
export type CustomsChargeIn = Schema<"ChargeIn">;
export type ChargeTotal = Schema<"app__schemas__customs__MoneyTotal">;
export type DocumentSent = Schema<"DocumentSentRead">;
export type DocumentSentIn = Schema<"DocumentSentIn">;
export type DocumentSentVia = Schema<"DocumentSentVia">;
export type Checklist = Schema<"app__schemas__customs__ChecklistRead">;
export type ChecklistStatus = Schema<"ChecklistStatus">;
export type ChecklistDecisionIn = Schema<"ChecklistDecisionIn">;
export type Correction = Schema<"CorrectionIn">;

export type DeclarationQuery = NonNullable<OpInit<"list_customs_declarations">["query"]>;
export type DeclarationTypeQuery = NonNullable<OpInit<"list_customs_declaration_types">["query"]>;

/** A new checklist version: an uploaded file, or a document we already hold (exactly one). */
export interface ChecklistUpload {
  file?: File | Blob | null;
  fileName?: string;
  document_id?: string | null;
  note?: string | null;
}

export interface WriteOptions {
  idempotencyKey?: string;
}

export const DECLARATION_STATUSES: readonly DeclarationStatus[] = ["draft", "filed", "cleared", "completed", "cancelled"];
/** Filed, cleared or completed. */
export const LIVE_DECLARATION_STATUSES: readonly DeclarationStatus[] = ["filed", "cleared", "completed"];
/** Customs released the goods (cleared) or they left (completed). */
export const CLEARED_DECLARATION_STATUSES: readonly DeclarationStatus[] = ["cleared", "completed"];
export const CHECKLIST_DOCUMENT_TYPE = "CUSTOMS_CHECKLIST";
