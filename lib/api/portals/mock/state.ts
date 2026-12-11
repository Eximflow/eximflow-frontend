/**
 * The portals mock backend. Workspace side: outside accounts (members:manage) and the review of uploads
 * (documents:write). Outside side: answers as the portal viewer (`setPortalMockViewer`, else the `ef_portal_viewer`
 * cookie, else the demo forwarder) and enforces what the API would — record-level access (anything not shared is
 * 404), suspended or revoked accounts, allowed upload kinds and milestone codes per kind, file limits, the order of
 * milestones, corrections with a note, PO acknowledgement and cargo-ready guards, 412/428 on POs, and events.
 */
import type { Dependent } from "@/lib/api/core/errors";
import { fromNow, DAY } from "@/lib/api/core/mock";
import { actingAs, archivedRefusal, checkVersion, createIdempotency, emit, fail, hasDependents, invalid, matches as textMatches, need, newId, notFound, nowIso, pageOf, refuse, todayIso } from "@/lib/api/risk/mock-kit";
import { addShipmentDocument, FINAL_STATUSES, MILESTONE_ORDER, PUBLIC_MILESTONES, setShipmentMilestones, shipmentDocuments, shipmentMilestones } from "@/lib/api/risk/mock/records";
import { PARTIES, partyById, SHIPMENTS, WORKSPACE, type PartyKey, type WorldShipment } from "@/lib/api/risk/mock/world";
import {
  acknowledgeIssues,
  CAPABILITIES,
  cargoReadyIssues,
  EXTERNAL_USER_ISSUE_TEXT,
  invoiceState,
  isLatePromise,
  MILESTONE_ISSUE_TEXT,
  milestoneIssues,
  PO_ISSUE_TEXT,
  REQUESTED_UPLOADS,
  UPLOAD_ISSUE_TEXT,
  uploadIssues,
  validateExternalUser,
} from "../logic";
import type {
  AcknowledgeInput,
  CargoReadyInput,
  ExternalUser,
  ExternalUserCreate,
  ExternalUserFilters,
  ExternalUserKind,
  ExternalUserUpdate,
  MilestoneInput,
  Page,
  PortalInvoice,
  PortalMilestone,
  PortalOrder,
  PortalPurchaseOrder,
  PortalSession,
  PortalShipment,
  PortalShipmentDetail,
  PortalShipmentFilters,
  PortalUpload,
  PortalUploadInput,
  UploadRequest,
  UploadReviewFilters,
  UploadReviewInput,
} from "../types";
import { readPortalWorkspace } from "../portal-workspace";
import { EXTERNAL_USER_IDS, externalUsersSeed, invoicesSeed, ordersSeed, PORTAL_DEMO_VIEWERS, purchaseOrdersSeed, uploadsSeed } from "./fixtures";

function build() {
  return {
    users: externalUsersSeed(),
    uploads: uploadsSeed(),
    orders: ordersSeed(),
    invoices: invoicesSeed(),
    pos: purchaseOrdersSeed(),
    idem: createIdempotency(),
  };
}

let db = build();
let viewerOverride: string | null = null;

export function resetPortalsMock(): void {
  db = build();
  viewerOverride = null;
}

/** Answer `/portal/*` as this outside account (an id or a kind's demo viewer). `null` = cookie / default again. */
export function setPortalMockViewer(who: string | ExternalUserKind | null): void {
  viewerOverride = who === null ? null : ((PORTAL_DEMO_VIEWERS as Record<string, string>)[who] ?? who);
}

function viewerFromCookie(): string | null {
  if (typeof document === "undefined") return null;
  const m = /(?:^|; )ef_portal_viewer=([^;]+)/.exec(document.cookie);
  if (!m) return null;
  const v = decodeURIComponent(m[1]);
  return (PORTAL_DEMO_VIEWERS as Record<string, string>)[v] ?? v;
}

/* ---------------- helpers ---------------- */

const KEY_OF = (partyId: string): PartyKey | undefined => (Object.keys(PARTIES) as PartyKey[]).find((k) => PARTIES[k].id === partyId);

function pendingFor(userName: string, company: string): number {
  return db.uploads.filter((u) => u.status === "received_pending_review" && u.uploaded_by_name === userName && u.uploaded_by_company === company).length;
}

function withCounts(u: ExternalUser): ExternalUser {
  return { ...u, pending_uploads: pendingFor(u.name, u.party_name) };
}

/**
 * Demo scenarios for the session refusals the API answers (`ef_portal_viewer=<scenario>` or `setPortalMockViewer`):
 * - `several_workspaces`: invited by two companies → `409 portal_workspace_required` until one is chosen (the
 *   `ef_portal_ws` cookie, as the http adapter sends it); each answers as an existing forwarder account;
 * - `not_invited`: a signed-in account with no portal access → `403 portal_not_invited`.
 */
export const PORTAL_MOCK_SCENARIOS = { severalWorkspaces: "several_workspaces", notInvited: "not_invited" } as const;

/** The two demo workspaces of `several_workspaces`, and the existing account each one answers as. */
export const PORTAL_MOCK_WORKSPACES = [
  { id: "0190f0d4-9300-7000-9000-000000000001", name: "Meridian Exports (demo)", as: PORTAL_DEMO_VIEWERS.forwarder },
  { id: "0190f0d4-9300-7000-9000-000000000002", name: "Nordhafen Handel (demo)", as: EXTERNAL_USER_IDS.forwarderDe },
] as const;

function notInvited(): never {
  return fail(403, "No portal access", "This account has no portal access.", { code: "portal_not_invited" });
}

/** The account a scenario answers as, and the workspace it is in (`null` = the demo workspace). */
function resolveViewer(): { id: string; workspace: string | null } {
  const id = viewerOverride ?? viewerFromCookie() ?? PORTAL_DEMO_VIEWERS.forwarder;
  if (id === PORTAL_MOCK_SCENARIOS.notInvited) return notInvited();
  if (id !== PORTAL_MOCK_SCENARIOS.severalWorkspaces) return { id, workspace: null };
  const chosen = readPortalWorkspace();
  if (!chosen)
    return fail(409, "Choose a company", "You are invited by more than one company. Choose one.", {
      code: "portal_workspace_required",
      workspaces: PORTAL_MOCK_WORKSPACES.map((w) => ({ id: w.id, name: w.name })),
    });
  const ws = PORTAL_MOCK_WORKSPACES.find((w) => w.id === chosen);
  return ws ? { id: ws.as, workspace: ws.name } : notInvited();
}

/** The outside person behind the current portal session, with the session checks the API makes. */
function viewer(): ExternalUser {
  const { id } = resolveViewer();
  const u = db.users.find((x) => x.id === id);
  if (!u) return notInvited();
  // Removed or paused: the API answers the same for both (backend PortalSessionService).
  if (u.archived_at || u.status === "suspended") return fail(403, "Access paused", "Your access is paused. Contact the company that invited you.", { code: "portal_access_suspended" });
  return u;
}

function touchViewer(u: ExternalUser): void {
  db.users = db.users.map((x) => (x.id === u.id ? { ...x, status: x.status === "invited" ? "active" : x.status, invite_expires_at: x.status === "invited" ? null : x.invite_expires_at, last_seen_at: nowIso() } : x));
}

const ROLE_FIELD: Record<Exclude<ExternalUserKind, "supplier">, "forwarder" | "cha" | "buyer"> = { forwarder: "forwarder", cha: "cha", buyer: "buyer" };

function sharedShipments(u: ExternalUser): WorldShipment[] {
  if (u.kind === "supplier") return [];
  const key = KEY_OF(u.party_id);
  const field = ROLE_FIELD[u.kind];
  return SHIPMENTS.filter((s) => (u.access.mode === "selected" ? u.access.shipment_ids.includes(s.id) : !!key && s[field] === key));
}

/** A shipment the viewer may see; anything else is 404 (never reveal it exists). */
function sharedShipment(u: ExternalUser, id: string): WorldShipment {
  return sharedShipments(u).find((s) => s.id === id) ?? notFound("Shipment");
}

function visibleDocsFor(u: ExternalUser, s: WorldShipment) {
  return shipmentDocuments(s.id).filter((d) => FINAL_STATUSES.has(d.status) && (u.kind !== "forwarder" || !d.commercial));
}

function milestonesFor(s: WorldShipment, kind: ExternalUserKind): PortalMilestone[] {
  const all = shipmentMilestones(s.id);
  // Buyers see the public journey; partners see the operational steps too (not money).
  const allowed = kind === "buyer" ? PUBLIC_MILESTONES : MILESTONE_ORDER.filter((c) => c !== "DOCS_TO_BANK" && c !== "PAYMENT_RECEIVED");
  return all.filter((m) => allowed.includes(m.code)).map(({ code, planned_at, actual_at, location, recorded_by, note }) => ({ code, planned_at, actual_at, location, recorded_by, note }));
}

function requestsFor(u: ExternalUser, s: WorldShipment): UploadRequest[] {
  return REQUESTED_UPLOADS[u.kind].map((r) => {
    const mine = db.uploads.filter((x) => x.shipment_id === s.id && x.kind === r.kind && x.uploaded_by_company === u.party_name);
    const state = mine.some((x) => x.status === "accepted") ? "done" : mine.some((x) => x.status === "received_pending_review") ? "pending_review" : "open";
    const due = r.daysBeforeEtd === null ? null : new Date(new Date(`${s.etd}T00:00:00Z`).getTime() - r.daysBeforeEtd * DAY).toISOString().slice(0, 10);
    return { kind: r.kind, due, state };
  });
}

function shipmentRow(u: ExternalUser, s: WorldShipment): PortalShipment {
  const ms = milestonesFor(s, u.kind);
  const latest = [...ms].filter((m) => m.actual_at).sort((a, b) => (b.actual_at ?? "").localeCompare(a.actual_at ?? ""))[0];
  return {
    id: s.id,
    ref: s.ref,
    buyer_po_ref: u.kind === "buyer" ? s.buyer_po_ref : null,
    mode: s.mode,
    origin: s.origin,
    destination: s.destination,
    etd: s.etd,
    eta: s.eta,
    atd: s.atd,
    ata: s.ata,
    phase: s.phase,
    carrier: s.carrier,
    vessel: s.vessel,
    voyage: s.voyage,
    latest_milestone: latest ? { code: latest.code, actual_at: latest.actual_at as string } : null,
    open_requests: requestsFor(u, s).filter((r) => r.state === "open").length,
    pending_uploads: db.uploads.filter((x) => x.shipment_id === s.id && x.uploaded_by_company === u.party_name && x.status === "received_pending_review").length,
  };
}

/* ================= workspace: outside accounts ================= */

export function listExternalUsers(filters: ExternalUserFilters = {}, opts: { cursor?: string | null; limit?: number } = {}): Page<ExternalUser> {
  need("members:manage", "Only owners and admins manage outside access.");
  const rows = db.users
    .filter((u) => filters.include_archived || !u.archived_at)
    .filter((u) => !filters.kind || u.kind === filters.kind)
    .filter((u) => !filters.status || u.status === filters.status)
    .filter((u) => !filters.party_id || u.party_id === filters.party_id)
    .filter((u) => textMatches(filters.q, u.name, u.email, u.party_name))
    .map(withCounts)
    .sort((a, b) => a.party_name.localeCompare(b.party_name) || a.name.localeCompare(b.name));
  return pageOf(rows, opts.cursor, opts.limit);
}

export function getExternalUser(id: string): ExternalUser {
  need("members:manage", "Only owners and admins manage outside access.");
  return withCounts(db.users.find((u) => u.id === id) ?? notFound("Outside account"));
}

function userInvalid(issues: { field: string; code: keyof typeof EXTERNAL_USER_ISSUE_TEXT }[]): never {
  return invalid(issues.map((i) => ({ field: i.field, code: i.code, msg: EXTERNAL_USER_ISSUE_TEXT[i.code] })));
}

export function createExternalUser(body: ExternalUserCreate, key?: string): ExternalUser {
  need("members:manage", "Only owners and admins manage outside access.");
  return db.idem.run(key, () => {
    const party = body.party_id ? partyById(body.party_id) : undefined;
    const issues = validateWith(body, party?.role);
    if (issues.length) userInvalid(issues);
    const email = body.email.trim().toLowerCase();
    if (db.users.some((u) => !u.archived_at && u.email.toLowerCase() === email)) refuse("duplicate_email", "Someone with this email already has access.");
    const actor = actingAs();
    const now = nowIso();
    const row: ExternalUser = {
      id: newId(),
      email,
      name: body.name.trim(),
      kind: body.kind,
      party_id: party!.id,
      party_name: party!.name,
      party_country: party!.country,
      access: body.access,
      language: body.language ?? "en",
      status: "invited",
      invited_at: now,
      invited_by_name: actor.name,
      invite_expires_at: fromNow(7 * DAY),
      last_seen_at: null,
      pending_uploads: 0,
      version: 1,
      archived_at: null,
      created_at: now,
      updated_at: now,
    };
    db.users = [row, ...db.users];
    emit("external_user.invited", "external_user", row.id, { party_id: row.party_id });
    return row;
  });
}

function validateWith(body: Partial<ExternalUserCreate>, partyRole: string | undefined) {
  // An unknown party has no roles, so it fails the role check as well as "party required".
  return validateExternalUser(body, partyRole ? [partyRole] : body.party_id ? [] : undefined);
}

export function updateExternalUser(id: string, body: ExternalUserUpdate, ifMatch?: string): ExternalUser {
  need("members:manage", "Only owners and admins manage outside access.");
  const u = db.users.find((x) => x.id === id) ?? notFound("Outside account");
  checkVersion(u, ifMatch);
  if (u.archived_at) archivedRefusal("account");
  if (body.status === "active" && u.status === "invited") invalid([{ field: "status", code: "status_invalid", msg: "The person activates the account by accepting the invitation." }]);
  const next = { ...u, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) } as ExternalUser;
  const issues = validateExternalUser({ ...next, party_id: next.party_id }, [partyById(next.party_id)?.role ?? ""]);
  if (issues.length) userInvalid(issues);
  const saved = { ...next, version: u.version + 1, updated_at: nowIso() };
  db.users = db.users.map((x) => (x.id === id ? saved : x));
  emit(body.status === "suspended" ? "external_user.suspended" : "external_user.updated", "external_user", id, { party_id: u.party_id });
  return withCounts(saved);
}

export function archiveExternalUser(id: string, ifMatch?: string): void {
  need("members:manage", "Only owners and admins manage outside access.");
  const u = db.users.find((x) => x.id === id) ?? notFound("Outside account");
  checkVersion(u, ifMatch);
  if (u.archived_at) return;
  const pending = db.uploads.filter((x) => x.status === "received_pending_review" && x.uploaded_by_name === u.name && x.uploaded_by_company === u.party_name);
  if (pending.length) {
    const deps: Dependent[] = [{ subject_type: "portal_upload", label: "Uploads waiting for review", count: pending.length, refs: pending.map((p) => `${p.record_ref} · ${p.file_name}`) }];
    hasDependents("Review their uploads before removing their access.", deps);
  }
  db.users = db.users.map((x) => (x.id === id ? { ...x, archived_at: nowIso(), version: x.version + 1, updated_at: nowIso() } : x));
  emit("external_user.archived", "external_user", id, { party_id: u.party_id });
}

export function resendInvite(id: string): ExternalUser {
  need("members:manage", "Only owners and admins manage outside access.");
  const u = db.users.find((x) => x.id === id) ?? notFound("Outside account");
  if (u.archived_at) archivedRefusal("account");
  if (u.status !== "invited") refuse("not_invited", "This person already accepted the invitation.");
  const next = { ...u, invite_expires_at: fromNow(7 * DAY), invited_at: nowIso(), version: u.version + 1, updated_at: nowIso() };
  db.users = db.users.map((x) => (x.id === id ? next : x));
  emit("external_user.invited", "external_user", id, { party_id: u.party_id });
  return withCounts(next);
}

/* ================= workspace: review uploads ================= */

export function listUploads(filters: UploadReviewFilters = {}, opts: { cursor?: string | null; limit?: number } = {}): Page<PortalUpload> {
  need("trade:read");
  const user = filters.external_user_id ? db.users.find((u) => u.id === filters.external_user_id) : null;
  const rows = db.uploads
    .filter((u) => !filters.status || u.status === filters.status)
    .filter((u) => !filters.shipment_id || u.shipment_id === filters.shipment_id)
    .filter((u) => !user || (u.uploaded_by_name === user.name && u.uploaded_by_company === user.party_name))
    .sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at));
  return pageOf(rows, opts.cursor, opts.limit);
}

export function reviewUpload(id: string, body: UploadReviewInput): PortalUpload {
  need("documents:write", "Your role can't review documents.");
  const up = db.uploads.find((u) => u.id === id) ?? notFound("Upload");
  if (up.status !== "received_pending_review") refuse("already_reviewed", "Someone already reviewed this upload.");
  if (body.decision === "reject" && (body.note ?? "").trim().length < 10) invalid([{ field: "note", code: "reason_required", msg: "Tell them what to fix, in at least 10 characters." }]);
  const actor = actingAs();
  const next: PortalUpload = { ...up, status: body.decision === "accept" ? "accepted" : "rejected", review_note: body.note?.trim() || null, reviewed_at: nowIso(), reviewed_by_name: actor.name };
  db.uploads = db.uploads.map((u) => (u.id === id ? next : u));
  if (body.decision === "accept" && up.shipment_id) {
    addShipmentDocument({ id: newId(), shipment_id: up.shipment_id, type_code: up.kind, type_label: up.file_name.replace(/\.[a-z]+$/i, ""), number: null, category: up.kind === "checklist" || up.kind === "shipping_bill" ? "customs" : "transport", status: "in_review", commercial: false, issued_on: null, pages: 1, size_bytes: up.size_bytes, file_name: up.file_name });
  }
  if (up.purchase_order_id && up.kind === "coa") patchPo(up.purchase_order_id, (p) => ({ ...p, coa_uploaded: body.decision === "accept" ? true : p.uploads.some((x) => x.id !== id && x.kind === "coa" && x.status !== "rejected") }));
  emit(`portal_upload.${next.status}`, up.shipment_id ? "shipment" : "purchase_order", up.shipment_id ?? up.purchase_order_id ?? id, { upload_id: id });
  return next;
}

/* ================= the outside person ================= */

export function portalMe(): PortalSession {
  const u = viewer();
  touchViewer(u);
  return {
    user: { id: u.id, name: u.name, email: u.email, kind: u.kind, language: u.language },
    party: { id: u.party_id, name: u.party_name, country: u.party_country },
    workspace: { name: resolveViewer().workspace ?? WORKSPACE.name, country: WORKSPACE.country, logo_url: WORKSPACE.logo_url },
    capabilities: CAPABILITIES[u.kind],
  };
}

export function listPortalShipments(filters: PortalShipmentFilters = {}, opts: { cursor?: string | null; limit?: number } = {}): Page<PortalShipment> {
  const u = viewer();
  if (!CAPABILITIES[u.kind].shipments) fail(403, "Not available", "Shipments aren't part of your portal.", { code: "portal_not_available" });
  const rows = sharedShipments(u)
    .filter((s) => !filters.phase || s.phase === filters.phase)
    .filter((s) => textMatches(filters.q, s.ref, s.buyer_po_ref, s.destination.name, s.vessel))
    .map((s) => shipmentRow(u, s))
    .sort((a, b) => (b.etd ?? "").localeCompare(a.etd ?? ""));
  return pageOf(rows, opts.cursor, opts.limit);
}

export function getPortalShipment(id: string): PortalShipmentDetail {
  const u = viewer();
  const s = sharedShipment(u, id);
  return {
    ...shipmentRow(u, s),
    goods: s.goods,
    containers: s.containers,
    milestones: milestonesFor(s, u.kind),
    documents: visibleDocsFor(u, s).map((d) => ({ id: d.id, type_label: d.type_label, number: d.number, category: d.category, issued_on: d.issued_on, size_bytes: d.size_bytes })),
    uploads: db.uploads.filter((x) => x.shipment_id === s.id && x.uploaded_by_company === u.party_name).sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at)),
    requests: requestsFor(u, s),
  };
}

function makeUpload(u: ExternalUser, body: PortalUploadInput, target: { shipment_id: string | null; purchase_order_id: string | null; ref: string }): PortalUpload {
  const issues = uploadIssues(u.kind, { kind: body.kind, file: body.file });
  if (issues.length) invalid(issues.map((i) => ({ field: i.field, code: i.code, msg: UPLOAD_ISSUE_TEXT[i.code] })));
  return {
    id: newId(),
    shipment_id: target.shipment_id,
    purchase_order_id: target.purchase_order_id,
    record_ref: target.ref,
    kind: body.kind,
    file_name: body.file.name,
    size_bytes: body.file.size,
    content_type: body.file.type || "application/octet-stream",
    note: body.note?.trim() || null,
    status: "received_pending_review",
    review_note: null,
    uploaded_by_name: u.name,
    uploaded_by_company: u.party_name,
    uploaded_at: nowIso(),
    reviewed_at: null,
    reviewed_by_name: null,
  };
}

export function uploadShipmentDocument(id: string, body: PortalUploadInput, key?: string): PortalUpload {
  const u = viewer();
  return db.idem.run(key, () => {
    const s = sharedShipment(u, id);
    if (s.phase === "closed") refuse("shipment_closed", "This shipment is closed.");
    const up = makeUpload(u, body, { shipment_id: s.id, purchase_order_id: null, ref: s.ref });
    db.uploads = [up, ...db.uploads];
    emit("portal_upload.received", "shipment", s.id, { upload_id: up.id, kind: up.kind, company: u.party_name });
    return up;
  });
}

export function recordMilestone(id: string, body: MilestoneInput, key?: string): PortalMilestone[] {
  const u = viewer();
  return db.idem.run(key, () => {
    const s = sharedShipment(u, id);
    if (s.phase === "closed") refuse("shipment_closed", "This shipment is closed.");
    const existing = milestonesFor(s, u.kind);
    const issues = milestoneIssues(u.kind, body, existing);
    if (issues.length) invalid(issues.map((i) => ({ field: i.field, code: i.code, msg: MILESTONE_ISSUE_TEXT[i.code] })));
    const all = shipmentMilestones(s.id);
    const entry = { code: body.code, actual_at: new Date(body.actual_at).toISOString(), location: body.location?.trim() || null, recorded_by: u.party_name, note: body.note?.trim() || null };
    const has = all.some((m) => m.code === body.code);
    const next = has ? all.map((m) => (m.code === body.code ? { ...m, ...entry, location: entry.location ?? m.location } : m)) : [...all, { ...entry, planned_at: null }];
    next.sort((a, b) => MILESTONE_ORDER.indexOf(a.code) - MILESTONE_ORDER.indexOf(b.code));
    setShipmentMilestones(s.id, next);
    emit("shipment.milestone_recorded", "shipment", s.id, { code: body.code, source: "portal", company: u.party_name });
    return milestonesFor(s, u.kind);
  });
}

export function listPortalOrders(opts: { cursor?: string | null; limit?: number } = {}): Page<PortalOrder> {
  const u = viewer();
  if (!CAPABILITIES[u.kind].orders) fail(403, "Not available", "Orders aren't part of your portal.", { code: "portal_not_available" });
  return pageOf([...(db.orders[u.party_id] ?? [])].sort((a, b) => b.order_date.localeCompare(a.order_date)), opts.cursor, opts.limit);
}

export function listPortalInvoices(opts: { cursor?: string | null; limit?: number } = {}): Page<PortalInvoice> {
  const u = viewer();
  if (!CAPABILITIES[u.kind].invoices) fail(403, "Not available", "Invoices aren't part of your portal.", { code: "portal_not_available" });
  const today = todayIso();
  const rows = (db.invoices[u.party_id] ?? []).map((i) => ({ ...i, ...invoiceState(i, today) })).sort((a, b) => b.issued_on.localeCompare(a.issued_on));
  return pageOf(rows, opts.cursor, opts.limit);
}

function myPos(u: ExternalUser): PortalPurchaseOrder[] {
  if (!CAPABILITIES[u.kind].purchase_orders) fail(403, "Not available", "Purchase orders aren't part of your portal.", { code: "portal_not_available" });
  const all = db.pos[u.party_id] ?? [];
  return u.access.mode === "selected" ? all.filter((p) => u.access.purchase_order_ids.includes(p.id)) : all;
}

function withUploads(p: PortalPurchaseOrder): PortalPurchaseOrder {
  return { ...p, uploads: db.uploads.filter((x) => x.purchase_order_id === p.id).sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at)) };
}

function myPo(u: ExternalUser, id: string): PortalPurchaseOrder {
  return myPos(u).find((p) => p.id === id) ?? notFound("Purchase order");
}

function patchPo(id: string, fn: (p: PortalPurchaseOrder) => PortalPurchaseOrder): PortalPurchaseOrder | null {
  let out: PortalPurchaseOrder | null = null;
  for (const [party, list] of Object.entries(db.pos)) {
    if (list.some((p) => p.id === id)) {
      db.pos = { ...db.pos, [party]: list.map((p) => (p.id === id ? (out = fn(withUploads(p))) : p)) };
    }
  }
  return out;
}

export function listPortalPurchaseOrders(opts: { cursor?: string | null; limit?: number } = {}): Page<PortalPurchaseOrder> {
  const u = viewer();
  const order: Record<string, number> = { sent: 0, acknowledged: 1, cargo_ready: 2, shipped: 3, declined: 4, closed: 5 };
  return pageOf(myPos(u).map(withUploads).sort((a, b) => order[a.status] - order[b.status] || a.required_by.localeCompare(b.required_by)), opts.cursor, opts.limit);
}

export function getPortalPurchaseOrder(id: string): PortalPurchaseOrder {
  const u = viewer();
  return withUploads(myPo(u, id));
}

export function acknowledgePurchaseOrder(id: string, body: AcknowledgeInput, ifMatch?: string): PortalPurchaseOrder {
  const u = viewer();
  const p = myPo(u, id);
  checkVersion(p, ifMatch);
  const issues = acknowledgeIssues(p, body, todayIso());
  if (issues.some((i) => i.code === "not_open")) refuse("not_open", PO_ISSUE_TEXT.not_open);
  if (issues.length) invalid(issues.map((i) => ({ field: i.field, code: i.code, msg: PO_ISSUE_TEXT[i.code] })));
  const next = patchPo(id, (x) =>
    body.decision === "accept"
      ? { ...x, status: "acknowledged", promised_date: body.promised_date, promised_late: isLatePromise(x.required_by, body.promised_date), acknowledged_at: nowIso(), version: x.version + 1 }
      : { ...x, status: "declined", decline_reason: body.reason.trim(), acknowledged_at: nowIso(), version: x.version + 1 },
  )!;
  emit(`purchase_order.${body.decision === "accept" ? "acknowledged" : "declined"}`, "purchase_order", id, { source: "portal", company: u.party_name });
  return withUploads(next);
}

export function reportCargoReady(id: string, body: CargoReadyInput, ifMatch?: string): PortalPurchaseOrder {
  const u = viewer();
  const p = withUploads(myPo(u, id));
  checkVersion(p, ifMatch);
  const issues = cargoReadyIssues(p, body, todayIso());
  const state = issues.find((i) => i.code === "not_acknowledged" || i.code === "coa_required");
  if (state) refuse(state.code, PO_ISSUE_TEXT[state.code]);
  if (issues.length) invalid(issues.map((i) => ({ field: i.field, code: i.code, msg: PO_ISSUE_TEXT[i.code] })));
  const next = patchPo(id, (x) => ({ ...x, status: "cargo_ready", cargo_ready_on: body.ready_on, packages: body.packages ?? x.packages, gross_weight_kg: body.gross_weight_kg ?? x.gross_weight_kg, version: x.version + 1 }))!;
  emit("purchase_order.cargo_ready", "purchase_order", id, { source: "portal", company: u.party_name, ready_on: body.ready_on });
  return withUploads(next);
}

export function uploadPurchaseOrderDocument(id: string, body: PortalUploadInput, key?: string): PortalUpload {
  const u = viewer();
  return db.idem.run(key, () => {
    const p = myPo(u, id);
    if (p.status === "sent" || p.status === "declined" || p.status === "closed") refuse("po_not_open", "Upload documents once you have accepted the order.");
    const up = makeUpload(u, body, { shipment_id: null, purchase_order_id: p.id, ref: p.ref });
    db.uploads = [up, ...db.uploads];
    if (up.kind === "coa") patchPo(id, (x) => ({ ...x, coa_uploaded: true }));
    emit("portal_upload.received", "purchase_order", p.id, { upload_id: up.id, kind: up.kind, company: u.party_name });
    return up;
  });
}
