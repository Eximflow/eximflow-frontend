/**
 * Purser data access. Everything is in the contract and goes through `callOp` (mock mode runs
 * `registerPurserMocks`). Archive and restore work with Purser switched off (tidying is not an AI action). Answers stream on `/stream`; `ask` resolves with the stored answer.
 */
import { callOp } from "@/lib/api/core/ops";
import { byMode } from "@/lib/api/ai-admin/adapter";
import { registerPurserMocks } from "./mock";
import type { ConversationCreate, ConversationDetail, ConversationPage, ConversationRead, PurserMessagePage, PurserMessageRead } from "./types";

registerPurserMocks();

export interface PurserApi {
  conversations(query?: { cursor?: string | null; limit?: number; include_archived?: boolean }): Promise<ConversationPage>;
  conversation(conversationId: string): Promise<ConversationDetail>;
  messages(conversationId: string, query?: { cursor?: string | null; limit?: number }): Promise<PurserMessagePage>;
  create(body: ConversationCreate, idempotencyKey?: string): Promise<ConversationRead>;
  /** Ask a question; live frames arrive on `/stream`, the promise resolves with the stored answer. */
  ask(conversationId: string, content: string, opts?: { signal?: AbortSignal; idempotencyKey?: string; answerLanguage?: string | null }): Promise<PurserMessageRead>;
  archive(conversationId: string): Promise<ConversationRead>;
  restore(conversationId: string): Promise<ConversationRead>;
}

const contract = {
  conversations: (query: { cursor?: string | null; limit?: number; include_archived?: boolean } = {}) =>
    callOp("list_conversations", { query: { cursor: query.cursor ?? undefined, limit: query.limit, include_archived: query.include_archived } }),
  conversation: (conversation_id: string) => callOp("get_conversation", { path: { conversation_id } }),
  messages: (conversation_id: string, query: { cursor?: string | null; limit?: number } = {}) =>
    callOp("list_messages", { path: { conversation_id }, query: { cursor: query.cursor ?? undefined, limit: query.limit } }),
  create: (body: ConversationCreate, idempotencyKey?: string) => callOp("create_conversation", { body, idempotencyKey }),
  ask: (conversation_id: string, content: string, opts: { signal?: AbortSignal; idempotencyKey?: string; answerLanguage?: string | null } = {}) =>
    callOp("ask", { path: { conversation_id }, body: opts.answerLanguage ? { content, answer_language: opts.answerLanguage } : { content }, signal: opts.signal, idempotencyKey: opts.idempotencyKey }),
};

/** Archive and restore are idempotent on the backend: repeating either returns the conversation unchanged. */
const archiveOps = {
  archive: (conversation_id: string) => callOp("archive_conversation", { path: { conversation_id } }),
  restore: (conversation_id: string) => callOp("restore_conversation", { path: { conversation_id } }),
};

export const httpPurser: PurserApi = { ...contract, ...archiveOps };

export const mockPurser: PurserApi = { ...contract, ...archiveOps };

export const purserApi: PurserApi = byMode({ http: httpPurser, mock: mockPurser });
