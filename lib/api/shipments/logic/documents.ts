/**
 * Required documents of a shipment (SHP-03f) and the next deadlines across tracks (SHP-03a): counts, progress,
 * what still blocks customs, grouping for the checklist, and the deadline list the plan tab and header show.
 */
import type { Cutoff, DeadlineRead, Invoice, Milestone, Realisation, RequiredDocStatus, RequiredDocument, RequirementStage, Task } from "../types";
import { CUTOFF_LABELS } from "./risk";
import { MILESTONE_LABELS } from "./tracks";

export const REQUIRED_DOC_STATUS_LABELS: Record<RequiredDocStatus, string> = {
  missing: "Missing",
  received: "Received",
  in_review: "In review",
  approved: "Approved",
  waived: "Waived",
};

export const STAGE_ORDER: readonly RequirementStage[] = ["planning", "booking", "docs", "customs", "at_sea", "arrived", "payment"];
const BEFORE_CUSTOMS = new Set<RequirementStage>(["planning", "booking", "docs", "customs"]);

const settled = (d: Pick<RequiredDocument, "status">) => d.status === "approved" || d.status === "waived";

/** The `counts` object of ShipmentRequirements: per status, plus required and overdue. */
export function requirementCounts(docs: readonly RequiredDocument[]): Record<string, number> {
  const counts: Record<string, number> = { required: docs.length, missing: 0, received: 0, in_review: 0, approved: 0, waived: 0, overdue: 0, mandatory: 0 };
  for (const d of docs) {
    counts[d.status] += 1;
    if (d.overdue) counts.overdue += 1;
    if (d.level === "mandatory") counts.mandatory += 1;
  }
  return counts;
}

/** Mandatory documents not approved or waived (codes). */
export function outstanding(docs: readonly RequiredDocument[]): string[] {
  return docs.filter((d) => d.level === "mandatory" && !settled(d)).map((d) => d.document_type_code);
}

/** …the ones needed before customs (they block filing: the regulatory track's guard). */
export function outstandingForCustoms(docs: readonly RequiredDocument[]): string[] {
  return docs.filter((d) => d.level === "mandatory" && !settled(d) && (d.blocks_customs || BEFORE_CUSTOMS.has(d.needed_by_stage))).map((d) => d.document_type_code);
}

/** % of required documents approved or waived (the header's documents figure). */
export function percentComplete(docs: readonly RequiredDocument[]): number {
  if (!docs.length) return 0;
  return Math.floor((docs.filter(settled).length * 100) / docs.length);
}

/** Group the checklist by the checkpoint each document is needed by, in order. */
export function groupByStage(docs: readonly RequiredDocument[]): { stage: RequirementStage; docs: RequiredDocument[] }[] {
  const labelled = docs.map((d) =>
    d.document_type_code === "UFLPA_TRACE" && d.name === d.document_type_code ? { ...d, name: "UFLPA trace" } : d,
  );
  return STAGE_ORDER.map((stage) => ({ stage, docs: labelled.filter((d) => d.needed_by_stage === stage) })).filter((g) => g.docs.length > 0);
}

/** Whether a requirement can be waived or un-waived now. */
export function waiveActions(d: Pick<RequiredDocument, "status" | "level">): { waive: boolean; unwaive: boolean } {
  return { waive: d.status !== "waived" && d.status !== "approved", unwaive: d.status === "waived" };
}

export function validateWaiveReason(reason: string | null | undefined): string | null {
  const r = reason?.trim() ?? "";
  if (!r) return "Give a reason for waiving this document.";
  if (r.length > 1000) return "Keep the reason under 1,000 characters.";
  return null;
}

/* ---------------- deadlines ---------------- */

export interface DeadlineSources {
  cutoffs?: readonly Cutoff[];
  milestones?: readonly Milestone[];
  requirements?: readonly RequiredDocument[];
  invoices?: readonly Invoice[];
  realisations?: readonly Realisation[];
  tasks?: readonly Task[];
}

/**
 * Upcoming and overdue deadlines across the four tracks, soonest first (the summary's `next_deadlines`).
 * Done cut-offs, sailed/arrived milestones, settled documents and paid invoices drop out.
 */
export function nextDeadlines(src: DeadlineSources, now: number = Date.now(), limit = 8): DeadlineRead[] {
  const out: DeadlineRead[] = [];
  for (const c of src.cutoffs ?? []) if (!c.done) out.push({ at: c.at, kind: "cutoff", label: c.label || CUTOFF_LABELS[c.kind], overdue: Date.parse(c.at) < now, track: "ops", ref: c.kind });
  for (const m of src.milestones ?? []) {
    if (m.actual_at || !m.planned_at) continue;
    if (m.code === "SAILED") out.push({ at: m.planned_at, kind: "sailing", label: MILESTONE_LABELS.SAILED, overdue: Date.parse(m.planned_at) < now, track: "ops", ref: m.code });
    if (m.code === "ARRIVED") out.push({ at: m.planned_at, kind: "arrival", label: MILESTONE_LABELS.ARRIVED, overdue: Date.parse(m.planned_at) < now, track: "ops", ref: m.code });
  }
  for (const d of src.requirements ?? []) {
    if (settled(d) || !d.due_at) continue;
    out.push({ at: d.due_at, kind: "document_due", label: `${d.name} due`, overdue: Date.parse(d.due_at) < now, track: "documents", ref: d.document_type_code });
  }
  for (const i of src.invoices ?? []) {
    if (i.status === "paid" || i.status === "cancelled" || i.status === "credited" || i.status === "draft") continue;
    const at = `${i.due_date}T23:59:59Z`;
    out.push({ at, kind: "invoice_due", label: `${i.ref ?? "Invoice"} due`, overdue: Date.parse(at) < now, track: "money", ref: i.ref });
  }
  for (const r of src.realisations ?? []) {
    if (r.status !== "open" || !r.deadline) continue;
    const at = `${r.deadline}T23:59:59Z`;
    out.push({ at, kind: "realisation_due", label: `Realisation of ${r.invoice_ref ?? "the invoice"} due`, overdue: Date.parse(at) < now, track: "regulatory", ref: r.invoice_ref });
  }
  for (const t of src.tasks ?? []) {
    if (!t.due_at || t.status === "done" || t.status === "cancelled") continue;
    out.push({ at: t.due_at, kind: "task_due", label: t.title, overdue: Date.parse(t.due_at) < now, track: "ops", ref: null });
  }
  return out.sort((a, b) => Number(b.overdue) - Number(a.overdue) || Date.parse(a.at) - Date.parse(b.at)).slice(0, limit);
}
