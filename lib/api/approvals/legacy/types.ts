import type { Money, Tone } from "@/lib/api/core/types";

export type ApprovalStatus = "pending" | "approved" | "rejected";

/** What the approval does when approved. Drives the autonomy rules in backend brief §10. */
export type ApprovalActionType = "send_message" | "payment_reminder" | "book_freight" | "government_filing" | "bank_detail_change";

/** Queue filters on the Approvals screen. */
export type ApprovalFilter = "all" | "deadline" | "money" | "decision";

export type ApprovalChannel = "email" | "whatsapp" | "decision";

/** Things that make an action "never automatic, whatever the policy" (backend brief §10). */
export type RiskFlag = "money" | "bank_details" | "first_contact" | "government_filing";

export interface ApprovalTarget {
  /** "Demo BlueWave Logistics", "Ravi · BlueWave", "3 quotes · INMUN → USSAV" */
  name: string;
  /** Used in "Send messages like this to … without asking". */
  short_name: string;
  channel: ApprovalChannel;
  recipient_class: "forwarder" | "supplier" | "customer" | "carrier" | "government";
}

export interface ApprovalReasoning {
  trigger: string;
  reasoning: string;
  if_approved: string;
}

export interface QuoteOption {
  name: string;
  price: Money;
  per: string;
  transit_days: number;
  free_days: number;
  recommended: boolean;
}

export type ApprovalPayload =
  | { kind: "message"; subject?: string; body: string }
  | { kind: "quotes"; options: QuoteOption[] };

/** Edits a person made before approving. Stored as a diff on the backend (feedback row). */
export type ApprovalEdits = { subject?: string; body?: string } | { option_index: number };

export interface Approval {
  id: string;
  status: ApprovalStatus;
  action_type: ApprovalActionType;
  title: string;
  /** The automation that proposed it, by job name: "Document check", "Follow-ups". */
  automation: string;
  /** 0..1 calibrated confidence. */
  confidence: number;
  created_at: string;
  /** After this the suggestion is stale (e.g. past the cut-off it protects). */
  expires_at: string;
  /** Why it expires, e.g. "Hapag-Lloyd DG cut-off". */
  deadline_label: string;
  /** Urgency colour for the queue dot and expiry. */
  tone: Tone;
  filter: Exclude<ApprovalFilter, "all">;
  target: ApprovalTarget;
  shipment_ref: string;
  /** Set when the approval came from a document (e.g. a BL correction request). */
  document_id?: string;
  reasoning: ApprovalReasoning;
  payload: ApprovalPayload;
  risk_flags: RiskFlag[];
  /** Primary button label: "Approve & send", "Book recommended". */
  cta: string;
  /** Team member who decides it (`GET /users` id); null while unassigned. */
  assignee_id: string | null;
  /** Money at stake when approving commits or chases money; checked against the assignee's approval limit. */
  value?: Money;
  resolved_at?: string;
  resolved_by?: string;
  edits?: ApprovalEdits;
  reject_reason?: string;
  allow_similar?: boolean;
}

export interface ApprovalQueue {
  items: Approval[];
  next_cursor: string | null;
  /** Shown in the header: "41 auto-approved today". */
  auto_approved_today: number;
}

export interface ApproveInput {
  edits?: ApprovalEdits;
  allow_similar?: boolean;
}

/** Created from Document review: the person's decisions on a document's findings become a correction request. */
export interface CorrectionRequestInput {
  document_id: string;
  document_title: string;
  document_reference: string;
  next_version_label: string;
  shipment_ref: string;
  recipient: { name: string; short_name: string; recipient_class: ApprovalTarget["recipient_class"] };
  source_line: string;
  corrections: string[];
  accepted: string[];
  dismissed: string[];
  confidence: number;
  sender_name: string;
  company_name: string;
}

/** Views offered on the Approvals page, in ViewTabs order. */
export type ApprovalsView = "list" | "board" | "timeline" | "calendar";

/** Board columns: who decides it (editable by drag) or when it expires (computed). */
export type ApprovalsBoardGroup = "assignee" | "deadline";

/** `GET/PUT /me/view-preferences/approvals` */
export interface ApprovalsViewPreference {
  view: ApprovalsView;
  board_group_by: ApprovalsBoardGroup;
}
