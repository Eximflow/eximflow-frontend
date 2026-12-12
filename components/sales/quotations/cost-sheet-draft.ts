// The cost sheet's side of "Draft with AI" (backend kind `cost_sheet`): the costs the person has typed go out in
// `current`, and the chosen fields come back into the line rows. Form state only; nothing here saves.
import type { AiDraft, DraftField } from "@/lib/api/ai-drafts";

/** The part of a cost sheet row a draft reads and fills. */
export interface CostLine {
  quotation_line_id: string;
  unit_cost: string;
  cost_currency: string;
  packing_cost: string;
}

/** What the screen marks after an apply: rows whose line the draft could not name, and costs read from the source. */
export interface CostDraftMarks {
  /** Row indexes the person still has to match to a quotation line. */
  pick: number[];
  /** `"<row>.<field>"` of every amount read from the source. */
  fromSource: string[];
}

const COST_FIELDS = ["unit_cost", "packing_cost", "cost_currency"] as const;
type CostField = (typeof COST_FIELDS)[number];

const filled = (v: string) => v.trim().length > 0;

/** The costs already typed, per row in sheet order (`lines.N` is the N-th row). Blank costs are left out. */
export function costSheetCurrent(state: { lines: readonly CostLine[] }): Record<string, unknown> {
  return {
    lines: state.lines.map((l) => ({
      ...(filled(l.unit_cost) ? { unit_cost: l.unit_cost } : {}),
      ...(filled(l.packing_cost) ? { packing_cost: l.packing_cost } : {}),
      ...(filled(l.cost_currency) ? { cost_currency: l.cost_currency } : {}),
    })),
  };
}

/**
 * Put the chosen fields into the rows. A drafted line goes to the row with its `quotation_line_id`; a line the draft could
 * not name (`no_quotation_line`) goes to the first row that has no cost yet and no draft, and that row is marked "pick the
 * quotation line". A cost the person already typed is never overwritten. The applied paths are rewritten to the row they
 * landed on, so the outcome compares like with like.
 */
export function applyCostSheetDraft<S extends { lines: CostLine[] }>(state: S, fields: readonly DraftField[], draft: Pick<AiDraft, "fields" | "missing">): { state: S; applied: DraftField[]; marks: CostDraftMarks } {
  const lines = state.lines.map((l) => ({ ...l }));
  const applied: DraftField[] = [];
  const marks: CostDraftMarks = { pick: [], fromSource: [] };
  const drafted = [...new Set(fields.map((f) => /^lines\.(\d+)\./.exec(f.path)?.[1]).filter((n): n is string => n !== undefined))].sort((a, b) => Number(a) - Number(b));

  // Rows first by their line id, so a line without one never takes a row a later line names.
  const rowOf = new Map<string, number>();
  const claimed = new Set<number>();
  for (const n of drafted) {
    const id = draft.fields.find((f) => f.path === `lines.${n}.quotation_line_id`)?.value;
    const i = id ? lines.findIndex((l) => l.quotation_line_id === id) : -1;
    if (i >= 0 && !claimed.has(i)) {
      rowOf.set(n, i);
      claimed.add(i);
    }
  }
  for (const n of drafted) {
    if (rowOf.has(n)) continue;
    const i = lines.findIndex((l, k) => !claimed.has(k) && !COST_FIELDS.some((f) => filled(l[f])));
    if (i < 0) continue;
    rowOf.set(n, i);
    claimed.add(i);
    marks.pick.push(i);
  }

  for (const f of fields) {
    const m = /^lines\.(\d+)\.(\w+)$/.exec(f.path);
    if (!m) continue;
    const i = rowOf.get(m[1]!);
    if (i === undefined) continue;
    const field = m[2] as string;
    const path = `lines.${i}.${field}`;
    if (field === "quotation_line_id") {
      // The row is already that line: nothing to put in, but it is applied (the draft's pointer was used).
      if (lines[i]!.quotation_line_id === f.value) applied.push({ ...f, path });
    } else if ((COST_FIELDS as readonly string[]).includes(field)) {
      const key = field as CostField;
      if (filled(lines[i]![key])) continue;
      lines[i]![key] = key === "cost_currency" ? f.value.toUpperCase().slice(0, 3) : f.value;
      applied.push({ ...f, path });
      if (f.from_source) marks.fromSource.push(`${i}.${key}`);
    }
  }
  marks.pick.sort((a, b) => a - b);
  return { state: { ...state, lines }, applied, marks };
}
