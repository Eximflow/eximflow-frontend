import type { OutboundMessage } from "./types";
import { statusAt } from "./logic";
import type { DraftOutcomeHold } from "@/lib/api/ai-drafts/form-drafts";

/**
 * AI-draft outcomes held through a send's undo window, keyed by outbox item. The backend takes one outcome per
 * draft, so a draft is reported `saved` when the window closes, or `discarded` when ANY undo path (the toast, the
 * "Sending in…" chip, an approval) takes the message back. A tab closing inside the window flushes `saved`.
 */
const held = new Map<string, { hold: DraftOutcomeHold; timer: ReturnType<typeof setTimeout> }>();
let listening = false;

function flush() {
  for (const id of [...held.keys()]) settleHeld(id, "saved");
}

function settleHeld(outboxItemId: string, as: "saved" | "discarded") {
  const h = held.get(outboxItemId);
  if (!h) return;
  held.delete(outboxItemId);
  clearTimeout(h.timer);
  h.hold[as]();
}

/** Report `saved` after `ms` unless the message is undone first. */
export function holdOutcome(outboxItemId: string, hold: DraftOutcomeHold, ms: number): void {
  settleHeld(outboxItemId, "saved");
  held.set(outboxItemId, { hold, timer: setTimeout(() => settleHeld(outboxItemId, "saved"), Math.min(ms, 2_000_000_000)) });
  if (!listening && typeof window !== "undefined") {
    listening = true;
    window.addEventListener("pagehide", flush);
  }
}

/** The message was taken back: its held draft outcome is `discarded`. */
export function outcomeUndone(outboxItemId: string): void {
  settleHeld(outboxItemId, "discarded");
}

/**
 * A message was just sent: hold the draft outcome through its undo window. A scheduled send can be undone for days
 * (a timer that long would be lost on reload), so it is reported `saved` at once.
 */
export function holdSendOutcome(m: Pick<OutboundMessage, "outbox_item_id" | "status" | "send_at" | "undo_until">, hold: DraftOutcomeHold, now = Date.now()): void {
  const immediate = statusAt(m, now) === "queued" && !(m.send_at && Date.parse(m.send_at) > now);
  if (!immediate) return hold.saved();
  holdOutcome(m.outbox_item_id, hold, (m.undo_until ? Math.max(0, Date.parse(m.undo_until) - now) : 30_000) + 1000);
}
