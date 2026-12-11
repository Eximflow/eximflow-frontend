/**
 * Customs in mock mode, with the backend's rules (customs_declaration_service.py, customs_job_service.py,
 * ADR 0098): declarations validated by their country pack (every issue at once, 422 `declaration_invalid`),
 * the direction must match the shipment's, numbers unique per country, type and date, filed once number and date
 * are known, events by the pack's kinds (clearance once, exit only after clearance, dates within reason), cleared
 * declarations keep their number and date, cancelling only before clearance, closed shipments read-only; broker
 * jobs replaced whole with If-Match `W/"0"` the first time, the broker must carry the role, checklist versions
 * supersede pending ones and only the latest is decided, once. Nothing is filed with a government system.
 */
import { mockPage } from "@/lib/api/core/mock";
import { defineMockOp } from "@/lib/api/core/ops";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { currentDemo, DEMO_WORKSPACES } from "@/lib/auth/demo";
import { addDocument, documentById, isShipmentClosed, newId, onShipmentFactsChanged, partyById, shipmentFacts, shipmentRef, SYSTEM_USER, docId, sid, uid, type DirectoryShipment } from "./directory";
import type { CustomsApi } from "./api";
import { ago, declarationSeeds, isoDay, jobSeeds } from "./fixtures";
import { chargeTotals, computeValues, errorsOf, eventRefusal, latestChecklist, statusAfterEvent, statusForValues, validateDeclaration, warningsOf, type DeclarationInput, type FieldValue } from "./logic";
import { customsCurrency, declarationTypes, packDeclaration, packDeclarationCodes, schemaOf, validationSchema } from "./packs";
import { actorId, conflict, ensureVersion, notFound, nowIso, requireIfMatch, requirePermission, run, todayIso, unprocessable } from "./mock-support";
import type {
  Checklist,
  ChecklistDecisionIn,
  CustomsCharge,
  CustomsJob,
  CustomsJobUpdate,
  Declaration,
  DeclarationCreate,
  DeclarationEvent,
  DeclarationEventIn,
  DeclarationLineIn,
  DeclarationStatus,
  DeclarationUpdate,
  DocumentSentVia,
  TradeDirection,
} from "./types";
import { CHECKLIST_DOCUMENT_TYPE, CLEARED_DECLARATION_STATUSES } from "./types";

/* ------------------------------------------------------------------ */
/* state                                                               */
/* ------------------------------------------------------------------ */

type StoredDeclaration = Omit<Declaration, "type_name" | "shipment_ref" | "facts" | "warnings" | "events" | "lines"> & {
  events: DeclarationEvent[];
  lines: StoredLine[];
};

interface StoredLine {
  line_no: number;
  description: string;
  tariff_code: string | null;
  quantity: string | null;
  quantity_unit: string | null;
  value: string | null;
  product_id: string | null;
  data: Record<string, FieldValue>;
}

interface JobRecord {
  id: string;
  shipment_id: string;
  broker_id: string | null;
  broker_job_ref: string | null;
  notes: string | null;
  documents_sent: { document_id: string; sent_on: string; via: DocumentSentVia; note: string | null }[];
  charges: CustomsCharge[];
  checklists: Omit<Checklist, "file_name">[];
  version: number;
  created_at: string;
  updated_at: string;
}

interface CustomsDb {
  declarations: StoredDeclaration[];
  jobs: JobRecord[];
}

function seedDeclarations(): StoredDeclaration[] {
  return declarationSeeds().map((s) => {
    const base = customsCurrency(s.country);
    const values = computeValues({ value: s.value, currency: s.currency, exchange_rate: s.rate, base_value: s.base_value ?? null }, base);
    const created = ago(s.createdDaysAgo);
    const events: DeclarationEvent[] = s.events.map((e, i) => ({ id: uid(`cde:${s.id}:${i}`), kind: e.kind, kind_name: "", effect: e.effect, occurred_on: isoDay(e.days), ref: e.ref ?? null, note: e.note ?? null, created_at: ago(-e.days), created_by: SYSTEM_USER }));
    const cleared = events.find((e) => e.effect === "cleared");
    const exited = events.find((e) => e.effect === "exited");
    const decl = packDeclaration(s.country, s.type_code)!;
    return {
      id: s.id,
      shipment_id: sid("sh", s.shipment),
      country: s.country,
      type_code: s.type_code,
      trade_direction: decl.direction,
      status: s.status,
      status_since: ago(Math.min(s.createdDaysAgo, ...s.events.map((e) => -e.days))),
      base_currency: base,
      number: s.number,
      declaration_date: s.dateDays === null ? null : isoDay(s.dateDays),
      customs_office: s.office,
      value_basis: schemaOf(decl).value_basis,
      currency: s.currency,
      value: values.value ?? null,
      exchange_rate: values.exchange_rate === null || values.exchange_rate === undefined ? null : String(values.exchange_rate),
      base_value: values.base_value === null || values.base_value === undefined ? null : String(values.base_value),
      data: { ...s.data },
      lines: s.lines.map((l, i) => ({ line_no: i + 1, description: l.description, tariff_code: l.tariff_code, quantity: l.quantity, quantity_unit: l.unit, value: l.value, product_id: null, data: { ...(l.data ?? {}) } })),
      events,
      cleared_on: cleared?.occurred_on ?? null,
      exited_on: exited?.occurred_on ?? null,
      exit_ref: exited?.ref ?? null,
      cancel_reason: s.cancel_reason ?? null,
      notes: s.notes ?? null,
      created_at: created,
      updated_at: created,
      version: 1 + events.length,
    };
  });
}

function seedJobs(): JobRecord[] {
  return jobSeeds().map((j) => ({
    id: j.id,
    shipment_id: sid("sh", j.shipment),
    broker_id: j.broker,
    broker_job_ref: j.broker_job_ref,
    notes: j.notes,
    documents_sent: j.documents_sent.map((d) => ({ document_id: docId(d.shipment, d.code), sent_on: isoDay(-d.daysAgo), via: d.via, note: d.note ?? null })),
    charges: j.charges.map((c) => ({ description: c.description, currency: c.currency, amount: c.amount, tax_amount: c.tax_amount ?? null, invoice_ref: c.invoice_ref ?? null })),
    checklists: j.checklists.map((c, i) => ({
      id: uid(`cl:${j.id}:${i}`),
      version_no: i + 1,
      document_id: docId(c.shipment, c.code, c.nth),
      note: c.note ?? null,
      status: c.status,
      corrections: (c.corrections ?? []).map((x) => ({ field: x.field, expected: x.expected, found: x.found, note: x.note ?? null })),
      decided_at: c.decidedDaysAgo !== undefined ? ago(c.decidedDaysAgo) : null,
      decided_by: c.decidedDaysAgo !== undefined ? SYSTEM_USER : null,
      decision_note: c.decision_note ?? null,
      created_at: ago(c.daysAgo),
      created_by: SYSTEM_USER,
    })),
    version: 1 + j.checklists.length,
    created_at: ago(j.createdDaysAgo),
    updated_at: ago(j.createdDaysAgo),
  }));
}

const state: CustomsDb = { declarations: seedDeclarations(), jobs: seedJobs() };

/** Back to the seeded demo (tests, the demo's reset). */
const resetHooks: (() => void)[] = [];
/** Run `fn` whenever the customs mock database is reset (state kept beside it, e.g. drafted notes). */
export function onCustomsReset(fn: () => void): void {
  resetHooks.push(fn);
}

export function resetCustomsDb(): void {
  state.declarations = seedDeclarations();
  state.jobs = seedJobs();
  for (const fn of resetHooks) fn();
}

/* ------------------------------------------------------------------ */
/* reads                                                               */
/* ------------------------------------------------------------------ */

function inputOf(d: Pick<StoredDeclaration, "trade_direction" | "number" | "declaration_date" | "customs_office" | "value_basis" | "currency" | "value" | "exchange_rate" | "base_value" | "base_currency" | "data" | "lines">): DeclarationInput {
  return {
    direction: d.trade_direction,
    number: d.number,
    declaration_date: d.declaration_date,
    customs_office: d.customs_office,
    value_basis: d.value_basis,
    currency: d.currency,
    value: d.value,
    exchange_rate: d.exchange_rate,
    base_value: d.base_value,
    base_currency: d.base_currency,
    data: d.data,
    lines: d.lines.map((l) => ({ line_no: l.line_no, description: l.description, tariff_code: l.tariff_code, quantity: l.quantity, quantity_unit: l.quantity_unit, value: l.value, data: l.data })),
  };
}

export function readDeclaration(d: StoredDeclaration): Declaration {
  const decl = packDeclaration(d.country, d.type_code);
  const schema = validationSchema(d.country, d.type_code);
  const effects = new Set(d.events.map((e) => e.effect));
  const input = inputOf(d);
  return {
    ...d,
    type_name: decl?.name ?? d.type_code,
    shipment_ref: shipmentRef(d.shipment_id),
    lines: d.lines.map((l) => ({ ...l })),
    events: d.events.map((e) => ({ ...e, kind_name: schema?.events.find((k) => k.code === e.kind)?.name ?? e.kind })),
    facts: schema?.facts ? schema.facts(input, effects) : {},
    warnings: schema ? warningsOf(validateDeclaration(schema, input).issues).map(({ field, code, message }) => ({ field, code, message })) : [],
  };
}

function readJob(shipmentId: string): CustomsJob {
  const job = state.jobs.find((j) => j.shipment_id === shipmentId);
  const declarations = state.declarations
    .filter((d) => d.shipment_id === shipmentId)
    .map((d) => ({ id: d.id, type_code: d.type_code, type_name: packDeclaration(d.country, d.type_code)?.name ?? d.type_code, number: d.number, declaration_date: d.declaration_date, status: d.status, cleared_on: d.cleared_on, exited_on: d.exited_on }));
  if (!job) {
    return { id: null, shipment_id: shipmentId, exists: false, broker_id: null, broker_name: null, broker_job_ref: null, documents_sent: [], charges: [], charge_totals: [], costs_visible: true, notes: null, checklists: [], checklist_status: null, declarations, version: 0, created_at: null, updated_at: null };
  }
  const checklists = [...job.checklists].sort((a, b) => a.version_no - b.version_no).map((c) => ({ ...c, file_name: documentById(c.document_id)?.file_name ?? null }));
  return {
    id: job.id,
    shipment_id: shipmentId,
    exists: true,
    broker_id: job.broker_id,
    broker_name: partyById(job.broker_id)?.name ?? null,
    broker_job_ref: job.broker_job_ref,
    documents_sent: job.documents_sent.map((d) => ({ ...d, file_name: documentById(d.document_id)?.file_name ?? null })),
    charges: job.charges.map((c) => ({ ...c })),
    charge_totals: chargeTotals(job.charges),
    // The mock shows the broker's charges to every role.
    costs_visible: true,
    notes: job.notes,
    checklists,
    checklist_status: latestChecklist(checklists).latest?.status ?? null,
    declarations,
    version: job.version,
    created_at: job.created_at,
    updated_at: job.updated_at,
  };
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const isCleared = (s: DeclarationStatus) => CLEARED_DECLARATION_STATUSES.includes(s);

function emit(type: string, d: StoredDeclaration, payload: Record<string, unknown> = {}) {
  emitMockStreamEvent({ type, subject_type: "customs_declaration", subject_id: d.id, payload: { shipment_id: d.shipment_id, type_code: d.type_code, number: d.number, ...payload } });
}

function emitJob(type: string, shipmentId: string, payload: Record<string, unknown> = {}) {
  emitMockStreamEvent({ type, subject_type: "shipment", subject_id: shipmentId, payload });
}

function requireDeclaration(id: string): StoredDeclaration {
  const d = state.declarations.find((x) => x.id === id);
  if (!d) notFound("Customs declaration not found.");
  return d;
}

function ensureOpen(d: StoredDeclaration) {
  if (d.status === "cancelled") conflict("This declaration is cancelled and can't be changed.", "declaration_cancelled");
}

function shipmentFor(id: string, write = true): DirectoryShipment {
  const s = shipmentFacts(id);
  if (!s) unprocessable("Choose a shipment from this workspace.", "shipment_not_found");
  if (write && isShipmentClosed(s)) conflict("This shipment is closed; its records can't change.", "shipment_closed");
  return s;
}

function workspaceCountry(): string {
  const org = currentDemo()?.org;
  return DEMO_WORKSPACES.find((w) => w.org === org)?.country ?? "IN";
}

function numbered(lines: readonly DeclarationLineIn[]): StoredDeclaration["lines"] {
  return lines.map((l, i) => ({
    line_no: l.line_no ?? i + 1,
    description: l.description,
    tariff_code: l.tariff_code ?? null,
    quantity: l.quantity === null || l.quantity === undefined ? null : String(l.quantity),
    quantity_unit: l.quantity_unit ?? null,
    value: l.value === null || l.value === undefined ? null : String(l.value),
    product_id: l.product_id ?? null,
    data: { ...(l.data ?? {}) } as Record<string, FieldValue>,
  }));
}

const str = (v: string | number | null | undefined) => (v === null || v === undefined ? null : String(v));

/** Pack validation like the server: 422 with every error; the normalised data back. */
function validated(country: string, typeCode: string, input: DeclarationInput, name: string) {
  const schema = validationSchema(country, typeCode)!;
  const result = validateDeclaration(schema, input);
  const errors = errorsOf(result.issues);
  if (errors.length) unprocessable(`Some fields of the ${name} need attention.`, "declaration_invalid", { issues: errors.map(({ field, code, message }) => ({ field, code, message })) });
  return result;
}

function checkNumber(d: Pick<StoredDeclaration, "country" | "type_code" | "number" | "declaration_date">, exclude?: string) {
  if (!d.number || !d.declaration_date) return;
  const taken = state.declarations.some((x) => x.id !== exclude && x.status !== "cancelled" && x.country === d.country && x.type_code === d.type_code && x.number === d.number && x.declaration_date === d.declaration_date);
  if (taken) conflict(`Declaration ${d.number} of that date is already recorded.`, "declaration_number_taken");
}

/* ------------------------------------------------------------------ */
/* declarations                                                        */
/* ------------------------------------------------------------------ */

function create(body: DeclarationCreate): Declaration {
  requirePermission("trade:write");
  const shipment = shipmentFor(body.shipment_id);
  const direction: TradeDirection = shipment.trade_direction;
  const country = body.country || (direction === "export" ? shipment.origin_country : shipment.destination_country) || workspaceCountry();
  const decl = packDeclaration(country, body.type_code);
  if (!decl) unprocessable(`${body.type_code} isn't a declaration type for ${country}.`, "declaration_type_unknown", { allowed: packDeclarationCodes(country) });
  if (decl.direction !== direction) unprocessable(`A ${decl.name} isn't used on ${direction} shipments.`, "declaration_direction", { direction });
  const base = customsCurrency(country);
  const values = computeValues({ value: str(body.value), currency: body.currency ?? null, exchange_rate: str(body.exchange_rate), base_value: str(body.base_value) }, base);
  const lines = numbered(body.lines ?? []);
  const draft = {
    trade_direction: direction,
    number: body.number ?? null,
    declaration_date: body.declaration_date ?? null,
    customs_office: body.customs_office ?? null,
    value_basis: body.value_basis || schemaOf(decl).value_basis,
    currency: body.currency ?? null,
    value: str(values.value),
    exchange_rate: str(values.exchange_rate),
    base_value: str(values.base_value),
    base_currency: base,
    data: { ...(body.data ?? {}) } as Record<string, FieldValue>,
    lines,
  };
  const result = validated(country, decl.code, inputOf(draft), decl.name);
  checkNumber({ country, type_code: decl.code, number: draft.number, declaration_date: draft.declaration_date });
  const status = statusForValues(draft);
  const now = nowIso();
  const d: StoredDeclaration = {
    ...draft,
    id: newId("cd"),
    shipment_id: shipment.id,
    country,
    type_code: decl.code,
    status,
    status_since: now,
    data: result.data,
    lines: lines.map((l, i) => ({ ...l, data: result.lines[i] })),
    events: [],
    cleared_on: null,
    exited_on: null,
    exit_ref: null,
    cancel_reason: null,
    notes: body.notes ?? null,
    created_at: now,
    updated_at: now,
    version: 1,
  };
  state.declarations.unshift(d);
  emit("customs_declaration.created", d, { status });
  if (status === "filed") onShipmentFactsChanged(d.shipment_id, "customs_filed");
  return readDeclaration(d);
}

const GENERIC = ["number", "declaration_date", "customs_office", "value_basis", "currency", "value", "exchange_rate", "base_value", "notes"] as const;

function update(id: string, body: DeclarationUpdate, version: number): Declaration {
  requirePermission("trade:write");
  const d = requireDeclaration(id);
  ensureOpen(d);
  ensureVersion(version, d.version);
  shipmentFor(d.shipment_id);
  const decl = packDeclaration(d.country, d.type_code)!;
  const sent = body as Record<string, unknown>;
  const updates: Record<string, string | null> = {};
  for (const f of GENERIC) if (f in sent) updates[f] = str(sent[f] as string | number | null);
  const cleared = isCleared(d.status);
  if (cleared && (["number", "declaration_date"] as const).some((f) => f in updates && updates[f] !== d[f])) {
    conflict("This declaration is cleared: its number, date and type can't change. Record an amendment instead.", "declaration_cleared");
  }
  const merged = { ...Object.fromEntries(GENERIC.map((f) => [f, d[f]])), ...updates };
  const values = computeValues({ value: merged.value, currency: merged.currency, exchange_rate: merged.exchange_rate, base_value: merged.base_value }, d.base_currency);
  const data: Record<string, FieldValue> = { ...d.data };
  for (const [k, v] of Object.entries(body.data ?? {})) {
    if (v === null) delete data[k];
    else data[k] = v as FieldValue;
  }
  const lines = body.lines ? numbered(body.lines) : d.lines;
  const next = { ...d, ...merged, value: str(values.value), exchange_rate: str(values.exchange_rate), base_value: str(values.base_value), data, lines };
  const result = validated(d.country, d.type_code, inputOf(next), decl.name);
  checkNumber(next, d.id);
  const previous = d.status;
  const status = cleared ? d.status : statusForValues(next);
  const saved: StoredDeclaration = {
    ...next,
    data: result.data,
    lines: lines.map((l, i) => ({ ...l, data: result.lines[i] })),
    status,
    status_since: status !== previous ? nowIso() : d.status_since,
    updated_at: nowIso(),
    version: d.version + 1,
  };
  state.declarations = state.declarations.map((x) => (x.id === id ? saved : x));
  emit("customs_declaration.updated", saved, { status });
  if (status !== previous) onShipmentFactsChanged(saved.shipment_id, "customs_status");
  return readDeclaration(saved);
}

const EVENT_COPY: Record<string, [409 | 422, string]> = {
  declaration_cancelled: [409, "This declaration is cancelled and can't be changed."],
  declaration_not_filed: [409, "Record the declaration's number and date before its events."],
  event_before_declaration: [422, "The event can't be dated before the declaration."],
  event_in_future: [422, "The event can't be dated in the future."],
  event_before_clearance: [422, "The goods can't exit before customs cleared them."],
  already_cleared: [409, "Clearance is already recorded for this declaration."],
  not_cleared: [409, "Record the clearance before the exit."],
  already_exited: [409, "The exit is already recorded for this declaration."],
};

function addEvent(id: string, body: DeclarationEventIn): Declaration {
  requirePermission("trade:write");
  const d = requireDeclaration(id);
  const schema = validationSchema(d.country, d.type_code)!;
  const decl = packDeclaration(d.country, d.type_code)!;
  const kind = schema.events.find((k) => k.code === body.kind.trim().toLowerCase()) ?? null;
  const code = eventRefusal(d, kind, { date: body.date, ref: body.ref }, todayIso());
  if (code === "event_kind_unknown") unprocessable(`${body.kind} isn't an event of a ${decl.name}.`, code, { allowed: schema.events.map((k) => k.code) });
  if (code === "event_ref_required") unprocessable(`Give the ${kind?.ref_label ?? "reference"}.`, code);
  if (code) {
    const [status, message] = EVENT_COPY[code];
    if (status === 409) conflict(message, code);
    unprocessable(message, code);
  }
  const k = kind!;
  const event: DeclarationEvent = { id: newId("cde"), kind: k.code, kind_name: k.name, effect: k.effect, occurred_on: body.date, ref: body.ref ?? null, note: body.note ?? null, created_at: nowIso(), created_by: actorId() };
  const before = d.status;
  const status = statusAfterEvent(d.status, k.effect);
  const saved: StoredDeclaration = {
    ...d,
    events: [...d.events, event],
    status,
    status_since: status !== before ? nowIso() : d.status_since,
    cleared_on: k.effect === "cleared" ? body.date : d.cleared_on,
    exited_on: k.effect === "exited" ? body.date : d.exited_on,
    exit_ref: k.effect === "exited" ? (body.ref ?? null) : d.exit_ref,
    updated_at: nowIso(),
    version: d.version + 1,
  };
  state.declarations = state.declarations.map((x) => (x.id === id ? saved : x));
  emit("customs_declaration.event_recorded", saved, { event_id: event.id, kind: k.code, effect: k.effect, occurred_on: body.date, status });
  if (status !== before) onShipmentFactsChanged(saved.shipment_id, k.effect === "cleared" ? "customs_cleared" : "goods_exited");
  return readDeclaration(saved);
}

function cancel(id: string, reason: string, version: number): Declaration {
  requirePermission("trade:write");
  const d = requireDeclaration(id);
  ensureOpen(d);
  ensureVersion(version, d.version);
  if (isCleared(d.status)) conflict("A cleared declaration can't be cancelled here; record an amendment with customs.", "declaration_cleared");
  if (!reason.trim()) unprocessable("Give a reason.", "reason_required");
  const saved: StoredDeclaration = { ...d, status: "cancelled", status_since: nowIso(), cancel_reason: reason, updated_at: nowIso(), version: d.version + 1 };
  state.declarations = state.declarations.map((x) => (x.id === id ? saved : x));
  emit("customs_declaration.cancelled", saved, { reason });
  onShipmentFactsChanged(saved.shipment_id, "customs_cancelled");
  return readDeclaration(saved);
}

/* ------------------------------------------------------------------ */
/* broker jobs and checklists                                          */
/* ------------------------------------------------------------------ */

function checkBroker(id: string | null | undefined) {
  if (!id) return;
  const party = partyById(id);
  if (!party || party.archived) unprocessable("Choose a customs broker from your parties.", "broker_not_found");
  if (!party.roles.includes("customs_broker")) unprocessable("That party isn't marked as a customs broker; add the role to it first.", "broker_role");
}

function saveJob(shipmentId: string, body: CustomsJobUpdate, version: number): CustomsJob {
  requirePermission("trade:write");
  const shipment = shipmentFacts(shipmentId);
  if (!shipment) notFound("Shipment not found.");
  shipmentFor(shipmentId);
  const existing = state.jobs.find((j) => j.shipment_id === shipmentId);
  ensureVersion(version, existing?.version ?? 0);
  checkBroker(body.broker_id);
  const sent = body.documents_sent ?? [];
  const missing = sent.filter((d) => !documentById(d.document_id)).map((d) => d.document_id);
  if (missing.length) unprocessable("One of those documents doesn't exist in this workspace.", "document_not_found", { document_ids: missing });
  const now = nowIso();
  const fields = {
    broker_id: body.broker_id ?? null,
    broker_job_ref: body.broker_job_ref ?? null,
    notes: body.notes ?? null,
    documents_sent: sent.map((d) => ({ document_id: d.document_id, sent_on: d.sent_on, via: d.via ?? "email", note: d.note ?? null })),
    charges: (body.charges ?? []).map((c) => ({ description: c.description, currency: c.currency, amount: String(c.amount), tax_amount: str(c.tax_amount), invoice_ref: c.invoice_ref ?? null })),
  };
  if (existing) Object.assign(existing, fields, { version: existing.version + 1, updated_at: now });
  else state.jobs.push({ id: newId("cj"), shipment_id: shipmentId, ...fields, checklists: [], version: 1, created_at: now, updated_at: now });
  emitJob("customs_job.updated", shipmentId, { created: !existing });
  return readJob(shipmentId);
}

function ensureJob(shipmentId: string): JobRecord {
  let job = state.jobs.find((j) => j.shipment_id === shipmentId);
  if (!job) {
    const now = nowIso();
    job = { id: newId("cj"), shipment_id: shipmentId, broker_id: null, broker_job_ref: null, notes: null, documents_sent: [], charges: [], checklists: [], version: 1, created_at: now, updated_at: now };
    state.jobs.push(job);
  }
  return job;
}

function addChecklist(shipmentId: string, upload: { file: Blob | null; fileName?: string | null; document_id: string | null; note: string | null }): Checklist {
  requirePermission("trade:write");
  if (!!upload.file === !!upload.document_id) unprocessable("Upload the checklist file or choose a document we already hold (one).", "checklist_source");
  const shipment = shipmentFacts(shipmentId);
  if (!shipment) notFound("Shipment not found.");
  shipmentFor(shipmentId);
  let documentId: string;
  if (upload.file) {
    documentId = addDocument({ shipment_id: shipmentId, document_type_code: CHECKLIST_DOCUMENT_TYPE, file_name: upload.fileName || `${shipment.ref} checklist.pdf` }).id;
  } else {
    if (!documentById(upload.document_id!)) unprocessable("One of those documents doesn't exist in this workspace.", "document_not_found", { document_ids: [upload.document_id] });
    documentId = upload.document_id!;
  }
  const job = ensureJob(shipmentId);
  const same = job.checklists.find((c) => c.document_id === documentId);
  if (same) conflict(`This file is already checklist version ${same.version_no}.`, "checklist_duplicate", { version_no: same.version_no });
  for (const c of job.checklists) if (c.status === "pending") c.status = "superseded";
  const checklist = {
    id: newId("cl"),
    version_no: Math.max(0, ...job.checklists.map((c) => c.version_no)) + 1,
    document_id: documentId,
    note: upload.note,
    status: "pending" as const,
    corrections: [],
    decided_at: null,
    decided_by: null,
    decision_note: null,
    created_at: nowIso(),
    created_by: actorId(),
  };
  job.checklists.push(checklist);
  emitJob("customs_checklist.added", shipmentId, { version_no: checklist.version_no });
  return { ...checklist, file_name: documentById(documentId)?.file_name ?? null };
}

function decideChecklist(shipmentId: string, versionNo: number, body: ChecklistDecisionIn): Checklist {
  requirePermission("trade:write");
  const shipment = shipmentFacts(shipmentId);
  if (!shipment) notFound("Shipment not found.");
  shipmentFor(shipmentId);
  const job = state.jobs.find((j) => j.shipment_id === shipmentId);
  const checklist = job?.checklists.find((c) => c.version_no === versionNo);
  if (!job || !checklist) notFound("Checklist version not found.");
  if (checklist.status === "approved" || checklist.status === "returned") conflict("This checklist version has already been decided.", "checklist_decided", { status: checklist.status });
  const latest = Math.max(...job.checklists.map((c) => c.version_no));
  if (latest !== versionNo) conflict("A newer checklist version exists; review that one.", "checklist_not_latest", { latest_version_no: latest });
  const approve = body.decision === "approve";
  Object.assign(checklist, {
    status: approve ? "approved" : "returned",
    corrections: (body.corrections ?? []).map((c) => ({ field: c.field, expected: c.expected ?? null, found: c.found ?? null, note: c.note ?? null })),
    decided_by: actorId(),
    decided_at: nowIso(),
    decision_note: body.note ?? null,
  });
  emitJob(`customs_checklist.${approve ? "approved" : "returned"}`, shipmentId, { version_no: versionNo, corrections: body.corrections?.length ?? 0 });
  return { ...checklist, file_name: documentById(checklist.document_id)?.file_name ?? null };
}

/* ------------------------------------------------------------------ */
/* the adapter                                                         */
/* ------------------------------------------------------------------ */

export const customsMock: CustomsApi = {
  declarationTypes: (query = {}) =>
    run(() => {
      requirePermission("trade:read");
      return declarationTypes(query.country || workspaceCountry(), query.direction ?? null);
    }),
  list: (query = {}) =>
    run(() => {
      requirePermission("trade:read");
      const rows = state.declarations
        .filter((d) => !query.type || d.type_code === query.type.toUpperCase())
        .filter((d) => !query.status || d.status === query.status)
        .filter((d) => !query.shipment_id || d.shipment_id === query.shipment_id)
        .filter((d) => !query.country || d.country === query.country.toUpperCase())
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
        .map(readDeclaration);
      return mockPage(rows, { cursor: query.cursor, limit: query.limit ?? undefined });
    }),
  get: (id) =>
    run(() => {
      requirePermission("trade:read");
      return readDeclaration(requireDeclaration(id));
    }),
  create: (body) => run(() => create(body)),
  update: (id, body, version) => run(() => update(id, body, version)),
  addEvent: (id, body) => run(() => addEvent(id, body)),
  cancel: (id, reason, version) => run(() => cancel(id, reason, version)),
  job: (shipmentId) =>
    run(() => {
      requirePermission("trade:read");
      if (!shipmentFacts(shipmentId)) notFound("Shipment not found.");
      return readJob(shipmentId);
    }),
  saveJob: (shipmentId, body, version) => run(() => saveJob(shipmentId, body, version)),
  addChecklist: (shipmentId, upload) => run(() => addChecklist(shipmentId, { file: upload.file ?? null, fileName: upload.fileName ?? (upload.file instanceof File ? upload.file.name : null), document_id: upload.document_id ?? null, note: upload.note ?? null })),
  decideChecklist: (shipmentId, versionNo, body) => run(() => decideChecklist(shipmentId, versionNo, body)),
};

let registered = false;

/** Answer the customs operations in mock mode (so `callOp` works for the shipment page too). Idempotent. */
export function registerCustomsMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_customs_declaration_types", ({ query }) => customsMock.declarationTypes(query ?? {}));
  defineMockOp("list_customs_declarations", ({ query }) => customsMock.list(query ?? {}));
  defineMockOp("get_customs_declaration", ({ path }) => customsMock.get(path!.customs_declaration_id));
  defineMockOp("create_customs_declaration", ({ body }) => customsMock.create(body!));
  defineMockOp("update_customs_declaration", ({ path, body, ifMatch }) => customsMock.update(path!.customs_declaration_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("add_customs_declaration_event", ({ path, body }) => customsMock.addEvent(path!.customs_declaration_id, body!));
  defineMockOp("transition_customs_declaration", ({ path, body, ifMatch }) => customsMock.cancel(path!.customs_declaration_id, body!.reason, requireIfMatch(ifMatch)));
  defineMockOp("get_customs_job", ({ path }) => customsMock.job(path!.shipment_id));
  defineMockOp("put_customs_job", ({ path, body, ifMatch }) => customsMock.saveJob(path!.shipment_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("add_customs_checklist", ({ path, form }) => {
    const file = form?.get("file");
    const documentId = form?.get("document_id");
    const note = form?.get("note");
    return customsMock.addChecklist(path!.shipment_id, {
      file: file instanceof Blob ? file : null,
      fileName: file instanceof File ? file.name : undefined,
      document_id: typeof documentId === "string" ? documentId : null,
      note: typeof note === "string" ? note : null,
    });
  });
  defineMockOp("decide_customs_checklist", ({ path, body }) => customsMock.decideChecklist(path!.shipment_id, path!.version_no, body!));
}
