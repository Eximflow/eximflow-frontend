/**
 * Mock adapter for Purser (contract operations via `defineMockOp`). It behaves like the backend:
 * - conversations are the asking person's own; an archived one can't be asked;
 * - `ask` checks the Purser switch, validates the question (1–4000 chars), checks a skill's active version, then
 *   streams `purser.tool` and `purser.delta` frames on the mock stream, stores the answer, and appends
 *   `purser.message.completed` — exactly the frames `/stream` carries in http mode;
 * - drafts become approval ids (nothing is sent), tools the role can't use are denied, and after reading outside
 *   content no further tool runs in that answer.
 */
import { mockLatencyMs } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import { mockError, mockNotFound, mockPage, mockResponse } from "@/lib/api/core/mock";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { mockSkillByName, mockSkills } from "@/lib/api/ai-admin/mock";
import { badRequest, conflict, mockActor, requireAi, requirePermission, validationError } from "@/lib/api/ai-admin/mock-gates";
import { newUuid } from "@/lib/api/ai-admin/ids";
import { conversationsFixture, liveApprovalId, planAnswer } from "./fixtures";
import { ANSWER_LANGUAGES, ANSWER_LANGUAGE_CODES, isAnswerLanguage } from "./languages";
import { titleFromQuestion, validateQuestion } from "./logic";
import type { ConversationDetail, ConversationRead, PurserMessageRead } from "./types";

const SUBJECT = "purser_conversation";

let conversations: ConversationDetail[] = conversationsFixture();

export function resetPurserMock(): void {
  conversations = conversationsFixture();
}

/** Test/demo helper: the stored conversations. */
export function mockConversations(): ConversationDetail[] {
  return structuredClone(conversations);
}

function find(id: string): ConversationDetail {
  return conversations.find((c) => c.id === id) ?? mockNotFound("Conversation");
}

function save(c: ConversationDetail): void {
  conversations = conversations.map((x) => (x.id === c.id ? c : x));
}

const summary = (c: ConversationDetail): ConversationRead => {
  const { messages: _m, ...rest } = c;
  void _m;
  return rest;
};

const byRecent = (a: ConversationDetail, b: ConversationDetail) => Date.parse(b.last_message_at ?? b.created_at) - Date.parse(a.last_message_at ?? a.created_at);

/** Live frame timing: zero in unit tests (latency 0), a readable pace in the demo. */
const tokenMs = () => (mockLatencyMs > 0 ? 28 : 0);
const stepMs = () => (mockLatencyMs > 0 ? Math.max(350, mockLatencyMs * 1.6) : 0);

function wait(ms: number): Promise<void> {
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

/** Split text into small chunks (a word or two with their spacing), as a model streams it. */
export function chunkText(text: string): string[] {
  const parts = text.match(/\S+\s*|\s+/g) ?? [];
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += 2) out.push(parts.slice(i, i + 2).join(""));
  return out;
}

const TOOL_LABEL: Record<string, string> = {
  search_shipments: "shipments",
  get_shipment: "the shipment",
  list_cutoffs: "cut-offs",
  get_party: "the party",
  query_metrics: "the numbers",
  get_receivables: "receivables",
  get_tracking: "tracking",
  search_documents: "documents",
  search_messages: "messages",
  draft_message: "a draft message",
  draft_document: "a draft document",
  draft_quotation: "a draft quotation",
  propose_rule: "a suggested rule",
  propose_memory: "a fact to remember",
};

function activeAllowlist(skillId: string | null): string[] | null {
  if (!skillId) return null;
  requireAi("skills");
  const skill = mockSkills().find((s) => s.id === skillId);
  const version = skill?.versions.find((v) => v.id === skill.active_version_id && v.status === "active");
  if (!version) throw badRequest("skill_not_active", "That skill has no active version.");
  return version.tool_allowlist;
}

let registered = false;

export function registerPurserMocks(): void {
  if (registered) return;
  registered = true;

  // Reading and tidying the list works with Purser off (backend: only create and ask carry `require_ai`).
  defineMockOp("list_conversations", ({ query }) => {
    requirePermission("tenant:read");
    const shown = conversations.filter((c) => query?.include_archived || c.status !== "archived");
    return mockResponse(mockPage([...shown].sort(byRecent).map(summary), { cursor: query?.cursor, limit: query?.limit ?? undefined }));
  });

  defineMockOp("create_conversation", ({ body }) => {
    requirePermission("tenant:read");
    requireAi("purser");
    const title = body?.title?.trim() || null;
    if (body?.title !== undefined && body.title !== null && (body.title.length < 1 || body.title.length > 200)) throw validationError({ title: "Use 1–200 characters." });
    let skillId: string | null = null;
    if (body?.skill) {
      requireAi("skills");
      const skill = mockSkillByName(body.skill);
      if (!skill?.active_version_id) throw badRequest("skill_not_active", "That skill has no active version.");
      skillId = skill.id;
    }
    const now = new Date().toISOString();
    const c: ConversationDetail = { id: newUuid(), title, status: "active", message_count: 0, last_message_at: null, skill_id: skillId, created_at: now, messages: [] };
    conversations = [c, ...conversations];
    return mockResponse(summary(c));
  });

  defineMockOp("get_conversation", ({ path }) => {
    requirePermission("tenant:read");
    return mockResponse(find(path!.conversation_id));
  });

  defineMockOp("list_messages", ({ path, query }) => {
    requirePermission("tenant:read");
    const c = find(path!.conversation_id);
    return mockResponse(mockPage([...c.messages].sort((a, b) => a.seq - b.seq), { cursor: query?.cursor, limit: query?.limit ?? undefined }));
  });

  // Idempotent like the backend: already there returns the conversation unchanged.
  const setStatus = (id: string, status: "active" | "archived") => {
    requirePermission("tenant:read");
    const c = find(id);
    const next = c.status === status ? c : { ...c, status };
    save(next);
    return mockResponse(summary(next));
  };
  defineMockOp("archive_conversation", ({ path }) => setStatus(path!.conversation_id, "archived"));
  defineMockOp("restore_conversation", ({ path }) => setStatus(path!.conversation_id, "active"));

  defineMockOp("ask", async ({ path, body }) => {
    requirePermission("tenant:read");
    requireAi("purser");
    const content = body?.content ?? "";
    const language = body?.answer_language ? body.answer_language.trim().toLowerCase().split(/[-_]/)[0] : null;
    const problem = validateQuestion(content);
    if (problem === "empty") throw validationError({ content: "Ask a question." });
    if (problem === "tooLong" || content.length > 4000) throw validationError({ content: "Keep questions under 4,000 characters." });
    let c = find(path!.conversation_id);
    // backend order: not-for-role 403 (not modelled here) → unsupported language 422 → archived 409
    if (language && !isAnswerLanguage(language)) {
      throw mockError(422, "Purser can't answer in that language yet.", { code: "answer_language_unsupported", supported: [...ANSWER_LANGUAGE_CODES].sort() }, "Unprocessable");
    }
    if (c.status === "archived") throw conflict("conversation_archived", "This conversation is archived. Restore it to keep asking.");
    const allowlist = activeAllowlist(c.skill_id);
    const actor = mockActor();
    const now = new Date().toISOString();
    const seq = (c.messages.at(-1)?.seq ?? 0) + 1;
    const user: PurserMessageRead = { id: newUuid(), conversation_id: c.id, seq, role: "user", content, status: "complete", stop_reason: null, tool_calls: [], citations: [], read_untrusted: false, approval_ids: [], memory_ids: [], created_at: now };
    c = { ...c, title: c.title ?? titleFromQuestion(content), messages: [...c.messages, user], message_count: c.message_count + 1, last_message_at: now };
    save(c);

    const plan = planAnswer({ question: content, permissions: actor.permissions, allowlist, approvalId: liveApprovalId });
    // Synthetic: the real model answers in the language; the mock only labels it.
    if (language && isAnswerLanguage(language)) plan.content = `[Answer in ${ANSWER_LANGUAGES[language]}]\n\n${plan.content}`;
    const answerId = newUuid();
    const frame = (type: string, payload: Record<string, unknown>) =>
      emitMockStreamEvent({ type, subject_type: SUBJECT, subject_id: c.id, actor_type: "ai", payload: { ...payload, message_id: answerId, audience_user_ids: [actor.userId] } });

    for (const call of plan.tools) {
      frame("purser.tool", { call_id: call.id, name: call.name, status: "running", label: `Looking up ${TOOL_LABEL[call.name] ?? call.name}` });
      await wait(stepMs());
      frame("purser.tool", { call_id: call.id, name: call.name, status: call.status });
    }
    let n = 0;
    for (const chunk of chunkText(plan.content)) {
      n += 1;
      frame("purser.delta", { seq: n, text: chunk });
      await wait(tokenMs());
    }

    const answer: PurserMessageRead = {
      id: answerId,
      conversation_id: c.id,
      seq: seq + 1,
      role: "assistant",
      content: plan.content,
      status: plan.status,
      stop_reason: plan.stop_reason,
      tool_calls: plan.tools,
      citations: plan.citations,
      read_untrusted: plan.read_untrusted,
      approval_ids: plan.approval_ids,
      memory_ids: plan.memory_ids,
      created_at: new Date().toISOString(),
    };
    const latest = find(c.id);
    save({ ...latest, messages: [...latest.messages, answer], message_count: latest.message_count + 1, last_message_at: answer.created_at });
    frame("purser.message.completed", { status: answer.status, approval_ids: answer.approval_ids, cost_usd: "0.04210000" });
    for (const id of answer.approval_ids) {
      emitMockStreamEvent({ type: "approval.created", subject_type: null, subject_id: id, actor_type: "ai", payload: { summary: "Drafted in Purser", automation: "purser" } });
    }
    return mockResponse(answer, 0);
  });
}
