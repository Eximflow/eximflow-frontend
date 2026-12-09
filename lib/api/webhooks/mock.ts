/**
 * Mock adapter for outbound webhooks (SET-20, ADR 0147): synthetic subscriptions for Meridian (URLs on
 * example.com), the backend's rules (permission, If-Match on edits, role within the creator's access, events the
 * role can read, archived/disabled guards, rotation overlap) and a delivery log with payloads and attempts. Secrets
 * are made fresh on create and rotate, returned once and never kept: the table stores only `secret_hint`, like the
 * server's read model. Subscriptions and deliveries need `integrations:manage`, reads included (backend
 * `webhook_subscriptions.py`); the event catalogue is `tenant:read`.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { DAY, HOUR, MIN } from "@/lib/api/core/mock";
import { customRolesTable } from "@/lib/api/roles/mock";
import { permissionsFor, ROLE_LABELS, type Permission, type Role } from "@/lib/api/roles/logic";
import { act, audit, checkIfMatch, fixtureId, invalidField, mockActor, mockTable, mockUuid, nowIso, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { WebhooksApi } from "./api";
import { MAX_DESCRIPTION_LENGTH, MAX_EVENT_TYPES, MAX_OVERLAP_HOURS, MAX_SUBSCRIPTIONS, urlProblem, type RoleRef, type Webhook, type WebhookAttempt, type WebhookDelivery, type WebhookDeliveryDetail, type WebhookDeliveryStatus, type WebhookEventType, type WebhookSecret, type WebhookTrigger } from "./logic";

const SUB = 52;
const DEL = 53;
const WORKSPACE_ID = fixtureId(2, 1);
const SCHEMA_VERSION = "2026-12-04";
const TEST_EVENT = "webhook.test";

const obj = (type: string, path: string, n = 1) => ({ type, id: fixtureId(90, n), url: `/api/v1/${path}/${fixtureId(90, n)}` });

/** The backend's catalogue (app/core/webhook_events.py, copy.WEBHOOK_EVENT_LABELS); the screen reads it from `list_webhook_events`. */
const EVENTS: WebhookEventType[] = [
  { key: "shipment.created", label: "A shipment was created", requires: "trade:read", sample: { object: obj("shipment", "shipments"), ref: "SHP-2026-0042", trade_direction: "export" } },
  { key: "shipment.track_changed", label: "A shipment's status or one of its tracks changed", requires: "trade:read", sample: { object: obj("shipment", "shipments"), track: "customs", from: "filed", to: "cleared", reason: null } },
  { key: "document.finalized", label: "A document was finalised or issued", requires: "trade:read", sample: { object: obj("document", "documents", 2), document_type_code: "commercial_invoice", doc_number: "CI-2026-0107", shipment_id: fixtureId(90, 1) } },
  { key: "invoice.finalized", label: "An invoice was finalised (issued)", requires: "finance:read", sample: { object: obj("invoice", "invoices", 3), ref: "INV-2026-0088" } },
  { key: "payment.received", label: "A payment received was recorded", requires: "finance:read", sample: { object: obj("payment", "payments", 4), source: "bank_feed" } },
  { key: "approval.decided", label: "An approval was approved or rejected", requires: "trade:read", sample: { object: obj("approval", "approvals", 5), action_type: "send_email", automation: null, status: "approved", decision: "approved" } },
  { key: "goods_receipt.posted", label: "Goods were received against a purchase order", requires: "trade:read", sample: { object: obj("goods_receipt", "goods-receipts", 6), ref: "GRN-2026-0019", purchase_order_id: fixtureId(90, 7), lines: 3 } },
  { key: "party.created", label: "A party was created", requires: "master:read", sample: { object: obj("party", "parties", 8), legal_name: "Harbourline Trading GmbH", roles: ["customer"] } },
  { key: "party.updated", label: "A party was changed", requires: "master:read", sample: { object: obj("party", "parties", 8), fields: ["address", "contacts"] } },
  { key: "quotation.created", label: "A quotation was created", requires: "trade:read", sample: { object: obj("quotation", "quotations", 9), ref: "QT-2026-0231", revision: 1 } },
  { key: "sales_order.created", label: "A sales order was created", requires: "trade:read", sample: { object: obj("sales_order", "sales-orders", 10), ref: "SO-2026-0077" } },
  { key: "payment_out.created", label: "A payment to a supplier was created", requires: "finance:read", sample: { object: obj("outgoing_payment", "outgoing-payments", 11), ref: "PAY-2026-0012", status: "draft" } },
  { key: "sample.dispatched", label: "A sample was dispatched", requires: "trade:read", sample: { object: obj("sample", "samples", 12), courier: "Example Express", tracking_number: "EX123456789", dispatched_on: "2026-12-01", feedback_due_on: "2026-12-15" } },
];
const EVENT_KEYS = new Map(EVENTS.map((e) => [e.key, e]));

/** A subscription as stored: the read model plus the actor's role choice. The secret itself is never kept. */
type Row = Webhook;

const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function newSecret(): string {
  const bytes = new Uint8Array(43);
  crypto.getRandomValues(bytes);
  return `whsec_${Array.from(bytes, (b) => B64[b % B64.length]).join("")}=`;
}
const hintOf = (secret: string) => `whsec_…${secret.slice(-4)}`;

function fixedRef(role: Role): RoleRef {
  return { role, custom_role_id: null, label: ROLE_LABELS[role] };
}
function customRef(id: string): RoleRef {
  const r = customRolesTable.maybe(id);
  return { role: null, custom_role_id: id, label: r?.label ?? "" };
}

function row(n: number, url: string, events: string[], actsAs: RoleRef, extra: Partial<Row> = {}): Row {
  return {
    id: fixtureId(SUB, n),
    url,
    description: null,
    event_types: [...events].sort(),
    acts_as: actsAs,
    status: "active",
    disabled_reason: null,
    disabled_at: null,
    consecutive_failures: 0,
    failing_since: null,
    last_success_at: null,
    last_failure_at: null,
    secret_hint: `whsec_…${String(n).padStart(4, "a")}`,
    previous_secret_expires_at: null,
    archived_at: null,
    version: 1,
    created_at: at(-60 * DAY),
    updated_at: at(-60 * DAY),
    ...extra,
  };
}

/** Meridian's subscriptions: an ERP feed mid-rotation, a finance feed that auto-disabled, one off by hand, a custom-role one and an archived one. */
function fixtures(): Row[] {
  return [
    row(1, "https://hooks.example.com/eximflow", ["shipment.created", "shipment.track_changed", "document.finalized"], fixedRef("operations"), {
      description: "ERP shipment sync",
      last_success_at: at(-12 * MIN),
      last_failure_at: at(-3 * HOUR),
      secret_hint: "whsec_…a41c",
      previous_secret_expires_at: at(10 * HOUR),
      version: 3,
      created_at: at(-90 * DAY),
      updated_at: at(-14 * HOUR),
    }),
    row(2, "https://erp.example.com/webhooks/eximflow", ["invoice.finalized", "payment.received"], fixedRef("finance"), {
      description: "Accounts receivable",
      status: "disabled",
      disabled_reason: "failing",
      disabled_at: at(-2 * HOUR),
      consecutive_failures: 20,
      failing_since: at(-26 * HOUR),
      last_success_at: at(-27 * HOUR),
      last_failure_at: at(-2 * HOUR),
      secret_hint: "whsec_…7d02",
      version: 2,
      created_at: at(-120 * DAY),
    }),
    row(3, "https://crm.example.com/hooks/parties", ["party.created", "party.updated"], fixedRef("viewer"), {
      status: "disabled",
      disabled_reason: "manual",
      disabled_at: at(-5 * DAY),
      last_success_at: at(-6 * DAY),
      secret_hint: "whsec_…19be",
      version: 2,
      created_at: at(-200 * DAY),
    }),
    row(4, "https://docs.example.com/inbound/eximflow", ["document.finalized"], customRef(fixtureId(6, 1)), { description: "Documentation desk archive", secret_hint: "whsec_…c3f9", created_at: at(-3 * DAY) }),
    row(5, "https://old.example.com/hook", ["quotation.created"], fixedRef("sales"), { archived_at: at(-30 * DAY), secret_hint: "whsec_…0e5d", version: 2, created_at: at(-300 * DAY) }),
  ];
}

export const webhooksTable = mockTable(fixtures, "Webhook subscription");

function envelope(id: string, type: string, createdAt: string, data: Record<string, unknown>) {
  return { id, type, created_at: createdAt, workspace_id: WORKSPACE_ID, schema_version: SCHEMA_VERSION, data };
}

function attempt(no: number, createdAt: string, status: number | null, error: string | null = null): WebhookAttempt {
  const ok = status !== null && status >= 200 && status < 300;
  return { attempt_no: no, created_at: createdAt, succeeded: ok, status_code: status, duration_ms: status === null ? 10_000 : 180 + no * 7, error: ok ? null : error ?? `HTTP ${status}`, response_excerpt: ok ? '{"ok":true}' : status === 502 ? "Bad Gateway" : null };
}

function delivery(n: number, sub: number, eventType: string, ageMs: number, status: WebhookDeliveryStatus, attempts: WebhookAttempt[], extra: Partial<WebhookDeliveryDetail> = {}): WebhookDeliveryDetail {
  const created = at(-ageMs);
  const last = attempts[attempts.length - 1];
  const eventId = fixtureId(54, n);
  return {
    id: fixtureId(DEL, n),
    subscription_id: fixtureId(SUB, sub),
    event_id: eventId,
    event_type: eventType,
    source: "event",
    status,
    attempts: attempts.length,
    next_attempt_at: null,
    last_attempt_at: last?.created_at ?? null,
    last_status_code: last?.status_code ?? null,
    last_error: last && !last.succeeded ? last.error : null,
    delivered_at: status === "succeeded" ? last?.created_at ?? null : null,
    redelivery_of_id: null,
    created_at: created,
    payload: envelope(eventId, eventType, created, (EVENT_KEYS.get(eventType)?.sample as Record<string, unknown>) ?? {}),
    attempt_log: attempts,
    ...extra,
  };
}

const ERP_EVENTS = ["shipment.track_changed", "shipment.created", "document.finalized"];

function deliveryFixtures(): WebhookDeliveryDetail[] {
  const out: WebhookDeliveryDetail[] = [];
  // ERP feed: a pending and a retrying delivery, one failed (3 attempts, last 502), then 57 successes (more than a page).
  out.push(delivery(1, 1, "shipment.created", 1 * MIN, "pending", []));
  out.push(delivery(2, 1, "shipment.track_changed", 20 * MIN, "retrying", [attempt(1, at(-20 * MIN), 503, "HTTP 503"), attempt(2, at(-19 * MIN), 503, "HTTP 503")], { next_attempt_at: at(4 * MIN) }));
  out.push(delivery(3, 1, "shipment.track_changed", 3 * HOUR + 10 * MIN, "failed", [attempt(1, at(-3 * HOUR - 10 * MIN), 502), attempt(2, at(-3 * HOUR - 9 * MIN), 502), attempt(3, at(-3 * HOUR), 502)]));
  for (let i = 0; i < 57; i++) {
    const age = (i * 41 + 12) * MIN + 4 * HOUR;
    out.push(delivery(10 + i, 1, ERP_EVENTS[i % ERP_EVENTS.length], age, "succeeded", [attempt(1, at(-age + 1000), 200)]));
  }
  // Finance feed: failed deliveries that led to the automatic disable, and the queued ones cancelled with it.
  for (let i = 0; i < 4; i++) {
    const age = 2 * HOUR + i * 6 * HOUR;
    out.push(delivery(100 + i, 2, i % 2 ? "payment.received" : "invoice.finalized", age, "failed", [attempt(1, at(-age), null, "Timed out after 10 s"), attempt(2, at(-age + 30_000), 502), attempt(3, at(-age + 90_000), 502)]));
  }
  out.push(delivery(110, 2, "invoice.finalized", 90 * MIN, "cancelled", []));
  // CRM: older successes.
  out.push(delivery(120, 3, "party.updated", 6 * DAY, "succeeded", [attempt(1, at(-6 * DAY), 204)]));
  return out;
}

export const deliveriesTable = mockTable(deliveryFixtures, "Webhook delivery");

function listRead(d: WebhookDeliveryDetail): WebhookDelivery {
  const rest: Partial<WebhookDeliveryDetail> = { ...d };
  delete rest.payload;
  delete rest.attempt_log;
  return rest as WebhookDelivery;
}

/* ---------------------------------------------------------------- rules */

function rolePermissions(ref: Pick<RoleRef, "role" | "custom_role_id">): ReadonlySet<Permission> {
  if (ref.custom_role_id) return new Set(customRolesTable.find(ref.custom_role_id).permissions);
  return permissionsFor(ref.role ?? "viewer");
}

function checkUrl(url: string | null | undefined): string {
  const v = (url ?? "").trim();
  const p = urlProblem(v);
  if (p === "credentials") throw invalidField("url", "Don't put a user name or password in the address.", "webhook_url_credentials");
  if (p === "too_long" || p === "required") throw invalidField("url", "That isn't a valid web address.", "webhook_url_invalid");
  if (p) throw invalidField("url", "Use an https:// address.", "webhook_url_scheme");
  const host = new URL(v).hostname;
  if (host === "localhost" || host.endsWith(".internal") || /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host)) throw invalidField("url", "The address must be on the public internet.", "webhook_url_private");
  return v;
}

function checkEvents(events: readonly string[] | null | undefined): string[] {
  if (!events?.length) throw invalidField("event_types", "Pick at least one event.");
  if (events.length > MAX_EVENT_TYPES) throw invalidField("event_types", `Pick at most ${MAX_EVENT_TYPES} events.`);
  const bad = events.find((e) => !EVENT_KEYS.has(e));
  if (bad) throw invalidField("event_types", `${bad.slice(0, 60)} isn't an event we send. See GET /webhook-events.`, "unknown_event");
  return [...new Set(events)].sort();
}

function checkDescription(d: string | null | undefined): string | null {
  if (d == null) return null;
  if (d.length > MAX_DESCRIPTION_LENGTH) throw invalidField("description", `Use at most ${MAX_DESCRIPTION_LENGTH} characters.`);
  return d.trim() || null;
}

function roleRefOf(body: { role?: Role | null; custom_role_id?: string | null }, fallback: RoleRef): RoleRef {
  if (body.role) {
    if (body.role === "owner") throw invalidField("role", "A subscription can't act as an owner; pick another role.", "webhook_role_owner");
    return fixedRef(body.role);
  }
  if (body.custom_role_id) {
    const r = customRolesTable.maybe(body.custom_role_id);
    if (!r) throw invalidField("custom_role_id", "Role not found.", "role_not_found");
    if (r.archived_at) throw problem(409, "This role is archived.", { code: "role_archived" });
    return customRef(r.id);
  }
  return fallback;
}

/** The backend's `_check_access`: the role isn't wider than the person, and can read every event. */
function checkAccess(ref: RoleRef, events: readonly string[]): void {
  const perms = rolePermissions(ref);
  const mine = permissionsFor(mockActor().role);
  if ([...perms].some((p) => !mine.has(p))) throw problem(403, "You can't create or give a role that can do or see more than you.", { code: "role_wider_than_you" });
  const unreadable = events.find((e) => !perms.has(EVENT_KEYS.get(e)!.requires));
  if (unreadable) throw invalidField("event_types", `The subscription's role can't read ${unreadable} events.`, "event_not_readable");
}

function ensureLive(r: Row): void {
  if (r.archived_at) throw problem(409, "This subscription is archived.", { code: "webhook_archived" });
}
function ensureSendable(r: Row): void {
  ensureLive(r);
  if (r.status !== "active") throw problem(409, "This subscription is disabled; enable it first.", { code: "webhook_disabled" });
}

function bump(r: Row, patch: Partial<Row>): Row {
  const next: Row = { ...r, ...patch, version: r.version + 1, updated_at: nowIso() };
  webhooksTable.put(next);
  return next;
}

function enqueue(sub: Row, eventType: string, source: WebhookTrigger, payload: Record<string, unknown>, eventId: string, redeliveryOf: string | null = null): WebhookDelivery {
  const d: WebhookDeliveryDetail = {
    id: mockUuid(),
    subscription_id: sub.id,
    event_id: eventId,
    event_type: eventType,
    source,
    status: "pending",
    attempts: 0,
    next_attempt_at: nowIso(),
    last_attempt_at: null,
    last_status_code: null,
    last_error: null,
    delivered_at: null,
    redelivery_of_id: redeliveryOf,
    created_at: nowIso(),
    payload,
    attempt_log: [],
  };
  deliveriesTable.insert(d);
  return listRead(d);
}

const manage = () => requirePermission("integrations:manage");

export const webhooksMock: WebhooksApi = {
  list: (query = {}) =>
    act(() => {
      manage();
      const rows = webhooksTable
        .all()
        .filter((r) => query.include_archived || !r.archived_at)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return pageOf(rows, query.cursor, query.limit);
    }),
  get: (id) =>
    act(() => {
      manage();
      return webhooksTable.find(id);
    }),
  create: async (body): Promise<WebhookSecret> => {
    const secret = newSecret();
    const sub = await act(() => {
      manage();
      if (webhooksTable.all().filter((r) => !r.archived_at).length >= MAX_SUBSCRIPTIONS) throw problem(409, `A workspace can have at most ${MAX_SUBSCRIPTIONS} webhook subscriptions.`, { code: "webhook_limit" });
      const url = checkUrl(body.url);
      const events = checkEvents(body.event_types);
      const actsAs = roleRefOf(body, fixedRef("viewer"));
      checkAccess(actsAs, events);
      const r: Row = { ...row(0, url, events, actsAs), id: mockUuid(), description: checkDescription(body.description), secret_hint: hintOf(secret), created_at: nowIso(), updated_at: nowIso() };
      webhooksTable.insert(r);
      audit({ subject_type: "webhook_subscription", subject_id: r.id, action: "create", summary: `Added webhook subscription to ${url}` });
      return r;
    });
    // The secret is added outside the table and the audit trail: it exists only in this answer.
    return { ...sub, secret };
  },
  update: (id, body, ifMatch) =>
    act(() => {
      manage();
      const r = webhooksTable.find(id);
      checkIfMatch(r.version, ifMatch);
      ensureLive(r);
      const next: Row = { ...r };
      if (body.url != null) next.url = checkUrl(body.url);
      if (body.description !== undefined) next.description = checkDescription(body.description);
      if (body.event_types != null) next.event_types = checkEvents(body.event_types);
      next.acts_as = roleRefOf(body, r.acts_as);
      checkAccess(next.acts_as, next.event_types);
      const fields = (s: Row) => JSON.stringify([s.url, s.description, s.event_types, s.acts_as.role, s.acts_as.custom_role_id]);
      if (fields(next) === fields(r)) return r;
      const saved = bump(r, next);
      audit({ subject_type: "webhook_subscription", subject_id: r.id, action: "update", summary: `Updated webhook subscription to ${saved.url}` });
      return saved;
    }),
  archive: (id) =>
    act(() => {
      manage();
      const r = webhooksTable.find(id);
      if (r.archived_at) return r;
      const next = bump(r, { archived_at: nowIso() });
      deliveriesTable.update((d) => d.subscription_id === id && (d.status === "pending" || d.status === "retrying"), (d) => ({ ...d, status: "cancelled", next_attempt_at: null }));
      audit({ subject_type: "webhook_subscription", subject_id: id, action: "update", summary: `Archived webhook subscription to ${r.url}` });
      return next;
    }),
  enable: (id) =>
    act(() => {
      manage();
      const r = webhooksTable.find(id);
      ensureLive(r);
      if (r.status === "active") return r;
      const next = bump(r, { status: "active", disabled_reason: null, disabled_at: null, consecutive_failures: 0, failing_since: null });
      audit({ subject_type: "webhook_subscription", subject_id: id, action: "update", summary: `Enabled webhook subscription to ${r.url}` });
      return next;
    }),
  disable: (id) =>
    act(() => {
      manage();
      const r = webhooksTable.find(id);
      ensureLive(r);
      if (r.status === "disabled") return r;
      const next = bump(r, { status: "disabled", disabled_reason: "manual", disabled_at: nowIso() });
      deliveriesTable.update((d) => d.subscription_id === id && (d.status === "pending" || d.status === "retrying"), (d) => ({ ...d, status: "cancelled", next_attempt_at: null }));
      audit({ subject_type: "webhook_subscription", subject_id: id, action: "update", summary: `Disabled webhook subscription to ${r.url}` });
      return next;
    }),
  rotateSecret: async (id, overlapHours): Promise<WebhookSecret> => {
    const secret = newSecret();
    const sub = await act(() => {
      manage();
      const r = webhooksTable.find(id);
      ensureLive(r);
      if (!Number.isInteger(overlapHours) || overlapHours < 0 || overlapHours > MAX_OVERLAP_HOURS) throw invalidField("overlap_hours", `Use a whole number of hours from 0 to ${MAX_OVERLAP_HOURS}.`);
      const next = bump(r, { secret_hint: hintOf(secret), previous_secret_expires_at: overlapHours > 0 ? at(overlapHours * HOUR) : null });
      audit({ subject_type: "webhook_subscription", subject_id: id, action: "update", summary: `Rotated the signing secret of ${r.url}` });
      return next;
    });
    return { ...sub, secret };
  },
  test: (id) =>
    act(() => {
      manage();
      const r = webhooksTable.find(id);
      ensureSendable(r);
      const eventId = mockUuid();
      const d = enqueue(r, TEST_EVENT, "test", envelope(eventId, TEST_EVENT, nowIso(), { object: { type: "webhook_subscription", id: r.id } }), eventId);
      audit({ subject_type: "webhook_subscription", subject_id: id, action: "send", summary: `Queued a test event for ${r.url}` });
      return d;
    }),
  deliveries: (id, query = {}) =>
    act(() => {
      manage();
      webhooksTable.find(id);
      const rows = deliveriesTable
        .all()
        .filter((d) => d.subscription_id === id && (!query.status || d.status === query.status))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(listRead);
      return pageOf(rows, query.cursor, query.limit);
    }),
  delivery: (deliveryId) =>
    act(() => {
      manage();
      return deliveriesTable.find(deliveryId);
    }),
  redeliver: (deliveryId) =>
    act(() => {
      manage();
      const original = deliveriesTable.find(deliveryId);
      const sub = webhooksTable.find(original.subscription_id);
      ensureSendable(sub);
      const d = enqueue(sub, original.event_type, "redelivery", structuredClone(original.payload), original.event_id, original.id);
      audit({ subject_type: "webhook_subscription", subject_id: sub.id, action: "send", summary: `Queued a redelivery of ${original.event_type}` });
      return d;
    }),
  events: () => {
    requirePermission("tenant:read");
    return respond(EVENTS);
  },
};

export function registerWebhookMockOps(): void {
  defineMockOp("list_webhook_subscriptions", ({ query }) => webhooksMock.list(query ?? {}));
  defineMockOp("get_webhook_subscription", ({ path }) => webhooksMock.get(path!.webhook_subscription_id));
  defineMockOp("create_webhook_subscription", ({ body }) => webhooksMock.create(body!));
  defineMockOp("update_webhook_subscription", ({ path, body, ifMatch }) => webhooksMock.update(path!.webhook_subscription_id, body!, ifMatch ?? ""));
  defineMockOp("archive_webhook_subscription", ({ path }) => webhooksMock.archive(path!.webhook_subscription_id));
  defineMockOp("enable_webhook_subscription", ({ path }) => webhooksMock.enable(path!.webhook_subscription_id));
  defineMockOp("disable_webhook_subscription", ({ path }) => webhooksMock.disable(path!.webhook_subscription_id));
  defineMockOp("rotate_webhook_secret", ({ path, body }) => webhooksMock.rotateSecret(path!.webhook_subscription_id, body?.overlap_hours ?? 24));
  defineMockOp("test_webhook_subscription", ({ path }) => webhooksMock.test(path!.webhook_subscription_id));
  defineMockOp("list_webhook_deliveries", ({ path, query }) => webhooksMock.deliveries(path!.webhook_subscription_id, query ?? {}));
  defineMockOp("get_webhook_delivery", ({ path }) => webhooksMock.delivery(path!.webhook_delivery_id));
  defineMockOp("redeliver_webhook", ({ path }) => webhooksMock.redeliver(path!.webhook_delivery_id));
  defineMockOp("list_webhook_events", () => webhooksMock.events());
}
registerWebhookMockOps();
