"use client";

import { useEffect } from "react";
import type { FormValues } from "@/components/patterns";

/** A drafted value showing in a form field: its confidence and the value the draft put there. */
export type DraftMarks = Record<string, { confidence: number; value: string }>;

/**
 * Drops a "Suggested by AI" mark once the person has changed the field (`FieldSpec.ai` is "shown until edited", but the
 * drawer's form values only reach a custom field's render). Rendered inside the Draft with AI row; shows nothing itself.
 */
export function DraftMarksSync({ values, marks, onChange }: { values: FormValues; marks: DraftMarks; onChange: (next: DraftMarks) => void }) {
  useEffect(() => {
    const kept = Object.entries(marks).filter(([name, m]) => String(values[name] ?? "") === m.value);
    if (kept.length !== Object.keys(marks).length) onChange(Object.fromEntries(kept));
  }, [values, marks, onChange]);
  return null;
}

/** `FieldSpec.ai` for every field that still carries a mark. */
export function withMarks<T extends { name: string }>(fields: T[], marks: DraftMarks): (T & { ai?: { confidence: number } })[] {
  return fields.map((f) => (marks[f.name] ? { ...f, ai: { confidence: marks[f.name].confidence } } : f));
}
