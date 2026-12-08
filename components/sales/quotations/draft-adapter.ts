// The quotation editor's side of "Draft with AI" (backend kind `quotation`): what the person has filled goes out in
// `current`, in the create-body shape, and the chosen fields come back into the editor state. Form state only.
import type { DraftField } from "@/lib/api/ai-drafts";
import { emptyGridRow, isBlankRow } from "@/lib/api/quotations/logic";
import type { Quotation } from "@/lib/api/sales";
import type { EditorState, QRow } from "./quote-editor";

const text = (v: string | null | undefined) => (v ?? "").trim() || null;

/**
 * Every filled value of the editor. `lines` are the non-blank rows in grid order, so `lines.N` means the same row
 * going out and coming back. `price_source` rides only with a price: the grid's default "manual" would otherwise
 * stop the price-list offer.
 */
export function quotationCurrent(q: Pick<Quotation, "customer_id" | "requirement_id">, state: EditorState, includeCosts: boolean): Record<string, unknown> {
  return {
    customer_id: q.customer_id,
    requirement_id: q.requirement_id,
    currency: text(state.terms.currency),
    incoterm: state.terms.incoterm,
    incoterm_place: text(state.header.incoterm_place),
    valid_until: text(state.header.valid_until),
    payment_terms: text(state.header.payment_terms),
    lines: state.rows
      .filter((r) => !isBlankRow(r))
      .map((r) => ({
        product_id: r.product_id,
        description: text(r.description),
        quantity: text(r.quantity),
        unit: text(r.unit),
        packing: text(r.packing),
        unit_price: text(r.unit_price),
        ...(includeCosts && text(r.unit_cost) ? { unit_cost: text(r.unit_cost) } : {}),
        ...(text(r.unit_price) ? { price_source: r.price_source, price_source_ref: r.price_source_ref } : {}),
      })),
  };
}

const LINE_FIELDS = ["product_id", "description", "quantity", "unit", "packing", "unit_price"] as const;
type LineField = (typeof LINE_FIELDS)[number];

/**
 * Put the chosen fields into the editor. `lines.N` is the N-th non-blank row (rows are added when the draft has
 * more); applying `unit_price` also applies that line's `price_source`/`price_source_ref` when the draft has them.
 * `offered` is every field of the draft (the provenance rows are not ticked by the person).
 */
export function applyQuotationDraft(state: EditorState, fields: readonly DraftField[], offered: readonly DraftField[] = fields): { state: EditorState; applied: DraftField[] } {
  const applied: DraftField[] = [];
  const header = { ...state.header };
  const terms = { ...state.terms };
  let rows = state.rows.map((r) => ({ ...r }));
  const keys: string[] = rows.filter((r) => !isBlankRow(r)).map((r) => r.id);
  const rowFor = (n: number): number => {
    while (keys.length <= n) {
      const fresh = { ...emptyGridRow(), id: "" } as QRow;
      fresh.id = fresh.key;
      // New lines go after the last real line, before the grid's trailing blank row.
      const last = keys.length ? rows.findIndex((r) => r.id === keys[keys.length - 1]) + 1 : 0;
      rows = [...rows.slice(0, last), fresh, ...rows.slice(last)];
      keys.push(fresh.id);
    }
    return rows.findIndex((r) => r.id === keys[n]);
  };
  const offer = (path: string) => offered.find((f) => f.path === path);

  for (const f of fields) {
    const line = /^lines\.(\d+)\.(\w+)$/.exec(f.path);
    if (line) {
      const field = line[2] as LineField;
      if (!LINE_FIELDS.includes(field)) continue;
      const i = rowFor(Number(line[1]));
      const row = rows[i];
      rows[i] = field === "product_id" ? { ...row, product_id: f.value } : { ...row, [field]: f.value };
      applied.push(f);
      if (field === "unit_price") {
        const src = offer(`lines.${line[1]}.price_source`);
        const ref = offer(`lines.${line[1]}.price_source_ref`);
        if (src) {
          rows[i] = { ...rows[i], price_source: src.value === "price_list" ? "price_list" : "manual", price_source_ref: src.value === "price_list" ? (ref?.value ?? null) : null };
          applied.push(src);
          if (ref) applied.push(ref);
        }
      }
    } else if (f.path === "incoterm_place" || f.path === "payment_terms" || f.path === "valid_until") {
      header[f.path] = f.value;
      applied.push(f);
    } else if (f.path === "currency") {
      terms.currency = f.value;
      applied.push(f);
    } else if (f.path === "incoterm") {
      terms.incoterm = f.value as EditorState["terms"]["incoterm"];
      applied.push(f);
    }
  }
  return { state: { rows, terms, header }, applied };
}
