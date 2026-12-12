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

/**
 * What goes out as `current`: only the note. The backend reads `lines.N` as the draft's own line N (the order of the buyer's
 * email), not as the dialog's row N, so per-row values would hide the wrong lines. What the person set on a row is kept by
 * `applyResponseDraft`, which works by quotation line id.
 */
export function responseCurrent(state: ResponseDraftState): Record<string, unknown> {
  return filled(state.note) ? { note: state.note.trim() } : {};
}

/**
 * Put the chosen fields into the form. A drafted line goes to the row with its `line_id`; a line the draft cannot name goes to
 * the first row nothing has been said about (accepted, no amounts, no note) and that row is marked "pick the quotation line".
 * A decision the person already changed, a counter amount or a note they typed is never overwritten, and a counter amount is
 * only put on a row that ends up as a counter. The applied paths are rewritten to the row they landed on. `fromSource` lists
 * the counter amounts read from the source (`"<row>.<field>"`); `pick` the rows to match.
 */
export function applyResponseDraft(state: ResponseDraftState, fields: readonly DraftField[], draft: Pick<AiDraft, "fields">): { state: ResponseDraftState; applied: DraftField[]; fromSource: string[]; pick: number[] } {
  const lines = state.lines.map((l) => ({ ...l }));
  let note = state.note;
  const applied: DraftField[] = [];
  const fromSource: string[] = [];
  const drafted = [...new Set(fields.map((f) => /^lines\.(\d+)\./.exec(f.path)?.[1]).filter((n): n is string => n !== undefined))].sort((a, b) => Number(a) - Number(b));
  const rowOf = new Map<string, number>();
  const byFallback = new Set<number>();
  const claimed = new Set<number>();
  for (const n of drafted) {
    const id = draft.fields.find((x) => x.path === `lines.${n}.line_id`)?.value;
    const i = id ? lines.findIndex((l) => l.line_id === id) : -1;
    if (i >= 0 && !claimed.has(i)) {
      rowOf.set(n, i);
      claimed.add(i);
    }
  }
  for (const n of drafted) {
    if (rowOf.has(n)) continue;
    const i = lines.findIndex((l, k) => !claimed.has(k) && l.decision === "accepted" && !filled(l.counter_unit_price) && !filled(l.counter_quantity) && !filled(l.note));
    if (i < 0) continue;
    rowOf.set(n, i);
    claimed.add(i);
    byFallback.add(i);
  }
  const landed = new Set<number>();
  const part = (f: DraftField) => {
    const m = /^lines\.(\d+)\.(\w+)$/.exec(f.path);
    if (!m) return null;
    const i = rowOf.get(m[1]!);
    return i === undefined ? null : { i, field: m[2]!, path: `lines.${i}.${m[2]}` };
  };
  for (const f of fields) {
    if (f.path === "note" && !filled(note)) {
      note = f.value;
      applied.push(f);
    }
  }
  // Decisions first: a counter amount needs the row to be a counter.
  for (const f of fields) {
    const p = part(f);
    if (p?.field !== "decision") continue;
    const row = lines[p.i]!;
    if (row.decision === "accepted" && (DECISIONS as readonly string[]).includes(f.value)) {
      row.decision = f.value as ResponseFormLine["decision"];
      applied.push({ ...f, path: p.path });
      landed.add(p.i);
    }
  }
  for (const f of fields) {
    const p = part(f);
    if (!p) continue;
    const row = lines[p.i]!;
    if (p.field === "line_id") applied.push({ ...f, path: p.path });
    else if (p.field === "counter_unit_price" || p.field === "counter_quantity" || p.field === "note") {
      if (filled(row[p.field])) continue;
      if (p.field !== "note" && row.decision !== "counter") continue;
      row[p.field] = f.value;
      applied.push({ ...f, path: p.path });
      landed.add(p.i);
      if (f.from_source) fromSource.push(`${p.i}.${p.field}`);
    }
  }
  return { state: { lines, note }, applied, fromSource, pick: [...byFallback].filter((i) => landed.has(i)).sort((a, b) => a - b) };
}
