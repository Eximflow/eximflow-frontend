/**
 * Approvals 2.0 ("Waiting for you", AI-02..AI-05, plan §6.4). Types come from openapi.json; the optional fields in
 * `ApprovalAgenticFields` are what ADR 0210 adds to approvals in AG1 (desk case, provenance, reason codes) and are
 * marked MOCK until `pnpm api:types` brings them in. Screens must work when they are absent (derive the desk with
 * `deskOf`, treat provenance as unknown).
 */
import type { Schema } from "@/lib/api/core/typed";
import type { ContentProvenance, DeskKey, Provenance, RejectReasonCode } from "@/lib/api/autonomy/catalogue";

export type ApprovalRead = Schema<"ApprovalRead">;
export type ApprovalPageRead = Schema<"ApprovalPage">;
export type ApprovalStatus = Schema<"ApprovalStatus">;
export type ApprovalTab = Schema<"ApprovalTab">;
export type ApprovalRoute = Schema<"ApprovalRoute">;
export type RouteReason = Schema<"RouteReason">;
export type ApproveRequest = Schema<"ApproveRequest">;
export type RejectRequest = Schema<"RejectRequest">;
export type MessageEdits = Schema<"MessageEdits">;
export type TabCounts = Schema<"TabCounts">;
export type UndoResult = Schema<"UndoResult">;
export type OutboxItemRead = Schema<"OutboxItemRead">;
export type FindingRead = Schema<"FindingRead">;
export type RecipientRead = Schema<"RecipientRead">;
export type ApprovalLimits = Schema<"ApprovalLimitsRead">;
export type MoneyRead = Schema<"MoneyRead">;

/** MOCK (AG1, ADR 0210 §4.2 and §5.2): fields approvals gain with desks and provenance. */
export interface ApprovalAgenticFields {
  desk?: DeskKey | null;
  desk_case_id?: string | null;
  desk_turn_id?: string | null;
  trigger_provenance?: Provenance | null;
  content_provenance?: ContentProvenance | null;
  reject_reason_code?: RejectReasonCode | null;
  /** The policy that routed it (automatic items) or that "Allow similar" would change. */
  autonomy_policy_id?: string | null;
  /** Display: "EXP-0418", "INV-26-0091". */
  subject_ref?: string | null;
  /** Display: the recipient's country (ISO 3166-1 alpha-2). */
  recipient_country?: string | null;
  /** The outbox hold: undo is possible until then. */
  outbox_not_before?: string | null;
  outbox_status?: string | null;
  decided_via?: "web" | "phone" | "whatsapp" | null;
}

export type Approval = ApprovalRead & ApprovalAgenticFields;

export interface ApprovalPage extends Omit<ApprovalPageRead, "items"> {
  items: Approval[];
}

/** Query of `GET /approvals` (list_approvals). */
export interface ApprovalFilters {
  status?: ApprovalStatus | "all";
  automation?: Schema<"AutomationKey"> | null;
  tab?: ApprovalTab;
}

/** Reject body: the API's `RejectRequest` plus the AG1.3 reason code (MOCK until the contract has it). */
export interface RejectInput extends RejectRequest {
  reason_code?: RejectReasonCode | null;
}

/** One result of a batch approve: the approval, or why it was refused. */
export interface BatchResult {
  unknown?: boolean;
  id: string;
  ok: boolean;
  approval?: Approval;
  error?: unknown;
}

/** `POST /outbox/{id}/report-wrong` (MOCK, AG1.3). */
export interface ReportWrongResult {
  outbox_item_id: string;
  approval_id: string | null;
  demoted: boolean;
  policy_id: string | null;
}
