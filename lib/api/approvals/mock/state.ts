/**
 * In-memory approvals for mock mode, applying the backend's rules (ApprovalService, ADR 0026, ADR 0210 §5):
 * - only a pending, unexpired approval can be decided (409 already decided / expired);
 * - approvals:decide is needed (403); money actions check the approver's limit and the owner-only payment threshold;
 * - "Allow similar" is owner/admin only and never for never-automatic actions or sensitive recipients;
 * - edits only on messages (subject, body, attachments) and the final text is re-scanned (409 if blocked);
 * - a stale If-Match is a 412; approving queues an outbox item held 30 s for undo; internal decisions
 *   (confirm memory, add a rule, bank details) apply at once with no undo;
 * - every decision updates the exact policy's earned-autonomy stats; a critical reject reason demotes it;
 * - undo cancels the outbox item inside its window (409 after) and counts as a rejection.
 * Other mocks (desks, runs) follow decisions through `onApprovalChanged`.
 */
import { mockError, mockNotFound, mockPage } from "@/lib/api/core/mock";
import { versionOf } from "@/lib/api/core/etag";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { ACTION_SPECS, UNDO_WINDOW_SECONDS, type ApprovalTab, type RejectReasonCode } from "@/lib/api/autonomy/catalogue";
import { APPROVAL_STATUS_LABELS, RISK_FLAG_LABELS } from "@/lib/api/autonomy/labels";
import { allowSimilarRefusal, demotes } from "@/lib/api/autonomy/logic/policy";
import { mockActor, newId, requirePermission } from "@/lib/api/autonomy/mock/actor";
import { allowSimilarPolicy, demotePolicy, findPolicyRow, getPolicyRow, recordPolicyDecision } from "@/lib/api/autonomy/mock/state";
import { decideMemory, getMemory, onMemoryDecided } from "@/lib/api/memory/mock/state";
import { countTabs, matchesTab } from "../logic/queue";
import { finalMessage, scanMessage, validateEdits } from "../logic/payload";
import { limitRefusal } from "../logic/risk";
import type { Approval, ApprovalFilters, ApprovalLimits, ApprovalPage, ApproveRequest, OutboxItemRead, RejectInput, ReportWrongResult, UndoResult } from "../types";
import { approvalFixtures, limitsFixture, outboxFixtures } from "./fixtures";

let approvals: Approval[] = approvalFixtures();
let outbox: OutboxItemRead[] = outboxFixtures(approvals);
let limits: ApprovalLimits = limitsFixture();

type Listener = (a: Approval, change: "approved" | "rejected" | "cancelled" | "expired" | "created") => void;
const listeners = new Set<Listener>();

/** Tests: back to the fixtures. */
export function resetApprovalsMockV2(): void {
  approvals = approvalFixtures();
  outbox = outboxFixtures(approvals);
  limits = limitsFixture();
}

export function onApprovalChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(a: Approval, change: Parameters<Listener>[1]) {
  emitMockStreamEvent({ type: `approval.${change === "cancelled" ? "undone" : change}`, subject_type: "approval" as never, subject_id: a.id, payload: { status: a.status, subject_type: a.subject_type, subject_id: a.subject_id } });
  listeners.forEach((fn) => fn(structuredClone(a), change));
}

/** Pending approvals past their expiry become expired (the backend's timer does this). */
function sweepExpired(now = Date.now()) {
  settleDecidedFacts();
  for (const a of approvals) {
    if (a.status === "pending" && a.expires_at && Date.parse(a.expires_at) <= now) {
      a.status = "expired";
      a.status_label = APPROVAL_STATUS_LABELS.expired;
      a.version += 1;
      notify(a, "expired");
    }
  }
}

export function getApprovalLimits(): ApprovalLimits {
  return structuredClone(limits);
}

export function setMockApprovalLimits(next: ApprovalLimits): void {
  limits = structuredClone(next);
}

/* ------------------------------------------------------------------ reads */

export function listApprovals(filters: ApprovalFilters = {}, cursor?: string | null, limit?: number | null): ApprovalPage {
  sweepExpired();
  const now = Date.now();
  const status = filters.status ?? "pending";
  let base = approvals.filter((a) => status === "all" || a.status === status);
  if (filters.automation) base = base.filter((a) => a.automation === filters.automation);
  const tab: ApprovalTab = filters.tab ?? "all";
  const rows = base.filter((a) => matchesTab(a, tab, now)).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  const page = mockPage(rows, { cursor, limit: limit ?? 50 });
  return { ...page, counts: countTabs(base, now) };
}

export function getApproval(id: string): Approval {
  sweepExpired();
  return structuredClone(find(id));
}

function find(id: string): Approval {
  return approvals.find((a) => a.id === id) ?? mockNotFound("Approval");
}

/** Approvals about one record (the record's AI activity and "waiting for you" chips). */
export function approvalsForSubject(subjectType: string, subjectId: string): Approval[] {
  sweepExpired();
  return structuredClone(approvals.filter((a) => a.subject_type === subjectType && a.subject_id === subjectId));
}

export function allApprovals(): Approval[] {
  sweepExpired();
  return structuredClone(approvals);
}

/* ------------------------------------------------------------------ decide */

function pendingForDecision(id: string, ifMatch?: string | null): Approval {
  const a = find(id);
  if (a.status !== "pending") throw mockError(409, "Someone already decided this one. Reload to see what happened.", { code: "already_decided", status: a.status }, "Conflict");
  if (a.expires_at && Date.parse(a.expires_at) <= Date.now()) {
    sweepExpired();
    throw mockError(409, "This approval expired before it was decided.", { code: "expired", status: "expired" }, "Conflict");
  }
  if (ifMatch) {
    const v = versionOf(ifMatch);
    if (v !== null && v !== a.version) throw mockError(412, "Someone changed this approval after you loaded it.", { current_version: a.version }, "The record changed since you loaded it");
  }
  return a;
}

function checkLimit(a: Approval) {
  const actor = mockActor();
  const refusal = limitRefusal(a, { role: actor.role }, limits);
  if (!refusal) return;
  if (refusal === "owner_required") throw mockError(403, `Payments of ${limits.payment_threshold!.currency} ${limits.payment_threshold!.amount} or more need the owner's approval.`, { code: "payment_threshold_owner" }, "Forbidden");
  if (refusal === "limit_currency") throw mockError(403, `Your approval limit is in another currency. Ask someone who can approve ${a.money?.currency}.`, { code: "limit_currency" }, "Forbidden");
  throw mockError(403, "This is above your approval limit. Ask someone with a higher limit.", { code: "over_limit" }, "Forbidden");
}

function badRequest(detail: string, code: string): never {
  throw mockError(400, detail, { code }, "Bad request");
}

/** Domains we and the recipient own: links to these are fine in messages. */
const OWN_DOMAINS = ["meridian-exports.example", "eximflow.example"];

export function approve(id: string, body: ApproveRequest = { allow_similar: false }, opts: { ifMatch?: string | null } = {}): Approval {
  const actor = requirePermission("approvals:decide");
  const a = pendingForDecision(id, opts.ifMatch);
  const spec = ACTION_SPECS[a.action_type];
  if (spec.affectsMoney) checkLimit(a);
  if (body.allow_similar) {
    const refusal = allowSimilarRefusal(a.action_type, a.recipient.effective_class ?? a.recipient.recipient_class, actor.role);
    if (refusal === "role") throw mockError(403, "Only an owner or admin can allow this to run on its own.", { code: "allow_similar_role" }, "Forbidden");
    if (refusal === "never") badRequest("This kind of action always needs a person's approval.", "allow_similar_never");
  }
  const editErrors = validateEdits(a.action_type, body.edits);
  if (editErrors.includes("not_editable")) badRequest(`These details can't be edited here: ${Object.keys(body.edits ?? {}).join(", ")}.`, "edit_not_allowed");
  if (editErrors.length) {
    const err = mockError(422, "Some fields need attention.", undefined, "Validation failed");
    err.problem.errors = editErrors.map((e) => ({ loc: ["body", "edits", e.startsWith("subject") ? "subject" : e.startsWith("body") ? "body" : "attachments"], msg: e }));
    throw err;
  }
  const final = finalMessage(a, body.edits);
  const diff: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body.edits ?? {})) if (v !== undefined && JSON.stringify(a.payload[k]) !== JSON.stringify(v)) diff[k] = { from: a.payload[k] ?? null, to: v };
  if (spec.sendsMessage) {
    const text = typeof final.body === "string" ? final.body : "";
    const codes = scanMessage(text, { recipientIsBank: a.recipient.effective_class === "bank", allowedDomains: OWN_DOMAINS });
    if (codes.length) {
      a.scan_findings = codes.map((code) => ({ code, label: RISK_FLAG_LABELS[code], excerpt: "" }));
      throw mockError(409, `This can't be sent as it is: ${codes.map((c) => RISK_FLAG_LABELS[c].toLowerCase()).join("; ")}. Edit it first.`, { code: "scan_blocked", findings: codes }, "Conflict");
    }
    a.scan_findings = [];
  }
  const now = new Date();
  if (spec.appliesInternally) {
    if (a.action_type === "confirm_memory" && a.subject_id) decideMemory(a.subject_id, true, null, { silent: true });
  } else {
    const item: OutboxItemRead = {
      id: newId(),
      approval_id: a.id,
      attempts: 0,
      kind: spec.sendsMessage ? "message.send" : `approval.${a.action_type}`,
      last_error: null,
      next_attempt_at: now.toISOString(),
      // MOCK: the backend sends a person's approval at once; the plan's "Sending in 0:30 · Undo" needs this hold.
      not_before: new Date(now.getTime() + UNDO_WINDOW_SECONDS * 1000).toISOString(),
      provider_message_id: null,
      sent_at: null,
      status: "pending",
    };
    outbox = [...outbox, item];
    a.outbox_item_id = item.id;
    a.outbox_not_before = item.not_before;
  }
  const edited = Object.keys(diff).length > 0;
  a.status = edited ? "edited_and_approved" : "approved";
  a.status_label = APPROVAL_STATUS_LABELS[a.status];
  a.decided_by = actor.id;
  a.decided_at = now.toISOString();
  a.decided_via = "web";
  a.final_payload = final;
  a.edit_diff = edited ? diff : null;
  a.version += 1;
  const policy = recordPolicyDecision(a.automation, a.action_type, a.recipient.effective_class ?? a.recipient.recipient_class, edited ? "edit" : "approve_as_is");
  if (policy) a.autonomy_policy_id ??= policy.id;
  if (body.allow_similar && a.automation) allowSimilarPolicy(a.automation, a.action_type, a.recipient.effective_class ?? a.recipient.recipient_class ?? "other", a.recipient.party_id);
  notify(a, "approved");
  return structuredClone(a);
}

export function reject(id: string, body: RejectInput, opts: { ifMatch?: string | null } = {}): Approval {
  const actor = requirePermission("approvals:decide");
  const reason = (body.reason ?? "").trim();
  if (!reason || reason.length > 1000) {
    const err = mockError(422, "Some fields need attention.", undefined, "Validation failed");
    err.problem.errors = [{ loc: ["body", "reason"], msg: reason ? "Keep the reason under 1,000 characters." : "Say why, so the AI learns." }];
    throw err;
  }
  const a = pendingForDecision(id, opts.ifMatch);
  if (ACTION_SPECS[a.action_type].appliesInternally && a.action_type === "confirm_memory" && a.subject_id) decideMemory(a.subject_id, false, reason, { silent: true });
  a.status = "rejected";
  a.status_label = APPROVAL_STATUS_LABELS.rejected;
  a.decided_by = actor.id;
  a.decided_at = new Date().toISOString();
  a.decided_via = "web";
  a.reject_reason = reason;
  a.reject_reason_code = body.reason_code ?? null;
  a.version += 1;
  const policy = recordPolicyDecision(a.automation, a.action_type, a.recipient.effective_class ?? a.recipient.recipient_class, "reject");
  if (policy && demotes(body.reason_code ?? null)) demotePolicy(policy.id, body.reason_code as RejectReasonCode);
  notify(a, "rejected");
  return structuredClone(a);
}

/** `POST /outbox/{outbox_item_id}/undo`: cancel inside the window; afterwards 409 "Too late to undo". */
export function undo(outboxItemId: string): UndoResult {
  requirePermission("approvals:decide");
  const item = outbox.find((o) => o.id === outboxItemId) ?? mockNotFound("Outbox item");
  if (item.status !== "pending" || !item.not_before || Date.parse(item.not_before) <= Date.now()) {
    throw mockError(409, "Too late to undo: it has already been sent or the undo window has closed.", { code: "undo_closed" }, "Conflict");
  }
  item.status = "cancelled";
  const a = approvals.find((x) => x.outbox_item_id === item.id) ?? null;
  if (a) {
    a.status = "cancelled";
    a.status_label = APPROVAL_STATUS_LABELS.cancelled;
    a.reject_reason = "undone";
    a.version += 1;
    recordPolicyDecision(a.automation, a.action_type, a.recipient.effective_class ?? a.recipient.recipient_class, "reject");
    notify(a, "cancelled");
  }
  return { outbox_item: structuredClone(item), approval_id: a?.id ?? null, approval_status: a?.status ?? null };
}

/** MOCK `POST /outbox/{id}/report-wrong` (AG1.3): "this was wrong" on an automatic item; critical codes demote. */
export function reportWrong(outboxItemId: string, reasonCode: RejectReasonCode, note?: string | null): ReportWrongResult {
  requirePermission("approvals:decide");
  const item = outbox.find((o) => o.id === outboxItemId) ?? mockNotFound("Outbox item");
  const a = approvals.find((x) => x.outbox_item_id === item.id) ?? null;
  // As the backend (report_outbox_item_wrong): only a decided-by-policy item (approved or undone), once.
  if (!a || !a.decided_by_policy || !!a.decided_by || (a.status !== "approved" && a.status !== "cancelled")) {
    throw mockError(409, "Only something that ran on its own can be reported here. Reject or edit it instead.", { code: "not_automatic" }, "Conflict");
  }
  if (a.reject_reason_code) throw mockError(409, "This was already reported as wrong.", { code: "already_reported" }, "Conflict");
  const text = note?.trim() ? note.trim() : null;
  if (text && text.length > 2000) throw mockError(422, "The note is too long (2,000 characters at most).", { errors: [{ loc: ["body", "note"], msg: "String should have at most 2000 characters", type: "string_too_long" }] }, "Validation error");
  a.reject_reason_code = reasonCode;
  a.version += 1;
  const row = a.autonomy_policy_id ? getPolicyRow(a.autonomy_policy_id) : a.automation ? findPolicyRow(a.automation, a.action_type, a.recipient.effective_class ?? "other") : undefined;
  const demoted = row ? !!demotePolicy(row.id, reasonCode) : false;
  return { outbox_item_id: item.id, approval_id: a.id, demoted, policy_id: row?.id ?? null };
}

export function outboxItem(id: string): OutboxItemRead {
  return structuredClone(outbox.find((o) => o.id === id) ?? mockNotFound("Outbox item"));
}

/** Other mocks propose through here (desks' ProposeApproval), as `ApprovalService.propose`. */
export function proposeMock(a: Omit<Approval, "id" | "version" | "created_at" | "status" | "status_label"> & { id?: string }): Approval {
  const row: Approval = { ...a, id: a.id ?? newId(), version: 1, created_at: new Date().toISOString(), status: "pending", status_label: APPROVAL_STATUS_LABELS.pending } as Approval;
  approvals = [row, ...approvals];
  notify(row, "created");
  return structuredClone(row);
}

// A fact confirmed on its own screen settles its pending confirm_memory approval (backend settle_internal).
function settleFact(factId: string, approvedFact: boolean, note: string | null) {
  for (const a of approvals) {
    if (a.status !== "pending" || a.action_type !== "confirm_memory" || a.subject_id !== factId) continue;
    a.status = approvedFact ? "approved" : "rejected";
    a.status_label = APPROVAL_STATUS_LABELS[a.status];
    a.decided_by = mockActor().id;
    a.decided_at = new Date().toISOString();
    if (!approvedFact) a.reject_reason = note ?? "rejected";
    a.version += 1;
    recordPolicyDecision(a.automation, a.action_type, a.recipient.effective_class ?? "other", approvedFact ? "approve_as_is" : "reject");
    notify(a, approvedFact ? "approved" : "rejected");
  }
}

/** Facts decided before this module loaded (reads call it). */
function settleDecidedFacts() {
  for (const a of approvals) {
    if (a.status !== "pending" || a.action_type !== "confirm_memory" || !a.subject_id) continue;
    try {
      const m = getMemory(a.subject_id);
      if (m.status === "confirmed" || m.status === "rejected") settleFact(m.id, m.status === "confirmed", m.decision_note);
    } catch {
      // the fact is gone: leave the approval for a person
    }
  }
}

onMemoryDecided((m, approvedFact, note) => settleFact(m.id, approvedFact, note));
