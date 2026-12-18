import type {
  AttachmentSave,
  DocumentRead,
  LinkTargetOption,
  MessageBody,
  OutboundMessage,
  ProposalOutcome,
  ReplyCreate,
  ReplyDraftRequest,
  ThreadAnalysis,
  ThreadDetail,
  ThreadLinkBody,
  ThreadListQuery,
  ThreadPage,
  ThreadSummary,
  ThreadUpdate,
} from "./types";

export interface InboxWriteOpts {
  idempotencyKey?: string;
}

/** Inbox (INB-01..06). Screens use the hooks in ./hooks.ts. */
export interface InboxApi {
  /** `GET /inbox/threads?filter=&channel=` (list_threads). */
  listThreads(q?: ThreadListQuery, signal?: AbortSignal): Promise<ThreadPage>;
  /** `GET /inbox/threads/{id}` (get_thread). */
  getThread(id: string, signal?: AbortSignal): Promise<ThreadDetail>;
  /** `PATCH /inbox/threads/{id}` (update_thread): assign, archive, mark read, with If-Match. */
  updateThread(id: string, body: ThreadUpdate, ifMatch: string): Promise<ThreadSummary>;
  /** `POST /inbox/threads/{id}/link` (link_thread): exactly one shipment, order, or ignore. */
  linkThread(id: string, body: ThreadLinkBody, ifMatch?: string): Promise<ThreadSummary>;
  /** `GET /inbox/threads/{id}/analysis` (thread_analysis): the smart-inbox card. 409 ai_feature_disabled when off. */
  analysis(id: string, signal?: AbortSignal): Promise<ThreadAnalysis>;
  /** `POST /inbox/threads/{id}/draft-reply` (draft_reply): AI drafts a reply into Approvals. Nothing is sent. */
  draftReply(id: string, body: ReplyDraftRequest, opts?: InboxWriteOpts): Promise<ProposalOutcome>;
  /** `POST /inbox/threads/{id}/replies` (reply_to_thread): reply by hand; the outbox sends after the undo window. */
  reply(id: string, body: ReplyCreate, opts?: InboxWriteOpts): Promise<OutboundMessage>;
  /** `GET /inbox/messages/{id}/body` (message_body): plain text only. */
  messageBody(messageId: string, signal?: AbortSignal): Promise<MessageBody>;
  /** `POST /inbox/messages/{id}/attachments/{aid}/save` (save_message_attachment): file it on a record. */
  saveAttachment(messageId: string, attachmentId: string, body: AttachmentSave): Promise<DocumentRead>;
  /** Shipments and sales orders to link to (INB-03): `GET /shipments?q=` and `GET /orders/sales-orders?q=`. */
  linkTargets(q: string, signal?: AbortSignal): Promise<LinkTargetOption[]>;
}
