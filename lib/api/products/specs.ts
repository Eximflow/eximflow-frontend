/**
 * Specification helpers (PRD-03e): grouping revisions per grade, what may change on which status, and the
 * flat parameter lines of the versions in force that the certificate-of-analysis screens read.
 */
import type { ProductSpec, SpecParameter, SpecRevision } from "./types";

/** A revision is editable (parameters, dates) only while it is a draft; active and superseded ones are frozen. */
export const isDraftSpec = (s: Pick<SpecRevision, "status" | "archived_at">): boolean => s.status === "draft" && !s.archived_at;

/** Grades in order of first appearance, each with its revisions newest first. */
export function groupByGrade(revisions: readonly SpecRevision[]): { grade: string; revisions: SpecRevision[] }[] {
  const groups = new Map<string, SpecRevision[]>();
  for (const r of revisions) groups.set(r.grade, [...(groups.get(r.grade) ?? []), r]);
  return [...groups].map(([grade, list]) => ({ grade, revisions: list.sort((a, b) => b.revision - a.revision) }));
}

/** The limit text for a parameter: its accepted answers, else nothing. */
export function acceptedText(p: Pick<SpecParameter, "accepted_values">): string | null {
  return p.accepted_values.length ? p.accepted_values.join(", ") : null;
}

/**
 * The revision a certificate of analysis is checked against: the one in force for the product's grade; with no
 * matching grade the only one in force, else the "Standard" one, else the first.
 */
export function revisionInForce(revisions: readonly SpecRevision[], grade?: string | null): SpecRevision | null {
  const live = revisions.filter((r) => r.status === "active" && !r.archived_at);
  const same = (g: string | null | undefined, h: string) => !!g && g.trim().toLowerCase() === h.trim().toLowerCase();
  return live.find((r) => same(grade, r.grade)) ?? (live.length === 1 ? live[0] : (live.find((r) => same("Standard", r.grade)) ?? [...live].sort((a, b) => a.grade.localeCompare(b.grade))[0])) ?? null;
}

/** The parameters of the revision in force for the product's grade, as flat lines. */
export function activeSpecLines(revisions: readonly SpecRevision[], grade?: string | null): ProductSpec[] {
  let position = 0;
  const current = revisionInForce(revisions, grade);
  return (current ? [current] : [])
    .flatMap((r) =>
      [...r.parameters]
        .sort((a, b) => a.position - b.position)
        .map<ProductSpec>((p) => ({
          id: p.id,
          product_id: r.product_id,
          parameter: p.name,
          method: p.method,
          unit: p.unit,
          min_value: p.kind === "numeric" ? p.min_value : null,
          max_value: p.kind === "numeric" ? p.max_value : null,
          text_limit: acceptedText(p),
          position: ++position,
          version: r.version,
          updated_at: r.updated_at,
        })),
    );
}
