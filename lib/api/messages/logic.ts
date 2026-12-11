/**
 * Pure Messages rules (MSG-01, MSG-02), mirroring the backend (app/services/message_service.py,
 * message_template_service.py, messaging/merge.py, core/message_constants.py):
 * - the merge-field catalogue and a small renderer for `{{ group.field }}` and `{% if %}…{% else %}…{% endif %}`
 *   so the template editor previews live and flags unknown fields before saving;
 * - composer checks (WhatsApp one contact / one file / 24-hour window / caption, attachment limits, schedule);
 * - the outbound status a message has at a moment (scheduled → queued in the undo window → sent).
 */
import type { MessageChannel, OutboundMessage, OutboundStatus, ComposerDraft, ComposerIssue, RecipientOption, AttachmentOption, MessageTemplate, MessageCreate } from "./types";
import { WHATSAPP_WINDOW_MS } from "@/lib/api/inbox/logic";

export const MAX_ATTACHMENT_BYTES = 20 * 2 ** 20;
export const MAX_ATTACHMENTS = 20;
export const WHATSAPP_CAPTION_MAX = 1024;
export const MAX_SCHEDULE_DAYS = 30;
/** The author may edit a logged call or meeting for this many days (backend `EDIT_WINDOW`; then `interaction_edit_window_closed`). */
export const INTERACTION_EDIT_DAYS = 7;
/** The outbox's undo window for a person's send (backend `outbox_undo_window_s`). */
export const UNDO_WINDOW_MS = 30_000;
/** WhatsApp media types and their byte limits (backend WHATSAPP_MEDIA). */
export const WHATSAPP_MEDIA: Readonly<Record<string, number>> = {
  "application/pdf": MAX_ATTACHMENT_BYTES,
  "application/msword": MAX_ATTACHMENT_BYTES,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": MAX_ATTACHMENT_BYTES,
  "application/vnd.ms-excel": MAX_ATTACHMENT_BYTES,
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": MAX_ATTACHMENT_BYTES,
  "application/vnd.ms-powerpoint": MAX_ATTACHMENT_BYTES,
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": MAX_ATTACHMENT_BYTES,
  "image/jpeg": 5 * 10 ** 6,
  "image/png": 5 * 10 ** 6,
};

/* ------------------------------------------------------------------ merge fields */

/** group → fields a template may use (backend merge.CATALOGUE). `today` is a top-level field. */
export const MERGE_CATALOGUE: Readonly<Record<string, readonly string[]>> = {
  company: ["name", "country"],
  sender: ["name", "email"],
  contact: ["name"],
  party: ["name", "country"],
  shipment: ["ref", "customer", "incoterm", "incoterm_place", "pol", "pod", "booking_number", "vessel", "voyage", "etd", "eta", "containers", "bl_number"],
  sales_order: ["ref", "pi_number", "customer_po", "currency", "total"],
  quotation: ["ref", "currency", "total", "valid_until"],
  invoice: ["ref", "currency", "total", "outstanding", "due_date"],
  letter_of_credit: ["number", "currency", "amount", "expiry_date", "latest_shipment_date"],
  document: ["name", "number", "date"],
};

/** Groups each kind of record fills besides company, sender, contact and today (backend SUBJECT_GROUPS). */
export const SUBJECT_GROUPS: Readonly<Partial<Record<string, readonly string[]>>> = {
  shipment: ["shipment", "party", "sales_order", "letter_of_credit"],
  sales_order: ["sales_order", "party"],
  quotation: ["quotation", "party"],
  invoice: ["invoice", "party"],
  party: ["party"],
  letter_of_credit: ["letter_of_credit"],
  document: ["document", "shipment", "party"],
  message_thread: ["party", "shipment"],
};

export type MergeValues = Record<string, Record<string, string | null | undefined> | string | null | undefined>;

export const missingMarker = (field: string) => `[missing: ${field}]`;
const MISSING_RE = /\[missing: [a-z_.]+\]/;

export function hasMissingMarker(text: string | null | undefined): boolean {
  return !!text && MISSING_RE.test(text);
}

const EXPR = /\{\{\s*([a-z_]+)(?:\.([a-z_]+))?\s*\}\}/g;
const TAG = /\{%-?\s*(if|elif|else|endif)\s*([^%]*?)\s*-?%\}/g;

/** `group.field` names (and bare top-level names like `today`) a template reads, in order of first use. */
export function usedFields(source: string): string[] {
  const out = new Set<string>();
  for (const m of source.matchAll(EXPR)) out.add(m[2] ? `${m[1]}.${m[2]}` : m[1]);
  for (const m of source.matchAll(TAG)) {
    if (m[1] !== "if" && m[1] !== "elif") continue;
    for (const ref of m[2].matchAll(/\b([a-z_]+)(?:\.([a-z_]+))?\b/g)) {
      if (["not", "and", "or", "true", "false", "none"].includes(ref[1])) continue;
      out.add(ref[2] ? `${ref[1]}.${ref[2]}` : ref[1]);
    }
  }
  return [...out];
}

/** Fields outside the catalogue (the backend refuses to save these: 422 `unknown_fields`). */
export function unknownFields(...sources: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const src of sources) {
    if (!src) continue;
    for (const name of usedFields(src)) {
      const [group, field] = name.split(".");
      if (!field) {
        if (name !== "today" && !(name in MERGE_CATALOGUE)) out.add(name);
      } else if (!MERGE_CATALOGUE[group]?.includes(field)) out.add(name);
    }
  }
  return [...out].sort();
}

/** Unbalanced `{% if %}` blocks or stray `{{` — what the backend reports as a syntax error. */
export function syntaxError(source: string): string | null {
  let depth = 0;
  for (const m of source.matchAll(TAG)) {
    if (m[1] === "if") depth += 1;
    else if (m[1] === "endif") depth -= 1;
    else if (depth === 0) return `"${m[1]}" outside an if block`;
    if (depth < 0) return "endif without if";
  }
  if (depth !== 0) return "if without endif";
  const stripped = source.replace(EXPR, "").replace(TAG, "");
  if (/\{\{|\}\}|\{%|%\}/.test(stripped)) return "unclosed merge field";
  return null;
}

function lookup(values: MergeValues, name: string): string | null {
  const [group, field] = name.split(".");
  const g = values[group];
  if (!field) return typeof g === "string" && g !== "" ? g : null;
  if (!g || typeof g !== "object") return null;
  const v = g[field];
  return v === undefined || v === null || v === "" ? null : v;
}

function truthy(cond: string, values: MergeValues): boolean {
  const neg = /^not\s+/.exec(cond);
  const name = cond.replace(/^not\s+/, "").trim();
  const v = lookup(values, name) !== null;
  return neg ? !v : v;
}

export interface Rendered {
  text: string;
  /** Fields that had no value (shown as `[missing: …]` in the text). Never invented. */
  missing: string[];
}

/**
 * Render a template the way the backend does for the preview: values fill `{{ group.field }}`, a missing value
 * becomes a visible `[missing: group.field]` marker and is listed; `{% if x %}…{% else %}…{% endif %}` leaves out
 * what isn't there. Supports `not` in conditions; nested ifs.
 */
export function renderTemplate(source: string, values: MergeValues): Rendered {
  const missing = new Set<string>();
  // Walk the tags, keeping a stack of "is this branch on?".
  const parts: string[] = [];
  const stack: { on: boolean; taken: boolean; parentOn: boolean }[] = [];
  let pos = 0;
  const on = () => (stack.length ? stack[stack.length - 1].on : true);
  const fill = (text: string) =>
    text.replace(EXPR, (_m, g: string, f?: string) => {
      const name = f ? `${g}.${f}` : g;
      const v = lookup(values, name);
      if (v === null) {
        missing.add(name);
        return missingMarker(name);
      }
      return v;
    });
  for (const m of source.matchAll(TAG)) {
    const before = source.slice(pos, m.index);
    if (on()) parts.push(fill(before));
    pos = (m.index ?? 0) + m[0].length;
    // trim_blocks: a newline right after a tag is dropped
    if (source[pos] === "\n") pos += 1;
    const kind = m[1];
    if (kind === "if") {
      const parentOn = on();
      const ok = parentOn && truthy(m[2], values);
      stack.push({ on: ok, taken: ok, parentOn });
    } else if (kind === "elif") {
      const top = stack[stack.length - 1];
      if (!top) continue;
      const ok = top.parentOn && !top.taken && truthy(m[2], values);
      top.on = ok;
      top.taken ||= ok;
    } else if (kind === "else") {
      const top = stack[stack.length - 1];
      if (!top) continue;
      top.on = top.parentOn && !top.taken;
      top.taken = true;
    } else {
      stack.pop();
    }
  }
  if (on()) parts.push(fill(source.slice(pos)));
  return { text: parts.join(""), missing: [...missing].sort() };
}

/* ------------------------------------------------------------------ template rules (MSG-02) */

export type TemplateIssue =
  | { field: "name" | "body_template"; code: "required" }
  | { field: "subject_template"; code: "email_only_subject" }
  | { field: "whatsapp_language"; code: "whatsapp_needs_language" }
  | { field: "body_template" | "subject_template"; code: "syntax"; reason: string }
  | { field: "body_template" | "whatsapp_parameters"; code: "unknown_fields"; fields: string[] }
  | { field: "name"; code: "name_taken" };

/** What the backend would refuse on save, so the editor can say it before saving. */
export function templateIssues(
  t: Pick<MessageTemplate, "name" | "channel" | "body_template" | "subject_template" | "whatsapp_template_name" | "whatsapp_language" | "whatsapp_parameters">,
  takenNames: readonly string[] = [],
): TemplateIssue[] {
  const issues: TemplateIssue[] = [];
  if (!t.name?.trim()) issues.push({ field: "name", code: "required" });
  else if (takenNames.some((n) => n.trim().toLowerCase() === t.name.trim().toLowerCase())) issues.push({ field: "name", code: "name_taken" });
  if (!t.body_template?.trim()) issues.push({ field: "body_template", code: "required" });
  if (t.channel === "whatsapp" && t.subject_template) issues.push({ field: "subject_template", code: "email_only_subject" });
  if (!t.whatsapp_template_name !== !t.whatsapp_language) issues.push({ field: "whatsapp_language", code: "whatsapp_needs_language" });
  for (const field of ["subject_template", "body_template"] as const) {
    const src = t[field];
    const err = src ? syntaxError(src) : null;
    if (err) issues.push({ field, code: "syntax", reason: err });
  }
  const unknown = unknownFields(t.subject_template, t.body_template);
  if (unknown.length) issues.push({ field: "body_template", code: "unknown_fields", fields: unknown });
  const badParams = (t.whatsapp_parameters ?? []).filter((p) => {
    const [g, f] = p.split(".");
    return !f || !MERGE_CATALOGUE[g]?.includes(f);
  });
  if (badParams.length) issues.push({ field: "whatsapp_parameters", code: "unknown_fields", fields: badParams.sort() });
  return issues;
}

/** Templates that fit a record and channel: same channel, and either for any record or for this kind. */
export function templatesFor(list: readonly MessageTemplate[], channel: MessageChannel, subjectType: string): MessageTemplate[] {
  return list
    .filter((t) => !t.archived_at && t.channel === channel && (!t.subject_type || t.subject_type === subjectType))
    .sort((a, b) => Number(!!b.subject_type) - Number(!!a.subject_type) || a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------ composer (MSG-01, INB-04) */

export function attachmentsTotal(docs: readonly AttachmentOption[]): number {
  return docs.reduce((n, d) => n + d.sizeBytes, 0);
}

/**
 * Everything the backend would refuse, in the order it checks, for the composer's inline messages and to keep
 * "Send" disabled. `renderedMissing` comes from `POST /message-templates/{id}/render` when a template is used.
 */
export function composerIssues(
  d: ComposerDraft,
  ctx: { recipients: readonly RecipientOption[]; attachments: readonly AttachmentOption[]; template?: Pick<MessageTemplate, "channel" | "whatsapp_template_name"> | null; renderedMissing?: readonly string[]; renderedBody?: string | null; now?: number },
): ComposerIssue[] {
  const now = ctx.now ?? Date.now();
  const out: ComposerIssue[] = [];
  if (!d.partyId) out.push({ code: "no_party" });
  if (!d.contactIds.length) out.push({ code: "no_recipients" });
  if (d.channel === "whatsapp" && d.contactIds.length > 1) out.push({ code: "whatsapp_one_contact" });
  const chosen = d.contactIds.map((id) => ctx.recipients.find((r) => r.id === id)).filter((r): r is RecipientOption => !!r);
  for (const r of chosen) {
    const address = d.channel === "email" ? r.email : r.whatsapp;
    if (!address) out.push({ code: "recipient_no_address", contactId: r.id });
  }
  if (d.sendAt) {
    const at = Date.parse(d.sendAt);
    if (at <= now) out.push({ code: "send_at_past" });
    else if (at > now + MAX_SCHEDULE_DAYS * 86_400_000) out.push({ code: "send_at_far", days: MAX_SCHEDULE_DAYS });
  }
  if (ctx.template && ctx.template.channel !== d.channel) out.push({ code: "template_channel", channel: ctx.template.channel });
  const body = d.body ?? ctx.renderedBody ?? null;
  if (!body || !body.trim()) out.push({ code: "body_required" });
  const missing = new Set<string>(d.body === null ? (ctx.renderedMissing ?? []) : []);
  if (d.body !== null && hasMissingMarker(d.body)) missing.add("body");
  if (hasMissingMarker(d.subjectLine)) missing.add("subject");
  if (missing.size) out.push({ code: "missing_merge_fields", fields: [...missing].sort() });
  const docs = d.documentIds.map((id) => ctx.attachments.find((a) => a.id === id)).filter((a): a is AttachmentOption => !!a);
  if (d.channel === "whatsapp") {
    if (d.documentIds.length > 1) out.push({ code: "whatsapp_one_file" });
    if (d.subjectLine) out.push({ code: "whatsapp_no_subject" });
    const r = chosen[0];
    if (r && !whatsAppOpen(r.lastWhatsAppAt, now)) {
      if (docs.length) out.push({ code: "whatsapp_window_closed", withFile: true });
      else if (!ctx.template?.whatsapp_template_name) out.push({ code: "whatsapp_window_closed", withFile: false });
    }
  }
  if (docs.length > MAX_ATTACHMENTS) out.push({ code: "too_many_attachments", limit: MAX_ATTACHMENTS });
  for (const doc of docs) {
    if (doc.archived) out.push({ code: "attachment_archived", documentId: doc.id });
    else if (!doc.current) out.push({ code: "attachment_superseded", documentId: doc.id });
  }
  if (attachmentsTotal(docs) > MAX_ATTACHMENT_BYTES) out.push({ code: "attachments_too_large", limitMb: MAX_ATTACHMENT_BYTES / 2 ** 20 });
  if (d.channel === "whatsapp" && docs.length === 1) {
    const doc = docs[0];
    const limit = WHATSAPP_MEDIA[doc.mimeType.split(";")[0].trim().toLowerCase()];
    if (limit === undefined) out.push({ code: "whatsapp_file_type", documentId: doc.id });
    else if (doc.sizeBytes > limit) out.push({ code: "whatsapp_file_too_large", documentId: doc.id, limitMb: Math.floor(limit / 10 ** 6) });
    if (body && body.length > WHATSAPP_CAPTION_MAX) out.push({ code: "whatsapp_caption_too_long", limit: WHATSAPP_CAPTION_MAX });
  }
  const firstTimers = chosen.filter((r) => r.firstContact).map((r) => r.id);
  if (firstTimers.length && !d.confirmFirstContact) out.push({ code: "first_contact_unconfirmed", contactIds: firstTimers });
  return out;
}

function whatsAppOpen(last: string | null, now: number): boolean {
  return !!last && Date.parse(last) >= now - WHATSAPP_WINDOW_MS;
}

/** Issues that only need the person's confirmation (not a fix): first contact. */
export function blockingIssues(issues: readonly ComposerIssue[]): ComposerIssue[] {
  return issues.filter((i) => i.code !== "first_contact_unconfirmed");
}

/** The request body for `POST /messages` from a draft (only sends a subject/body the person actually set). */
export function toMessageCreate(d: ComposerDraft): MessageCreate {
  if (!d.partyId) throw new Error("A message needs a party");
  return {
    subject_type: d.subject.type,
    subject_id: d.subject.id,
    channel: d.channel,
    party_id: d.partyId,
    contact_ids: d.contactIds,
    template_id: d.templateId,
    ...(d.subjectLine !== null ? { subject: d.subjectLine } : {}),
    ...(d.body !== null ? { body: d.body } : {}),
    document_ids: d.documentIds,
    send_at: d.sendAt,
    confirm_first_contact: d.confirmFirstContact,
  };
}

/** Recipients the composer suggests first: those reachable on the channel, people we've written to before first. */
export function sortRecipients(list: readonly RecipientOption[], channel: MessageChannel): RecipientOption[] {
  const reach = (r: RecipientOption) => (channel === "email" ? !!r.email : !!r.whatsapp);
  return [...list].sort((a, b) => Number(reach(b)) - Number(reach(a)) || Number(a.firstContact) - Number(b.firstContact) || a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------ outbound status and undo */

/**
 * The status of a queued message at `now` when nothing else happened to it: the mock dispatcher sends it once the
 * undo window (or `send_at`) has passed. `cancelled`/`failed`/`sent` are final.
 */
export function statusAt(m: Pick<OutboundMessage, "status" | "send_at" | "undo_until">, now = Date.now()): OutboundStatus {
  if (m.status === "cancelled" || m.status === "failed" || m.status === "sent") return m.status;
  if (m.send_at && Date.parse(m.send_at) > now) return "scheduled";
  if (m.undo_until && Date.parse(m.undo_until) > now) return "queued";
  return "sent";
}

/** Milliseconds left to undo, 0 when the window has closed (drives "Sending in 0:24 · Undo"). */
export function undoRemainingMs(m: Pick<OutboundMessage, "status" | "undo_until">, now = Date.now()): number {
  if (m.status !== "queued" && m.status !== "scheduled") return 0;
  if (!m.undo_until) return 0;
  return Math.max(0, Date.parse(m.undo_until) - now);
}

export function canUndo(m: Pick<OutboundMessage, "status" | "undo_until" | "send_at">, now = Date.now()): boolean {
  const s = statusAt({ status: m.status, send_at: m.send_at, undo_until: m.undo_until }, now);
  return (s === "queued" || s === "scheduled") && undoRemainingMs({ status: s, undo_until: m.undo_until }, now) > 0;
}

/** When the outbox may send: after the undo window, or at `send_at` if that is later (approval_service). */
export function undoUntil(now: number, sendAt: string | null | undefined): string {
  const window = now + UNDO_WINDOW_MS;
  const at = sendAt ? Math.max(window, Date.parse(sendAt)) : window;
  return new Date(at).toISOString();
}
