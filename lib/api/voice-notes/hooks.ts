"use client";

/**
 * Voice notes hooks: the list, one note with its transcript and proposals, upload, transcribe, type the note by
 * hand, accept or reject what the AI heard (optimistic), archive and restore.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagOf } from "@/lib/api/core/etag";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useCursorList } from "@/lib/api/core/pagination";
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import { voiceNotesApi } from "./api";
import type { ProposalAccept, VoiceNote, VoiceNotePage, VoiceNoteQuery, VoiceNoteUpload } from "./types";

export const voiceNoteKeys = {
  all: ["voice-notes"] as const,
  list: (q: VoiceNoteQuery) => ["voice-notes", "list", { q: q.q ?? null, origin: q.origin ?? null, status: q.status ?? null, archived: !!q.include_archived }] as const,
  detail: (id: string) => ["voice-notes", "detail", id] as const,
};

registerStreamInvalidation("voice_note.", (e) => [voiceNoteKeys.all, ...(e.subject_id ? [voiceNoteKeys.detail(e.subject_id)] : [])]);

export function useVoiceNotes(q: VoiceNoteQuery = {}) {
  return useCursorList<VoiceNote, VoiceNotePage>({ queryKey: voiceNoteKeys.list(q), fetchPage: (cursor) => voiceNotesApi.list({ ...q, cursor, limit: q.limit ?? 30 }) });
}

export function useVoiceNote(id: string | null) {
  return useQuery({ queryKey: voiceNoteKeys.detail(id ?? ""), queryFn: () => voiceNotesApi.get(id!), enabled: !!id });
}

function useNoteWrite<V>(id: string, run: (v: V, note: VoiceNote | undefined) => Promise<VoiceNote>, optimistic?: (note: VoiceNote, v: V) => VoiceNote) {
  const qc = useQueryClient();
  const key = voiceNoteKeys.detail(id);
  return useMutation({
    mutationFn: (v: V) => run(v, qc.getQueryData<VoiceNote>(key)),
    onMutate: async (v: V) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<VoiceNote>(key);
      if (before && optimistic) qc.setQueryData(key, optimistic(before, v));
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
    },
    onSuccess: (n) => qc.setQueryData(key, n),
    onSettled: () => qc.invalidateQueries({ queryKey: ["voice-notes", "list"] }),
  });
}

export function useUploadVoiceNote() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (u: VoiceNoteUpload) => voiceNotesApi.upload(u, idem.key()),
    onSuccess: (n) => {
      idem.reset();
      qc.setQueryData(voiceNoteKeys.detail(n.id), n);
      return qc.invalidateQueries({ queryKey: voiceNoteKeys.all });
    },
  });
}

export function useTranscribeVoiceNote(id: string) {
  return useNoteWrite<void>(id, () => voiceNotesApi.transcribe(id), (n) => ({ ...n, status: "transcribing" }));
}

/** Type or correct the transcript by hand (sends the version you saw; 412 if someone else changed it). */
export function useUpdateTranscript(id: string, editVersion: number) {
  return useNoteWrite<string>(
    id,
    (text) => voiceNotesApi.updateTranscript(id, text, etagOf({ version: editVersion })),
    (n, text) => ({ ...n, transcript: { text, segments: [], confidence: 1, edited_by_person: true, translated_text: n.transcript?.translated_text ?? null } }),
  );
}

export function useAcceptProposal(id: string) {
  return useNoteWrite<{ proposalId: string } & ProposalAccept>(
    id,
    ({ proposalId, ...body }) => voiceNotesApi.accept(id, proposalId, body),
    (n, { proposalId, text }) => ({ ...n, proposals: n.proposals.map((p) => (p.id === proposalId ? { ...p, status: "accepted", text: text ?? p.text } : p)) }),
  );
}

export function useRejectProposal(id: string) {
  return useNoteWrite<{ proposalId: string; reason?: string | null }>(
    id,
    ({ proposalId, reason }) => voiceNotesApi.reject(id, proposalId, reason),
    (n, { proposalId, reason }) => ({ ...n, proposals: n.proposals.map((p) => (p.id === proposalId ? { ...p, status: "rejected", reject_reason: reason ?? null } : p)) }),
  );
}

/** Archive (409 has_dependents while tasks made from it are open) or restore. */
export function useArchiveVoiceNote(id: string) {
  return useNoteWrite<boolean>(
    id,
    (archived, note) => (archived ? voiceNotesApi.archive(id, note ? etagOf(note) : undefined) : voiceNotesApi.restore(id, note ? etagOf(note) : undefined)),
    (n, archived) => ({ ...n, archived_at: archived ? new Date().toISOString() : null }),
  );
}
