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
export const ORIGIN_ERROR_CODES = ["agreement_required", "criterion_on_non_preferential", "certificate_line_foreign", "issuing_body_invalid", "form_unknown", "certificate_transition_invalid", "certificate_issued_locked", "certificate_not_draft", "certificate_cancelled", "agreement_on_non_preferential", "origin_country_required", "issued_before_applied", "exporting_country_required", "origin_criterion_unknown", "origin_criterion_required", "rex_number_required"] as const;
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

export type DraftProblem = "form" | "lines" | "agreement" | "criteria";
export function validateDraft(v: { kind: OriginKind; formCode: string; formName: string; agreement: string; lines: LineDraft[]; selfCertified?: boolean }): DraftProblem[] {
  const out: DraftProblem[] = [];
  if (!v.formCode || !v.formName.trim()) out.push("form");
  if (v.lines.length === 0) out.push("lines");
  if (v.kind === "preferential" && !v.agreement.trim()) out.push("agreement");
  // A statement on origin names the criterion for every line (the backend's `origin_criterion_required`).
  if (v.selfCertified && v.lines.some((l) => !l.origin_criterion.trim())) out.push("criteria");
  return out;
}

export function pickForm(forms: OriginFormSpec[], code: string) {
  return forms.find((f) => f.code === code) ?? null;
}

/** The pack's forms keep the API's order; a statement on origin (self-certified) is listed in its own group after the certificates. */
export function groupForms(forms: readonly OriginFormSpec[]): { certificates: OriginFormSpec[]; statements: OriginFormSpec[] } {
  return { certificates: forms.filter((f) => !f.self_certified), statements: forms.filter((f) => f.self_certified) };
}

/** Preselected form: the first preferential form that is not a statement, else the first form (the pack's order is its preference). */
export function defaultForm(forms: readonly OriginFormSpec[]): OriginFormSpec | null {
  return forms.find((f) => f.kind === "preferential" && !f.self_certified) ?? forms[0] ?? null;
}

/** The criterion codes a form allows; empty means free text (1-10 characters). */
export function criterionOptions(form: OriginFormSpec | null | undefined): string[] {
  return form?.criteria ?? [];
}

/** A statement on origin needs a criterion on every line. */
export function needsCriteria(form: OriginFormSpec | null | undefined): boolean {
  return !!form?.self_certified;
}

function detail(err: unknown, key: string): unknown {
  if (!(err instanceof ApiError)) return undefined;
  const p = err.problem as unknown as Record<string, unknown>;
  return err.problem.details?.[key] ?? p[key];
}

/** 422 `origin_criterion_unknown` / `origin_criterion_required`: the shipment line they name (as numbered on the shipment) and, for the first, the codes allowed. */
export function criterionErrorOf(err: unknown): { code: "origin_criterion_unknown" | "origin_criterion_required"; lineNo: number; allowed: string[] } | null {
  const code = originErrorCode(err);
  if (code !== "origin_criterion_unknown" && code !== "origin_criterion_required") return null;
  const n = Number(detail(err, "line_no"));
  const allowed = detail(err, "allowed");
  return { code, lineNo: Number.isFinite(n) ? n : 0, allowed: Array.isArray(allowed) ? allowed.map(String) : [] };
}

export const isRexRequired = (err: unknown) => originErrorCode(err) === "rex_number_required";

/** Where the person adds the REX number: Settings > Registrations with the type and the legal entity filled in. */
export const rexRegistrationHref = (entityId?: string | null) => `/settings/registrations?new=REX${entityId ? `&entity=${encodeURIComponent(entityId)}` : ""}`;

/** A criterion may carry a qualifier after its code: GSP "W" names the HS heading ("W 6109"). */
export function splitCriterion(value: string): { code: string; qualifier: string } {
  const [code = "", ...rest] = value.trim().split(/\s+/);
  return { code, qualifier: rest.join(" ") };
}
export const joinCriterion = (code: string, qualifier: string) => (qualifier.trim() ? `${code} ${qualifier.trim()}` : code);
/** The criterion that takes an HS heading (GSP "W"). */
export const takesHeading = (code: string) => code.toUpperCase() === "W";
