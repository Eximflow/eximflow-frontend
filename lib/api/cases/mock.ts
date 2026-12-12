/**
 * Cases in mock mode: in-memory records that follow the backend's rules (case_service.py): If-Match on update and
 * transition, `CASE_TRANSITIONS`, resolving needs a note, one case per conversation (409 `thread_already_has_case`),
 * a conversation needs a party, closed cases are read-only, owners must be members who can see trade records,
 * due = hours per priority from the settings. `resetCasesMock()` for tests.
 */
import { mockResponse } from "@/lib/api/core";
import { byNewest, checkIfMatch, conflict, emitMock, invalid, memberById, mockSession, newUid, notFound, pageOf, requirePermission } from "@/lib/api/operations/mock-kit";
import { mockThreads } from "@/lib/api/inbox/mock";
import { linkTargetsSeed } from "@/lib/api/inbox/seed";
import type { CasesApi } from "./api";
import { DEFAULT_RESPONSE_HOURS, dueFrom, isUnresolved, transitionAllowed, CASE_LINK_TYPES } from "./logic";
import { CASE_REF, casesSeed, partyName, partyOptionsSeed } from "./seed";
import type { CaseLinkOption, CaseLinkType, CasePriority, CaseRead, CaseSettings } from "./types";

let cases: CaseRead[] = casesSeed();
let settings: CaseSettings = { response_hours: { ...DEFAULT_RESPONSE_HOURS }, version: 1 };
let counter = 100;

export function resetCasesMock(): void {
  cases = casesSeed();
  settings = { response_hours: { ...DEFAULT_RESPONSE_HOURS }, version: 1 };
  counter = 100;
}

/** Read-only view for other mock domains. */
export function mockCases(): CaseRead[] {
  return structuredClone(cases);
}

function find(id: string): CaseRead {
  const c = cases.find((x) => x.id === id);
  if (!c) throw notFound("We couldn't find that case.");
  return c;
}

function put(next: CaseRead): CaseRead {
  const stamped = { ...next, version: next.version + 1, updated_at: new Date().toISOString() };
  cases = cases.map((c) => (c.id === next.id ? stamped : c));
  emitMock("case.updated", "case", next.id);
  return structuredClone(stamped);
}

function hours(p: CasePriority): number {
  return settings.response_hours[p] ?? DEFAULT_RESPONSE_HOURS[p];
}

function owner(id: string | null | undefined): { id: string | null; name: string | null } {
  if (!id) return { id: null, name: null };
  const m = memberById(id);
  if (!m || !m.can_trade) throw invalid("Choose an active member who can see trade records as the owner.", { code: "owner_not_member", field: "owner_id" });
  return { id: m.id, name: m.name };
}

function writable(c: CaseRead): void {
  if (c.archived_at) throw conflict("This record is archived.", { code: "subject_archived" });
}

/** Returns the picker offers in the demo workspace. */
const RETURN_TARGETS: CaseLinkOption[] = [
  { type: "return", id: "00000000-0000-4000-8000-0000000000a1", label: "RET-26-0007", line: "Demo Chemie Handel GmbH" },
  { type: "return", id: "00000000-0000-4000-8000-0000000000a2", label: "RET-26-0009", line: "Demo Al Safa Foodstuff" },
];

/** Every record the picker can offer in the demo workspace: the inbox's shipments and orders, plus returns. */
function targets(): CaseLinkOption[] {
  return [...linkTargetsSeed().map((x): CaseLinkOption => ({ type: x.kind === "order" ? "sales_order" : "shipment", id: x.id, label: x.label, line: x.line })), ...RETURN_TARGETS];
}

function checkLink(type: string, id: string): CaseLinkOption {
  const hit = CASE_LINK_TYPES.includes(type as CaseLinkType) ? targets().find((t) => t.type === type && t.id === id) : undefined;
  if (!hit) throw invalid(`We couldn't find that ${type.replace(/_/g, " ")}.`, { code: "link_subject_not_found" });
  return hit;
}

function newCase(partial: Pick<CaseRead, "party_id" | "category" | "priority" | "subject" | "description" | "source" | "message_thread_id" | "owner_id">): CaseRead {
  const now = new Date().toISOString();
  const o = owner(partial.owner_id ?? mockSession.meId);
  counter += 1;
  const created: CaseRead = {
    ...partial,
    id: newUid("cas"),
    ref: CASE_REF(counter - 94),
    party_name: partyName(partial.party_id),
    owner_id: o.id,
    owner_name: o.name,
    status: "open",
    resolution_note: null,
    due_at: dueFrom(hours(partial.priority)),
    resolved_at: null,
    closed_at: null,
    overdue: false,
    links: [],
    version: 1,
    archived_at: null,
    created_at: now,
    updated_at: now,
  };
  cases = [created, ...cases];
  emitMock("case.created", "case", created.id);
  return created;
}

function attach(c: CaseRead, type: string, id: string, ref: string | null): CaseRead {
  if (c.links.some((l) => l.subject_type === type && l.subject_id === id)) return c;
  return { ...c, links: [...c.links, { id: newUid("cln"), subject_type: type, subject_id: id, ref }] };
}

export const casesMock: CasesApi = {
  list: async (q = {}) => {
    requirePermission("trade:read");
    const needle = q.q?.trim().toLowerCase();
    const statuses = q.status ?? null;
    const list = cases
      .filter((c) => (q.include_archived ? true : !c.archived_at))
      .filter((c) => !statuses?.length || statuses.includes(c.status))
      .filter((c) => !q.party_id || c.party_id === q.party_id)
      .filter((c) => !q.owner_id || c.owner_id === q.owner_id)
      .filter((c) => !q.priority || c.priority === q.priority)
      .filter((c) => !q.category || c.category === q.category)
      .filter((c) => q.overdue == null || (q.overdue ? c.overdue : !c.overdue))
      .filter((c) => !needle || `${c.ref} ${c.subject}`.toLowerCase().includes(needle))
      .sort(byNewest((c) => c.created_at));
    return mockResponse(pageOf(list, q.cursor, q.limit));
  },
  get: async (id) => {
    requirePermission("trade:read");
    return mockResponse(structuredClone(find(id)));
  },
  create: async (body) => {
    requirePermission("trade:write");
    if (!partyName(body.party_id) && !body.party_id) throw notFound("We couldn't find that customer or supplier.");
    const links = (body.links ?? []).map((l) => checkLink(l.subject_type, l.subject_id));
    let c = newCase({ party_id: body.party_id, category: body.category, priority: body.priority ?? "normal", subject: body.subject.trim(), description: body.description ?? null, source: "manual", message_thread_id: null, owner_id: body.owner_id ?? null });
    for (const l of links) c = attach(c, l.type, l.id, l.label);
    cases = cases.map((x) => (x.id === c.id ? c : x));
    return mockResponse(structuredClone(c));
  },
  createFromThread: async (threadId, body) => {
    requirePermission("trade:write");
    const t = mockThreads().find((x) => x.detail.id === threadId);
    if (!t) throw notFound("We couldn't find that conversation.");
    if (cases.some((c) => c.message_thread_id === threadId)) throw conflict("This conversation already has a case.", { code: "thread_already_has_case" });
    if (!t.detail.party_id) throw conflict("Link this conversation to a customer or supplier first.", { code: "no_party" });
    const subject = body.subject?.trim() || (t.detail.subject ?? "").trim().slice(0, 200) || "No subject";
    let c = newCase({ party_id: t.detail.party_id, category: body.category, priority: body.priority ?? "normal", subject, description: null, source: "inbox", message_thread_id: threadId, owner_id: null });
    c = attach(c, "message_thread", threadId, null);
    if (t.detail.order_id) c = attach(c, "sales_order", t.detail.order_id, targets().find((x) => x.id === t.detail.order_id)?.label ?? null);
    if (t.detail.shipment_id) c = attach(c, "shipment", t.detail.shipment_id, targets().find((x) => x.id === t.detail.shipment_id)?.label ?? null);
    cases = cases.map((x) => (x.id === c.id ? c : x));
    return mockResponse(structuredClone(c));
  },
  update: async (id, body, ifMatch) => {
    requirePermission("trade:write");
    const c = find(id);
    writable(c);
    if (c.status === "closed") throw conflict("This case is closed. Reopen it to change it.", { code: "case_closed" });
    checkIfMatch(ifMatch, c.version);
    let next = { ...c };
    if (body.subject !== undefined && body.subject !== null) next.subject = body.subject.trim();
    if (body.description !== undefined) next.description = body.description;
    if (body.category) next.category = body.category;
    if ("owner_id" in body) {
      const o = owner(body.owner_id);
      next = { ...next, owner_id: o.id, owner_name: o.name };
    }
    if (body.priority && body.priority !== c.priority) {
      next.priority = body.priority;
      if (isUnresolved(c)) next = { ...next, due_at: dueFrom(hours(body.priority)), overdue: false };
    }
    return mockResponse(put(next));
  },
  addLink: async (id, body) => {
    requirePermission("trade:write");
    const c = find(id);
    writable(c);
    if (c.status === "closed") throw conflict("This case is closed. Reopen it to change it.", { code: "case_closed" });
    const hit = checkLink(body.subject_type, body.subject_id);
    const next = attach(c, hit.type, hit.id, hit.label);
    return mockResponse(next === c ? structuredClone(c) : put(next));
  },
  removeLink: async (id, linkId) => {
    requirePermission("trade:write");
    const c = find(id);
    writable(c);
    if (c.status === "closed") throw conflict("This case is closed. Reopen it to change it.", { code: "case_closed" });
    const link = c.links.find((l) => l.id === linkId);
    if (!link) throw notFound("We couldn't find that link.");
    if (link.subject_type === "message_thread" && link.subject_id === c.message_thread_id) throw conflict("The conversation this case was opened from stays linked.", { code: "link_required" });
    return mockResponse(put({ ...c, links: c.links.filter((l) => l.id !== linkId) }));
  },
  transition: async (id, body, ifMatch) => {
    requirePermission("trade:write");
    const c = find(id);
    writable(c);
    if (!transitionAllowed(c.status, body.to)) throw conflict(`A ${c.status.replace(/_/g, " ")} case can't move to ${body.to.replace(/_/g, " ")}.`, { code: "transition_not_allowed", from: c.status, to: body.to });
    const note = body.resolution_note?.trim() || null;
    if (body.to === "resolved" && !note) throw invalid("Say what was done before resolving.", { code: "resolution_note_required", field: "resolution_note" });
    checkIfMatch(ifMatch, c.version);
    const now = new Date().toISOString();
    let next: CaseRead = { ...c, status: body.to };
    if (body.to === "resolved") next = { ...next, resolution_note: note, resolved_at: now, overdue: false };
    if (body.to === "closed") next = { ...next, closed_at: now };
    if (body.to === "reopened") next = { ...next, resolved_at: null, closed_at: null, due_at: dueFrom(hours(c.priority)), overdue: false };
    return mockResponse(put(next));
  },
  getSettings: async () => {
    requirePermission("trade:read");
    return mockResponse(structuredClone(settings));
  },
  updateSettings: async (body, ifMatch) => {
    requirePermission("settings:manage");
    checkIfMatch(ifMatch, settings.version);
    for (const [p, h] of Object.entries(body.response_hours)) {
      if (!Number.isInteger(h) || h < 1 || h > 1440) throw invalid("Response targets are whole hours from 1 to 1,440.", { field: `response_hours.${p}` });
    }
    settings = { response_hours: { ...settings.response_hours, ...body.response_hours }, version: settings.version + 1 };
    emitMock("case.settings_updated", "case", null);
    return mockResponse(structuredClone(settings));
  },
  partyOptions: async (q) => {
    const needle = q.trim().toLowerCase();
    return mockResponse(partyOptionsSeed().filter((p) => !needle || p.label.toLowerCase().includes(needle)));
  },
  linkTargets: async (q) => {
    requirePermission("trade:read");
    const needle = q.trim().toLowerCase();
    return mockResponse(targets().filter((x) => !needle || `${x.label} ${x.line}`.toLowerCase().includes(needle)));
  },
};
