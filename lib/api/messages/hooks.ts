"use client";

/**
 * TanStack Query hooks for Messages (MSG-01, MSG-02, communication log, INB-05). Keys follow F0's convention
 * (`opKey(operationId, init)` → `[domain, operationId, params]`) so live updates and mutations invalidate by domain:
 * `["message-templates"]`, `["messages"]`, `["interactions"]`.
 */
import { outcomeUndone } from "./held-outcomes";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagFor, opKey, type Subject } from "@/lib/api/core";
import { useCursorList } from "@/lib/api/core/pagination";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { messagesApi } from "./index";
import type {
  CommunicationLog,
  InteractionCreate,
  InteractionListQuery,
  InteractionPage,
  InteractionUpdate,
  MessageCreate,
  MessageTemplate,
  MessageTemplateCreate,
  MessageTemplatePage,
  MessageTemplateUpdate,
  TemplateListQuery,
  TemplateRenderRequest,
} from "./types";

/** Query domains a follow-up task shows up in. */
const taskKeys = ["tasks", "operations", "calendar"] as const;

export const messagesKeys = {
  templates: (q?: TemplateListQuery) => opKey("list_message_templates", { query: q }),
  template: (id: string) => opKey("get_message_template", { path: { message_template_id: id } }),
  mergeFields: () => opKey("list_merge_fields"),
  render: (id: string, body: TemplateRenderRequest) => [...opKey("render_message_template", { path: { message_template_id: id } }), body] as const,
  log: (s: Subject) => opKey("list_communication_log", { query: { subject_type: s.type, subject_id: s.id } }),
  interactions: (s: Subject) => opKey("list_interactions", { query: { subject_type: s.type, subject_id: s.id } }),
  recipients: (partyId: string) => ["messages", "recipients", partyId] as const,
  attachments: (s: Subject) => ["messages", "attachments", s.type, s.id] as const,
};

/* ------------------------------------------------------------------ templates (MSG-02) */

/** Every template matching the filters (templates are few; one page of 200 is plenty, more load on demand). */
export function useMessageTemplates(q: TemplateListQuery = {}) {
  return useCursorList<MessageTemplate, MessageTemplatePage>({
    queryKey: [...messagesKeys.templates(q), "infinite"],
    fetchPage: (cursor, signal) => messagesApi.listTemplates({ ...q, cursor, limit: q.limit ?? 200 }, signal),
  });
}

export function useMessageTemplate(id: string | null) {
  return useQuery({ queryKey: messagesKeys.template(id ?? ""), queryFn: ({ signal }) => messagesApi.getTemplate(id!, signal), enabled: !!id });
}

export function useMergeFields() {
  return useQuery({ queryKey: messagesKeys.mergeFields(), queryFn: ({ signal }) => messagesApi.mergeFields(signal), staleTime: Infinity });
}

/** The template filled from a record (composer preview); refetched when the record or contact changes. */
export function useRenderedTemplate(id: string | null, body: TemplateRenderRequest | null) {
  return useQuery({
    queryKey: messagesKeys.render(id ?? "", body ?? { subject_type: "party", subject_id: "" }),
    queryFn: () => messagesApi.renderTemplate(id!, body!),
    enabled: !!id && !!body,
    staleTime: 30_000,
  });
}

export function useCreateMessageTemplate() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: MessageTemplateCreate) => messagesApi.createTemplate(body, { idempotencyKey: idem.key() }),
    onSuccess: (t) => {
      idem.reset();
      qc.setQueryData(messagesKeys.template(t.id), t);
      return qc.invalidateQueries({ queryKey: ["message-templates"] });
    },
  });
}

/** Save template changes with If-Match. On 412 the caller shows the conflict dialog (ConflictError). */
export function useUpdateMessageTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, body }: { id: string; version: number; body: MessageTemplateUpdate }) => messagesApi.updateTemplate(id, body, etagFor(version)),
    onSuccess: (t) => {
      qc.setQueryData(messagesKeys.template(t.id), t);
      return qc.invalidateQueries({ queryKey: ["message-templates"] });
    },
  });
}

/** Archive: leaves every cached list at once, comes back if the server refuses. */
export function useArchiveMessageTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => messagesApi.archiveTemplate(id, etagFor(version)),
    onMutate: async ({ id }) => {
      await qc.cancelQueries({ queryKey: ["message-templates"] });
      const prev = qc.getQueriesData({ queryKey: ["message-templates"] });
      qc.setQueriesData<{ pages: MessageTemplatePage[]; pageParams: unknown[] }>({ queryKey: ["message-templates", "list_message_templates"] }, (old) =>
        old?.pages ? { ...old, pages: old.pages.map((p) => ({ ...p, items: p.items.filter((t) => t.id !== id) })) } : old,
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev.forEach(([key, data]) => qc.setQueryData(key, data)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["message-templates"] }),
  });
}

/* ------------------------------------------------------------------ composer (MSG-01) */

export function useParty(partyId: string | null) {
  return useQuery({ queryKey: ["messages", "party", partyId ?? ""], queryFn: ({ signal }) => messagesApi.party(partyId!, signal), enabled: !!partyId, staleTime: 5 * 60_000 });
}

export function useRecordParty(subject: Subject | null) {
  return useQuery({ queryKey: ["messages", "record-party", subject?.type ?? "", subject?.id ?? ""], queryFn: ({ signal }) => messagesApi.recordParty(subject!, signal), enabled: !!subject });
}

export function useRecipients(partyId: string | null) {
  return useQuery({ queryKey: messagesKeys.recipients(partyId ?? ""), queryFn: ({ signal }) => messagesApi.recipients(partyId!, signal), enabled: !!partyId });
}

export function useAttachmentOptions(subject: Subject | null) {
  return useQuery({ queryKey: messagesKeys.attachments(subject ?? { type: "party", id: "" }), queryFn: ({ signal }) => messagesApi.attachments(subject!, signal), enabled: !!subject });
}

/**
 * Send from a record. One Idempotency-Key per message until it succeeds (a retry after a network error is applied
 * once). A 409 `first_contact_unconfirmed` carries the contacts to confirm; the composer asks, then resends with
 * `confirm_first_contact: true` (same key).
 */
export function useSendMessage() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: MessageCreate) => messagesApi.send(body, { idempotencyKey: idem.key() }),
    onSuccess: async (m) => {
      idem.reset();
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["messages"] }),
        qc.invalidateQueries({ queryKey: ["inbox"] }),
        qc.invalidateQueries({ queryKey: ["approvals"] }),
        qc.invalidateQueries({ queryKey: ["activity"] }),
      ]);
      return m;
    },
  });
}

/** Take a message back inside its undo window (`POST /outbox/{id}/undo`). */
export function useUndoSend() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (outboxItemId: string) => {
      const r = await messagesApi.undo(outboxItemId);
      outcomeUndone(outboxItemId);
      return r;
    },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: ["messages"] }), qc.invalidateQueries({ queryKey: ["inbox"] }), qc.invalidateQueries({ queryKey: ["approvals"] })]),
  });
}

/* ------------------------------------------------------------------ communication log and interactions */

export function useCommunicationLog(subject: Subject | null, limit = 50) {
  return useCursorList<CommunicationLog["items"][number], CommunicationLog>({
    queryKey: [...messagesKeys.log(subject ?? { type: "party", id: "" }), "infinite"],
    fetchPage: (cursor, signal) => messagesApi.communicationLog({ subject_type: subject!.type, subject_id: subject!.id, cursor, limit }, signal),
    enabled: !!subject,
  });
}

export function useInteractions(subject: Subject | null, limit = 50, includeArchived = false) {
  return useCursorList<InteractionPage["items"][number], InteractionPage>({
    queryKey: [...messagesKeys.interactions(subject ?? { type: "party", id: "" }), includeArchived, "infinite"],
    fetchPage: (cursor, signal) => messagesApi.listInteractions({ subject_type: subject!.type, subject_id: subject!.id, include_archived: includeArchived || undefined, cursor, limit }, signal),
    enabled: !!subject,
  });
}

/** "My calls and meetings": interactions across records, filtered (no subject needed). */
export function useInteractionList(filter: Omit<InteractionListQuery, "cursor" | "limit">, limit = 50) {
  return useCursorList<InteractionPage["items"][number], InteractionPage>({
    queryKey: [...opKey("list_interactions", { query: filter }), "infinite"],
    fetchPage: (cursor, signal) => messagesApi.listInteractions({ ...filter, cursor, limit }, signal),
  });
}

/** Edit a logged call or meeting (If-Match from the row's version). */
export function useUpdateInteraction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, body }: { id: string; version: number; body: InteractionUpdate }) => messagesApi.updateInteraction(id, body, etagFor(version)),
    // The backend moves the follow-up task's due date with the next step, so task lists and the calendar refresh too.
    onSuccess: (_saved, { body }) =>
      Promise.all([qc.invalidateQueries({ queryKey: ["interactions"] }), qc.invalidateQueries({ queryKey: ["activity"] }), ...(body.next_step_at !== undefined ? taskKeys.map((k) => qc.invalidateQueries({ queryKey: [k] })) : [])]),
  });
}

/** Archive: leaves the lists (the follow-up task, if any, is untouched). */
export function useArchiveInteraction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => messagesApi.archiveInteraction(id, etagFor(version)),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["interactions"] }), qc.invalidateQueries({ queryKey: ["activity"] })]),
  });
}

export function useLogInteraction() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: InteractionCreate) => messagesApi.logInteraction(body, { idempotencyKey: idem.key() }),
    onSuccess: (saved) => {
      idem.reset();
      return Promise.all([qc.invalidateQueries({ queryKey: ["interactions"] }), qc.invalidateQueries({ queryKey: ["activity"] }), ...(saved.task_id ? taskKeys.map((k) => qc.invalidateQueries({ queryKey: [k] })) : [])]);
    },
  });
}
