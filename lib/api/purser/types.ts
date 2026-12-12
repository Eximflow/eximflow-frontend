/**
 * Purser (AI-01) types. Records come from the contract (`lib/api/schema.d.ts`); the view models below are what
 * the screens render, built by the pure mappers in `logic.ts`.
 */
import type { Schema } from "@/lib/api/core/typed";

export type ConversationRead = Schema<"ConversationRead">;
export type ConversationDetail = Schema<"ConversationDetail">;
export type ConversationPage = Schema<"ConversationPage">;
export type ConversationCreate = Schema<"ConversationCreate">;
export type ConversationStatus = Schema<"ConversationStatus">;
export type PurserMessageRead = Schema<"PurserMessageRead">;
export type PurserMessagePage = Schema<"PurserMessagePage">;
export type PurserMessageStatus = Schema<"PurserMessageStatus">;
export type PurserRole = Schema<"PurserRole">;
export type StopReason = Schema<"StopReason">;
export type CitationRead = Schema<"CitationRead">;
export type AskRequest = Schema<"AskRequest">;

/** Status of one tool call (backend `ToolStatus`). `running` only appears live, never in stored answers. */
export type ToolStatus = "running" | "ok" | "not_available" | "denied" | "error" | "blocked_untrusted";

/** One stored tool call (`PurserMessageRead.tool_calls[]`, backend `ToolRun.as_json`). */
export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  status: ToolStatus;
  records: CitationRead[];
  message: string | null;
}

/** The tools that draft into Approvals instead of reading. */
export type DraftTool = "draft_message" | "draft_document" | "draft_quotation" | "propose_rule" | "propose_memory";

/** A piece of an answer: plain text, or a citation rendered as a record chip. */
export type ContentSegment =
  | { kind: "text"; text: string }
  | { kind: "citation"; type: string; id: string; label: string; href: string | null }
  | { kind: "unverified"; text: string };

/** A draft Purser made in an answer. It never sends: it waits in Approvals, or opens as a form. */
export interface DraftView {
  /** The approval waiting for a person, when the draft went to Approvals. */
  approvalId: string | null;
  tool: DraftTool;
  /** "message" | "document" | "quotation" | "rule" | "memory" (catalogue key `purser.drafts.kind.<kind>`). */
  kind: "message" | "document" | "quotation" | "rule" | "memory";
  /** What the draft is about, from the tool's arguments or result ("Buyer update to Demo Rheinfeld Chemie"). */
  summary: string;
  /** Where it opens: Approvals for anything that leaves the company; the form for quotations and documents. */
  opens: "approval" | "form";
  href: string;
  /** The tool refused or failed: shown as a note, never as a waiting draft. */
  failed: boolean;
}

/** One message as the thread renders it. */
export interface MessageView {
  id: string;
  role: PurserRole;
  seq: number;
  createdAt: string;
  /** User text, or the answer split into text and record chips. */
  segments: ContentSegment[];
  citations: (CitationRead & { href: string | null })[];
  drafts: DraftView[];
  tools: ToolCall[];
  status: PurserMessageStatus;
  /** Catalogue key for the stop note (`purser.stopped.<reason>`), or null when the answer completed. */
  stopKey: string | null;
  /** The answer read messages or documents from outside the company (ADR 0059): shown as a quiet note. */
  readUntrusted: boolean;
  memoryIds: string[];
}

/** An answer while it streams over `/stream` (`purser.delta`, `purser.tool`), before the stored message arrives. */
export interface LiveAnswer {
  conversationId: string;
  messageId: string | null;
  /** Text chunks by sequence number, so late or repeated frames fold in order. */
  chunks: Record<number, string>;
  text: string;
  tools: { callId: string; name: string; status: ToolStatus; label: string | null }[];
  done: boolean;
}

/** Live stream frames Purser sends (payload of `StreamEvent`). */
export interface PurserDeltaPayload {
  message_id: string;
  seq: number;
  text: string;
}
export interface PurserToolPayload {
  message_id: string;
  call_id: string;
  name: string;
  status: ToolStatus;
  label?: string;
}
export interface PurserCompletedPayload {
  message_id: string;
  status: PurserMessageStatus;
  approval_ids: string[];
  cost_usd?: string;
}

/** Where a page's suggested prompts come from: the current route plus what the person may see. */
export interface PromptContext {
  pathname: string;
  /** Permissions of the person (from /me). */
  permissions: readonly string[];
  /** The record the page shows, when there is one ("EXP-0418"). */
  recordRef?: string | null;
}

/** A suggested prompt: a catalogue key plus values (`purser.prompts.<key>`). */
export interface SuggestedPrompt {
  key: string;
  values?: Record<string, string>;
}
