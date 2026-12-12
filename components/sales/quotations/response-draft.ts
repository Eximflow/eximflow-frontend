// The buyer response dialog's side of "Draft with AI" (backend kind `counter_offer`): what the person has set goes out in
// `current`, and the chosen fields come back into the per-line decisions. Form state only; the received date and
// channel are never drafted.
import type { AiDraft, DraftField } from "@/lib/api/ai-drafts";
import type { ResponseFormLine } from "@/lib/api/quotations";

export interface ResponseDraftState {
  lines: ResponseFormLine[];
  note: string;
}

const filled = (v: string) => v.trim().length > 0;
const DECISIONS = ["accepted", "rejected", "counter"] as const;

/** What the person has set, per row in quotation order: a decision other than the default "accepted", counter amounts, notes. */
export function responseCurrent(state: ResponseDraftState): Record<string, unknown> {
  return {
    ...(filled(state.note) ? { note: state.note.trim() } : {}),
    lines: state.lines.map((l) => ({
      ...(l.decision !== "accepted" ? { decision: l.decision } : {}),
      ...(filled(l.counter_unit_price) ? { counter_unit_price: l.counter_unit_price } : {}),
      ...(filled(l.counter_quantity) ? { counter_quantity: l.counter_quantity } : {}),
      ...(filled(l.note) ? { note: l.note.trim() } : {}),
    })),
  };
}

/**
 * Put the chosen fields into the form. A drafted line goes to the row with its `line_id`; a line the draft cannot name is
 * left alone (nothing is guessed). A decision the person already changed, a counter amount or a note they typed is never
 * overwritten. The applied paths are rewritten to the row they landed on. The second result lists the counter prices read
 * from the source, as row indexes, so the dialog can mark them.
 */
export function applyResponseDraft(state: ResponseDraftState, fields: readonly DraftField[], draft: Pick<AiDraft, "fields">): { state: ResponseDraftState; applied: DraftField[]; fromSource: string[] } {
  const lines = state.lines.map((l) => ({ ...l }));
  let note = state.note;
  const applied: DraftField[] = [];
  const fromSource: string[] = [];
  for (const f of fields) {
    if (f.path === "note") {
      if (!filled(note)) {
        note = f.value;
        applied.push(f);
      }
      continue;
    }
    const m = /^lines\.(\d+)\.(\w+)$/.exec(f.path);
    if (!m) continue;
    const id = draft.fields.find((x) => x.path === `lines.${m[1]}.line_id`)?.value;
    const i = id ? lines.findIndex((l) => l.line_id === id) : -1;
    if (i < 0) continue;
    const path = `lines.${i}.${m[2]}`;
    const row = lines[i]!;
    switch (m[2]) {
      case "line_id":
        applied.push({ ...f, path });
        break;
      case "decision":
        if (row.decision === "accepted" && (DECISIONS as readonly string[]).includes(f.value)) {
          row.decision = f.value as ResponseFormLine["decision"];
          applied.push({ ...f, path });
        }
        break;
      case "counter_unit_price":
      case "counter_quantity":
      case "note": {
        const key = m[2];
        if (filled(row[key])) break;
        row[key] = f.value;
        applied.push({ ...f, path });
        if (f.from_source) fromSource.push(`${i}.${key}`);
        break;
      }
    }
  }
  return { state: { lines, note }, applied, fromSource };
}
