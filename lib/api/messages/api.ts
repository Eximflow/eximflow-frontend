import type { Subject } from "@/lib/api/core";
import type {
  AttachmentOption,
  CommunicationLog,
  CommunicationLogQuery,
  Interaction,
  InteractionCreate,
  InteractionListQuery,
  InteractionPage,
  InteractionUpdate,
  MergeFieldGroup,
  MessageCreate,
  MessageTemplate,
  MessageTemplateCreate,
  MessageTemplatePage,
  MessageTemplateUpdate,
  OutboundMessage,
  RecipientOption,
  TemplateListQuery,
  TemplateRender,
  TemplateRenderRequest,
  UndoResult,
  PartyBrief,
} from "./types";

/** Options every write accepts: `Idempotency-Key` for creates, `If-Match` for versioned records. */
export interface WriteOpts {
  idempotencyKey?: string;
  signal?: AbortSignal;
}

/**
 * Messages from records (MSG-01), message templates (MSG-02), the communication log (SHP-03l, PTY-03j) and logged
 * calls and meetings (INB-05). Screens use the hooks in ./hooks.ts, never this directly.
 */
export interface MessagesApi {
  /** `GET /message-templates` (list_message_templates). */
  listTemplates(q?: TemplateListQuery, signal?: AbortSignal): Promise<MessageTemplatePage>;
  /** `GET /message-templates/{id}` (get_message_template). */
  getTemplate(id: string, signal?: AbortSignal): Promise<MessageTemplate>;
  /** `POST /message-templates` (create_message_template). Needs settings:manage. */
  createTemplate(body: MessageTemplateCreate, opts?: WriteOpts): Promise<MessageTemplate>;
  /** `PATCH /message-templates/{id}` (update_message_template) with If-Match. */
  updateTemplate(id: string, body: MessageTemplateUpdate, ifMatch: string): Promise<MessageTemplate>;
  /** `DELETE /message-templates/{id}` (archive_message_template) with If-Match. */
  archiveTemplate(id: string, ifMatch: string): Promise<void>;
  /** `GET /message-templates/merge-fields` (list_merge_fields). */
  mergeFields(signal?: AbortSignal): Promise<MergeFieldGroup[]>;
  /** `POST /message-templates/{id}/render` (render_message_template): the template filled from a record. */
  renderTemplate(id: string, body: TemplateRenderRequest): Promise<TemplateRender>;

  /** `POST /messages` (send_message): queued through the outbox with an undo window. The person sending is the approval. */
  send(body: MessageCreate, opts?: WriteOpts): Promise<OutboundMessage>;
  /** `POST /outbox/{id}/undo` (undo): take a message back inside its undo window. */
  undo(outboxItemId: string): Promise<UndoResult>;
  /** `GET /messages?subject_type=&subject_id=` (list_communication_log). */
  communicationLog(q: CommunicationLogQuery, signal?: AbortSignal): Promise<CommunicationLog>;

  /** `GET /interactions` (list_interactions). */
  listInteractions(q: InteractionListQuery, signal?: AbortSignal): Promise<InteractionPage>;
  /** `POST /interactions` (log_interaction). */
  logInteraction(body: InteractionCreate, opts?: WriteOpts): Promise<Interaction>;
  /** `GET /interactions/{id}` (get_interaction). */
  getInteraction(id: string, signal?: AbortSignal): Promise<Interaction>;
  /** `PATCH /interactions/{id}` (update_interaction) with If-Match: its author, within 7 days. */
  updateInteraction(id: string, body: InteractionUpdate, ifMatch: string): Promise<Interaction>;
  /** `DELETE /interactions/{id}` (archive_interaction) with If-Match: its author or `settings:manage`. */
  archiveInteraction(id: string, ifMatch: string): Promise<void>;

  /** `GET /parties/{id}` (get_party): the party's name, country and language. */
  party(partyId: string, signal?: AbortSignal): Promise<PartyBrief>;
  /** The party a record is with (shipment/order/quotation/invoice customer, PO supplier), or null. */
  recordParty(subject: Subject, signal?: AbortSignal): Promise<string | null>;
  /** Composer recipients: the party's contacts (`GET /parties/{id}/contacts`, list_contacts). */
  recipients(partyId: string, signal?: AbortSignal): Promise<RecipientOption[]>;
  /** Composer attachments: the record's current documents (`GET /documents?shipment_id=…`, list_documents). */
  attachments(subject: Subject, signal?: AbortSignal): Promise<AttachmentOption[]>;
}
