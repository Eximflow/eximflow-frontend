/**
 * Pure Inbox rules and mappers (INB-01..06). The mock adapter applies the same rules as the backend
 * (app/services/inbox_service.py, inbox_actions_service.py, inbox_ai_service.py) so screens can also use them
 * to refuse an action before calling the server, and to patch caches optimistically.
 */
import type { Tone } from "@/lib/api/core";
import type {
  CardFact,
  Commitment,
  DraftBlocker,
  InboxFilter,
  PromiseView,
  ReplyBlocker,
  RiskFlag,
  SmartCardView,
  ThreadAnalysis,
  ThreadDetail,
  ThreadLinkBody,
  ThreadRowView,
  ThreadSummary,
  ThreadUpdate,
} from "./types";

/** Below this the card says "Check this" in warn tone (plan §6.1). */
export const LOW_CONFIDENCE = 0.75;

/** WhatsApp's customer-service window: free text only within 24 h of the contact's last message. */
export const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000;

type ThreadTimes = Pick<ThreadSummary, "archived_at" | "last_message_at" | "read_at">;

/** Archived, unless a message arrived after it was archived (backend `is_archived`). */
export function isArchived(t: ThreadTimes): boolean {
  if (!t.archived_at) return false;
  return !t.last_message_at || t.last_message_at <= t.archived_at;
}

/** Unread when the latest message is newer than the last read (backend `is_unread`). */
export function isUnread(t: ThreadTimes): boolean {
  if (!t.last_message_at) return false;
  return !t.read_at || t.read_at < t.last_message_at;
}

/** Whether a thread belongs in a list (`GET /inbox/threads?filter=&channel=`). `meId` resolves `mine`. */
export function matchesFilter(t: ThreadSummary, filter: InboxFilter = "all", meId?: string, channel?: string | null): boolean {
  const archived = isArchived(t);
  if (channel && t.channel !== channel) return false;
  if (filter === "archived") return archived;
  if (archived) return false;
  switch (filter) {
    case "needs_linking":
      return t.link_status === "needs_linking";
    case "risk":
      return t.risk_flags.length > 0;
    case "mine":
      return !!meId && t.assigned_to === meId;
    case "unread":
      return isUnread(t);
    default:
      return true;
  }
}

/** Severity of each fraud signal: the most severe decides the row's tone and the held banner. */
const RISK_ORDER: RiskFlag[] = ["bank_detail_change", "suspected_phishing", "lookalike_domain", "prompt_injection", "risky_attachment", "urgency_pressure"];

export function riskTone(flag: RiskFlag): Tone {
  return flag === "urgency_pressure" ? "warn" : "block";
}

export function topRisk(flags: readonly RiskFlag[]): RiskFlag | null {
  let best: RiskFlag | null = null;
  for (const f of flags) if (best === null || RISK_ORDER.indexOf(f) < RISK_ORDER.indexOf(best)) best = f;
  return best;
}

export function sortRiskFlags(flags: readonly RiskFlag[]): RiskFlag[] {
  return [...new Set(flags)].sort((a, b) => RISK_ORDER.indexOf(a) - RISK_ORDER.indexOf(b));
}

/** The other side of the conversation: the first participant that isn't one of our addresses. */
export function counterpart(t: Pick<ThreadSummary, "participants" | "subject">, ourDomains: readonly string[] = ["meridian-exports.example"]): string {
  const theirs = t.participants.find((p) => !ourDomains.some((d) => p.toLowerCase().endsWith(`@${d}`)));
  return theirs ?? t.participants[0] ?? t.subject ?? "";
}

export function toRowView(t: ThreadSummary, ourDomains?: readonly string[]): ThreadRowView {
  const flag = topRisk(t.risk_flags);
  return {
    id: t.id,
    channel: t.channel,
    from: counterpart(t, ourDomains),
    subject: t.subject ?? "",
    preview: t.last_message_preview ?? "",
    at: t.last_message_at,
    unread: isUnread(t),
    archived: isArchived(t),
    held: t.held,
    risk: flag ? { flag, tone: riskTone(flag) } : null,
    link: t.link_status,
    assignedTo: t.assigned_to ?? null,
    messageCount: t.message_count,
    version: t.version ?? 1,
  };
}

/** The summary part of a detail (what `PATCH` and `POST …/link` answer with). */
export function summaryOf(d: ThreadDetail): ThreadSummary {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { messages, risk_details, candidate_refs, ...rest } = d;
  return rest;
}

/* ------------------------------------------------------------------ writes, applied the backend's way */

/**
 * `PATCH /inbox/threads/{id}` applied to a summary: only sent fields change; a change bumps `version`; nothing
 * changed → the same thread back. Used by the mock adapter and by optimistic cache updates.
 */
export function applyThreadUpdate<T extends ThreadSummary>(t: T, patch: ThreadUpdate, now: string): { next: T; changed: string[] } {
  const next = { ...t };
  const changed: string[] = [];
  if ("assigned_to" in patch && (patch.assigned_to ?? null) !== (t.assigned_to ?? null)) {
    next.assigned_to = patch.assigned_to ?? null;
    next.assigned_at = patch.assigned_to ? now : null;
    changed.push("assigned_to");
  }
  if (patch.archived !== undefined && patch.archived !== null && patch.archived !== isArchived(t)) {
    next.archived_at = patch.archived ? now : null;
    changed.push("archived_at");
  }
  if (patch.read !== undefined && patch.read !== null && patch.read !== !isUnread(t)) {
    next.read_at = patch.read ? now : null;
    changed.push("read_at");
  }
  if (!changed.length) return { next: t, changed };
  next.archived = isArchived(next);
  next.unread = isUnread(next);
  next.version = (t.version ?? 1) + 1;
  next.updated_at = now;
  return { next, changed };
}

/** `POST …/link` takes exactly one of: a shipment, an order, or ignore (backend `ThreadLink._exactly_one`). */
export function linkBodyError(body: ThreadLinkBody): string | null {
  const chosen = [body.shipment_id != null, body.order_id != null, !!body.ignore].filter(Boolean).length;
  return chosen === 1 ? null : "Choose one: a shipment, an order, or ignore.";
}

export function applyLink<T extends ThreadSummary>(t: T, body: ThreadLinkBody, now: string): T {
  if (body.ignore) return { ...t, link_status: "ignored", shipment_id: null, order_id: null, updated_at: now };
  return { ...t, link_status: "linked", shipment_id: body.shipment_id ?? null, order_id: body.order_id ?? null, updated_at: now };
}

/** The email subject of a manual reply when none is given: "Re: <subject>" once (backend `reply_subject`). */
export function replySubject(subject: string | null | undefined): string | null {
  if (!subject) return null;
  return subject.toLowerCase().startsWith("re:") ? subject : `Re: ${subject}`.slice(0, 300);
}

/** Whether free text (and files) can still go to a WhatsApp contact who last wrote at `lastInboundAt`. */
export function whatsAppWindowOpen(lastInboundAt: string | null | undefined, now = Date.now()): boolean {
  if (!lastInboundAt) return false;
  return Date.parse(lastInboundAt) >= now - WHATSAPP_WINDOW_MS;
}

/** When the WhatsApp window closes (null when already closed or never opened). */
export function whatsAppWindowClosesAt(lastInboundAt: string | null | undefined, now = Date.now()): string | null {
  if (!whatsAppWindowOpen(lastInboundAt, now)) return null;
  return new Date(Date.parse(lastInboundAt!) + WHATSAPP_WINDOW_MS).toISOString();
}

/** The last time the other side wrote, from the thread's messages. */
export function lastInboundAt(d: Pick<ThreadDetail, "messages">): string | null {
  let last: string | null = null;
  for (const m of d.messages) if (m.direction === "inbound" && m.sent_at && (!last || m.sent_at > last)) last = m.sent_at;
  return last;
}

/** The newest inbound message of the thread: what a reply answers. */
export function lastInboundId(d: Pick<ThreadDetail, "messages">): string | null {
  let best: { id: string; at: string } | null = null;
  for (const m of d.messages) if (m.direction === "inbound" && (!best || (m.sent_at ?? "") >= best.at)) best = { id: m.id, at: m.sent_at ?? "" };
  return best?.id ?? null;
}

/** Why a manual reply can't be written (the backend allows replies to archived conversations; a reply brings them back on the next message). */
export function replyBlocker(t: Pick<ThreadSummary, "party_id">, can: { tradeWrite: boolean; decide: boolean }): ReplyBlocker | null {
  if (!can.tradeWrite || !can.decide) return "no_permission";
  if (!t.party_id) return "no_party";
  return null;
}

export function draftBlocker(t: Pick<ThreadSummary, "party_id" | "held">, can: { tradeWrite: boolean; aiOn: boolean }): DraftBlocker | null {
  if (!can.aiOn) return "ai_off";
  if (!can.tradeWrite) return "no_permission";
  if (t.held) return "held";
  if (!t.party_id) return "no_party";
  return null;
}

/* ------------------------------------------------------------------ smart inbox card (INB-06) */

/** The API sends confidence as a decimal string ("0.93"); null when the model gave none. */
export function confidenceOf(c: string | null | undefined): number | null {
  if (c == null || c === "") return null;
  const n = Number(c);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : null;
}

const PROMISE_TONE: Record<Commitment["status"], Tone> = { open: "info", fulfilled: "ok", follow_up_proposed: "warn", overdue: "block", cancelled: "neutral" };

export function promiseView(c: Commitment, now = Date.now()): PromiseView {
  const late = c.status === "overdue" || (c.status === "open" && Date.parse(c.due_at) < now);
  return {
    id: c.id,
    promise: c.promise,
    dueAt: c.due_at,
    status: late && c.status === "open" ? "overdue" : c.status,
    late,
    tone: late ? "block" : PROMISE_TONE[c.status],
    evidence: c.evidence,
    approvalId: c.approval_id,
  };
}

/** Open promises first (soonest due), then the rest newest first. */
export function sortPromises(list: readonly PromiseView[]): PromiseView[] {
  const open = (p: PromiseView) => p.status === "open" || p.status === "overdue" || p.status === "follow_up_proposed";
  return [...list].sort((a, b) => {
    if (open(a) !== open(b)) return open(a) ? -1 : 1;
    return open(a) ? a.dueAt.localeCompare(b.dueAt) : b.dueAt.localeCompare(a.dueAt);
  });
}

export function smartCard(a: ThreadAnalysis, now = Date.now(), threshold = LOW_CONFIDENCE): SmartCardView {
  const latest = a.latest;
  const confidence = confidenceOf(latest?.confidence);
  const facts: CardFact[] = latest?.facts ?? [];
  return {
    intent: latest?.intent ?? null,
    intentLabel: latest?.intent_label ?? null,
    secondary: latest?.secondary_intents ?? [],
    summary: latest?.summary ?? a.summary,
    confidence,
    lowConfidence: confidence !== null && confidence < threshold,
    facts: facts.filter((f) => f.found),
    unverifiedFacts: facts.filter((f) => !f.found),
    linkCandidates: [...(latest?.link_candidates ?? [])].sort((x, y) => y.score - x.score),
    suggested: latest?.suggested_actions ?? [],
    promises: sortPromises(a.commitments.map((c) => promiseView(c, now))),
    risk: { flags: sortRiskFlags(a.risk_flags), labels: latest?.risk_labels ?? [], held: a.held },
    translated: latest?.translated ?? false,
    language: latest?.language ?? null,
    status: latest?.status ?? null,
    provenance: { model: latest?.model ?? null, promptVersion: latest?.prompt_version ?? null },
  };
}

/** The candidate worth a one-click "Link to …": the best one, if it clearly beats the next (score gap ≥ 0.2). */
export function confidentCandidate(a: ThreadAnalysis): SmartCardView["linkCandidates"][number] | null {
  const list = [...(a.latest?.link_candidates ?? [])].sort((x, y) => y.score - x.score);
  if (!list.length || list[0].score < 0.6) return null;
  if (list.length > 1 && list[0].score - list[1].score < 0.2) return null;
  return list[0];
}

/** Count of open promises across threads' analyses (for the Home "promises due" tile). */
export function openPromisesDue(commitments: readonly Commitment[], before: number): number {
  return commitments.filter((c) => (c.status === "open" || c.status === "overdue") && Date.parse(c.due_at) <= before).length;
}
