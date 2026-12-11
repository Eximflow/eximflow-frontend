/**
 * Messages (MSG-01 composer, MSG-02 templates, communication log, INB-05 interactions) types, from the contract.
 */
import type { QueryOf, Schema, Subject } from "@/lib/api/core";

export type MessageChannel = Schema<"MessageChannel">;
export type MessagePurpose = Schema<"MessagePurpose">;
export type MessageCreate = Schema<"MessageCreate">;
export type OutboundMessage = Schema<"OutboundMessageRead">;
export type OutboundStatus = Schema<"OutboundStatus">;
export type UndoResult = Schema<"UndoResult">;
export type OutboxItem = Schema<"OutboxItemRead">;
export type CommunicationLog = Schema<"CommunicationLog">;
export type CommunicationEntry = Schema<"CommunicationEntry">;
export type ContactRef = Schema<"ContactRef">;
export type AttachmentRef = Schema<"AttachmentRef">;

export type MessageTemplate = Schema<"MessageTemplateRead">;
export type MessageTemplatePage = Schema<"MessageTemplatePage">;
export type MessageTemplateCreate = Schema<"MessageTemplateCreate">;
export type MessageTemplateUpdate = Schema<"MessageTemplateUpdate">;
export type MergeFieldGroup = Schema<"MergeFieldGroup">;
export type TemplateRenderRequest = Schema<"TemplateRenderRequest">;
export type TemplateRender = Schema<"TemplateRenderRead">;

export type Interaction = Schema<"InteractionRead">;
export type InteractionCreate = Schema<"InteractionCreate">;
export type InteractionUpdate = Schema<"InteractionUpdate">;
export type InteractionKind = Schema<"InteractionKind">;
export type InteractionPage = Schema<"Page_InteractionRead_">;

export type TemplateListQuery = QueryOf<"/message-templates">;
export type CommunicationLogQuery = QueryOf<"/messages">;
export type InteractionListQuery = QueryOf<"/interactions">;

export type { Subject };

/* ------------------------------------------------------------------ composer view models (./logic.ts) */

/** The party a conversation or message is with (name and country for chips and the thread rail). */
export interface PartyBrief {
  id: string;
  name: string;
  country: string | null;
  language: string | null;
}

/** A contact the composer can pick (recipients come from master data only, hard rule 3). */
export interface RecipientOption {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  whatsapp: string | null;
  /** Never written to before: sending needs `confirm_first_contact`. */
  firstContact: boolean;
  /** Their last WhatsApp to us (for the 24-hour window). */
  lastWhatsAppAt: string | null;
}

/** A document the composer can attach (from the record's files). */
export interface AttachmentOption {
  id: string;
  name: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  archived: boolean;
  current: boolean;
}

/** What the composer has so far (before it becomes a `MessageCreate`). */
export interface ComposerDraft {
  subject: Subject;
  channel: MessageChannel;
  partyId: string | null;
  contactIds: string[];
  templateId: string | null;
  /** Only once the person edited it; null = the template's rendered text is used. */
  subjectLine: string | null;
  body: string | null;
  documentIds: string[];
  /** ISO time, or null to send after the undo window. */
  sendAt: string | null;
  confirmFirstContact: boolean;
}

/** A problem the composer shows before sending (codes match the backend's `details.code` where one exists). */
export type ComposerIssue =
  | { code: "no_party" }
  | { code: "no_recipients" }
  | { code: "whatsapp_one_contact" }
  | { code: "recipient_no_address"; contactId: string }
  | { code: "body_required" }
  | { code: "missing_merge_fields"; fields: string[] }
  | { code: "whatsapp_no_subject" }
  | { code: "whatsapp_one_file" }
  | { code: "whatsapp_window_closed"; withFile: boolean }
  | { code: "whatsapp_file_type"; documentId: string }
  | { code: "whatsapp_file_too_large"; documentId: string; limitMb: number }
  | { code: "whatsapp_caption_too_long"; limit: number }
  | { code: "attachment_archived"; documentId: string }
  | { code: "attachment_superseded"; documentId: string }
  | { code: "attachments_too_large"; limitMb: number }
  | { code: "too_many_attachments"; limit: number }
  | { code: "send_at_past" }
  | { code: "send_at_far"; days: number }
  | { code: "first_contact_unconfirmed"; contactIds: string[] }
  | { code: "template_channel"; channel: MessageChannel };
