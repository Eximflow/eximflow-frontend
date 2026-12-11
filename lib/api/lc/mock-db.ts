/**
 * In-memory state for the letters-of-credit and bank-submission mocks. They share it because they share rules:
 * a bill under an LC must fit the LC's balance, and the LC's utilisation, transitions and link removals depend
 * on its bills. `resetTradeFinanceDb()` reseeds everything (tests, the demo's reset).
 */
import { DAY } from "@/lib/api/core/mock";
import { SALES_ORDERS, SHIPMENT_BY_REF, SYSTEM_USER, docId, sid, uid } from "@/lib/api/customs/directory";
import { SUPPLIERS } from "@/lib/api/products/parties";
import { poId, purchaseOrderFixtures } from "@/lib/api/purchasing/fixtures";
import { facilitySeeds, submissionSeeds } from "@/lib/api/bank-submissions/fixtures";
import type { BankDiscrepancy, BankFacility, BankSubmission, FacilityDrawdown, SubmissionDocumentIn } from "@/lib/api/bank-submissions/types";
import { amendmentChanges, applyAmendment, isStale, scrutinyClauses } from "./logic";
import { amendmentSeeds, isoDay, lcSeeds } from "./fixtures";
import { parseConditionClause, parseDocumentClause, parseMt700, parseMt707, splitClauses } from "./mt700";
import type { LCAmendment, LCLinkType, LetterOfCredit, PresentationReceived, ScrutinyDecision } from "./types";

const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

/* ------------------------------------------------------------------ */
/* records                                                             */
/* ------------------------------------------------------------------ */

export interface ScrutinyRow {
  decision: ScrutinyDecision;
  comment: string | null;
  proposed_text: string | null;
  /** The clause text the decision was made on (stale when it differs now). */
  clause_text: string;
  decided_by: string;
  decided_at: string;
}

export interface LcRecord {
  /** Stored fields; computed ones (balance, links, transitions, countdowns) are filled on read. */
  lc: LetterOfCredit;
  raw_text: string | null;
  scrutiny_version: number;
  scrutiny: Record<string, ScrutinyRow>;
}

export interface LinkRecord {
  id: string;
  lc_id: string;
  subject_type: LCLinkType;
  subject_id: string;
  created_at: string;
  archived_at: string | null;
}

export interface AmendmentRecord {
  amendment: LCAmendment;
  raw_text: string;
}

export interface SubmissionRecord {
  /** Stored fields; names, shipments, documents, discrepancies, warnings and transitions are filled on read. */
  sub: BankSubmission;
  shipment_ids: string[];
  documents: SubmissionDocumentIn[];
  discrepancies: BankDiscrepancy[];
}

export type FacilityRecord = Omit<BankFacility, "drawn_amount" | "available_amount" | "utilised_pct" | "drawdowns" | "bank_name" | "kind_label"> & {
  drawdowns: Omit<FacilityDrawdown, "status" | "days_to_due">[];
};

export interface TradeFinanceDb {
  lcs: LcRecord[];
  /** Presentations our bank notified us of under import (applicant) LCs. */
  presentationsReceived: PresentationReceived[];
  links: LinkRecord[];
  amendments: AmendmentRecord[];
  submissions: SubmissionRecord[];
  facilities: FacilityRecord[];
  /** Next number per series ("bank_submission" → 17). */
  series: Record<string, number>;
}

/* ------------------------------------------------------------------ */
/* building LCs                                                        */
/* ------------------------------------------------------------------ */

/** Parsed 46A/47A clauses for the LC's current texts (the backend's `_write_clauses`). */
export function writeClauses(lc: LetterOfCredit): LetterOfCredit {
  return {
    ...lc,
    documents: splitClauses(lc.documents_required_text).map((c, i) => parseDocumentClause(i + 1, c)),
    conditions: splitClauses(lc.additional_conditions_text).map((c, i) => ({ id: uid(`lcc:${lc.id}:${i + 1}:${c.slice(0, 24)}`), ...parseConditionClause(i + 1, c) })),
  };
}

const EMPTY_TERMS = {
  additional_amounts: null,
  additional_conditions_text: null,
  advise_through: null,
  applicable_rules: null,
  applicant: null,
  available_with_by: null,
  beneficiary: null,
  charges: null,
  confirmation: null,
  deferred_payment: null,
  documents_required_text: null,
  draft_terms: null,
  drawee: null,
  expiry_place: null,
  final_destination: null,
  form: null,
  goods_description: null,
  instructions: null,
  issue_date: null,
  issuing_bank: null,
  latest_shipment_date: null,
  mixed_payment: null,
  partial_shipments: null,
  partial_shipments_text: null,
  place_of_receipt: null,
  port_of_discharge: null,
  port_of_loading: null,
  presentation_text: null,
  reimbursing_bank: null,
  sender_to_receiver: null,
  sequence: null,
  shipment_period: null,
  transhipment: null,
  transhipment_text: null,
} as const;

/** A stored LC from pasted MT700 text or from terms entered by hand. */
export function buildLc(o: {
  id: string;
  status: LetterOfCredit["status"];
  mt700: string | null;
  manual?: Record<string, unknown>;
  createdAt: string;
  salesOrderId?: string | null;
  shipmentId?: string | null;
  statusReason?: string | null;
  /** Import LC (applicant) fields: role, the purchase order and the supplier. */
  importFields?: Partial<LetterOfCredit>;
}): { lc: LetterOfCredit; raw_text: string | null } {
  let fields: Record<string, unknown>;
  let tags: Record<string, string> = {};
  let warnings: string[] = [];
  if (o.mt700 !== null) {
    const parsed = parseMt700(o.mt700);
    const { tags: t, documents: _d, conditions: _c, warnings: w, ...rest } = parsed;
    void _d;
    void _c;
    fields = rest;
    tags = t;
    warnings = w;
  } else {
    fields = { tolerance_plus_pct: "0", tolerance_minus_pct: "0", presentation_days: 21, ...o.manual };
  }
  const lc = {
    ...EMPTY_TERMS,
    ...fields,
    role: "beneficiary",
    purchase_order_id: null,
    purchase_order_ref: null,
    beneficiary_party_id: null,
    beneficiary_party_name: null,
    ...o.importFields,
    id: o.id,
    status: o.status,
    status_reason: o.statusReason ?? null,
    status_changed_at: o.createdAt,
    source: o.mt700 !== null ? "mt700" : "manual",
    tags,
    parse_warnings: warnings,
    amendment_count: 0,
    sales_order_id: o.salesOrderId ?? null,
    shipment_id: o.shipmentId ?? null,
    created_at: o.createdAt,
    updated_at: o.createdAt,
    version: 1,
    links: [],
    transitions: [],
    documents: [],
    conditions: [],
    balance: null,
    utilised_amount: null,
    // Opened here, so nothing was drawn before the workspace started (an imported open LC would carry these).
    opening_drawn_amount: "0.0000",
    opening_settled_amount: "0.0000",
    days_to_expiry: null,
    days_to_latest_shipment: null,
  } as unknown as LetterOfCredit;
  return { lc: writeClauses(lc), raw_text: o.mt700 };
}

/* ------------------------------------------------------------------ */
/* seeding                                                             */
/* ------------------------------------------------------------------ */

function seedLcs(): Pick<TradeFinanceDb, "lcs" | "links" | "amendments"> {
  const lcs: LcRecord[] = [];
  const links: LinkRecord[] = [];
  const amendments: AmendmentRecord[] = [];
  const seeds = lcSeeds();
  for (const s of seeds) {
    const salesOrderId = s.salesOrder ? sid("so", s.salesOrder) : null;
    const { lc, raw_text } = buildLc({ id: s.id, status: s.status, mt700: s.mt700, manual: s.manual, createdAt: ago(s.createdDaysAgo), salesOrderId, statusReason: s.statusReason });
    lcs.push({ lc, raw_text, scrutiny_version: 0, scrutiny: {} });
    for (const l of s.links) {
      const subject = l.type === "sales_order" ? sid("so", l.n as number) : SHIPMENT_BY_REF[l.n as string];
      if (!subject) throw new Error(`Unknown link target ${l.n}`);
      links.push({ id: uid(`lcl:${s.id}:${subject}`), lc_id: s.id, subject_type: l.type, subject_id: subject, created_at: ago(l.daysAgo), archived_at: null });
    }
  }
  // Accepted amendments change the LC; pending and rejected ones don't.
  for (const a of amendmentSeeds().sort((x, y) => y.daysAgo - x.daysAgo)) {
    const rec = lcs.find((r) => r.lc.id === a.lc_id)!;
    const parsed = parseMt707(a.mt707);
    const changes = amendmentChanges(rec.lc as unknown as Record<string, unknown> & LetterOfCredit, parsed);
    if (a.status === "accepted") {
      rec.lc = writeClauses(applyAmendment(rec.lc as unknown as Record<string, unknown>, changes) as unknown as LetterOfCredit);
      rec.lc.version += 1;
    }
    rec.lc.amendment_count += 1;
    amendments.push({
      raw_text: a.mt707,
      amendment: {
        id: a.id,
        lc_id: a.lc_id,
        amendment_no: parsed.number ?? rec.lc.amendment_count,
        date_of_amendment: parsed.date_of_amendment,
        changes,
        unsupported_tags: parsed.unsupported,
        status: a.status,
        created_at: ago(a.daysAgo),
        decided_at: a.status === "pending" ? null : ago(Math.max(0, a.daysAgo - 1)),
        decided_by: a.status === "pending" ? null : SYSTEM_USER,
        decision_note: a.note ?? null,
      },
    });
  }
  // Scrutiny decisions on the clause text as it stood (a stale one was made on older text).
  for (const s of seeds) {
    if (!s.scrutiny) continue;
    const rec = lcs.find((r) => r.lc.id === s.id)!;
    const clauses = scrutinyClauses(rec.lc, rec.lc.documents ?? [], rec.lc.conditions ?? [], new Date().toISOString().slice(0, 10));
    for (const [key, d] of Object.entries(s.scrutiny)) {
      const clause = clauses.find((c) => c.key === key);
      if (!clause) throw new Error(`Seeded scrutiny on ${key}, which LC ${rec.lc.lc_number} doesn't carry`);
      rec.scrutiny[key] = {
        decision: d.decision,
        comment: d.comment ?? null,
        proposed_text: d.proposed_text ?? null,
        clause_text: d.stale ? "(earlier wording)" : clause.text,
        decided_by: SYSTEM_USER,
        decided_at: ago(d.daysAgo),
      };
    }
    rec.scrutiny_version = 1;
  }
  return { lcs, links, amendments };
}

/** Import LC ids and the presentations under the issued one (the demo's applicant side). */
export const IMPORT_LC_IDS = { ningbo: uid("lc:import:ningbo:1") } as const;
const IMPORT_PO = 6;

function seedImportLcs(lcs: LcRecord[]): PresentationReceived[] {
  const po = purchaseOrderFixtures().find((p) => p.id === poId(IMPORT_PO));
  const supplier = SUPPLIERS.find((x) => x.id === po?.supplier_id);
  if (!po || !supplier) return [];
  const created = ago(40);
  const { lc } = buildLc({
    id: IMPORT_LC_IDS.ningbo,
    status: "issued",
    mt700: null,
    createdAt: created,
    importFields: { role: "applicant", purchase_order_id: po.id, purchase_order_ref: po.ref, beneficiary_party_id: po.supplier_id, beneficiary_party_name: supplier.name },
    manual: {
      lc_number: "HTB/ILC/26/00873",
      issue_date: isoDay(-30),
      expiry_date: isoDay(60),
      expiry_place: "NINGBO, CHINA",
      latest_shipment_date: isoDay(30),
      currency: "USD",
      amount: "48000.0000",
      presentation_days: 21,
      issuing_bank: "HARBOUR TRUST BANK\nMUMBAI, INDIA",
      applicant: "MERIDIAN EXPORTS PRIVATE LIMITED\nNAVI MUMBAI, INDIA",
      beneficiary: `${supplier.name}\nNINGBO, CHINA`,
      goods_description: "REACTIVE RED 195, 150 PCT, 25 KG CARTONS",
    },
  });
  lcs.push({ lc: { ...lc, status_changed_at: created }, raw_text: null, scrutiny_version: 0, scrutiny: {} });
  const base = { currency: "USD", letter_of_credit_id: IMPORT_LC_IDS.ningbo, lc_number: "HTB/ILC/26/00873", approval_id: null, available_balance: null, exceeds_available: false, decided_at: null, decision_reason: null, due_date: null, outgoing_payment_id: null, outgoing_payment_ref: null, version: 1 };
  const row = (key: string, r: Partial<PresentationReceived> & Pick<PresentationReceived, "reference" | "amount" | "discrepancies" | "documents" | "notified_on">): PresentationReceived => ({
    ...base,
    id: uid(`lcpr:${key}`),
    decision_due_on: null,
    discrepant: r.discrepancies.length > 0,
    status: "received",
    created_at: ago(3),
    updated_at: ago(3),
    ...r,
  });
  return [
    row("7781", {
      reference: "IMPBILL-7781",
      amount: "48000.0000",
      notified_on: isoDay(-3),
      decision_due_on: isoDay(12),
      documents: [{ type: "CI", count: 3 }, { type: "BL", count: 3 }, { type: "PL", count: 2 }],
      discrepancies: [{ code: "ISBP-A14", description: "Bill of lading shows a different notify party" }, { code: null, description: "Invoice total differs from the draft by USD 40" }],
    }),
    row("7790", { reference: "IMPBILL-7790", amount: "12500.0000", notified_on: isoDay(-1), decision_due_on: isoDay(14), documents: [{ type: "CI", count: 3 }, { type: "PL", count: 2 }], discrepancies: [] }),
  ];
}

function seedSubmissions(): SubmissionRecord[] {
  return submissionSeeds().map((s) => {
    const created = ago(s.createdDaysAgo);
    const sub: BankSubmission = {
      id: s.id,
      ref: s.ref,
      route: s.route,
      status: s.status,
      status_reason: s.reason ?? null,
      status_since: ago(s.settled?.daysAgo ?? s.acceptance?.daysAgo ?? s.forwardedDaysAgo ?? s.submittedDaysAgo ?? s.createdDaysAgo),
      lc_id: s.lc_id,
      bank_id: s.bank,
      drawee_id: s.drawee,
      credit_account_id: s.account,
      currency: s.currency,
      amount: s.amount,
      tenor_days: s.tenor_days,
      tenor_text: s.tenor_text,
      counterparty_bank: s.counterparty_bank,
      bank_reference: s.bank_reference,
      notes: s.notes ?? null,
      submitted_on: s.submittedDaysAgo !== undefined ? isoDay(-s.submittedDaysAgo) : null,
      forwarded_on: s.forwardedDaysAgo !== undefined ? isoDay(-s.forwardedDaysAgo) : null,
      acceptance_date: s.acceptance ? isoDay(-s.acceptance.daysAgo) : null,
      acceptance_ref: s.acceptance?.ref ?? null,
      maturity_date: s.acceptance ? isoDay(s.acceptance.maturityDays) : null,
      settled_on: s.settled ? isoDay(-s.settled.daysAgo) : null,
      settled_amount: s.settled ? (s.settled.amount ?? s.amount) : null,
      created_at: created,
      updated_at: created,
      version: 1,
      open_discrepancies: 0,
      overdue: false,
    };
    const discrepancies: BankDiscrepancy[] = (s.discrepancies ?? []).map((d, i) => ({
      id: uid(`bsd:${s.id}:${i}`),
      description: d.description,
      document_type_code: d.document_type_code,
      fee_amount: d.fee?.[0] ?? null,
      fee_currency: d.fee?.[1] ?? null,
      raised_on: isoDay(-d.raisedDaysAgo),
      resolved_on: d.resolvedDaysAgo !== undefined ? isoDay(-d.resolvedDaysAgo) : null,
      resolution_note: d.note ?? null,
      status: d.status,
      created_at: ago(d.raisedDaysAgo),
      created_by: SYSTEM_USER,
      updated_at: ago(d.resolvedDaysAgo ?? d.raisedDaysAgo),
      version: 1,
    }));
    return {
      sub,
      shipment_ids: s.shipments.map((n) => sid("sh", n)),
      documents: s.documents.map((d) => ({ document_id: docId(d.shipment, d.code), originals: d.originals ?? null, copies: d.copies ?? null })),
      discrepancies,
    };
  });
}

function seedFacilities(): FacilityRecord[] {
  return facilitySeeds().map((f) => ({
    id: f.id,
    bank_id: f.bank,
    kind: f.kind,
    name: f.name,
    currency: f.currency,
    limit_amount: f.limit,
    tenor_days: f.tenor_days,
    interest_rate_pct: f.rate,
    sanctioned_on: isoDay(-f.sanctionedDaysAgo),
    review_on: isoDay(f.reviewInDays),
    notes: null,
    archived_at: null,
    version: 1,
    created_at: ago(f.sanctionedDaysAgo),
    updated_at: ago(f.sanctionedDaysAgo),
    drawdowns: f.drawdowns.map((d) => ({
      id: d.id,
      facility_id: f.id,
      amount: d.amount,
      currency: f.currency,
      drawn_on: isoDay(-d.drawnDaysAgo),
      due_on: d.dueInDays === null ? null : isoDay(d.dueInDays),
      repaid_on: d.repaidDaysAgo !== undefined ? isoDay(-d.repaidDaysAgo) : null,
      reference: d.reference,
      shipment_id: d.shipment ? sid("sh", d.shipment) : null,
      bank_submission_id: d.submission ?? null,
    })),
  }));
}

function seed(): TradeFinanceDb {
  const lcPart = seedLcs();
  const presentationsReceived = seedImportLcs(lcPart.lcs);
  return { ...lcPart, presentationsReceived, submissions: seedSubmissions(), facilities: seedFacilities(), series: { bank_submission: 17 } };
}

/** The live state (mutable; mocks change it in place). */
export const db: TradeFinanceDb = seed();

/** Back to the seeded demo (tests, the demo's reset). */
export function resetTradeFinanceDb(): void {
  Object.assign(db, seed());
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

export function findLc(id: string): LcRecord | undefined {
  return db.lcs.find((r) => r.lc.id === id);
}

export function liveLinks(lcId: string): LinkRecord[] {
  return db.links.filter((l) => l.lc_id === lcId && !l.archived_at);
}

export function submissionsUnder(lcId: string): SubmissionRecord[] {
  return db.submissions.filter((s) => s.sub.lc_id === lcId);
}

export function nextRef(series: "bank_submission"): string {
  const n = db.series[series] ?? 1;
  db.series[series] = n + 1;
  const yy = String(new Date().getUTCFullYear() % 100).padStart(2, "0");
  return `BS-${yy}-${String(n).padStart(4, "0")}`;
}

export const salesOrderExists = (id: string) => SALES_ORDERS.some((o) => o.id === id);

/** Whether a scrutiny decision no longer applies (made on other text than the clause shows now). */
export function scrutinyStale(row: ScrutinyRow | undefined, clauseText: string): boolean {
  return !!row && isStale(clauseText, row.clause_text);
}
