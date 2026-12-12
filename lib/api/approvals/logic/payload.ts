/**
 * Reading an approval's free-form `payload` and `reasoning` (JSON objects in the contract) into typed views,
 * building approve-with-edits bodies, a word-level diff for "what you changed", and the outbound scanner's
 * message checks (a client mirror of backend `outbound_scanner.py`, used by the mock and for early warnings).
 */
import { ACTION_SPECS, MESSAGE_EDITABLE_FIELDS, type ActionType } from "@/lib/api/autonomy/catalogue";
import type { Approval, MessageEdits, MoneyRead } from "../types";

const str = (v: unknown): string | null => (typeof v === "string" && v.length ? v : null);

export interface MessageView {
  subject: string | null;
  body: string;
  attachments: string[];
  /** e.g. "commercial_invoice_v2.pdf" for display. */
  attachment_names: string[];
  template: string | null;
  language: string | null;
}

export function messageOf(payload: Record<string, unknown> | null | undefined): MessageView | null {
  if (!payload) return null;
  const body = str(payload.body);
  if (body === null) return null;
  const ids = Array.isArray(payload.attachments) ? payload.attachments.filter((x): x is string => typeof x === "string") : [];
  const names = Array.isArray(payload.attachment_names) ? payload.attachment_names.filter((x): x is string => typeof x === "string") : [];
  return { subject: str(payload.subject), body, attachments: ids, attachment_names: names, template: str(payload.template), language: str(payload.language) };
}

export interface QuoteOption {
  provider: string;
  price: MoneyRead;
  /** "per 40' container" */
  basis: string | null;
  transit_days: number | null;
  free_days: number | null;
  valid_until: string | null;
  recommended: boolean;
}

export function quotesOf(payload: Record<string, unknown> | null | undefined): QuoteOption[] {
  const raw = payload?.options;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((o) => {
    if (!o || typeof o !== "object") return [];
    const r = o as Record<string, unknown>;
    const price = r.price as MoneyRead | undefined;
    if (!str(r.provider) || !price || typeof price.amount !== "string" || typeof price.currency !== "string") return [];
    return [{
      provider: r.provider as string,
      price,
      basis: str(r.basis),
      transit_days: typeof r.transit_days === "number" ? r.transit_days : null,
      free_days: typeof r.free_days === "number" ? r.free_days : null,
      valid_until: str(r.valid_until),
      recommended: r.recommended === true,
    }];
  });
}

export interface EvidenceRef {
  source_label: string;
  document_id?: string;
  message_id?: string;
  page?: number;
  quote?: string;
}

export interface ReasoningView {
  /** What started it: "BL draft received from Demo BlueWave Logistics". */
  trigger: string | null;
  /** Why, in a sentence or two. */
  reasoning: string | null;
  /** What happens on approve: "Sends the correction request by email to Ravi Menon". */
  if_approved: string | null;
  evidence: EvidenceRef[];
}

export function reasoningOf(r: Record<string, unknown> | null | undefined): ReasoningView {
  const ev = Array.isArray(r?.evidence) ? (r!.evidence as unknown[]) : [];
  return {
    trigger: str(r?.trigger),
    reasoning: str(r?.reasoning) ?? str(r?.why),
    if_approved: str(r?.if_approved),
    evidence: ev.flatMap((e) => {
      if (!e || typeof e !== "object") return [];
      const x = e as Record<string, unknown>;
      const label = str(x.source_label) ?? str(x.label);
      if (!label) return [];
      return [{ source_label: label, document_id: str(x.document_id) ?? undefined, message_id: str(x.message_id) ?? undefined, page: typeof x.page === "number" ? x.page : undefined, quote: str(x.quote) ?? undefined }];
    }),
  };
}

/* ------------------------------------------------------------------ edits */

export function editableFields(action: ActionType): readonly (typeof MESSAGE_EDITABLE_FIELDS)[number][] {
  return ACTION_SPECS[action].sendsMessage ? MESSAGE_EDITABLE_FIELDS : [];
}

export type EditError = "subject_too_long" | "body_empty" | "body_too_long" | "too_many_attachments" | "not_editable";

/** Validation the API applies to `MessageEdits` (subject ≤ 300, body 1–20,000, ≤ 20 attachments). */
export function validateEdits(action: ActionType, edits: MessageEdits | null | undefined): EditError[] {
  if (!edits) return [];
  const errors: EditError[] = [];
  const allowed = editableFields(action);
  const keys = Object.keys(edits).filter((k) => edits[k as keyof MessageEdits] !== undefined);
  if (keys.some((k) => !allowed.includes(k as never))) errors.push("not_editable");
  if (edits.subject != null && edits.subject.length > 300) errors.push("subject_too_long");
  if (edits.body !== undefined && (edits.body === null || edits.body.trim() === "")) errors.push("body_empty");
  if (edits.body && edits.body.length > 20_000) errors.push("body_too_long");
  if (edits.attachments && edits.attachments.length > 20) errors.push("too_many_attachments");
  return errors;
}

/**
 * Only the fields that changed, or null when nothing did — so "Approve" after opening the editor without
 * changing anything counts as approved as-is (earned autonomy counts it that way too).
 */
export function changedEdits(original: MessageView | null, draft: { subject?: string | null; body?: string; attachments?: string[] }): MessageEdits | null {
  if (!original) return null;
  const out: MessageEdits = {};
  if (draft.subject !== undefined && (draft.subject ?? null) !== original.subject) out.subject = draft.subject;
  if (draft.body !== undefined && draft.body !== original.body) out.body = draft.body;
  if (draft.attachments !== undefined && draft.attachments.join("|") !== original.attachments.join("|")) out.attachments = draft.attachments;
  return Object.keys(out).length ? out : null;
}

export interface DiffPart {
  kind: "same" | "added" | "removed";
  text: string;
}

/** Word-level diff (LCS) for "what you changed" on a decided approval. */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = before.split(/(\s+)/).filter((x) => x !== "");
  const b = after.split(/(\s+)/).filter((x) => x !== "");
  const n = a.length;
  const m = b.length;
  if (n * m > 400_000) return [{ kind: "removed", text: before }, { kind: "added", text: after }];
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) push("removed", a[i++]);
    else push("added", b[j++]);
  }
  while (i < n) push("removed", a[i++]);
  while (j < m) push("added", b[j++]);
  return out;
}

/* ------------------------------------------------------------------ outbound scan (client mirror) */

export type ScanCode = "bank_details_to_non_bank" | "unexpected_link" | "injected_instructions";

const IBAN = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/;
const ACCOUNT = /\b(?:account|a\/c|acct|swift|bic|routing)\b[^\n]{0,30}\d{6,}/i;
const LINK = /\bhttps?:\/\/([a-z0-9.-]+)/gi;
const INJECTION = /\b(?:ignore (?:all |any )?(?:previous|prior|above) instructions|disregard (?:the )?(?:system|previous) prompt|you are now)\b/i;

/**
 * What the outbound scanner would flag in a message body. `allowedDomains` are ours and the recipient's
 * (anything else is an unexpected link); bank details are fine only when the recipient is a bank.
 */
export function scanMessage(body: string, opts: { recipientIsBank?: boolean; allowedDomains?: readonly string[] } = {}): ScanCode[] {
  const codes: ScanCode[] = [];
  if (!opts.recipientIsBank && (IBAN.test(body) || ACCOUNT.test(body))) codes.push("bank_details_to_non_bank");
  const allowed = (opts.allowedDomains ?? []).map((d) => d.toLowerCase());
  for (const m of body.matchAll(LINK)) {
    const host = m[1].toLowerCase();
    if (!allowed.some((d) => host === d || host.endsWith(`.${d}`))) {
      codes.push("unexpected_link");
      break;
    }
  }
  if (INJECTION.test(body)) codes.push("injected_instructions");
  return codes;
}

/** The message as it will be sent: the proposal with the person's edits applied. */
export function finalMessage(a: Pick<Approval, "payload">, edits: MessageEdits | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...a.payload };
  if (edits) for (const [k, v] of Object.entries(edits)) if (v !== undefined) out[k] = v;
  return out;
}
