"use client";

/**
 * "Draft with AI" for the three kinds the backend drafts today (`quotation`, `party`, `contact`; backend #94):
 * `POST /ai/drafts` fills a form's EMPTY fields from an enquiry, a document or pasted text and saves nothing. The
 * form's own save is the only write; afterwards the screen reports what happened (`record_ai_draft_outcome`).
 *
 * This module has the typed client, the path helpers (a port of `app/ai/drafts/checks.py`), the outcome rules and the
 * session hook that posts each draft's outcome exactly once. The UI is in `components/ai/form-draft.tsx`.
 */
import { useEffect, useMemo, useRef } from "react";
import { useOp } from "@/lib/api/core/hooks";
import { callOp, type OpResult } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import type { Evidence } from "@/lib/api/core/types";
import { usePermission } from "@/lib/permissions";
import type { AiDraft } from "./index";
import { registerDraftMocks } from "./mock";

registerDraftMocks();

export type FormDraftKind = Schema<"DraftKind">;
export type FormDraft = OpResult<"create_ai_draft">;
export type FormDraftSource = { kind: "enquiry"; requirementId: string } | { kind: "document"; documentId: string } | { kind: "text"; text: string };
export type FormDraftSubject = { type: Schema<"SubjectType">; id: string };

/** The longest pasted text the backend takes. */
export const DRAFT_TEXT_MAX = 20000;

/* ------------------------------------------------------------------ paths */

/** Read `a.0.b` from nested values: object keys and list positions. Flat keys work too. */
export function lookupPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      if (!/^\d+$/.test(part)) return undefined;
      cur = cur[Number(part)];
    } else if (typeof cur === "object") cur = (cur as Record<string, unknown>)[part];
    else return undefined;
  }
  return cur;
}

/** The backend's "filled": not null, a non-blank string, a non-empty list or object, any number or boolean. */
export function isFilledValue(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === "string") return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v as object).length > 0;
  return true;
}

export function isFilled(obj: unknown, path: string): boolean {
  return isFilledValue(lookupPath(obj, path));
}

/* ------------------------------------------------------------------ request and response */

/** The `create_ai_draft` body. An enquiry is a `requirement` subject with no `source`. */
export function draftRequestBody(kind: FormDraftKind, source: FormDraftSource, current: Record<string, unknown>, subject?: FormDraftSubject | null): Schema<"AIDraftCreate"> {
  const clean = Object.fromEntries(Object.entries(current).filter(([, v]) => v !== undefined));
  const body: Schema<"AIDraftCreate"> = { kind, current: clean as Schema<"AIDraftCreate">["current"] };
  if (source.kind === "enquiry") body.subject = { type: "requirement", id: source.requirementId };
  else {
    body.source = source.kind === "document" ? { document_id: source.documentId } : { text: source.text };
    if (subject) body.subject = subject;
  }
  return body;
}

/** POST /ai/drafts: nothing is saved. */
export function createFormDraft(kind: FormDraftKind, source: FormDraftSource, current: Record<string, unknown>, subject?: FormDraftSubject | null, signal?: AbortSignal): Promise<FormDraft> {
  return callOp("create_ai_draft", { body: draftRequestBody(kind, source, current, subject), idempotencyKey: false, signal });
}

/** The server's draft in the review dialog's shape. Only a document keeps its place in the file. */
export function toUiDraft(d: FormDraft): AiDraft {
  return {
    draft_id: d.draft_id,
    kind: d.kind,
    fields: d.fields.map((f) => ({
      path: f.path,
      label: f.label,
      value: f.value,
      display: f.display ?? undefined,
      confidence: f.confidence,
      reasoning: f.reasoning ?? undefined,
      evidence: f.evidence.map<Evidence>((e) =>
        e.kind === "document"
          ? { source_label: e.source_label, quote: e.quote ?? undefined, document_id: e.document_id ?? undefined, page: e.page ?? undefined, bbox: e.bbox ?? undefined }
          : { source_label: e.source_label, quote: e.quote ?? undefined },
      ),
    })),
    missing: d.missing.map((m) => ({ path: m.path, label: m.label, reason: m.reason })),
    run: d.run,
  };
}

/* ------------------------------------------------------------------ outcome rules */

/** A host's own comparison for one path: true kept, false changed, null use the default. `applied` is every applied path → drafted value. */
export type OutcomeNormaliser = (path: string, drafted: string, saved: unknown, applied: Record<string, string>) => boolean | null;

const NUMBER = /^[+-]?\d+(\.\d+)?$/;

function plain(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v).trim();
  return NUMBER.test(s) && s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
}

/** Do the drafted and the saved value say the same? Trimmed strings; equal numbers ("18.400" = "18.4") are equal. */
export function sameValue(drafted: unknown, saved: unknown): boolean {
  return plain(drafted) === plain(saved);
}

/**
 * Which applied paths did the person keep, and which did they change before saving? `applied` is path → drafted
 * value; `saved` is the body the save request sent. `normalise` lets a host compare a path its own way (party lists
 * compare at any index) and returns `null` to leave the path to the default comparison.
 */
export function computeOutcome(applied: Record<string, string>, saved: unknown, normalise?: OutcomeNormaliser): { kept: string[]; changed: string[] } {
  const kept: string[] = [];
  const changed: string[] = [];
  for (const [path, drafted] of Object.entries(applied)) {
    const custom = normalise?.(path, drafted, saved, applied) ?? null;
    const same = custom ?? sameValue(drafted, lookupPath(saved, path));
    (same ? kept : changed).push(path);
  }
  return { kept, changed };
}

export interface DraftOutcomeSession {
  /** A draft whose fields went into the form: report it when the form saves or closes. */
  track: (draftId: string, applied: Record<string, string>) => void;
  /** Report `discarded` now (the review closed with nothing applied, or the draft had nothing). */
  discardNow: (draftId: string) => void;
  /** The form's own save succeeded with this body: report `saved` for every applied draft. */
  saved: (body: unknown) => void;
  /** The form closed or unmounted without a successful save: report `discarded` for every applied draft. */
  discarded: () => void;
}

function post(draftId: string, body: Schema<"AIDraftOutcome">): void {
  // Fire and forget: a failed report never reaches the person.
  void Promise.resolve()
    .then(() => callOp("record_ai_draft_outcome", { path: { draft_id: draftId }, body }))
    .catch(() => {});
}

/**
 * One form session's drafts. Each entry leaves the list BEFORE its outcome is posted, so a draft gets at most one
 * outcome. `normalise` is the host's own comparison (see `computeOutcome`).
 */
export function useDraftOutcome(normalise?: OutcomeNormaliser): DraftOutcomeSession {
  const pending = useRef(new Map<string, Record<string, string>>());
  const normaliseRef = useRef(normalise);
  useEffect(() => {
    normaliseRef.current = normalise;
  });
  const session = useMemo<DraftOutcomeSession>(() => {
    const map = pending.current;
    const discardNow = (draftId: string) => {
      map.delete(draftId);
      post(draftId, { status: "discarded", kept: [], changed: [] });
    };
    return {
      track: (draftId, applied) => {
        if (!Object.keys(applied).length) return discardNow(draftId);
        map.set(draftId, applied);
      },
      discardNow,
      saved: (body) => {
        for (const [id, applied] of [...map]) {
          map.delete(id);
          const { kept, changed } = computeOutcome(applied, body, normaliseRef.current);
          post(id, { status: "saved", kept, changed });
        }
      },
      discarded: () => {
        for (const id of [...map.keys()]) discardNow(id);
      },
    };
  }, []);
  useEffect(() => () => session.discarded(), [session]);
  return session;
}

/* ------------------------------------------------------------------ gates */

/** The kinds the backend drafts. Not requested without `trade:write` (it would answer 403). */
export function useAiDraftKinds() {
  const canWrite = usePermission("trade:write");
  return useOp("list_ai_draft_kinds", undefined, { staleTime: 30 * 60_000, enabled: canWrite });
}

/** True only once the backend has listed this kind. */
export function useDraftKindAvailable(kind: FormDraftKind): boolean {
  const kinds = useAiDraftKinds();
  return !!kinds.data?.some((k) => k.kind === kind);
}

/** The ticked fields the form hasn't filled since the request: the person's value always wins. */
export function skipFilled<T extends { path: string }>(fields: readonly T[], current: unknown): T[] {
  return fields.filter((f) => !isFilled(current, f.path));
}
