/**
 * Pure voice-note logic: upload checks, the read-back line, proposal guards and progress, the transcript segment
 * playing at a time, and the billed minutes.
 */
import * as D from "@/lib/api/ai-admin/decimal";
import { voiceMinutes } from "@/lib/api/ai-admin/logic";
import type { ProposalKind, VoiceNote, VoiceProposal } from "./types";

export const MAX_DURATION_SECONDS = 1200;
export const MAX_SIZE_BYTES = 25 * 1024 * 1024;
export const AUDIO_TYPES = ["audio/ogg", "audio/mpeg", "audio/mp4", "audio/webm", "audio/wav", "audio/x-wav", "audio/aac"] as const;

/** Why an upload would be refused (catalogue keys `purser.voice.upload.<key>`), or null. */
export function uploadProblem(file: { type: string; size: number }, durationSeconds: string): "type" | "empty" | "tooLarge" | "tooLong" | "duration" | null {
  const type = file.type.split(";")[0].trim().toLowerCase();
  if (!(AUDIO_TYPES as readonly string[]).includes(type)) return "type";
  if (file.size <= 0) return "empty";
  if (file.size > MAX_SIZE_BYTES) return "tooLarge";
  if (!D.isDecimal(durationSeconds) || D.compare(durationSeconds, "0") <= 0) return "duration";
  if (D.compare(durationSeconds, String(MAX_DURATION_SECONDS)) > 0) return "tooLong";
  return null;
}

/** Minutes the note puts on the `voice_minutes` meter (seconds → minutes, rounded up to 0.1). */
export function billedMinutes(durationSeconds: string): string {
  return voiceMinutes(durationSeconds);
}

/** Who may accept a proposal of this kind (the backend checks the same permission). */
export const PROPOSAL_PERMISSION: Record<ProposalKind, string> = {
  task: "trade:write",
  memory: "master:write",
  record_note: "trade:write",
  reply_draft: "trade:write",
};

/** What accepting creates: memories and replies wait in Approvals; tasks and notes are made at once. */
export function acceptOutcome(kind: ProposalKind): "task" | "approval" | "comment" {
  if (kind === "task") return "task";
  if (kind === "record_note") return "comment";
  return "approval";
}

/** Why a proposal can't be accepted (catalogue keys `purser.voice.blocked.<key>`), or null. */
export function acceptBlocker(note: Pick<VoiceNote, "untrusted" | "archived_at">, p: Pick<VoiceProposal, "kind" | "status">, permissions: readonly string[], edited?: { text?: string }): "untrusted" | "archived" | "decided" | "no_permission" | "empty" | null {
  if (note.untrusted) return "untrusted";
  if (note.archived_at) return "archived";
  if (p.status !== "proposed") return "decided";
  if (!permissions.includes(PROPOSAL_PERMISSION[p.kind])) return "no_permission";
  if (edited?.text !== undefined && !edited.text.trim()) return "empty";
  return null;
}

export function proposalProgress(proposals: readonly Pick<VoiceProposal, "status">[]): { total: number; decided: number; accepted: number; open: number } {
  const accepted = proposals.filter((p) => p.status === "accepted").length;
  const decided = proposals.filter((p) => p.status !== "proposed").length;
  return { total: proposals.length, decided, accepted, open: proposals.length - decided };
}

/** The note is reviewed once it's transcribed and every proposal is decided. */
export function isReviewed(note: Pick<VoiceNote, "status" | "proposals" | "transcript">): boolean {
  return !!note.transcript && note.proposals.every((p) => p.status !== "proposed");
}

/** "Here is what I understood: …" read back before anything becomes a task or a proposed memory (ADR 0210 §7). */
export function readBack(proposals: readonly Pick<VoiceProposal, "kind" | "text" | "status">[]): { kind: ProposalKind; text: string }[] {
  return proposals.filter((p) => p.status === "proposed").map((p) => ({ kind: p.kind, text: p.text }));
}

/** The transcript segment at a playback position (for highlighting), or -1. */
export function segmentAt(segments: readonly { start_ms: number; end_ms: number }[], ms: number): number {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ms < segments[mid].start_ms) hi = mid - 1;
    else if (ms >= segments[mid].end_ms) lo = mid + 1;
    else return mid;
  }
  return -1;
}

/** Low-confidence transcripts ask the person to check them (warn below 0.8). */
export function transcriptTone(confidence: number | null | undefined): "neutral" | "warn" {
  return confidence !== null && confidence !== undefined && confidence < 0.8 ? "warn" : "neutral";
}

/** Can the note be archived? Open tasks made from it keep it (409 has_dependents). */
export function archiveDependents(note: Pick<VoiceNote, "proposals">, openTaskIds: ReadonlySet<string>): string[] {
  return note.proposals.filter((p) => p.status === "accepted" && p.result?.type === "task" && openTaskIds.has(p.result.id)).map((p) => p.result!.id);
}

/** Search the transcript, translation and proposals (mock of `?q=`). */
export function matchesQuery(note: VoiceNote, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [note.transcript?.text, note.transcript?.translated_text, note.subject?.label, note.party?.name, note.recorded_by?.name, ...note.proposals.map((p) => p.text)].filter(Boolean).join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}
