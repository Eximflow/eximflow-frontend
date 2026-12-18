/**
 * Voice notes data access. None of these endpoints is in openapi.json yet (backend wave AG3); the http adapter
 * calls the paths the ADR implies and each carries a MOCK marker.
 */
import { request } from "@/lib/api/core/http";
import { byMode } from "@/lib/api/ai-admin/adapter";
import { voiceNotesMock } from "./mock";
import type { ProposalAccept, VoiceNote, VoiceNotePage, VoiceNoteQuery, VoiceNoteUpload } from "./types";

export interface VoiceNotesApi {
  list(q?: VoiceNoteQuery): Promise<VoiceNotePage>;
  get(id: string): Promise<VoiceNote>;
  upload(u: VoiceNoteUpload, idempotencyKey?: string): Promise<VoiceNote>;
  transcribe(id: string): Promise<VoiceNote>;
  updateTranscript(id: string, text: string, ifMatch?: string): Promise<VoiceNote>;
  accept(id: string, proposalId: string, body?: ProposalAccept): Promise<VoiceNote>;
  reject(id: string, proposalId: string, reason?: string | null): Promise<VoiceNote>;
  archive(id: string, ifMatch?: string): Promise<VoiceNote>;
  restore(id: string, ifMatch?: string): Promise<VoiceNote>;
}

const path = (id: string, rest = "") => `/voice-notes/${encodeURIComponent(id)}${rest}`;

export const httpVoiceNotes: VoiceNotesApi = {
  // MOCK: GET /voice-notes not in openapi.json
  list: (q = {}) => request("/voice-notes", { query: { q: q.q ?? undefined, origin: q.origin ?? undefined, status: q.status ?? undefined, include_archived: q.include_archived || undefined, cursor: q.cursor ?? undefined, limit: q.limit } }),
  // MOCK: GET /voice-notes/{id} not in openapi.json
  get: (id) => request(path(id)),
  // MOCK: POST /voice-notes (multipart: file, duration_seconds, language, subject_type, subject_id) not in openapi.json
  upload: (u, idempotencyKey) => {
    const form = new FormData();
    form.append("file", u.file, u.file_name);
    form.append("duration_seconds", u.duration_seconds);
    if (u.language) form.append("language", u.language);
    if (u.subject) {
      form.append("subject_type", u.subject.type);
      form.append("subject_id", u.subject.id);
    }
    return request("/voice-notes", { method: "POST", form, idempotencyKey });
  },
  // MOCK: POST /voice-notes/{id}/transcribe not in openapi.json
  transcribe: (id) => request(path(id, "/transcribe"), { method: "POST" }),
  // MOCK: PATCH /voice-notes/{id} not in openapi.json
  updateTranscript: (id, text, ifMatch) => request(path(id), { method: "PATCH", body: { transcript_text: text }, ifMatch }),
  // MOCK: POST /voice-notes/{id}/proposals/{proposal_id}/accept not in openapi.json
  accept: (id, pid, body = {}) => request(path(id, `/proposals/${encodeURIComponent(pid)}/accept`), { method: "POST", body }),
  // MOCK: POST /voice-notes/{id}/proposals/{proposal_id}/reject not in openapi.json
  reject: (id, pid, reason) => request(path(id, `/proposals/${encodeURIComponent(pid)}/reject`), { method: "POST", body: { reason: reason ?? null } }),
  // MOCK: POST /voice-notes/{id}/archive not in openapi.json
  archive: (id, ifMatch) => request(path(id, "/archive"), { method: "POST", ifMatch }),
  // MOCK: POST /voice-notes/{id}/restore not in openapi.json
  restore: (id, ifMatch) => request(path(id, "/restore"), { method: "POST", ifMatch }),
};

export const mockVoiceNotes: VoiceNotesApi = {
  list: (q) => voiceNotesMock.list(q),
  get: (id) => voiceNotesMock.get(id),
  upload: (u) => voiceNotesMock.upload(u),
  transcribe: (id) => voiceNotesMock.transcribe(id),
  updateTranscript: (id, text, ifMatch) => voiceNotesMock.updateTranscript(id, text, ifMatch),
  accept: (id, pid, body) => voiceNotesMock.accept(id, pid, body),
  reject: (id, pid, reason) => voiceNotesMock.reject(id, pid, reason),
  archive: (id, ifMatch) => voiceNotesMock.archive(id, ifMatch),
  restore: (id, ifMatch) => voiceNotesMock.restore(id, ifMatch),
};

export const voiceNotesApi: VoiceNotesApi = byMode({ http: httpVoiceNotes, mock: mockVoiceNotes });
