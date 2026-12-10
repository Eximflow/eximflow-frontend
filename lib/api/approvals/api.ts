/** The Approvals 2.0 interface (AI-02..AI-05, plan §6.4). */
import type { RejectReasonCode } from "@/lib/api/autonomy/catalogue";
import type { CallOpts, PageOpts, WriteOpts } from "@/lib/api/autonomy/shared";
import type { Approval, ApprovalFilters, ApprovalLimits, ApprovalPage, ApproveRequest, RejectInput, ReportWrongResult, UndoResult } from "./types";

export interface ApprovalsApi {
  /** `GET /approvals` (list_approvals): one page plus counts for every tab. */
  list(filters?: ApprovalFilters, opts?: PageOpts): Promise<ApprovalPage>;
  /** `GET /approvals/{approval_id}` (get_approval) */
  get(id: string, opts?: CallOpts): Promise<Approval>;
  /** `POST /approvals/{approval_id}/approve` (approve): edits (messages only) and "allow similar". */
  approve(id: string, body: ApproveRequest, opts?: WriteOpts): Promise<Approval>;
  /** `POST /approvals/{approval_id}/reject` (reject): a reason (1–1,000 chars) and, from AG1.3, a reason code. */
  reject(id: string, body: RejectInput, opts?: WriteOpts): Promise<Approval>;
  /** `POST /outbox/{outbox_item_id}/undo` (undo): inside the undo window only. */
  undo(outboxItemId: string): Promise<UndoResult>;
  /** `POST /outbox/{outbox_item_id}/report-wrong` (report_outbox_item_wrong): "this was wrong" on an automatic action; 409 `not_automatic` / `already_reported`. */
  reportWrong(outboxItemId: string, reasonCode: RejectReasonCode, note?: string | null, opts?: WriteOpts): Promise<ReportWrongResult>;
  /** `GET /settings/approval-limits` (get_approval_limits): for the limit check before approving money. */
  limits(opts?: CallOpts): Promise<ApprovalLimits>;
}
