/**
 * Mock adapter for voice notes (not in the contract yet). Rules from ADR 0210 §7:
 * - uploads: audio types only, ≤ 25 MB, ≤ 20 minutes; with `voice_notes` on they're transcribed, otherwise they
 *   stay `uploaded` for a person to type the note (the manual twin);
 * - notes from parties are untrusted: transcribed for the inbox, they propose nothing here;
 * - proposals are only suggestions: accepting a task makes the task, a memory or a reply waits in Approvals
 *   (never automatic); deciding twice is refused; when all are decided the note is `reviewed`;
 * - transcript edits need the current version (412 otherwise); archiving a note whose tasks are still open is
 *   refused with its dependents (409 `has_dependents`).
 */
import { createMockStore, mockError, mockPage, mockResponse } from "@/lib/api/core/mock";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { conflict, mockActor, requireAi, requirePermission, validationError, mockAiOn } from "@/lib/api/ai-admin/mock-gates";
import { newUuid } from "@/lib/api/ai-admin/ids";
import { SHIPMENTS } from "@/lib/api/ai-admin/world";
import { OPEN_TASK_IDS, voiceNotesFixture } from "./fixtures";
import { PROPOSAL_PERMISSION, acceptOutcome, archiveDependents, billedMinutes, isReviewed, matchesQuery, uploadProblem } from "./logic";
import type { ProposalAccept, Transcript, VoiceNote, VoiceNotePage, VoiceNoteQuery, VoiceNoteUpload, VoiceProposal } from "./types";

const store = createMockStore<VoiceNote>(voiceNotesFixture, { idPrefix: "vn", label: "Voice note" });
let openTasks = new Set(OPEN_TASK_IDS);

export function resetVoiceNotesMock(): void {
  store.reset();
  openTasks = new Set(OPEN_TASK_IDS);
}

/** Test helper: mark a task made from a note as done (it no longer blocks archiving). */
export function completeMockTask(taskId: string): void {
  openTasks.delete(taskId);
}

function emit(n: VoiceNote, type: string): void {
  emitMockStreamEvent({ type, subject_type: "voice_note", subject_id: n.id, payload: { status: n.status } });
}

/** What the mock "hears" in a new recording: a short note with one task, in the note's language. */
function mockTranscript(durationSeconds: number, language: string): { transcript: Transcript; proposals: VoiceProposal[] } {
  const s = SHIPMENTS.find((x) => x.ref === "EXP-0425")!;
  const text = "Check the VGM for EXP-0425 before Thursday and ask the forwarder for the booking copy.";
  const ms = Math.round(durationSeconds * 1000);
  const translated = language.startsWith("en") ? null : text;
  return {
    transcript: { text, segments: [{ start_ms: 0, end_ms: ms, text }], confidence: 0.9, edited_by_person: false, translated_text: translated },
    proposals: [
      {
        id: newUuid(),
        kind: "task",
        text: "Check the VGM for EXP-0425 before Thursday",
        due_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        subject: { type: "shipment", id: s.id, label: s.ref },
        assignee: null,
        confidence: 0.88,
        evidence: { start_ms: 0, end_ms: ms, quote: "Check the VGM for EXP-0425 before Thursday" },
        status: "proposed",
        result: null,
        decided_at: null,
        reject_reason: null,
      },
    ],
  };
}

function transcribe(n: VoiceNote): VoiceNote {
  const heard = mockTranscript(Number(n.duration_seconds), n.language);
  return { ...n, status: "transcribed", failure_reason: null, transcript: heard.transcript, proposals: n.untrusted ? [] : heard.proposals, billed_minutes: billedMinutes(n.duration_seconds) };
}

function settle(n: VoiceNote): VoiceNote {
  return isReviewed(n) && n.status === "transcribed" ? { ...n, status: "reviewed" } : n;
}

export const voiceNotesMock = {
  async list(q: VoiceNoteQuery = {}): Promise<VoiceNotePage> {
    requirePermission("trade:read");
    const items = store.list({
      includeArchived: q.include_archived,
      filter: (n) => (!q.origin || n.origin === q.origin) && (!q.status || n.status === q.status) && (!q.q || matchesQuery(n, q.q)),
      sort: (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
    });
    return mockResponse(mockPage(items, { cursor: q.cursor, limit: q.limit }));
  },

  async get(id: string): Promise<VoiceNote> {
    requirePermission("trade:read");
    return mockResponse(store.get(id));
  },

  async upload(u: VoiceNoteUpload): Promise<VoiceNote> {
    requirePermission("trade:write");
    const problem = uploadProblem({ type: u.file.type, size: u.file.size }, u.duration_seconds);
    if (problem === "tooLarge") throw mockError(413, "This recording is larger than 25 MB.", { code: "too_large" }, "Too large");
    if (problem === "type" || problem === "empty") throw validationError({ file: "Upload an audio recording (OGG, MP3, M4A, WebM, WAV, AAC or AMR)." });
    if (problem === "tooLong") throw validationError({ duration_seconds: "Recordings can be up to 20 minutes." });
    if (problem === "duration") throw validationError({ duration_seconds: "The recording has no length." });
    const actor = mockActor();
    const now = new Date().toISOString();
    let n = store.create({
      created_at: now,
      updated_at: now,
      archived_at: null,
      origin: "web",
      recorded_by: { id: actor.userId, name: actor.name },
      party: null,
      language: u.language || "en",
      duration_seconds: u.duration_seconds,
      size_bytes: u.file.size,
      mime_type: u.file.type,
      audio_url: `/demo/voice/${encodeURIComponent(u.file_name)}`,
      status: "uploaded",
      failure_reason: null,
      transcript: null,
      subject: u.subject ?? null,
      proposals: [],
      untrusted: false,
      billed_minutes: null,
    });
    if (mockAiOn("voice_notes")) {
      n = store.update(n.id, transcribe(n));
      emit(n, "voice_note.transcribed");
    } else {
      emit(n, "voice_note.created");
    }
    return mockResponse(n);
  },

  async transcribe(id: string): Promise<VoiceNote> {
    requirePermission("trade:write");
    requireAi("voice_notes");
    const n = store.get(id);
    if (n.status !== "uploaded" && n.status !== "failed") throw conflict("already_transcribed", "This note already has a transcript.");
    const next = store.update(id, transcribe(n));
    emit(next, "voice_note.transcribed");
    return mockResponse(next);
  },

  async updateTranscript(id: string, text: string, ifMatch?: string): Promise<VoiceNote> {
    requirePermission("trade:write");
    const t = text.trim();
    if (!t) throw validationError({ text: "Type what the note says." });
    if (t.length > 20_000) throw validationError({ text: "Keep the transcript under 20,000 characters." });
    const n = store.get(id);
    if (n.untrusted) throw conflict("untrusted_source", "Notes from parties can't be edited here; reply from the inbox.");
    const transcript: Transcript = {
      text: t,
      segments: [{ start_ms: 0, end_ms: Math.round(Number(n.duration_seconds) * 1000), text: t }],
      confidence: 1,
      edited_by_person: true,
      translated_text: n.transcript?.translated_text ?? null,
    };
    const next = store.update(id, { transcript, status: n.status === "uploaded" || n.status === "failed" ? "transcribed" : n.status, failure_reason: null }, ifMatch);
    emit(next, "voice_note.updated");
    return mockResponse(next);
  },

  async accept(id: string, proposalId: string, body: ProposalAccept = {}): Promise<VoiceNote> {
    const n = store.get(id);
    if (n.untrusted) throw conflict("untrusted_source", "Notes from parties go through the inbox like any message.");
    if (n.archived_at) throw mockError(409, "This record is archived. Restore it to change it.", { code: "subject_archived" });
    const p = n.proposals.find((x) => x.id === proposalId);
    if (!p) throw mockError(404, "Proposal was not found", undefined, "Not found");
    requirePermission(PROPOSAL_PERMISSION[p.kind]);
    if (p.status !== "proposed") throw conflict("already_decided", "This suggestion was already decided.");
    if (body.text !== undefined && !body.text.trim()) throw validationError({ text: "Write what should be saved." });
    const outcome = acceptOutcome(p.kind);
    const resultId = newUuid();
    if (outcome === "task") openTasks.add(resultId);
    const text = body.text?.trim() ?? p.text;
    const decided: VoiceProposal = {
      ...p,
      text,
      due_at: body.due_at === undefined ? p.due_at : body.due_at,
      status: "accepted",
      decided_at: new Date().toISOString(),
      result: { type: outcome, id: resultId, label: text },
    };
    const next = store.update(id, settle({ ...n, proposals: n.proposals.map((x) => (x.id === p.id ? decided : x)) }));
    emit(next, "voice_note.updated");
    if (outcome === "approval") emitMockStreamEvent({ type: "approval.created", subject_type: decided.subject?.type ?? null, subject_id: decided.subject?.id ?? null, payload: { approval_id: resultId, summary: text } });
    if (outcome === "task") emitMockStreamEvent({ type: "task.created", subject_type: "task", subject_id: resultId, payload: { title: text } });
    return mockResponse(next);
  },

  async reject(id: string, proposalId: string, reason?: string | null): Promise<VoiceNote> {
    requirePermission("trade:write");
    const n = store.get(id);
    const p = n.proposals.find((x) => x.id === proposalId);
    if (!p) throw mockError(404, "Proposal was not found", undefined, "Not found");
    if (p.status !== "proposed") throw conflict("already_decided", "This suggestion was already decided.");
    if (reason && reason.length > 500) throw validationError({ reason: "Keep the reason under 500 characters." });
    const decided: VoiceProposal = { ...p, status: "rejected", decided_at: new Date().toISOString(), reject_reason: reason?.trim() || null };
    const next = store.update(id, settle({ ...n, proposals: n.proposals.map((x) => (x.id === p.id ? decided : x)) }));
    emit(next, "voice_note.updated");
    return mockResponse(next);
  },

  async archive(id: string, ifMatch?: string): Promise<VoiceNote> {
    requirePermission("trade:write");
    const n = store.get(id);
    const deps = archiveDependents(n, openTasks);
    if (deps.length) {
      throw mockError(409, "Open tasks were made from this note. Finish or move them first.", { code: "has_dependents", dependents: [{ subject_type: "task", label: "Open tasks", count: deps.length, refs: deps }] }, "Still in use");
    }
    const next = store.archive(id, ifMatch);
    emit(next, "voice_note.archived");
    return mockResponse(next);
  },

  async restore(id: string, ifMatch?: string): Promise<VoiceNote> {
    requirePermission("trade:write");
    const next = store.restore(id, ifMatch);
    emit(next, "voice_note.restored");
    return mockResponse(next);
  },
};
