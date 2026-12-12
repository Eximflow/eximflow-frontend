/** Synthetic voice notes in several languages, with transcripts, proposals and every status. */
import { DAY, HOUR, MIN, fromNow } from "@/lib/api/core/mock";
import { fixtureUuid } from "@/lib/api/ai-admin/ids";
import { PARTIES, PEOPLE, SHIPMENTS } from "@/lib/api/ai-admin/world";
import { billedMinutes } from "./logic";
import type { RecordRef, Transcript, VoiceNote, VoiceProposal } from "./types";

const ship = (ref: string): RecordRef => {
  const s = SHIPMENTS.find((x) => x.ref === ref)!;
  return { type: "shipment", id: s.id, label: s.ref };
};
/** "Tomorrow morning": 09:00 the next day in the demo company's zone (UTC+5:30), whatever time it is now. */
function tomorrowMorning(): string {
  const d = new Date(Date.now() + 5.5 * HOUR);
  d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(9, 0, 0, 0);
  return new Date(d.getTime() - 5.5 * HOUR).toISOString();
}

const partyRef = (i: number): RecordRef => ({ type: "party", id: PARTIES[i].id, label: PARTIES[i].name });

/** Sentences → segments with times proportional to their length. */
function transcript(text: string, durationSeconds: number, o: Partial<Transcript> = {}): Transcript {
  const sentences = text.match(/[^.!?]+[.!?]?\s*/g) ?? [text];
  const total = sentences.reduce((s, x) => s + x.length, 0);
  let at = 0;
  const segments = sentences.map((s) => {
    const start = Math.round((at / total) * durationSeconds * 1000);
    at += s.length;
    return { start_ms: start, end_ms: Math.round((at / total) * durationSeconds * 1000), text: s.trim() };
  });
  return { text, segments, confidence: 0.94, edited_by_person: false, translated_text: null, ...o };
}

let pid = 0;
function proposal(kind: VoiceProposal["kind"], text: string, o: Partial<VoiceProposal> & { quote: string; at: [number, number] }): VoiceProposal {
  pid += 1;
  const { quote, at, ...rest } = o;
  return {
    id: fixtureUuid("f0", pid),
    kind,
    text,
    due_at: null,
    subject: null,
    assignee: null,
    confidence: 0.9,
    evidence: { start_ms: at[0], end_ms: at[1], quote },
    status: "proposed",
    result: null,
    decided_at: null,
    reject_reason: null,
    ...rest,
  };
}

function note(n: number, o: Partial<VoiceNote> & Pick<VoiceNote, "origin" | "language" | "duration_seconds">, ageMs: number): VoiceNote {
  const created = fromNow(-ageMs);
  const transcribed = o.status === undefined || ["transcribed", "reviewed"].includes(o.status);
  return {
    id: fixtureUuid("70", n),
    version: 1,
    created_at: created,
    updated_at: created,
    archived_at: null,
    recorded_by: null,
    party: null,
    size_bytes: Math.round(Number(o.duration_seconds) * 4000),
    mime_type: "audio/ogg",
    audio_url: `/demo/voice/${n}.ogg`,
    status: "transcribed",
    failure_reason: null,
    transcript: null,
    subject: null,
    proposals: [],
    untrusted: false,
    billed_minutes: transcribed ? billedMinutes(o.duration_seconds) : null,
    ...o,
  };
}

/** Ids of tasks made from accepted proposals that are still open (archive guard). */
export const OPEN_TASK_IDS = [fixtureUuid("7a", 501)];

export function voiceNotesFixture(): VoiceNote[] {
  pid = 0;
  const t1 = "Container two on EXP-0421 was rolled, call Oceanic Line tomorrow morning about the next vessel. Also, Demo Noor wants a sortex report on every cumin order from now on. Note for the file: the buyer agreed to a two day delay.";
  const t2 = "Rheinfeld wale BL draft aaj bhej do, unko Friday tak chahiye. Aur Sahyadri se cargo ready date confirm karo.";
  const t2en = "Send the BL draft to Rheinfeld today, they need it by Friday. And confirm the cargo-ready date with Sahyadri.";
  const t4 = "السلام عليكم، نرجو تأجيل الشحنة EXP-0421 إلى السفينة التالية وإرسال تقرير الفرز.";
  const t4en = "Hello, please move shipment EXP-0421 to the next vessel and send the sortex report.";
  const t5 = "Gọi với Mekong Spice: họ muốn gửi mẫu trước ngày 15. Họ thích thanh toán bằng thư tín dụng trả ngay.";
  const t5en = "Call with Mekong Spice: they want samples sent before the 15th. They prefer payment by letter of credit at sight.";
  return [
    note(1, {
      origin: "web",
      language: "en-IN",
      duration_seconds: "48.6",
      recorded_by: PEOPLE[0],
      subject: ship("EXP-0421"),
      transcript: transcript(t1, 48.6),
      proposals: [
        proposal("task", "Call Oceanic Line about the next vessel for EXP-0421", { due_at: tomorrowMorning(), subject: ship("EXP-0421"), assignee: PEOPLE[0], quote: "call Oceanic Line tomorrow morning about the next vessel", at: [0, 14_000] }),
        proposal("memory", "Demo Noor Trading wants a sortex report on every cumin order", { subject: partyRef(1), confidence: 0.86, quote: "Demo Noor wants a sortex report on every cumin order", at: [14_000, 31_000] }),
        proposal("record_note", "The buyer agreed to a two-day delay", { subject: ship("EXP-0421"), quote: "the buyer agreed to a two day delay", at: [31_000, 48_600] }),
      ],
    }, 35 * MIN),
    note(2, {
      origin: "owner_whatsapp",
      language: "hi-IN",
      duration_seconds: "72.3",
      recorded_by: PEOPLE[1],
      status: "reviewed",
      version: 3,
      transcript: transcript(t2, 72.3, { confidence: 0.78, translated_text: t2en }),
      proposals: [
        proposal("reply_draft", "Email Demo Rheinfeld Chemie the BL draft for EXP-0418 today", { subject: ship("EXP-0418"), quote: "Rheinfeld wale BL draft aaj bhej do", at: [0, 30_000], status: "rejected", decided_at: fromNow(-20 * HOUR), reject_reason: "Already sent from the shipment file." }),
        proposal("task", "Confirm the cargo-ready date with Demo Sahyadri Agro Producers", { due_at: fromNow(1 * DAY), subject: partyRef(9), assignee: PEOPLE[1], quote: "Sahyadri se cargo ready date confirm karo", at: [30_000, 72_300], status: "accepted", decided_at: fromNow(-20 * HOUR), result: { type: "task", id: OPEN_TASK_IDS[0], label: "Confirm cargo-ready date" } }),
      ],
    }, 22 * HOUR),
    note(3, { origin: "app", language: "es-MX", duration_seconds: "31.0", recorded_by: PEOPLE[2], status: "uploaded", mime_type: "audio/mp4" }, 3 * HOUR),
    note(4, {
      origin: "party_whatsapp",
      language: "ar-AE",
      duration_seconds: "19.4",
      party: { id: PARTIES[1].id, name: PARTIES[1].name, country: PARTIES[1].country },
      untrusted: true,
      subject: ship("EXP-0421"),
      transcript: transcript(t4, 19.4, { translated_text: t4en, confidence: 0.91 }),
    }, 5 * HOUR),
    note(5, {
      origin: "call",
      language: "vi-VN",
      duration_seconds: "245.0",
      recorded_by: PEOPLE[3],
      subject: partyRef(4),
      transcript: transcript(t5, 245, { translated_text: t5en, confidence: 0.88 }),
      proposals: [
        proposal("task", "Send samples to Mekong Spice Co. before the 15th", { due_at: fromNow(9 * DAY), subject: partyRef(4), assignee: PEOPLE[3], quote: "họ muốn gửi mẫu trước ngày 15", at: [0, 120_000] }),
        proposal("memory", "Mekong Spice Co. prefers payment by letter of credit at sight", { subject: partyRef(4), confidence: 0.74, quote: "Họ thích thanh toán bằng thư tín dụng trả ngay", at: [120_000, 245_000] }),
      ],
    }, 2 * DAY),
    note(6, { origin: "web", language: "pt-BR", duration_seconds: "12.0", recorded_by: PEOPLE[2], status: "failed", failure_reason: "The recording is silent.", billed_minutes: null }, 4 * DAY),
    note(7, {
      origin: "call",
      language: "en-KE",
      duration_seconds: "96.2",
      recorded_by: PEOPLE[0],
      subject: partyRef(3),
      status: "reviewed",
      archived_at: fromNow(-10 * DAY),
      transcript: transcript("Demo Savannah Fresh confirmed the avocado volumes for January. Nothing else to follow up.", 96.2),
    }, 14 * DAY),
  ];
}
