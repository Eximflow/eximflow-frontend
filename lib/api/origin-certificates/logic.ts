import { ApiError } from "@/lib/api/core/errors";
import type { OriginCertificate, OriginCertificateStatus, OriginFormSpec, OriginKind, OriginTransitionTarget } from "./types";

/** Valid next steps from each status (only these show). */
export const NEXT_STEPS: Record<OriginCertificateStatus, OriginTransitionTarget[]> = {
  draft: ["applied", "cancelled"],
  applied: ["issued", "rejected", "cancelled"],
  issued: [],
  rejected: ["cancelled"],
  cancelled: [],
};

export const nextSteps = (c: Pick<OriginCertificate, "status">): OriginTransitionTarget[] => NEXT_STEPS[c.status];
/** Issued, rejected and cancelled certificates are read-only (a rejected one can still be cancelled); only a draft's lines and form change. */
export const isDraft = (c: Pick<OriginCertificate, "status">) => c.status === "draft";
export const isLocked = (c: Pick<OriginCertificate, "status">) => c.status === "issued";

export const STATUS_TONE: Record<OriginCertificateStatus, "neutral" | "info" | "ok" | "block" | "warn"> = { draft: "neutral", applied: "info", issued: "ok", rejected: "block", cancelled: "neutral" };

/** The backend's refusal codes this screen has words for. */
export const ORIGIN_ERROR_CODES = ["agreement_required", "criterion_on_non_preferential", "certificate_line_foreign", "issuing_body_invalid", "form_unknown", "certificate_transition_invalid", "certificate_issued_locked", "certificate_not_draft", "certificate_cancelled", "agreement_on_non_preferential", "origin_country_required", "issued_before_applied", "exporting_country_required"] as const;
export type OriginErrorCode = (typeof ORIGIN_ERROR_CODES)[number];

export function originErrorCode(err: unknown): OriginErrorCode | null {
  if (!(err instanceof ApiError) || !err.code) return null;
  return (ORIGIN_ERROR_CODES as readonly string[]).includes(err.code) ? (err.code as OriginErrorCode) : null;
}

/** Free form name (the pack lists none): the API still wants a code, so this one stands for "a form not in the pack". */
export const FREE_FORM_CODE = "OTHER";

export interface LineDraft {
  shipment_line_id: string;
  origin_country: string;
  origin_criterion: string;
}

export function toLinesIn(lines: LineDraft[], kind: OriginKind) {
  return lines.map((l) => ({ shipment_line_id: l.shipment_line_id, origin_country: l.origin_country.trim().toUpperCase() || null, origin_criterion: kind === "preferential" ? l.origin_criterion.trim() || null : null }));
}

export type DraftProblem = "form" | "lines" | "agreement";
export function validateDraft(v: { kind: OriginKind; formCode: string; formName: string; agreement: string; lines: LineDraft[] }): DraftProblem[] {
  const out: DraftProblem[] = [];
  if (!v.formCode || !v.formName.trim()) out.push("form");
  if (v.lines.length === 0) out.push("lines");
  if (v.kind === "preferential" && !v.agreement.trim()) out.push("agreement");
  return out;
}

export function pickForm(forms: OriginFormSpec[], code: string) {
  return forms.find((f) => f.code === code) ?? null;
}
