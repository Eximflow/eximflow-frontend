import { isBlankRow } from "@/lib/api/quotations/logic";
import type { SalesT } from "../shared";
import type { EditorState, QRow } from "./quote-editor";

export interface Difference {
  label: string;
  mine: string;
  theirs: string;
}

// Rebase only fields the user edited. A fresh save may replace every line id.
export function mergeEditor(base: EditorState, mine: EditorState, theirs: EditorState, t: SalesT, costsVisible: boolean) {
  const differences: Difference[] = [];
  function merge<T extends object>(before: T, local: T, remote: T, labels: Partial<Record<keyof T, string>>, prefix = ""): T {
    const result = { ...remote };
    for (const key of Object.keys(labels) as (keyof T)[]) {
      if (local[key] === before[key]) continue;
      result[key] = local[key];
      if (remote[key] !== before[key] && remote[key] !== local[key] && labels[key]) {
        differences.push({ label: prefix + labels[key], mine: String(local[key] ?? ""), theirs: String(remote[key] ?? "") });
      }
    }
    return result;
  }
  const header = merge(base.header, mine.header, theirs.header, {
    notes: t("fields.notes"), incoterm_place: t("fields.namedPlace"), payment_terms: t("fields.paymentTerms"), valid_until: t("fields.validUntil"),
  });
  const terms = merge(base.terms, mine.terms, theirs.terms, {
    currency: t("fields.currency"), incoterm: t("fields.incoterm"), freight_amount: t("fields.freight"),
    insurance_amount: t("fields.insurance"), insurance_rate_pct: t("fields.insuranceRate"), insurance_cover_pct: t("fields.insuranceCover"),
    discount_pct: t("fields.discountPct"), discount_amount: t("fields.discount"),
  });
  // Percentage and absolute inputs are alternative representations of one charge.
  for (const [rate, amount, label] of [
    ["insurance_rate_pct", "insurance_amount", t("fields.insurance")],
    ["discount_pct", "discount_amount", t("fields.discount")],
  ] as const) {
    if (terms[rate] && terms[amount] && !(mine.terms[rate] && mine.terms[amount]) && !(theirs.terms[rate] && theirs.terms[amount])) {
      const value = (s: EditorState) => s.terms[rate] ? s.terms[rate] + "%" : s.terms[amount];
      differences.push({ label, mine: value(mine), theirs: value(theirs) });
      terms[rate] = mine.terms[rate];
      terms[amount] = mine.terms[amount];
    }
  }
  const labels = {
    description: t("fields.description"), product_id: t("fields.product"), quantity: t("fields.quantity"), unit: t("fields.unit"),
    packing: t("fields.packing"), unit_price: t("fields.unitPrice"), discount_pct: t("fields.discountPct"),
    price_source: t("fields.source"), price_source_ref: t("fields.source"),
    ...(costsVisible && { unit_cost: t("fields.unitCost"), supplier_id: t("fields.supplier") }),
  };
  const rows: QRow[] = [];
  const used = new Set<QRow>();
  const local = new Map(mine.rows.map((r) => [r.key, r]));
  const original = new Map(base.rows.map((r) => [r.key, r]));
  const summary = (r: QRow) => [r.description, r.quantity, r.unit, r.unit_price].join(" ");
  const changed = (a: QRow, b: QRow) => Object.keys(labels).some((key) => a[key] !== b[key]);
  // Reserve unchanged lines before matching edited ones so an inserted line cannot steal a match.
  const pairs = new Map<QRow, QRow>();
  function pair(matches: (a: QRow, b: QRow) => boolean, unique = false) {
    for (const remote of theirs.rows) {
      if (pairs.has(remote)) continue;
      const candidates = base.rows.filter((r) => !used.has(r) && matches(r, remote));
      if (!candidates.length || (unique && candidates.length !== 1)) continue;
      const old = candidates[0];
      if (unique && theirs.rows.some((r) => r !== remote && !pairs.has(r) && matches(old, r))) continue;
      pairs.set(remote, old);
      used.add(old);
    }
  }
  pair((a, b) => a.key === b.key);
  pair((a, b) => !changed(a, b));
  pair((a, b) => a.product_id === b.product_id && a.description === b.description, true);
  pair((a, b) => !!a.product_id && a.product_id === b.product_id, true);
  for (const [index, remote] of theirs.rows.entries()) {
    const old = pairs.get(remote);
    if (!old) {
      rows.push(remote);
      continue;
    }
    const edit = local.get(old.key);
    const label = t("fields.lines") + " " + (index + 1);
    if (edit) rows.push(merge<QRow>(old, edit, remote, labels, label + " · "));
    else if (changed(old, remote)) differences.push({ label, mine: "", theirs: summary(remote) });
  }
  for (const edit of mine.rows) {
    if (isBlankRow(edit)) continue;
    const old = original.get(edit.key);
    if (!old) rows.push(edit);
    else if (!used.has(old) && changed(old, edit)) {
      differences.push({ label: t("fields.lines"), mine: summary(edit), theirs: "" });
      rows.push(edit);
    }
  }
  return { state: { header, terms, rows }, differences };
}
