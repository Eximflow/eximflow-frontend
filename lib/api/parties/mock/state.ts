/**
 * The parties mock backend: in-memory state seeded from fixtures, enforcing the backend's rules so the demo
 * behaves like the API — permissions per role, 422 validation (tax ids by country pack, bank identifiers,
 * contacts), 409 archive-with-dependents / archived records / duplicates, ETag versions (412 stale, 428 missing),
 * the bank second-person rule, one primary contact and one default address per kind.
 *
 * Synchronous on purpose: the adapter (adapter.ts) adds latency and copies; tests call these directly.
 */
import { apiErrorFrom, type Problem, type ValidationIssue } from "@/lib/api/core/errors";
import { createMockStore, mockPage } from "@/lib/api/core/mock";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { recordAuditMock } from "@/lib/api/audit";
import { versionOf } from "@/lib/api/core/etag";
import { bankIssueText, hasAccountIdentifier, isPayable, last4, MASKED_FIELDS, maskTail, normalizeBankValues, NON_DETAIL_FIELDS, recentlyChanged, shouldBecomeDefault, verifyNoteIssue, verifyRefusal, VERIFY_REFUSAL_TEXT } from "../logic/banking";
import { CONTACT_ISSUE_TEXT, validateContact } from "../logic/contacts";
import { ADDRESS_ISSUE_TEXT, validateAddress } from "../logic/addresses";
import { comparePartiesByName, groupKeys, groupLabel, matchesQuery, PARTY_ISSUE_TEXT, PARTY_ROLES, validateParty, type PartyIssueCode } from "../logic/party";
import { taxIdIssueText, unassessedTaxId, type TaxIdIssueCode } from "../logic/tax-ids";
import { RULE_ISSUE_TEXT, validateRule } from "../logic/document-requirements";
import { decided, sortFacts } from "../logic/memory";
import { activeLimit, computeExposure, CREDIT_ISSUE_TEXT, dayBefore, limitStatus, today, validateCreditLimit } from "../logic/credit";
import { compareForMerge, conflictingTaxIds, mergedParty, mergeRefusal, MERGE_REFUSAL_TEXT } from "../logic/merge";
import { SCREENING_ISSUE_TEXT, validateScreening } from "../logic/screening";
import { sortContacts } from "../logic/contacts";
import { EMPTY_FIGURES, partiesSeed, type AddressRecord, type BankRecord, type ContactRecord, type Figures, type PartiesSeed, type StoredParty } from "./fixtures";
import { currentDemo, DEMO_IDENTITIES, type DemoIdentity, type DemoSubject } from "@/lib/auth/demo";
import { ROLE_PERMISSIONS, type Role } from "@/lib/permissions-map";
import { newId } from "./ids";
import type {
  Address,
  AddressCreate,
  AddressUpdate,
  BankVerify,
  Contact,
  ContactCreate,
  ContactUpdate,
  DocumentRequirement,
  DocumentRequirementCreate,
  DocumentRequirementUpdate,
  DocumentRequirementWrite,
  LearnedFact,
  MergeableField,
  Party,
  PartyBankAccount,
  PartyBankAccountCreate,
  PartyBankAccountUpdate,
  PartyBoard,
  PartyCreate,
  PartyCreditLimit,
  PartyCreditLimitCreate,
  PartyCreditLimitUpdate,
  PartyDetail,
  PartyExposure,
  PartyFilters,
  PartyGroupBy,
  MergeConflict,
  MergeMove,
  PartyMergePreview,
  PartyMergeRequest,
  PartyMergeResult,
  PartyPage,
  PartyScreening,
  PartyScreeningCreate,
  PartySummary,
  PartyUpdate,
} from "../types";

/* ---------------- the acting person ---------------- */

export interface MockActor {
  id: string;
  name: string;
  role: Role;
  permissions: readonly string[];
}

const actorOf = (i: DemoIdentity): MockActor => ({ id: i.userId, name: i.name, role: i.role, permissions: ROLE_PERMISSIONS[i.role] });

let override: MockActor | null = null;

/** Who the mock answers as: an override (tests, "view as"), else the signed-in demo person, else the owner. */
function actingAs(): MockActor {
  return override ?? actorOf(currentDemo()?.identity ?? DEMO_IDENTITIES.demo_owner);
}

/** Act as another demo person (tests, the dev catalogue). `null` = the signed-in demo person again. */
export function setPartiesMockActor(who: DemoSubject | MockActor | null): void {
  override = who === null ? null : typeof who === "string" ? actorOf(DEMO_IDENTITIES[who]) : who;
}

export function partiesMockActor(): MockActor {
  return actingAs();
}

/* ---------------- state ---------------- */

function build(seed: PartiesSeed) {
  return {
    parties: createMockStore<StoredParty>(seed.parties, { label: "Party" }),
    bank: createMockStore<BankRecord>(seed.bankAccounts, { label: "Bank account" }),
    rules: createMockStore<DocumentRequirement>(seed.rules, { label: "Document rule" }),
    facts: createMockStore<LearnedFact>(seed.facts, { label: "Learned fact" }),
    credit: createMockStore<PartyCreditLimit>(seed.creditLimits, { label: "Credit limit" }),
    contacts: seed.contacts,
    addresses: seed.addresses,
    screenings: seed.screenings,
    figures: seed.figures,
    dependents: seed.dependents,
    idempotency: new Map<string, unknown>(),
  };
}

let db = build(partiesSeed());

/** Back to the fixtures (tests, "Reset demo"). Also resets the actor. */
export function resetPartiesMock(): void {
  db = build(partiesSeed());
  override = null;
}

/* ---------------- errors ---------------- */

function fail(status: number, title: string, detail: string, details?: Record<string, unknown>, errors?: ValidationIssue[]): never {
  const problem: Problem = { title, status, detail, details: details ?? null, errors: errors ?? null };
  throw apiErrorFrom(problem);
}

const notFound = (what: string): never => fail(404, "Not found", `${what} not found.`);

function need(permission: string, detail: string): void {
  if (!actingAs().permissions.includes(permission)) fail(403, "Forbidden", detail, { permission });
}

function needIfMatch(ifMatch: string | undefined): asserts ifMatch is string {
  if (!ifMatch) fail(428, "Precondition required", "Reload the record before changing it.", { code: "precondition_required" });
}

/** 422 with one issue per field, `loc` like the API (["body", "tax_ids", 0, "value"]). */
function invalid(issues: { field: string; msg: string; type?: string }[], code = "validation_error"): never {
  const errors = issues.map((i) => ({ loc: ["body", ...i.field.split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p))], msg: i.msg, type: i.type ?? code }));
  fail(422, "Some fields need attention", issues[0]?.msg ?? "Some fields need attention.", { code: issues[0]?.type ?? code }, errors);
}

function partyIssueText(code: string, params?: Record<string, string>): string {
  return code.startsWith("tax_id") ? taxIdIssueText(code as TaxIdIssueCode, params) : PARTY_ISSUE_TEXT[code as PartyIssueCode] ?? "Check this field.";
}

/** A stored party as the API reads it: each registration with its pack assessment (the mock doesn't assess). */
const readParty = (p: StoredParty): Party => ({ ...p, tax_ids: p.tax_ids.map(unassessedTaxId) });

/** The party for a read (archived parties stay readable). */
function party(partyId: string): Party {
  if (!db.parties.has(partyId)) notFound("Party");
  return readParty(db.parties.get(partyId));
}

/** The party for a write to it or its children: 409 when archived (restore it first). */
function writableParty(partyId: string): Party {
  const p = party(partyId);
  if (p.archived_at) fail(409, "Archived", "This party is archived. Restore it to change it.", { code: "subject_archived" });
  return p;
}

function idempotent<T>(key: string | undefined, make: () => T): T {
  if (!key) return make();
  if (db.idempotency.has(key)) return structuredClone(db.idempotency.get(key)) as T;
  const out = make();
  db.idempotency.set(key, structuredClone(out));
  return out;
}

const now = () => new Date().toISOString();

/** Tell other open screens, as the real stream would (lib/api/stream). */
function emit(type: string, subjectType: string, subjectId: string, payload: Record<string, unknown> = {}) {
  emitMockStreamEvent({ type, subject_type: subjectType, subject_id: subjectId, actor_type: "user", actor_id: actingAs().id, payload });
}

function omit<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Omit<T, K> {
  const out = { ...obj };
  for (const k of keys) delete out[k];
  return out;
}

/* ---------------- parties ---------------- */

const regionNames = typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
const countryName = (code: string) => regionNames?.of(code) ?? code;

function filtered(filters: PartyFilters, forceInactive = false): Party[] {
  if (filters.include_archived) need("records:archived", "Only owners and admins can see archived records.");
  return db.parties
    .list({ includeArchived: !!filters.include_archived })
    .map(readParty)
    .filter((p) => (filters.include_inactive || forceInactive ? true : p.is_active))
    .filter((p) => !filters.role || p.roles.includes(filters.role))
    .filter((p) => !filters.country || p.country === filters.country.toUpperCase())
    .filter((p) => matchesQuery(p, filters.q))
    .sort(comparePartiesByName);
}

export function listParties(filters: PartyFilters = {}, opts: { cursor?: string | null; limit?: number | null } = {}): PartyPage {
  return mockPage(filtered(filters), { cursor: opts.cursor, limit: opts.limit ?? 50 });
}

export const BOARD_PER_GROUP = 20;

export function partyBoard(groupBy: PartyGroupBy, filters: PartyFilters & { show_empty?: boolean } = {}): PartyBoard {
  const rows = filtered(filters, groupBy === "status");
  const groups = new Map<string, Party[]>();
  for (const p of rows) for (const k of groupKeys(p, groupBy)) groups.set(k, [...(groups.get(k) ?? []), p]);
  let keys = [...groups.keys()];
  if (groupBy === "role") keys = PARTY_ROLES.filter((r) => groups.has(r) || filters.show_empty);
  else if (groupBy === "status") keys = ["active", "inactive"].filter((k) => groups.has(k) || filters.show_empty);
  else keys.sort((a, b) => (groups.get(b)?.length ?? 0) - (groups.get(a)?.length ?? 0) || a.localeCompare(b));
  return {
    group_by: groupBy,
    groups: keys.map((key) => {
      const items = groups.get(key) ?? [];
      return { key, label: groupLabel(groupBy, key, countryName), count: items.length, items: items.slice(0, BOARD_PER_GROUP), next_cursor: items.length > BOARD_PER_GROUP ? String(BOARD_PER_GROUP) : null };
    }),
  };
}

const toContact = ({ archived_at, ...c }: ContactRecord): Contact => ({ ...c, archived_at });
const toAddress = (a: AddressRecord): Address => omit(a, ["archived_at"]);

export function getParty(partyId: string): PartyDetail {
  const p = party(partyId);
  return {
    ...p,
    addresses: db.addresses.filter((a) => a.party_id === partyId && !a.archived_at).map(toAddress),
    contacts: sortContacts(db.contacts.filter((c) => c.party_id === partyId && !c.archived_at)).map(toContact),
  };
}

export function createParty(body: PartyCreate, idempotencyKey?: string): Party {
  need("master:write", "Your role can't add parties.");
  return idempotent(idempotencyKey, () => {
    const { value, issues } = validateParty(body, "create");
    if (issues.length) invalid(issues.map((i) => ({ field: i.field, msg: partyIssueText(i.code, i.params), type: i.code })));
    const v = value as PartyCreate;
    const t = now();
    const created = db.parties.create({
      legal_name: v.legal_name,
      display_name: v.display_name ?? null,
      roles: v.roles,
      country: v.country,
      tax_ids: v.tax_ids ?? [],
      email_domains: v.email_domains ?? [],
      website: v.website ?? null,
      default_currency: v.default_currency ?? null,
      default_incoterm: v.default_incoterm ?? null,
      default_incoterm_place: v.default_incoterm_place ?? null,
      payment_term_id: v.payment_term_id ?? null,
      payment_terms_days: v.payment_terms_days ?? null,
      credit_limit_amount: v.credit_limit_amount === null || v.credit_limit_amount === undefined ? null : String(v.credit_limit_amount),
      credit_limit_currency: v.credit_limit_currency ?? null,
      preferred_channel: v.preferred_channel ?? null,
      language: v.language ?? null,
      notes: v.notes ?? null,
      is_active: true,
      archived_at: null,
      created_at: t,
      updated_at: t,
      id: newId(),
      version: 1,
    });
    emit("party.created", "party", created.id, { legal_name: created.legal_name, roles: created.roles });
    return readParty(created);
  });
}

const AUDIT_LABELS: Record<string, string> = {
  payment_terms_days: "Payment terms (days)",
  default_incoterm: "Default Incoterm",
  default_incoterm_place: "Incoterm place",
  default_currency: "Default currency",
  credit_limit_amount: "Credit limit",
  credit_limit_currency: "Credit limit currency",
  tax_ids: "Registrations",
  is_active: "Active",
  display_name: "Short name",
};
const auditLabel = (field: string) => {
  if (AUDIT_LABELS[field]) return AUDIT_LABELS[field];
  const s = field.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export function updateParty(partyId: string, body: PartyUpdate, ifMatch?: string): Party {
  need("master:write", "Your role can't change parties.");
  needIfMatch(ifMatch);
  const current = party(partyId);
  for (const f of ["legal_name", "roles", "country"] as const) {
    if (f in body && (body[f] === null || (Array.isArray(body[f]) && (body[f] as unknown[]).length === 0))) invalid([{ field: f, msg: `${f} can't be empty.` }]);
  }
  const { value, issues } = validateParty(body, "update", current);
  if (issues.length) invalid(issues.map((i) => ({ field: i.field, msg: partyIssueText(i.code, i.params), type: i.code })));
  const patch = Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<Party>;
  if ("credit_limit_amount" in patch && patch.credit_limit_amount !== null) patch.credit_limit_amount = String(patch.credit_limit_amount);
  const saved = db.parties.update(partyId, patch, ifMatch);
  emit("party.updated", "party", partyId, { fields: Object.keys(patch).sort() });
  // History (W-06) shows the change: what moved from what to what, and who did it.
  recordAuditMock(
    { type: "party", id: partyId },
    Object.keys(patch).map((k) => ({ field: k, label: auditLabel(k), old: (current as Record<string, unknown>)[k] ?? null, new: (patch as Record<string, unknown>)[k] ?? null })),
    { actor: actingAs().id },
  );
  return readParty(saved);
}

export function archiveParty(partyId: string, ifMatch?: string): void {
  need("master:write", "Your role can't archive parties.");
  needIfMatch(ifMatch);
  const p = party(partyId);
  if (p.archived_at) fail(409, "Archived", "This party is already archived.", { code: "subject_archived" });
  if (versionOf(ifMatch) !== p.version) {
    fail(412, "The record changed since you loaded it", "Someone changed this record after you loaded it. Reload and try again.", { current_version: p.version });
  }
  const deps = db.dependents[partyId] ?? [];
  if (deps.length) fail(409, "Still in use", "This is still used by open work. Close or move it first.", { code: "has_dependents", dependents: deps });
  db.parties.archive(partyId, ifMatch);
  emit("party.archived", "party", partyId, { legal_name: p.legal_name });
}

export function restoreParty(partyId: string): Party {
  need("records:archived", "Only owners and admins can restore archived records.");
  const p = party(partyId);
  if (!p.archived_at) fail(400, "Not archived", "This record isn't archived.", { code: "not_archived" });
  const restored = db.parties.restore(partyId);
  emit("party.restored", "party", partyId, { legal_name: p.legal_name });
  return readParty(restored);
}

function figures(partyId: string): Figures {
  return db.figures[partyId] ?? EMPTY_FIGURES;
}

export function partySummary(partyId: string): PartySummary {
  party(partyId);
  const f = figures(partyId);
  const accounts = db.bank.list().filter((a) => a.party_id === partyId);
  const visible = actingAs().permissions.includes("finance:read");
  return {
    party_id: partyId,
    open_quotations: f.open_quotations,
    open_sales_orders: f.open_sales_orders,
    open_sales_order_value: visible ? f.open_sales_order_value : [],
    open_purchase_orders: f.open_purchase_orders,
    active_shipments: f.active_shipments,
    shipments_in_transit: f.shipments_in_transit,
    receivables: visible ? f.receivables : [],
    receivables_visible: visible,
    open_invoices: f.open_invoices,
    overdue_invoices: f.overdue_invoices,
    last_contact_at: f.last_contact_at,
    bank_accounts: accounts.length,
    unverified_bank_accounts: accounts.filter((a) => a.verification_status !== "verified").length,
  };
}

/* ---------------- contacts ---------------- */

function contactRecord(partyId: string, contactId: string, archived = false): ContactRecord {
  const c = db.contacts.find((x) => x.id === contactId && x.party_id === partyId && !!x.archived_at === archived);
  return c ?? notFound("Contact");
}

export function listContacts(partyId: string): Contact[] {
  party(partyId);
  return sortContacts(db.contacts.filter((c) => c.party_id === partyId && !c.archived_at)).map(toContact);
}

export function getContact(partyId: string, contactId: string): Contact {
  party(partyId);
  return toContact(contactRecord(partyId, contactId));
}

function contactInvalid(issues: { field: string; code: keyof typeof CONTACT_ISSUE_TEXT }[]): never {
  return invalid(issues.map((i) => ({ field: i.field, msg: CONTACT_ISSUE_TEXT[i.code], type: i.code })));
}

function clearPrimary(partyId: string, except?: string) {
  db.contacts = db.contacts.map((c) => (c.party_id === partyId && c.id !== except ? { ...c, is_primary: false } : c));
}

export function addContact(partyId: string, body: ContactCreate, idempotencyKey?: string): Contact {
  need("master:write", "Your role can't change contacts.");
  writableParty(partyId);
  return idempotent(idempotencyKey, () => {
    const { value, issues } = validateContact(body);
    if (issues.length) contactInvalid(issues);
    const rec: ContactRecord = {
      id: newId(),
      party_id: partyId,
      name: value.name,
      title: value.title ?? null,
      email: value.email ?? null,
      phone: value.phone ?? null,
      whatsapp: value.whatsapp ?? null,
      preferred_channel: value.preferred_channel ?? null,
      language: value.language ?? null,
      is_primary: !!value.is_primary,
      notes: value.notes ?? null,
      archived_at: null,
    };
    if (rec.is_primary) clearPrimary(partyId);
    db.contacts = [...db.contacts, rec];
    emit("party.updated", "party", partyId, { fields: ["contacts"] });
    return toContact(rec);
  });
}

export function updateContact(partyId: string, contactId: string, body: ContactUpdate): Contact {
  need("master:write", "Your role can't change contacts.");
  writableParty(partyId);
  const current = contactRecord(partyId, contactId);
  const merged = { ...current, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) };
  if (body.name === null) contactInvalid([{ field: "name", code: "name_required" }]);
  const { value, issues } = validateContact(merged as ContactCreate);
  if (issues.length) contactInvalid(issues);
  if (body.is_primary) clearPrimary(partyId, contactId);
  const next: ContactRecord = { ...current, ...value, title: value.title ?? null, email: value.email ?? null, phone: value.phone ?? null, whatsapp: value.whatsapp ?? null, preferred_channel: value.preferred_channel ?? null, language: value.language ?? null, notes: value.notes ?? null, is_primary: !!value.is_primary, archived_at: null };
  db.contacts = db.contacts.map((c) => (c.id === contactId ? next : c));
  emit("party.updated", "party", partyId, { fields: ["contacts"] });
  return toContact(next);
}

export function archiveContact(partyId: string, contactId: string): void {
  need("master:write", "Your role can't change contacts.");
  writableParty(partyId);
  contactRecord(partyId, contactId);
  db.contacts = db.contacts.map((c) => (c.id === contactId ? { ...c, is_primary: false, archived_at: now() } : c));
  emit("contact.archived", "party", partyId, { contact_id: contactId });
}

export function restoreContact(partyId: string, contactId: string): Contact {
  need("records:archived", "Only owners and admins can restore archived records.");
  writableParty(partyId);
  const rec = contactRecord(partyId, contactId, true);
  const next = { ...rec, archived_at: null };
  db.contacts = db.contacts.map((c) => (c.id === contactId ? next : c));
  emit("contact.restored", "party", partyId, { contact_id: contactId });
  return toContact(next);
}

/* ---------------- addresses ---------------- */

function addressRecord(partyId: string, addressId: string): AddressRecord {
  return db.addresses.find((a) => a.id === addressId && a.party_id === partyId && !a.archived_at) ?? notFound("Address");
}

export function listAddresses(partyId: string): Address[] {
  party(partyId);
  return db.addresses.filter((a) => a.party_id === partyId && !a.archived_at).map(toAddress);
}

export function getAddress(partyId: string, addressId: string): Address {
  party(partyId);
  return toAddress(addressRecord(partyId, addressId));
}

function clearDefault(partyId: string, kind: string, except?: string) {
  db.addresses = db.addresses.map((a) => (a.party_id === partyId && a.kind === kind && a.id !== except ? { ...a, is_default: false } : a));
}

function addressInvalid(issues: { field: string; code: keyof typeof ADDRESS_ISSUE_TEXT }[]): never {
  return invalid(issues.map((i) => ({ field: i.field, msg: ADDRESS_ISSUE_TEXT[i.code], type: i.code })));
}

export function addAddress(partyId: string, body: AddressCreate, idempotencyKey?: string): Address {
  need("master:write", "Your role can't change addresses.");
  writableParty(partyId);
  return idempotent(idempotencyKey, () => {
    const { value, issues } = validateAddress(body);
    if (issues.length) addressInvalid(issues);
    const rec: AddressRecord = { id: newId(), party_id: partyId, kind: value.kind, line1: value.line1, line2: value.line2 ?? null, city: value.city, region: value.region ?? null, postal_code: value.postal_code ?? null, country: value.country, is_default: !!value.is_default, archived_at: null };
    if (rec.is_default) clearDefault(partyId, rec.kind);
    db.addresses = [...db.addresses, rec];
    emit("party.updated", "party", partyId, { fields: ["addresses"] });
    return toAddress(rec);
  });
}

export function updateAddress(partyId: string, addressId: string, body: AddressUpdate): Address {
  need("master:write", "Your role can't change addresses.");
  writableParty(partyId);
  const current = addressRecord(partyId, addressId);
  const merged = { ...current, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) } as AddressCreate;
  const { value, issues } = validateAddress(merged);
  if (issues.length) addressInvalid(issues);
  if (value.is_default) clearDefault(partyId, value.kind, addressId);
  const next: AddressRecord = { ...current, kind: value.kind, line1: value.line1, line2: value.line2 ?? null, city: value.city, region: value.region ?? null, postal_code: value.postal_code ?? null, country: value.country, is_default: !!value.is_default };
  db.addresses = db.addresses.map((a) => (a.id === addressId ? next : a));
  emit("party.updated", "party", partyId, { fields: ["addresses"] });
  return toAddress(next);
}

export function archiveAddress(partyId: string, addressId: string): void {
  need("master:write", "Your role can't change addresses.");
  writableParty(partyId);
  addressRecord(partyId, addressId);
  db.addresses = db.addresses.map((a) => (a.id === addressId ? { ...a, is_default: false, archived_at: now() } : a));
  emit("party.updated", "party", partyId, { fields: ["addresses"] });
}

/* ---------------- bank accounts ---------------- */

/** The read the API sends: masked for people without `bank:reveal`, with `recently_changed` and `payable`. */
export function bankRead(rec: BankRecord, at: number = Date.now()): PartyBankAccount {
  const reveal = actingAs().permissions.includes("bank:reveal");
  const base = omit(rec, ["created_by"]);
  const shown = Object.fromEntries(MASKED_FIELDS.map((f) => [f, reveal ? rec[f] : maskTail(rec[f])])) as Pick<PartyBankAccount, (typeof MASKED_FIELDS)[number]>;
  return {
    ...base,
    ...shown,
    account_last4: last4(rec.account_number) ?? last4(rec.iban),
    masked: !reveal,
    recently_changed: recentlyChanged(rec.details_changed_at, at),
    payable: isPayable(rec, at),
  };
}

function bankRecord(partyId: string, accountId: string): BankRecord {
  if (!db.bank.has(accountId)) notFound("Bank account");
  const rec = db.bank.get(accountId);
  if (rec.party_id !== partyId || rec.archived_at) notFound("Bank account");
  return rec;
}

/** The stored account, unmasked (other mock domains: payments check the payee). */
export function bankAccountRecord(accountId: string): BankRecord | null {
  return db.bank.has(accountId) ? db.bank.get(accountId) : null;
}

export function listBankAccounts(partyId: string): PartyBankAccount[] {
  party(partyId);
  return db.bank
    .list()
    .filter((a) => a.party_id === partyId)
    .sort((a, b) => a.currency.localeCompare(b.currency) || Number(b.is_default) - Number(a.is_default) || a.label.localeCompare(b.label))
    .map((r) => bankRead(r));
}

export function getBankAccount(partyId: string, accountId: string): PartyBankAccount {
  party(partyId);
  return bankRead(bankRecord(partyId, accountId));
}

function bankInvalid(issues: { field: string; code: Parameters<typeof bankIssueText>[0]; params?: Record<string, string | number> }[]): never {
  const errors = issues.map((i) => ({ field: i.field, msg: bankIssueText(i.code, i.params), type: i.code }));
  return fail(422, "Some fields need attention", errors[0].msg, { code: "bank_invalid", field: issues[0].field }, errors.map((e) => ({ loc: ["body", e.field], msg: e.msg, type: e.type })));
}

function clearBankDefault(partyId: string, currency: string, except?: string) {
  for (const a of db.bank.list().filter((x) => x.party_id === partyId && x.currency === currency && x.is_default && x.id !== except)) {
    db.bank.update(a.id, { is_default: false });
  }
}

export function createBankAccount(partyId: string, body: PartyBankAccountCreate, idempotencyKey?: string): PartyBankAccount {
  need("bank:write", "Your role can't add bank accounts.");
  writableParty(partyId);
  return idempotent(idempotencyKey, () => {
    const { values, issues } = normalizeBankValues({ ...body, country: body.country.toUpperCase(), currency: body.currency.toUpperCase() }, body.country.toUpperCase());
    if (issues.length) bankInvalid(issues);
    if (!hasAccountIdentifier(values)) fail(422, "Some fields need attention", bankIssueText("number_required"), { code: "bank_number_required" });
    const live = db.bank.list().filter((a) => a.party_id === partyId);
    const makeDefault = shouldBecomeDefault(live, values.currency, !!values.is_default);
    if (makeDefault) clearBankDefault(partyId, values.currency);
    const t = now();
    const rec = db.bank.create({
      id: newId(),
      party_id: partyId,
      label: values.label,
      currency: values.currency,
      country: values.country,
      account_holder: values.account_holder,
      bank_name: values.bank_name,
      bank_address: values.bank_address ?? null,
      account_number: values.account_number ?? null,
      iban: values.iban ?? null,
      swift_bic: values.swift_bic ?? null,
      routing_code: values.routing_code ?? null,
      routing_type: values.routing_type ?? null,
      intermediary_bank: values.intermediary_bank ?? null,
      intermediary_swift: values.intermediary_swift ?? null,
      is_default: makeDefault,
      archived_at: null,
      version: 1,
      created_at: t,
      updated_at: t,
      verification_status: "unverified",
      verified_by: null,
      verified_at: null,
      verification_method: null,
      verification_note: null,
      details_changed_by: actingAs().id,
      details_changed_at: t,
      created_by: actingAs().id,
    });
    emit("party_bank_account.created", "party_bank_account", rec.id, { party_id: partyId, currency: rec.currency, verification_status: rec.verification_status });
    return bankRead(rec);
  });
}

export function updateBankAccount(partyId: string, accountId: string, body: PartyBankAccountUpdate, ifMatch?: string): PartyBankAccount {
  need("bank:write", "Your role can't change bank accounts.");
  needIfMatch(ifMatch);
  writableParty(partyId);
  const current = bankRecord(partyId, accountId);
  const sent = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as PartyBankAccountUpdate;
  const country = (sent.country ?? current.country).toUpperCase();
  const { values, issues } = normalizeBankValues({ ...sent, ...(sent.country ? { country } : {}), ...(sent.currency ? { currency: sent.currency.toUpperCase() } : {}) }, country);
  if (issues.length) bankInvalid(issues);
  const after = { ...current, ...values } as BankRecord;
  if (!hasAccountIdentifier(after)) fail(422, "Some fields need attention", bankIssueText("number_required"), { code: "bank_number_required" });
  const detailChanged = Object.keys(values).some((k) => !NON_DETAIL_FIELDS.has(k) && (current as Record<string, unknown>)[k] !== (values as Record<string, unknown>)[k]);
  const t = now();
  const patch: Partial<BankRecord> = { ...(values as Partial<BankRecord>) };
  if (detailChanged) Object.assign(patch, { verification_status: "unverified", verified_by: null, verified_at: null, verification_method: null, verification_note: null, details_changed_by: actingAs().id, details_changed_at: t });
  if (values.is_default || (values.currency && after.is_default)) clearBankDefault(partyId, after.currency, accountId);
  const saved = db.bank.update(accountId, patch, ifMatch);
  emit("party_bank_account.updated", "party_bank_account", accountId, { party_id: partyId, currency: saved.currency, verification_status: saved.verification_status, verification_reset: detailChanged });
  return bankRead(saved);
}

export function archiveBankAccount(partyId: string, accountId: string, ifMatch?: string): void {
  need("bank:write", "Your role can't change bank accounts.");
  needIfMatch(ifMatch);
  writableParty(partyId);
  bankRecord(partyId, accountId);
  db.bank.update(accountId, { is_default: false }, ifMatch);
  db.bank.archive(accountId);
  emit("party_bank_account.archived", "party_bank_account", accountId, { party_id: partyId });
}

export function verifyBankAccount(partyId: string, accountId: string, body: BankVerify): PartyBankAccount {
  writableParty(partyId);
  if (!db.bank.has(accountId) || db.bank.get(accountId).party_id !== partyId) notFound("Bank account");
  const rec = db.bank.get(accountId);
  const refusal = verifyRefusal(rec, actingAs());
  if (refusal === "no_permission") fail(403, "Forbidden", VERIFY_REFUSAL_TEXT.no_permission, { permission: "bank:verify" });
  if (refusal === "second_person_required") fail(403, "Forbidden", VERIFY_REFUSAL_TEXT.second_person_required, { code: "second_person_required" });
  if (refusal === "archived") fail(409, "Conflict", VERIFY_REFUSAL_TEXT.archived, { code: "subject_archived" });
  if (refusal === "already_verified") fail(409, "Conflict", VERIFY_REFUSAL_TEXT.already_verified, { code: "already_verified" });
  if (verifyNoteIssue(body.note ?? "")) invalid([{ field: "note", msg: "Say how you confirmed the details (who you called, on which number)." }]);
  const t = now();
  const saved = db.bank.update(accountId, { verification_status: "verified", verified_by: actingAs().id, verified_at: t, verification_method: body.method, verification_note: body.note.trim() });
  emit("party_bank_account.verified", "party_bank_account", accountId, { party_id: partyId, currency: saved.currency, verification_status: "verified" });
  return bankRead(saved);
}

/* ---------------- document requirements ---------------- */

const readRule = (r: DocumentRequirement): DocumentRequirement => r;

export function listDocumentRequirements(partyId: string, includeArchived = false): DocumentRequirement[] {
  if (includeArchived) need("records:archived", "Only owners and admins can see archived records.");
  party(partyId);
  return db.rules.list({ includeArchived, filter: (r) => r.party_id === partyId }).map(readRule);
}

function shipmentsRefreshed(partyId: string): number {
  return figures(partyId).active_shipments;
}

function ruleInvalid(issues: { field: string; code: keyof typeof RULE_ISSUE_TEXT }[]): never {
  const taken = issues.find((i) => i.code === "type_taken");
  if (taken) fail(409, "Conflict", RULE_ISSUE_TEXT.type_taken, { code: "document_requirement_exists" });
  return invalid(issues.map((i) => ({ field: i.field, msg: RULE_ISSUE_TEXT[i.code], type: i.code })));
}

export function createDocumentRequirement(partyId: string, body: DocumentRequirementCreate, idempotencyKey?: string): DocumentRequirementWrite {
  need("master:write", "Your role can't change document rules.");
  writableParty(partyId);
  return idempotent(idempotencyKey, () => {
    const live = db.rules.list({ filter: (r) => r.party_id === partyId });
    const issues = validateRule(body, live);
    if (issues.length) ruleInvalid(issues);
    const t = now();
    const rule = db.rules.create({
      id: newId(),
      party_id: partyId,
      document_type_code: body.document_type_code,
      document_type_name: body.name ?? "",
      name: body.name ?? null,
      level: body.level ?? "mandatory",
      needed_by_stage: body.needed_by_stage ?? "docs",
      provider: body.provider ?? "seller",
      lead_time_days: body.lead_time_days ?? null,
      originals: body.originals ?? null,
      copies: body.copies ?? null,
      legalisation: body.legalisation ?? null,
      wording: body.wording ?? null,
      labelling: body.labelling ?? null,
      notes: body.notes ?? null,
      conditions: (body.conditions ?? {}) as Record<string, unknown>,
      is_active: body.is_active ?? true,
      archived_at: null,
      version: 1,
      created_at: t,
      updated_at: t,
    });
    emit("party.document_requirement_added", "party", partyId, { party_id: partyId, document_type_code: rule.document_type_code });
    return { rule, shipments_refreshed: shipmentsRefreshed(partyId) };
  });
}

function liveRule(partyId: string, ruleId: string): DocumentRequirement {
  if (!db.rules.has(ruleId)) notFound("Document rule");
  const r = db.rules.get(ruleId);
  if (r.party_id !== partyId || r.archived_at) notFound("Document rule");
  return r;
}

export function updateDocumentRequirement(partyId: string, ruleId: string, body: DocumentRequirementUpdate, ifMatch?: string): DocumentRequirementWrite {
  need("master:write", "Your role can't change document rules.");
  needIfMatch(ifMatch);
  writableParty(partyId);
  const current = liveRule(partyId, ruleId);
  const sent = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as DocumentRequirementUpdate;
  const live = db.rules.list({ filter: (r) => r.party_id === partyId });
  const issues = validateRule({ ...current, ...sent, conditions: (sent.conditions ?? current.conditions) as DocumentRequirementCreate["conditions"] } as Partial<DocumentRequirementCreate>, live, ruleId);
  if (issues.length) ruleInvalid(issues);
  const changed = Object.entries(sent).some(([k, v]) => JSON.stringify((current as Record<string, unknown>)[k]) !== JSON.stringify(v));
  if (!changed) {
    if (versionOf(ifMatch) !== current.version) {
      fail(412, "The record changed since you loaded it", "Someone changed this record after you loaded it. Reload and try again.", { current_version: current.version });
    }
    return { rule: current, shipments_refreshed: 0 };
  }
  const patch = { ...sent, ...(sent.name !== undefined ? { document_type_name: sent.name ?? "" } : {}) } as Partial<DocumentRequirement>;
  const rule = db.rules.update(ruleId, patch, ifMatch);
  emit("party.document_requirement_updated", "party", partyId, { party_id: partyId, document_type_code: rule.document_type_code });
  return { rule, shipments_refreshed: shipmentsRefreshed(partyId) };
}

export function archiveDocumentRequirement(partyId: string, ruleId: string, ifMatch?: string): void {
  need("master:write", "Your role can't change document rules.");
  needIfMatch(ifMatch);
  writableParty(partyId);
  liveRule(partyId, ruleId);
  db.rules.update(ruleId, { is_active: false }, ifMatch);
  db.rules.archive(ruleId);
  emit("party.document_requirement_archived", "party", partyId, { party_id: partyId });
}

/* ---------------- learned facts ---------------- */

export function listFacts(partyId: string): LearnedFact[] {
  party(partyId);
  return sortFacts(db.facts.list({ filter: (f) => f.scope === "party" && f.scope_id === partyId }));
}

function decide(factId: string, decision: "confirm" | "reject", note?: string | null): LearnedFact {
  need("master:write", "Your role can't confirm or reject learned facts.");
  if (!db.facts.has(factId)) notFound("Learned fact");
  const fact = db.facts.get(factId);
  if (fact.status !== "proposed") fail(409, "Conflict", "Only a suggested fact can be confirmed or rejected.", { code: "not_proposed", status: fact.status });
  if (note !== undefined && note !== null && (note.trim().length < 1 || note.length > 1000)) invalid([{ field: "note", msg: "A note is 1 to 1000 characters." }]);
  const next = decided(fact, decision, note ?? null);
  const saved = db.facts.update(factId, { status: next.status, decided_at: next.decided_at, confirmed_at: next.confirmed_at, decision_note: next.decision_note, needs_review: false });
  // A confirmed fact that describes a document rule becomes one (unless the customer already has a rule for it).
  const s = fact.structured as { kind?: string; document_type_code?: string; wording?: string; notes?: string };
  if (decision === "confirm" && s.kind === "document_requirement" && s.document_type_code && fact.scope_id && db.parties.has(fact.scope_id)) {
    const live = db.rules.list({ filter: (r) => r.party_id === fact.scope_id });
    if (!live.some((r) => r.document_type_code === s.document_type_code)) {
      const t = now();
      db.rules.create({
        id: newId(), party_id: fact.scope_id, document_type_code: s.document_type_code, document_type_name: "", name: null, level: "mandatory", needed_by_stage: "docs", provider: "seller",
        lead_time_days: null, originals: null, copies: null, legalisation: null, wording: s.wording ?? null, labelling: null, notes: s.notes ?? `From a learned fact: ${fact.text}`,
        conditions: {}, is_active: true, archived_at: null, version: 1, created_at: t, updated_at: t,
      });
    }
  }
  emit(decision === "confirm" ? "memory.confirmed" : "memory.rejected", "party", fact.scope_id ?? factId, { party_id: fact.scope_id, memory_id: factId });
  return saved;
}

export const confirmFact = (factId: string, note?: string | null) => decide(factId, "confirm", note);
export const rejectFact = (factId: string, note?: string | null) => decide(factId, "reject", note);

/* ---------------- merge ---------------- */

/** What a merge of `partyId` (the duplicate) moves, counted the way the backend reports it. */
function mergeMoves(partyId: string): MergeMove[] {
  const moves: MergeMove[] = [
    { table: "contacts", column: "party_id", label: "Contacts", count: db.contacts.filter((c) => c.party_id === partyId && !c.archived_at).length },
    { table: "addresses", column: "party_id", label: "Addresses", count: db.addresses.filter((x) => x.party_id === partyId && !x.archived_at).length },
    { table: "party_bank_accounts", column: "party_id", label: "Bank accounts", count: db.bank.list({ filter: (x) => x.party_id === partyId }).length },
    { table: "party_document_requirements", column: "party_id", label: "Document rules", count: db.rules.list({ filter: (x) => x.party_id === partyId }).length },
    { table: "party_credit_limits", column: "party_id", label: "Credit limits", count: db.credit.list({ filter: (x) => x.party_id === partyId }).length },
    { table: "party_screenings", column: "party_id", label: "Screenings", count: db.screenings.filter((x) => x.party_id === partyId).length },
    ...(db.dependents[partyId] ?? []).map((d) => ({ table: d.subject_type, column: "party_id", label: d.label, count: d.count })),
  ];
  return moves.filter((m) => m.count > 0);
}

const takenFields = (take: readonly string[] | undefined) => (take ?? []) as MergeableField[];

export function previewMerge(partyId: string, intoPartyId: string, take?: readonly string[]): PartyMergePreview {
  const duplicate = party(partyId);
  if (!db.parties.has(intoPartyId)) notFound("Party");
  const survivor = party(intoPartyId);
  const refusal = mergeRefusal(duplicate, survivor, actingAs());
  const picks = takenFields(take);
  const bank = db.bank.list({ filter: (x) => x.party_id === partyId }).length;
  const conflicts: MergeConflict[] = conflictingTaxIds(survivor, duplicate).map((type) => ({ code: "tax_id_conflict", message: `Both records have a ${type} number and they differ. Check which one is right.` }));
  return {
    source: readParty(duplicate),
    target: readParty(survivor),
    blockers: refusal ? [MERGE_REFUSAL_TEXT[refusal]] : [],
    conflicts,
    fields: compareForMerge(survivor, duplicate).map((r) => ({
      field: r.field,
      source: r.duplicate ?? null,
      target: r.survivor ?? null,
      taken_from: r.conflict || r.fillFromDuplicate ? (picks.includes(r.field) ? "source" : "target") : null,
      result: picks.includes(r.field) ? (r.duplicate ?? null) : (r.survivor ?? null),
      note: "",
    })),
    moves: mergeMoves(partyId),
    bank_accounts_to_reverify: bank,
  };
}

export function mergeParties(partyId: string, body: PartyMergeRequest, idempotencyKey?: string): PartyMergeResult {
  return idempotent(idempotencyKey, () => {
    const duplicate = party(partyId);
    if (!db.parties.has(body.into_party_id)) notFound("Party");
    const survivor = party(body.into_party_id);
    const refusal = mergeRefusal(duplicate, survivor, actingAs());
    if (refusal === "no_permission") fail(403, "Forbidden", MERGE_REFUSAL_TEXT.no_permission, { permission: "master:write" });
    if (refusal) fail(409, "Conflict", MERGE_REFUSAL_TEXT[refusal], { code: refusal === "archived" ? "subject_archived" : "same_party" });

    const taken = Object.entries(body.fields ?? {}).filter(([, from]) => from === "source").map(([f]) => f as MergeableField);
    const conflicts: MergeConflict[] = previewMerge(partyId, body.into_party_id, taken).conflicts;
    const moves = mergeMoves(duplicate.id);
    const merged = mergedParty(survivor, duplicate, taken);
    const patch = omit(merged, ["id", "version", "created_at", "updated_at", "archived_at"]);
    const saved = db.parties.update(survivor.id, patch);

    const survivorHasPrimary = db.contacts.some((c) => c.party_id === survivor.id && c.is_primary && !c.archived_at);
    db.contacts = db.contacts.map((c) => {
      if (c.party_id !== duplicate.id || c.archived_at) return c;
      return { ...c, party_id: survivor.id, is_primary: survivorHasPrimary ? false : c.is_primary };
    });
    db.addresses = db.addresses.map((a) => {
      if (a.party_id !== duplicate.id || a.archived_at) return a;
      const clash = db.addresses.some((x) => x.party_id === survivor.id && x.kind === a.kind && x.is_default && !x.archived_at);
      return { ...a, party_id: survivor.id, is_default: clash ? false : a.is_default };
    });
    for (const b of db.bank.list().filter((x) => x.party_id === duplicate.id)) {
      const clash = db.bank.list().some((x) => x.party_id === survivor.id && x.currency === b.currency && x.is_default);
      db.bank.update(b.id, { party_id: survivor.id, is_default: clash ? false : b.is_default });
    }
    for (const r of db.rules.list({ filter: (x) => x.party_id === duplicate.id })) {
      const clash = db.rules.list({ filter: (x) => x.party_id === survivor.id && x.document_type_code === r.document_type_code }).length > 0;
      if (clash) db.rules.archive(r.id);
      else db.rules.update(r.id, { party_id: survivor.id });
    }
    for (const f of db.facts.list({ filter: (x) => x.scope_id === duplicate.id })) db.facts.update(f.id, { scope_id: survivor.id });
    db.screenings = db.screenings.map((s) => (s.party_id === duplicate.id ? { ...s, party_id: survivor.id } : s));
    for (const l of db.credit.list({ filter: (x) => x.party_id === duplicate.id })) db.credit.update(l.id, { party_id: survivor.id, valid_to: l.valid_to && l.valid_to < today() ? l.valid_to : dayBefore(today()) });

    db.dependents[survivor.id] = [...(db.dependents[survivor.id] ?? []), ...(db.dependents[duplicate.id] ?? [])];
    db.dependents[duplicate.id] = [];
    const a = figures(survivor.id);
    const b = figures(duplicate.id);
    db.figures[survivor.id] = {
      ...a,
      open_quotations: a.open_quotations + b.open_quotations,
      open_sales_orders: a.open_sales_orders + b.open_sales_orders,
      open_purchase_orders: a.open_purchase_orders + b.open_purchase_orders,
      active_shipments: a.active_shipments + b.active_shipments,
      shipments_in_transit: a.shipments_in_transit + b.shipments_in_transit,
      open_invoices: a.open_invoices + b.open_invoices,
      overdue_invoices: a.overdue_invoices + b.overdue_invoices,
      open_sales_order_value: [...a.open_sales_order_value, ...b.open_sales_order_value],
      receivables: [...a.receivables, ...b.receivables],
      last_contact_at: [a.last_contact_at, b.last_contact_at].filter(Boolean).sort().pop() ?? null,
    };
    db.figures[duplicate.id] = { ...EMPTY_FIGURES };
    db.parties.update(duplicate.id, { notes: [duplicate.notes, `Merged into ${survivor.legal_name}.`].filter(Boolean).join("\n") });
    db.parties.archive(duplicate.id);
    return { merge_id: newId(), merged_at: now(), source_party_id: duplicate.id, target: readParty(saved), moves, conflicts };
  });
}

/* ---------------- P1: screenings ---------------- */

export function listScreenings(partyId: string): PartyScreening[] {
  party(partyId);
  return structuredClone(db.screenings.filter((s) => s.party_id === partyId).sort((a, b) => b.screened_at.localeCompare(a.screened_at)));
}

export function recordScreening(partyId: string, body: PartyScreeningCreate, idempotencyKey?: string): PartyScreening {
  need("master:write", "Your role can't record screenings.");
  writableParty(partyId);
  return idempotent(idempotencyKey, () => {
    const issues = validateScreening(body);
    if (issues.length) invalid(issues.map((i) => ({ field: i.field, msg: SCREENING_ISSUE_TEXT[i.code], type: i.code })));
    const rec: PartyScreening = { id: newId(), party_id: partyId, lists: body.lists, screened_at: body.screened_at, result: body.result, note: body.note?.trim() || null, reference: body.reference?.trim() || null, reviewer_id: actingAs().id, reviewer_name: actingAs().name, created_at: now() };
    db.screenings = [rec, ...db.screenings];
    return structuredClone(rec);
  });
}

/* ---------------- credit limits and exposure ---------------- */

function readLimit(l: PartyCreditLimit): PartyCreditLimit {
  return { ...l, state: limitStatus(l, today()), source_label: SOURCE_LABEL[l.source] };
}

const SOURCE_LABEL: Record<PartyCreditLimit["source"], string> = { internal: "Set by us", credit_insurer: "Credit insurer" };

export function listCreditLimits(partyId: string, includeArchived = false): PartyCreditLimit[] {
  party(partyId);
  return db.credit.list({ includeArchived, filter: (l) => l.party_id === partyId, sort: (a, b) => (b.valid_from ?? "").localeCompare(a.valid_from ?? "") }).map(readLimit);
}

function creditLimit(partyId: string, limitId: string): PartyCreditLimit {
  if (!db.credit.has(limitId) || db.credit.get(limitId).party_id !== partyId) notFound("Credit limit");
  return db.credit.get(limitId);
}

function syncPartyLimit(partyId: string) {
  const active = activeLimit(listCreditLimits(partyId), today());
  const p = db.parties.get(partyId);
  if (p.credit_limit_amount !== (active?.amount ?? null) || p.credit_limit_currency !== (active?.currency ?? null)) {
    db.parties.update(partyId, { credit_limit_amount: active?.amount ?? null, credit_limit_currency: active?.currency ?? null });
  }
}

/** ADR 0132 §1: two live limits of one party and source can't cover the same day (409 `credit_limit_overlap`). */
function overlapCheck(partyId: string, source: string, from: string, to: string | null, exceptId: string | null): void {
  const clash = db.credit.list({ filter: (l) => l.party_id === partyId && l.source === source && l.id !== exceptId }).find((l) => (l.valid_from ?? "") <= (to ?? "9999-12-31") && (l.valid_to ?? "9999-12-31") >= from);
  if (clash) fail(409, "Conflict", "This party already has a live limit from the same source for those dates. End the current limit first (set its end date), then set the new one.", { code: "credit_limit_overlap", credit_limit_id: clash.id });
}

export function createCreditLimit(partyId: string, body: PartyCreditLimitCreate, idempotencyKey?: string): PartyCreditLimit {
  need("finance:write", "Only finance or an owner can set credit limits.");
  writableParty(partyId);
  return idempotent(idempotencyKey, () => {
    const issues = validateCreditLimit(body);
    if (issues.length) invalid(issues.map((i) => ({ field: i.field, msg: CREDIT_ISSUE_TEXT[i.code], type: i.code })));
    const from = body.valid_from ?? today();
    overlapCheck(partyId, body.source ?? "internal", from, body.valid_to ?? null, null);
    const t = now();
    const rec = db.credit.create({
      id: newId(), party_id: partyId, amount: String(body.amount), currency: body.currency, source: body.source ?? "internal", source_label: "", state: "active", insurer_name: body.insurer_name ?? null, policy_reference: body.policy_reference ?? null,
      valid_from: from, valid_to: body.valid_to ?? null, conditions: body.conditions ?? null, archived_at: null, version: 1, created_at: t, updated_at: t,
    });
    syncPartyLimit(partyId);
    return readLimit(rec);
  });
}

export function updateCreditLimit(partyId: string, limitId: string, body: PartyCreditLimitUpdate, ifMatch?: string): PartyCreditLimit {
  need("finance:write", "Only finance or an owner can set credit limits.");
  needIfMatch(ifMatch);
  writableParty(partyId);
  const current = creditLimit(partyId, limitId);
  // `undefined` leaves a field alone; `null` clears the optional ones, and means "unchanged" for amount and currency.
  const sent = Object.fromEntries(Object.entries(body).filter(([k, v]) => v !== undefined && (v !== null || !["amount", "currency"].includes(k)))) as Partial<PartyCreditLimit>;
  if (sent.amount !== undefined) sent.amount = String(sent.amount);
  const issues = validateCreditLimit({ ...current, ...sent, } as PartyCreditLimitCreate);
  if (issues.length) invalid(issues.map((i) => ({ field: i.field, msg: CREDIT_ISSUE_TEXT[i.code], type: i.code })));
  const next = { ...current, ...sent };
  overlapCheck(partyId, current.source, next.valid_from ?? "", next.valid_to ?? null, limitId);
  const saved = db.credit.update(limitId, sent, ifMatch);
  syncPartyLimit(partyId);
  return readLimit(saved);
}

export function archiveCreditLimit(partyId: string, limitId: string, ifMatch?: string): void {
  need("finance:write", "Only finance or an owner can set credit limits.");
  needIfMatch(ifMatch);
  writableParty(partyId);
  creditLimit(partyId, limitId);
  db.credit.archive(limitId, ifMatch);
  syncPartyLimit(partyId);
}

export function partyExposure(partyId: string): PartyExposure {
  const p = party(partyId);
  const f = figures(partyId);
  const active = listCreditLimits(partyId).filter((l) => l.state === "active");
  const limits = active.length ? active : p.credit_limit_amount && p.credit_limit_currency ? [{ id: "", amount: p.credit_limit_amount, currency: p.credit_limit_currency, source: "internal" as const, valid_to: null }] : [];
  return computeExposure({
    partyId,
    limits,
    baseCurrency: limits[0]?.currency ?? p.default_currency ?? "USD",
    openOrders: f.open_sales_order_value,
    unpaidInvoices: f.receivables,
    asOf: today(),
  });
}

/* ---------------- for other mock domains ---------------- */

/** Every live party, for pickers in other domains' mocks (orders, shipments) without going through hooks. */
export function allPartiesMock(): Party[] {
  return db.parties.list().map(readParty);
}
