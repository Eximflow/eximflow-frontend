import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagFor } from "@/lib/api/core/etag";
import type { ApiError } from "@/lib/api/core/errors";
import { resetMockGates } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetMockExtendedFeatures, setMockExtendedFeature } from "@/lib/api/ai-admin";
import { fixtureUuid } from "@/lib/api/ai-admin/ids";
import {
  acceptBlocker,
  billedMinutes,
  completeMockTask,
  isReviewed,
  proposalProgress,
  readBack,
  resetVoiceNotesMock,
  segmentAt,
  transcriptTone,
  uploadProblem,
  useAcceptProposal,
  useVoiceNote,
  useVoiceNotes,
  voiceNotesApi,
} from "@/lib/api/voice-notes";

async function failure(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected the call to fail");
}

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

const NOTE = (n: number) => fixtureUuid("70", n);
const audio = (size = 4000, type = "audio/ogg") => new Blob([new Uint8Array(size)], { type });

beforeEach(() => {
  setApiMode("mock");
  resetVoiceNotesMock();
  resetMockGates();
  resetMockExtendedFeatures();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("voice note logic", () => {
  it("checks uploads", () => {
    expect(uploadProblem({ type: "audio/ogg; codecs=opus", size: 100 }, "12.5")).toBeNull();
    expect(uploadProblem({ type: "video/mp4", size: 100 }, "12")).toBe("type");
    expect(uploadProblem({ type: "audio/ogg", size: 0 }, "12")).toBe("empty");
    expect(uploadProblem({ type: "audio/ogg", size: 26 * 1024 * 1024 }, "12")).toBe("tooLarge");
    expect(uploadProblem({ type: "audio/ogg", size: 100 }, "600.1")).toBeNull();
    expect(uploadProblem({ type: "audio/ogg", size: 100 }, "1200")).toBeNull();
    expect(uploadProblem({ type: "audio/ogg", size: 100 }, "1200.1")).toBe("tooLong");
    expect(uploadProblem({ type: "audio/ogg", size: 100 }, "0")).toBe("duration");
  });

  it("bills minutes in tenths, rounding up", () => {
    expect(billedMinutes("48.6")).toBe("0.9");
    expect(billedMinutes("245.0")).toBe("4.1");
  });

  it("finds the segment playing at a time", () => {
    const segs = [{ start_ms: 0, end_ms: 1000 }, { start_ms: 1000, end_ms: 2500 }, { start_ms: 2500, end_ms: 4000 }];
    expect(segmentAt(segs, 0)).toBe(0);
    expect(segmentAt(segs, 1000)).toBe(1);
    expect(segmentAt(segs, 3999)).toBe(2);
    expect(segmentAt(segs, 4000)).toBe(-1);
  });

  it("guards accepting and tracks progress", () => {
    const n = { untrusted: false, archived_at: null };
    const owner = ["trade:write", "master:write"];
    expect(acceptBlocker({ ...n, untrusted: true }, { kind: "task", status: "proposed" }, owner)).toBe("untrusted");
    expect(acceptBlocker(n, { kind: "task", status: "accepted" }, owner)).toBe("decided");
    expect(acceptBlocker(n, { kind: "memory", status: "proposed" }, ["trade:write"])).toBe("no_permission");
    expect(acceptBlocker(n, { kind: "task", status: "proposed" }, owner, { text: " " })).toBe("empty");
    expect(acceptBlocker(n, { kind: "task", status: "proposed" }, owner)).toBeNull();
    expect(proposalProgress([{ status: "accepted" }, { status: "rejected" }, { status: "proposed" }])).toEqual({ total: 3, decided: 2, accepted: 1, open: 1 });
    expect(readBack([{ kind: "task", text: "Call", status: "proposed" }, { kind: "memory", text: "x", status: "rejected" }])).toEqual([{ kind: "task", text: "Call" }]);
    expect(isReviewed({ status: "transcribed", transcript: null, proposals: [] })).toBe(false);
    expect(transcriptTone(0.78)).toBe("warn");
    expect(transcriptTone(null)).toBe("neutral");
  });
});

describe("voice notes mock", () => {
  it("lists newest first, hides archived unless asked, and searches transcripts and translations", async () => {
    const page = await voiceNotesApi.list();
    expect(page.items).toHaveLength(6);
    expect(page.items[0].id).toBe(NOTE(1));
    expect((await voiceNotesApi.list({ include_archived: true })).items).toHaveLength(7);
    expect((await voiceNotesApi.list({ q: "cargo-ready Sahyadri" })).items.map((n) => n.id)).toEqual([NOTE(2)]);
    expect((await voiceNotesApi.list({ origin: "party_whatsapp" })).items[0]).toMatchObject({ untrusted: true, proposals: [] });
  });

  it("uploads and transcribes with AI on, or keeps the recording for typing with AI off", async () => {
    const n = await voiceNotesApi.upload({ file: audio(), file_name: "note.ogg", duration_seconds: "61", language: "es-MX" });
    expect(n).toMatchObject({ status: "transcribed", billed_minutes: "1.1", origin: "web" });
    expect(n.transcript?.translated_text).toBeTruthy();
    expect(n.proposals[0]).toMatchObject({ kind: "task", status: "proposed" });
    setMockExtendedFeature("voice_notes", false);
    const off = await voiceNotesApi.upload({ file: audio(), file_name: "b.ogg", duration_seconds: "20" });
    expect(off).toMatchObject({ status: "uploaded", transcript: null, billed_minutes: null });
    expect((await failure(voiceNotesApi.transcribe(off.id))).kind).toBe("ai_disabled");
    const typed = await voiceNotesApi.updateTranscript(off.id, "Ask Kestrel for the booking copy.", etagFor(off.version));
    expect(typed).toMatchObject({ status: "transcribed", transcript: { edited_by_person: true, confidence: 1 } });
  });

  it("refuses bad uploads", async () => {
    expect((await failure(voiceNotesApi.upload({ file: audio(10, "image/png"), file_name: "x.png", duration_seconds: "3" }))).fieldErrors).toHaveProperty("file");
    await expect(voiceNotesApi.upload({ file: audio(), file_name: "x.ogg", duration_seconds: "900" })).resolves.toHaveProperty("id");
    expect((await failure(voiceNotesApi.upload({ file: audio(), file_name: "x.ogg", duration_seconds: "1201" }))).fieldErrors).toHaveProperty("duration_seconds");
    expect((await failure(voiceNotesApi.upload({ file: audio(26 * 1024 * 1024), file_name: "x.ogg", duration_seconds: "3" }))).kind).toBe("too_large");
    setCurrentDemo("demo_viewer");
    expect((await failure(voiceNotesApi.upload({ file: audio(), file_name: "x.ogg", duration_seconds: "3" }))).kind).toBe("forbidden");
  });

  it("accepting makes a task, a memory waits in Approvals, and the note is reviewed when all are decided", async () => {
    const n = await voiceNotesApi.get(NOTE(1));
    const [task, memory, note] = n.proposals;
    const a = await voiceNotesApi.accept(n.id, task.id, { text: "Call Oceanic Line before 10:00 about EXP-0421" });
    expect(a.proposals[0]).toMatchObject({ status: "accepted", text: "Call Oceanic Line before 10:00 about EXP-0421", result: { type: "task" } });
    const b = await voiceNotesApi.accept(n.id, memory.id);
    expect(b.proposals[1].result?.type).toBe("approval");
    expect((await failure(voiceNotesApi.accept(n.id, memory.id))).code).toBe("already_decided");
    const c = await voiceNotesApi.reject(n.id, note.id, "Already in the shipment notes");
    expect(c.status).toBe("reviewed");
    expect(c.proposals[2]).toMatchObject({ status: "rejected", reject_reason: "Already in the shipment notes" });
  });

  it("needs the right permission per suggestion and refuses notes from parties", async () => {
    setCurrentDemo("demo_finance");
    const n = await voiceNotesApi.get(NOTE(1));
    expect((await failure(voiceNotesApi.accept(n.id, n.proposals[0].id))).kind).toBe("forbidden");
    setCurrentDemo("demo_owner");
    expect((await failure(voiceNotesApi.updateTranscript(NOTE(4), "edited"))).code).toBe("untrusted_source");
  });

  it("refuses a stale transcript edit and archiving while tasks are open", async () => {
    const n = await voiceNotesApi.get(NOTE(5));
    await voiceNotesApi.updateTranscript(n.id, "Corrected transcript.", etagFor(n.version));
    expect((await failure(voiceNotesApi.updateTranscript(n.id, "Again.", etagFor(n.version)))).kind).toBe("precondition_failed");
    const blocked = await failure(voiceNotesApi.archive(NOTE(2)));
    expect(blocked.kind).toBe("has_dependents");
    expect(blocked.dependents[0]).toMatchObject({ subject_type: "task", count: 1 });
    completeMockTask(fixtureUuid("7a", 501));
    expect((await voiceNotesApi.archive(NOTE(2))).archived_at).toBeTruthy();
    expect((await voiceNotesApi.restore(NOTE(2))).archived_at).toBeNull();
  });

  it("accepts optimistically through the hook", async () => {
    const n = await voiceNotesApi.get(NOTE(5));
    const { result } = renderHook(() => ({ note: useVoiceNote(n.id), list: useVoiceNotes(), accept: useAcceptProposal(n.id) }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.note.data).toBeTruthy());
    act(() => result.current.accept.mutate({ proposalId: n.proposals[0].id }));
    await waitFor(() => expect(result.current.note.data?.proposals[0].status).toBe("accepted"));
    await waitFor(() => expect(result.current.accept.isSuccess).toBe(true));
    expect(result.current.note.data?.proposals[0].result?.type).toBe("task");
  });

  it("http adapter posts multipart uploads and If-Match edits to the expected paths", async () => {
    setApiMode("http");
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response("{}", { status: 200 }))));
    await voiceNotesApi.upload({ file: audio(), file_name: "n.ogg", duration_seconds: "5", subject: { type: "shipment", id: "s1", label: "EXP-1" } });
    await voiceNotesApi.updateTranscript("v1", "Hello", etagFor(2));
    expect(calls[0].url).toMatch(/\/api\/v1\/voice-notes$/);
    expect(calls[0].init.body).toBeInstanceOf(FormData);
    expect((calls[0].init.body as FormData).get("subject_id")).toBe("s1");
    expect(calls[1].init.method).toBe("PATCH");
    expect((calls[1].init.headers as Record<string, string>)["If-Match"]).toBe('W/"2"');
  });
});
