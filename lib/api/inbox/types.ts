/**
 * Inbox (INB-01..06) types. Everything the API sends or takes comes from the generated contract
 * (`lib/api/schema.d.ts`); only view models built by ./logic.ts are declared here.
 */
import type { QueryOf, Schema, Tone } from "@/lib/api/core";

export type ThreadSummary = Schema<"ThreadSummary">;
export type ThreadDetail = Schema<"ThreadDetail">;
export type ThreadPage = Schema<"Page_ThreadSummary_">;
export type ThreadUpdate = Schema<"ThreadUpdate">;
export type ThreadLinkBody = Schema<"ThreadLink">;
export type ThreadAnalysis = Schema<"ThreadAnalysis">;
export type MessageAnalysis = Schema<"MessageAnalysisRead">;
export type Commitment = Schema<"CommitmentRead">;
export type CommitmentStatus = Schema<"CommitmentStatus">;
export type CardFact = Schema<"CardFact">;
export type LinkCandidate = Schema<"LinkCandidateRead">;
export type SuggestedAction = Schema<"SuggestedActionRead">;
export type SuggestedActionKind = Schema<"SuggestedActionKind">;
export type InboxMessage = Schema<"MessageRead">;
export type InboxAttachment = Schema<"AttachmentRead">;
export type MessageBody = Schema<"MessageBody">;
export type RiskFlag = Schema<"RiskFlag">;
export type RiskDetail = Schema<"RiskDetail">;
export type CandidateReference = Schema<"CandidateReference">;
export type InboxFilter = Schema<"InboxFilter">;
export type ThreadChannel = Schema<"ThreadChannel">;
export type LinkStatus = Schema<"LinkStatus">;
export type IntakeIntent = Schema<"IntakeIntent">;
export type AnalysisStatus = Schema<"AnalysisStatus">;
export type ReplyCreate = Schema<"ReplyCreate">;
export type ReplyDraftRequest = Schema<"ReplyDraftRequest">;
export type OutboundMessage = Schema<"OutboundMessageRead">;
export type ProposalOutcome = Schema<"ProposalOutcome">;
export type AttachmentSave = Schema<"AttachmentSave">;
export type DocumentRead = Schema<"DocumentRead">;

/** `GET /inbox/threads` query (`filter`, `channel`, `cursor`, `limit`). */
export type ThreadListQuery = QueryOf<"/inbox/threads">;

/* ------------------------------------------------------------------ view models (./logic.ts) */

/** One row of the thread list (INB-01), ready to render. Labels are message keys, not English. */
export interface ThreadRowView {
  id: string;
  channel: ThreadChannel;
  /** First participant that isn't us, else the subject. */
  from: string;
  subject: string;
  preview: string;
  at: string | null;
  unread: boolean;
  archived: boolean;
  held: boolean;
  /** Highest-severity flag, for the row's tone. */
  risk: { flag: RiskFlag; tone: Tone } | null;
  link: "linked" | "needs_linking" | "ignored";
  assignedTo: string | null;
  messageCount: number;
  version: number;
}

/** The smart-inbox card (INB-06) for the latest message, flattened for the panel. */
export interface SmartCardView {
  intent: IntakeIntent | null;
  intentLabel: string | null;
  secondary: IntakeIntent[];
  summary: string | null;
  /** 0..1 or null; from the decimal string `confidence`. */
  confidence: number | null;
  lowConfidence: boolean;
  facts: CardFact[];
  /** Facts the model claimed but whose evidence quote wasn't found in the message: shown as "Check this". */
  unverifiedFacts: CardFact[];
  linkCandidates: LinkCandidate[];
  suggested: SuggestedAction[];
  promises: PromiseView[];
  risk: { flags: RiskFlag[]; labels: string[]; held: boolean };
  translated: boolean;
  language: string | null;
  status: AnalysisStatus | null;
  provenance: { model: string | null; promptVersion: string | null };
}

/** A promise captured from the conversation ("we'll pay on Friday"), with where it stands now. */
export interface PromiseView {
  id: string;
  promise: string;
  dueAt: string;
  status: CommitmentStatus;
  /** Past due and still open (the backend marks it `overdue` on its timer; we also derive it from the clock). */
  late: boolean;
  tone: Tone;
  evidence: string | null;
  /** Follow-up drafted into Approvals. */
  approvalId: string | null;
}

/** Why a manual reply can't be written yet, or null when it can (INB-04). */
export type ReplyBlocker = "no_party" | "no_permission";

/** Why AI can't draft a reply, or null when it can (INB-06). */
export type DraftBlocker = "ai_off" | "held" | "no_party" | "no_permission";

/** A shipment or sales order a conversation can be linked to (INB-03). */
export interface LinkTargetOption {
  kind: "shipment" | "order";
  id: string;
  /** "EXP-0418", "SO-26-0231" */
  label: string;
  /** "Demo Chemie Handel GmbH · INNSA → DEHAM" */
  line: string;
}
