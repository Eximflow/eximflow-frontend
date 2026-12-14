/**
 * Bank guarantees in mock mode, with the backend's rules (bank_guarantee_service.py, #284): parties must exist
 * and the issuing bank carry the role bank; at most one linked record and it must exist; the claim period can't
 * end before the issue date; a draft takes every field, an active one not the amount, currency or issue date;
 * the status machine (draft, active, reduced, claimed, released, expired, cancelled) with a reason to cancel;
 * reductions lower the amount, claims stay within it, extensions move the expiry later. Errors use the backend's
 * problem codes (`linked_record_invalid`, `reduction_not_lower`, `transition_not_allowed`…).
 * Nothing here moves money or talks to a bank: people record what the bank did.
 */
import { mockPage } from "@/lib/api/core/mock";
import { defineMockOp } from "@/lib/api/core/ops";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { newId, uid } from "@/lib/api/customs/directory";
import { addDaysIso, conflict, daysBetween, ensureVersion, notFound, nowIso, requireIfMatch, requirePermission, run, todayIso, unprocessable } from "@/lib/api/customs/mock-support";
import type { GuaranteesApi } from "./api";
import { LINK_DIRECTORY, LINK_TYPE, OWN_PARTY, counterpartyId, guaranteeSeeds, isBank, partyName } from "./fixtures";
import { LINK_KINDS, allowedEventKinds, allowedTransitions, isEditable, isLive, lockedWhenActive } from "./logic";
import type { BankGuarantee, BankGuaranteeCreate, GuaranteeEvent, GuaranteeEventCreate, GuaranteeStatus } from "./types";

interface Rec {
  g: Omit<BankGuarantee, "events" | "current_amount" | "days_to_expiry" | "linked" | "applicant_name" | "beneficiary_name" | "issuing_bank_name">;
  events: GuaranteeEvent[];
}

const SEQ = { n: 0 };

function seed(): Rec[] {
  const today = todayIso();
  return guaranteeSeeds().map((s) => {
    const id = uid(`guarantee:${s.key}`);
    const cp = counterpartyId(s.counterparty);
    const issued = s.direction === "issued";
    const link = s.link ? LINK_DIRECTORY[s.link.kind][s.link.index]! : null;
    const created = new Date(Date.now() - s.issuedDaysAgo * 86_400_000).toISOString();
    const events: GuaranteeEvent[] = (s.events ?? []).map((e, i) => ({
      id: newId("gevt"),
      guarantee_id: id,
      kind: e.kind,
      on_date: addDaysIso(today, -e.daysAgo),
      amount: e.amount ?? null,
      result: e.result ?? null,
      note: e.note ?? null,
      created_at: new Date(Date.now() - (e.daysAgo - i * 0.01) * 86_400_000).toISOString(),
    }));
    const g: Rec["g"] = {
      id,
      direction: s.direction,
      instrument: s.instrument,
      purpose: s.purpose,
      rules: s.rules,
      amount: s.amount,
      currency: s.currency,
      issue_date: addDaysIso(today, -s.issuedDaysAgo),
      expiry_date: addDaysIso(today, s.expiryInDays),
      claim_period_end: s.claimEndInDays === null ? null : addDaysIso(today, s.claimEndInDays),
      applicant_id: issued ? OWN_PARTY.id : cp,
      beneficiary_id: issued ? cp : OWN_PARTY.id,
      issuing_bank_id: counterpartyId(s.bank),
      our_ref: s.ourRef,
      bank_ref: s.bankRef,
      sales_order_id: s.link?.kind === "sales_order_id" ? link!.id : null,
      purchase_order_id: s.link?.kind === "purchase_order_id" ? link!.id : null,
      lc_id: s.link?.kind === "lc_id" ? link!.id : null,
      customs_declaration_id: s.link?.kind === "customs_declaration_id" ? link!.id : null,
      status: s.status,
      status_reason: s.statusReason ?? null,
      notes: s.notes ?? null,
      archived_at: null,
      version: 1 + events.length,
      created_at: created,
      updated_at: created,
    };
    return { g, events };
  });
}

let state: Rec[] = seed();

/** Back to the seeded demo data (tests, the demo's reset). */
export function resetGuaranteeDb(): void {
  state = seed();
  SEQ.n = 0;
}

/* ------------------------------------------------------------------ */
/* reads                                                               */
/* ------------------------------------------------------------------ */

const fmt = (n: number | string) => Number(n).toFixed(2);

/** What a claim may still draw, like the backend's outstanding_amount: replay the events oldest first; a reduction sets the new amount, a paid claim draws from it. */
const amountNow = (r: Rec): string => {
  let now = Number(r.g.amount);
  const ordered = [...r.events].sort((a, b) => a.on_date.localeCompare(b.on_date) || a.created_at.localeCompare(b.created_at));
  for (const e of ordered) {
    if (e.amount == null) continue;
    if (e.kind === "reduction") now = Math.min(now, Number(e.amount));
    else if (e.kind === "claim" && e.result === "paid") now = Math.max(now - Number(e.amount), 0);
  }
  return fmt(now);
};

function linkOf(g: Rec["g"]): BankGuarantee["linked"] {
  for (const k of LINK_KINDS) {
    const id = g[k];
    if (id) return { type: LINK_TYPE[k], id, ref: LINK_DIRECTORY[k].find((o) => o.id === id)?.ref ?? null };
  }
  return null;
}

function read(r: Rec): BankGuarantee {
  const { g } = r;
  return {
    ...g,
    amount: fmt(g.amount),
    current_amount: amountNow(r),
    applicant_name: partyName(g.applicant_id),
    beneficiary_name: partyName(g.beneficiary_id),
    issuing_bank_name: partyName(g.issuing_bank_id),
    linked: linkOf(g),
    days_to_expiry: daysBetween(todayIso(), g.expiry_date),
    events: [...r.events].sort((a, b) => a.on_date.localeCompare(b.on_date) || a.created_at.localeCompare(b.created_at)),
  };
}

function requireRec(id: string): Rec {
  const r = state.find((x) => x.g.id === id);
  if (!r) notFound("We couldn't find that bank guarantee.");
  return r;
}

/* ------------------------------------------------------------------ */
/* checks                                                              */
/* ------------------------------------------------------------------ */

function checkParties(applicant: string, beneficiary: string, bank: string) {
  if (!partyName(applicant) || !partyName(beneficiary)) unprocessable("We couldn't find that party in this workspace.", "party_not_found");
  if (!partyName(bank)) unprocessable("We couldn't find that bank.", "bank_not_found");
  if (!isBank(bank)) unprocessable(`${partyName(bank)} isn't recorded as a bank. Pick a party with the role bank.`, "party_role_mismatch");
}

function checkDates(g: Rec["g"]) {
  if (g.expiry_date < g.issue_date) unprocessable("The expiry date can't be before the issue date.", "expiry_before_issue");
  if (g.claim_period_end && g.claim_period_end < g.issue_date) unprocessable("The claim period can't end before the issue date.", "claim_period_before_issue");
}

function checkMoney(amount: string, currency: string) {
  if (!/^[A-Z]{3}$/.test(currency)) unprocessable("Choose an ISO 4217 currency for the guarantee.", "currency_invalid");
  const places = currency === "JPY" || currency === "KRW" || currency === "VND" ? 0 : 2;
  const decimals = amount.split(".")[1]?.replace(/0+$/, "").length ?? 0;
  if (decimals > places) unprocessable(`${currency} amounts can't have that many decimal places.`, "amount_precision");
}

function checkLink(g: Rec["g"]) {
  const given = LINK_KINDS.filter((k) => g[k]);
  const message = "Link the guarantee to at most one order, letter of credit or customs record, and pick one that exists.";
  if (given.length > 1) unprocessable(message, "linked_record_invalid");
  const k = given[0];
  if (k && !LINK_DIRECTORY[k].some((o) => o.id === g[k])) unprocessable(message, "linked_record_invalid");
}

const money = (amount: string, currency: string) => `${currency} ${Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function emit(type: string, r: Rec) {
  emitMockStreamEvent({ type, subject_type: "bank_guarantee", subject_id: r.g.id, payload: { ref: r.g.our_ref } });
}

function touch(r: Rec, status?: GuaranteeStatus, reason?: string | null) {
  if (status) r.g.status = status;
  if (reason !== undefined) r.g.status_reason = reason;
  r.g.version += 1;
  r.g.updated_at = nowIso();
}

/* ------------------------------------------------------------------ */
/* the adapter                                                         */
/* ------------------------------------------------------------------ */

export const guaranteesMock: GuaranteesApi = {
  list: (query = {}) =>
    run(() => {
      requirePermission("finance:read");
      let rows = state.map(read);
      if (query.direction) rows = rows.filter((g) => g.direction === query.direction);
      if (query.status) rows = rows.filter((g) => g.status === query.status);
      if (query.expiring_within_days != null) rows = rows.filter((g) => isLive(g.status) && g.days_to_expiry >= 0 && g.days_to_expiry <= query.expiring_within_days!);
      if (query.linked_record) rows = rows.filter((g) => g.linked?.id === query.linked_record);
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      return mockPage(rows, { cursor: query.cursor, limit: query.limit ?? undefined });
    }),
  get: (id) =>
    run(() => {
      requirePermission("finance:read");
      return read(requireRec(id));
    }),
  create: (body: BankGuaranteeCreate) =>
    run(() => {
      requirePermission("finance:write");
      SEQ.n += 1;
      const g: Rec["g"] = {
        id: newId("guarantee"),
        direction: body.direction,
        instrument: body.instrument,
        purpose: body.purpose,
        rules: body.rules ?? "none",
        amount: String(body.amount),
        currency: body.currency,
        issue_date: body.issue_date,
        expiry_date: body.expiry_date,
        claim_period_end: body.claim_period_end ?? null,
        applicant_id: body.applicant_id,
        beneficiary_id: body.beneficiary_id,
        issuing_bank_id: body.issuing_bank_id,
        our_ref: body.our_ref || null,
        bank_ref: body.bank_ref ?? null,
        sales_order_id: body.sales_order_id ?? null,
        purchase_order_id: body.purchase_order_id ?? null,
        lc_id: body.lc_id ?? null,
        customs_declaration_id: body.customs_declaration_id ?? null,
        status: "draft",
        status_reason: null,
        notes: body.notes ?? null,
        archived_at: null,
        version: 1,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      checkParties(g.applicant_id, g.beneficiary_id, g.issuing_bank_id);
      checkMoney(g.amount, g.currency);
      checkDates(g);
      checkLink(g);
      const r: Rec = { g, events: [] };
      state.push(r);
      emit("bank_guarantee.created", r);
      return read(r);
    }),
  update: (id, body, version) =>
    run(() => {
      requirePermission("finance:write");
      const r = requireRec(id);
      if (!isEditable(r.g.status)) conflict(`A guarantee that is ${r.g.status} can't be changed.`, "not_editable", { status: r.g.status });
      ensureVersion(version, r.g.version);
      const next = { ...r.g } as Record<string, unknown>;
      for (const [k, v] of Object.entries(body)) {
        if (v === undefined) continue;
        if (r.g.status !== "draft" && (lockedWhenActive as readonly string[]).includes(k) && String(v) !== String(next[k])) unprocessable(`Once a guarantee is active its ${k.replace("_", " ")} can't change. Record a reduction or an extension instead.`, "field_locked", { field: k });
        next[k] = k === "amount" && v !== null ? String(v) : v;
      }
      const g = next as Rec["g"];
      checkParties(g.applicant_id, g.beneficiary_id, g.issuing_bank_id);
      checkMoney(g.amount, g.currency);
      checkDates(g);
      if (Object.keys(body).some((k) => (LINK_KINDS as readonly string[]).includes(k))) checkLink(g);
      r.g = g;
      touch(r);
      emit("bank_guarantee.updated", r);
      return read(r);
    }),
  addEvent: (id, body: GuaranteeEventCreate, version) =>
    run(() => {
      requirePermission("finance:write");
      const r = requireRec(id);
      const kind = body.kind;
      if (!allowedEventKinds({ status: r.g.status, events: r.events }).includes(kind)) conflict(`A guarantee that is ${r.g.status} can't take a ${kind}.`, "event_not_allowed", { status: r.g.status, kind });
      ensureVersion(version, r.g.version);
      if (body.on_date < r.g.issue_date && kind !== "extension") unprocessable("That date is before the guarantee was issued.", "event_before_issue");
      const needsAmount = kind === "reduction" || kind === "claim";
      if (needsAmount && body.amount == null) unprocessable(`A ${kind} needs an amount.`, "amount_required", { kind });
      if (!needsAmount && body.amount != null) unprocessable(`A ${kind} doesn't take that field.`, "event_invalid", { kind });
      if (kind === "claim" && !body.result) unprocessable("A claim needs a result: paid, refused or pending.", "result_required");
      if (kind !== "claim" && body.result) unprocessable(`A ${kind} doesn't take that field.`, "event_invalid", { kind });
      const current = amountNow(r);
      const amount = body.amount == null ? null : String(body.amount);
      let status = r.g.status;
      let reason: string | null | undefined;
      if (kind === "reduction") {
        checkMoney(amount!, r.g.currency);
        if (Number(amount) >= Number(current)) unprocessable(`A reduction must lower the amount below ${money(current, r.g.currency)}.`, "reduction_not_lower", { current });
        status = "reduced";
      } else if (kind === "claim") {
        checkMoney(amount!, r.g.currency);
        if (Number(amount) > Number(current)) unprocessable(`A claim can't be more than the current amount of ${money(current, r.g.currency)}.`, "claim_exceeds_amount", { current });
        if (body.result === "paid") status = "claimed";
      } else if (kind === "extension") {
        if (body.on_date <= r.g.expiry_date) unprocessable(`An extension must move the expiry date later than ${r.g.expiry_date}.`, "extension_not_later", { expiry: r.g.expiry_date });
        r.g.expiry_date = body.on_date;
      } else {
        status = "released";
        reason = body.note ?? null;
      }
      r.events.push({ id: newId("gevt"), guarantee_id: r.g.id, kind, on_date: body.on_date, amount: amount === null ? null : fmt(amount), result: body.result ?? null, note: body.note ?? null, created_at: nowIso() });
      touch(r, status, reason);
      emit(`bank_guarantee.${kind === "reduction" ? "reduced" : kind === "claim" ? "claimed" : kind === "extension" ? "extended" : "released"}`, r);
      return read(r);
    }),
  transition: (id, body, version) =>
    run(() => {
      requirePermission("finance:write");
      const r = requireRec(id);
      if (!allowedTransitions(r.g.status).includes(body.to)) conflict(`A guarantee that is ${r.g.status} can't be moved to ${body.to}.`, "transition_not_allowed", { status: r.g.status, to: body.to });
      if (body.to === "cancelled" && !body.reason?.trim()) unprocessable("Say why you are cancelling this guarantee.", "reason_required");
      ensureVersion(version, r.g.version);
      if (body.to === "released") r.events.push({ id: newId("gevt"), guarantee_id: r.g.id, kind: "release", on_date: todayIso(), amount: null, result: null, note: body.reason ?? null, created_at: nowIso() });
      touch(r, body.to, body.to === "active" ? null : (body.reason ?? null));
      emit(`bank_guarantee.${body.to === "active" ? "activated" : body.to}`, r);
      return read(r);
    }),
};

let registered = false;

/** Answer the guarantee operations in mock mode (so `callOp` works too). Idempotent. */
export function registerGuaranteeMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_bank_guarantees", ({ query }) => guaranteesMock.list(query ?? {}));
  defineMockOp("get_bank_guarantee", ({ path }) => guaranteesMock.get(path!.guarantee_id));
  defineMockOp("create_bank_guarantee", ({ body }) => guaranteesMock.create(body!));
  defineMockOp("update_bank_guarantee", ({ path, body, ifMatch }) => guaranteesMock.update(path!.guarantee_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("add_bank_guarantee_event", ({ path, body, ifMatch }) => guaranteesMock.addEvent(path!.guarantee_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("transition_bank_guarantee", ({ path, body, ifMatch }) => guaranteesMock.transition(path!.guarantee_id, body!, requireIfMatch(ifMatch)));
}
