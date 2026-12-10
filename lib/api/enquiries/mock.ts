/**
 * Enquiries in mock mode: the shared sales database with the backend's rules (requirement_service.py,
 * requirement_analysis_service.py): editable statuses, archive only before quoting and only without
 * live quotations/orders, transitions from the table with reasons, AI analysis behind its switch.
 */
import { defineMockOp, hasMockOp, callOp, type OpInit } from "@/lib/api/core/ops";
import { memberFixtures } from "@/lib/api/members/fixtures";
import { PICKER_MEMBERS } from "@/lib/api/reference/fixtures";
import { dec } from "@/lib/api/sales/decimal";
import { switchable, mocked } from "@/lib/api/sales/adapter";
import { registerSalesStream, withEvents } from "@/lib/api/sales/stream";
import { customerById, productById, USD_PER } from "@/lib/api/sales/fixtures/directory";
import {
  board,
  matchesText,
  newId,
  nextNumber,
  nowIso,
  page,
  quotationDetail,
  requirementDetail,
  requirementRow,
  salesDb,
  addDaysIso,
} from "@/lib/api/sales/mock/db";
import { badRequest, checkVersion, conflict, ensureLive, ensureNoDependents, notFound, requireIfMatch, unprocessable } from "@/lib/api/sales/mock/errors";
import {
  DEFAULT_VALIDITY_DAYS,
  ensureCustomer,
  ensureNotTerminal,
  ensureProducts,
  insertQuotation,
  requireRequirement,
} from "@/lib/api/sales/mock/records";
import { REQUIREMENT_ARCHIVABLE, REQUIREMENT_EDITABLE, REQUIREMENT_TRANSITIONS, transitionRefusal, type RequirementStatus } from "@/lib/api/sales/states";
import type {
  FieldResult,
  Interaction,
  QuotationLine,
  Requirement,
  RequirementAnalysis,
  RequirementCreate,
  RequirementField,
  RequirementLine,
  RequirementLineIn,
  RequirementUpdate,
} from "@/lib/api/sales/types";
import type { EnquiriesApi } from "./api";
import { enquiriesHttp } from "./http";

const ALL_STATUSES: RequirementStatus[] = ["new", "analysing", "quoted", "won", "lost", "cancelled"];

export function ensureAi(): void {
  if (!salesDb().settings.aiEnabled) {
    throw conflict("This AI feature is switched off for your workspace.", { code: "ai_feature_disabled" });
  }
}

function buildLines(input: readonly RequirementLineIn[] | null | undefined): RequirementLine[] {
  return (input ?? []).map((l, i) => ({
    id: newId(),
    line_no: i + 1,
    product_id: l.product_id ?? null,
    description: l.description,
    grade: l.grade ?? null,
    packing: l.packing ?? null,
    quantity: l.quantity === null || l.quantity === undefined ? null : String(l.quantity),
    unit: l.unit ?? null,
    specs: l.specs ?? null,
    target_price: l.target_price === null || l.target_price === undefined ? null : String(l.target_price),
    analysis: {},
  }));
}

function checkWindow(from: string | null | undefined, to: string | null | undefined) {
  if (from && to && from > to) throw conflict("The delivery window must end on or after it starts.");
}

type Person = { user_id: string; full_name: string; status: string };

/**
 * Who the mock treats as members: the live `list_members` mock when one is loaded (so a member disabled in Settings is
 * refused), else the static lists the pickers and Settings fall back to.
 */
let roster: Person[] = [...memberFixtures(), ...PICKER_MEMBERS];

async function refreshRoster(): Promise<void> {
  try {
    if (hasMockOp("list_members")) {
      roster = (await callOp("list_members")) as Person[];
      return;
    }
  } catch {
    /* fall through to the static lists */
  }
  roster = [...memberFixtures(), ...PICKER_MEMBERS];
}

/** Refresh the roster before an operation that names a member. */
async function knowMembers(owner: string | null | undefined): Promise<void> {
  if (owner && owner !== "me" && owner !== "none") await refreshRoster();
}

/** The workspace's active members by user id (the people an enquiry can be owned by). */
function activeMember(userId: string): Person | null {
  return roster.find((m) => m.user_id === userId && m.status === "active") ?? null;
}

/** The backend's `owner_not_member` check: an owner must be an active member of the workspace. */
function ownerFields(userId: string | null | undefined): { owner_user_id: string | null; owner_name: string | null } {
  if (!userId) return { owner_user_id: null, owner_name: null };
  const m = activeMember(userId);
  if (!m) throw unprocessable("The owner must be an active member of this workspace.", "owner_not_member", { field: "owner_user_id" });
  return { owner_user_id: m.user_id, owner_name: m.full_name };
}

/** `owner=me|none|<member id>` as the API reads it (an id that isn't a member of the workspace → 422). */
function ownerMatcher(owner: string | null | undefined): ((r: Requirement) => boolean) | null {
  if (!owner) return null;
  const me = salesDb().settings.me;
  if (owner === "me") return (r) => r.owner_user_id === me;
  if (owner === "none") return (r) => !r.owner_user_id;
  if (!roster.some((m) => m.user_id === owner)) throw unprocessable("Use me, none or a member of this workspace.", undefined, { field: "owner" });
  return (r) => r.owner_user_id === owner;
}

function filtered(q: { status?: readonly RequirementStatus[] | null; customer_id?: string | null; q?: string | null; owner?: string | null }): Requirement[] {
  const d = salesDb();
  const byOwner = ownerMatcher(q.owner);
  return d.requirements
    .list({
      filter: (r) =>
        (!q.status?.length || q.status.includes(r.status)) &&
        (!q.customer_id || r.customer_id === q.customer_id) &&
        (!byOwner || byOwner(r)) &&
        matchesText(q.q, r.ref, customerById(r.customer_id)?.name, r.notes, ...r.lines.map((l) => l.description)),
    })
    .sort((a, b) => b.received_at.localeCompare(a.received_at));
}

/* ------------------------------------------------------------------ AI analysis (mock run) */

const pct = (n: number) => n.toFixed(2);

function stated(value: string | null | undefined, confidence: number, quote?: string): FieldResult {
  return value
    ? { value, confidence: pct(confidence), status: "stated", evidence: [{ found: true, quote: quote ?? value }], issues: [] }
    : { value: null, confidence: null, status: "not_stated", evidence: [], issues: [] };
}

/** What a fresh AI read of the enquiry would say: stated fields, gaps, product matches, credit. */
export function analyseRequirement(r: Requirement, previousRuns = 0): RequirementAnalysis {
  const customer = customerById(r.customer_id);
  const qty = r.lines.map((l) => (l.quantity && l.unit ? `${l.quantity} ${l.unit}` : null)).filter(Boolean).join("; ");
  const fields: Record<RequirementField, FieldResult> = {
    customer: stated(customer?.name ?? null, 0.97),
    product: stated(r.lines.map((l) => l.description).join("; ") || null, 0.94),
    grade: stated(r.lines.map((l) => l.grade).filter(Boolean).join("; ") || null, 0.9),
    quantity: stated(qty || null, 0.95),
    packing: stated(r.lines.map((l) => l.packing).filter(Boolean).join("; ") || null, 0.83),
    incoterm: stated(r.incoterm ? `${r.incoterm} ${r.incoterm_place ?? ""}`.trim() : null, 0.92),
    delivery_window: stated(r.delivery_from && r.delivery_to ? `${r.delivery_from} – ${r.delivery_to}` : null, 0.88),
    payment_terms: stated(r.payment_terms, 0.87),
    documents_requested: stated(r.documents_requested.join(", ") || null, 0.86),
    destination: stated([r.destination_port, r.destination_country].filter(Boolean).join(", ") || null, 0.95),
    currency: stated(r.currency, 0.9),
    target_price: stated(r.lines.map((l) => l.target_price).filter(Boolean).join("; ") || null, 0.85),
  };
  const labels: Record<string, string> = { customer: "Customer", quantity: "Quantity", incoterm: "Incoterm", delivery_window: "Delivery window", packing: "Packing", destination: "Destination", currency: "Currency" };
  const gaps = Object.keys(labels).filter((k) => fields[k as RequirementField].status === "not_stated");
  const credit = customer?.credit_limit
    ? { currency: customer.currency, limit: customer.credit_limit, open_amount: "0.00", available: customer.credit_limit, open_orders: 0, over_limit: false }
    : null;
  return {
    requirement_id: r.id,
    status: gaps.length ? "needs_review" : "completed",
    analysed_at: nowIso(),
    runs: previousRuns + 1,
    model: "claude-sonnet",
    prompt_version: "rfq-analysis@7",
    reason: gaps.length ? `Not stated: ${gaps.map((g) => labels[g].toLowerCase()).join(", ")}.` : null,
    fields,
    gaps,
    gap_labels: gaps.map((g) => labels[g]),
    clarifying_question: gaps.length ? `Could you confirm the ${gaps.map((g) => labels[g].toLowerCase()).join(" and ")}?` : null,
    clarifying_approval_id: null,
    notes: [],
    compliance_notes: [],
    credit,
    product_matches: r.lines.map((l) => {
      const p = productById(l.product_id);
      return { line_no: l.line_no, requested: l.description, product_id: p?.id ?? null, name: p?.name ?? null, sku: p?.sku ?? null, method: p ? "exact" : "none", score: p ? 0.95 : 0, alternatives: [] };
    }),
    required_documents: [],
    term_deviations: [],
    quotation_id: null,
    quotation_approval_id: null,
  };
}

/* ------------------------------------------------------------------ the adapter */

function create(body: RequirementCreate): Requirement {
  ensureCustomer(body.customer_id);
  ensureProducts((body.lines ?? []).map((l) => l.product_id));
  checkWindow(body.delivery_from, body.delivery_to);
  // Not sent → the creating person; null → unassigned.
  const me = salesDb().settings.me;
  const owner = body.owner_user_id === undefined ? { owner_user_id: me, owner_name: activeMember(me)?.full_name ?? null } : ownerFields(body.owner_user_id);
  const now = nowIso();
  const d = salesDb();
  return d.requirements.create({
    ...owner,
    ref: nextNumber("rfq"),
    status: "new",
    source_channel: body.source_channel ?? "manual",
    lead_duplicates: 0,
    source_message_id: body.source_message_id ?? null,
    customer_id: body.customer_id ?? null,
    customer_name: null,
    trade_direction: body.trade_direction ?? "export",
    received_at: body.received_at ?? now,
    created_at: now,
    updated_at: now,
    currency: body.currency ?? null,
    incoterm: body.incoterm ?? null,
    incoterm_place: body.incoterm_place ?? null,
    destination_country: body.destination_country ?? null,
    destination_port: body.destination_port ?? null,
    delivery_from: body.delivery_from ?? null,
    delivery_to: body.delivery_to ?? null,
    payment_terms: body.payment_terms ?? null,
    documents_requested: body.documents_requested ?? [],
    notes: body.notes ?? null,
    analysis: {},
    lines: buildLines(body.lines),
    quotations: [],
    archived_at: null,
  });
}

function update(id: string, body: RequirementUpdate, ifMatch: string): Requirement {
  const d = salesDb();
  const r = requireRequirement(id);
  ensureLive(r);
  requireIfMatch(ifMatch);
  checkVersion(r.version, ifMatch);
  // An owner-only change is allowed in every status except archived (won and lost included).
  const ownerOnly = Object.entries(body).every(([k, v]) => v === undefined || k === "owner_user_id");
  if (!ownerOnly) ensureNotTerminal("requirement", r.status, REQUIREMENT_EDITABLE);
  if (body.customer_id) ensureCustomer(body.customer_id);
  checkWindow(body.delivery_from === undefined ? r.delivery_from : body.delivery_from, body.delivery_to === undefined ? r.delivery_to : body.delivery_to);
  const { lines, analysis, owner_user_id, ...rest } = body;
  const patch: Partial<Requirement> = {};
  if (owner_user_id !== undefined) Object.assign(patch, ownerFields(owner_user_id));
  for (const [k, v] of Object.entries(rest)) if (v !== undefined) (patch as Record<string, unknown>)[k] = v;
  if (lines) {
    ensureProducts(lines.map((l) => l.product_id));
    patch.lines = buildLines(lines);
  }
  if (analysis !== undefined) patch.analysis = (analysis ?? {}) as Requirement["analysis"];
  return d.requirements.update(id, patch);
}

function archive(id: string, ifMatch: string | undefined): void {
  const d = salesDb();
  const r = requireRequirement(id);
  ensureLive(r);
  if (!REQUIREMENT_ARCHIVABLE.has(r.status)) {
    throw conflict("Only an enquiry that hasn't been quoted can be archived. Mark it lost or cancel it instead.", { code: "not_a_draft", status: r.status });
  }
  ensureNoDependents([
    { subject_type: "quotation", label: "Quotations", refs: d.quotations.list({ filter: (q) => q.requirement_id === id }).map((q) => q.ref) },
    { subject_type: "sales_order", label: "Sales orders", refs: d.salesOrders.list({ filter: (s) => s.requirement_id === id }).map((s) => s.ref) },
  ]);
  requireIfMatch(ifMatch);
  checkVersion(r.version, ifMatch);
  d.requirements.archive(id);
}

function restore(id: string): Requirement {
  const r = requireRequirement(id);
  if (!r.archived_at) throw badRequest("This record isn't archived.");
  return salesDb().requirements.restore(id);
}

function transition(id: string, to: RequirementStatus, reason: string | null | undefined, ifMatch?: string): Requirement {
  const r = requireRequirement(id);
  ensureLive(r);
  checkVersion(r.version, ifMatch);
  const refusal = transitionRefusal("requirement", REQUIREMENT_TRANSITIONS, r.status, to, reason);
  if (refusal) throw conflict(refusal.message, refusal.code === "bad_transition" ? { from: r.status, to } : { to });
  return salesDb().requirements.update(id, { status: to });
}

function analysis(id: string): RequirementAnalysis {
  requireRequirement(id);
  const found = salesDb().analyses.get(id);
  if (!found) throw notFound("This enquiry hasn't been analysed yet.");
  return found;
}

function analyse(id: string): RequirementAnalysis {
  ensureAi();
  const d = salesDb();
  const r = requireRequirement(id);
  ensureLive(r);
  const result = analyseRequirement(r, d.analyses.get(id)?.runs ?? 0);
  d.analyses.set(id, result);
  if (r.status === "new") d.requirements.update(id, { status: "analysing" });
  return result;
}

/** Price per unit from the buyer's history (here: the product list price in the quotation currency). */
function lastPrice(productId: string | null, currency: string): string | null {
  const p = productById(productId);
  if (!p) return null;
  return dec(p.price_usd).div(USD_PER[currency] ?? "1").round(4).toString();
}

function lastCost(productId: string | null, currency: string): string | null {
  const p = productById(productId);
  if (!p) return null;
  return dec(p.cost_usd).div(USD_PER[currency] ?? "1").round(4).toString();
}

function draftQuotation(id: string, body: { currency?: string | null; incoterm?: Requirement["incoterm"]; payment_terms?: string | null; valid_until?: string | null } | null | undefined) {
  const d = salesDb();
  const r = requireRequirement(id);
  ensureLive(r);
  ensureNotTerminal("requirement", r.status, REQUIREMENT_EDITABLE);
  if (!r.customer_id) throw conflict("Link the requirement to a customer before drafting a quotation.");
  const customer = customerById(r.customer_id);
  if (!customer) throw conflict("Choose an existing customer.");
  if (!r.lines.length) throw conflict("Add at least one line first.");
  const noQty = r.lines.filter((l) => !l.quantity || !l.unit).map((l) => l.line_no);
  if (noQty.length) throw conflict(`Add the quantity and unit to line ${noQty.join(", ")} before drafting a quotation.`, { lines: noQty });
  const currency = body?.currency ?? r.currency ?? customer.currency ?? d.settings.baseCurrency;
  const incoterm = body?.incoterm ?? r.incoterm ?? "FOB";
  const lines: QuotationLine[] = r.lines.map((l) => {
    const price = lastPrice(l.product_id, currency);
    const cost = lastCost(l.product_id, currency);
    const p = productById(l.product_id);
    return {
      id: newId(),
      line_no: l.line_no,
      requirement_line_id: l.id,
      product_id: l.product_id,
      description: (l.grade ? `${l.description}, ${l.grade}` : l.description).slice(0, 1000),
      quantity: l.quantity as string,
      unit: l.unit as string,
      packing: l.packing,
      unit_price: price,
      discount_pct: "0",
      price_source: price ? "last_sales_order" : "none",
      price_source_ref: price ? "Last order price" : null,
      unit_cost: cost,
      cost_source: cost ? "purchase_order" : null,
      cost_source_ref: cost ? "Latest supplier PO" : null,
      supplier_id: p?.supplier_id ?? null,
      line_amount: null,
      line_discount: null,
      line_total: null,
    };
  });
  const q = insertQuotation(
    {
      requirement_id: r.id,
      customer_id: r.customer_id,
      trade_direction: r.trade_direction,
      currency,
      incoterm,
      incoterm_place: r.incoterm_place,
      payment_terms: body?.payment_terms ?? r.payment_terms,
      valid_until: body?.valid_until ?? addDaysIso(DEFAULT_VALIDITY_DAYS),
    },
    lines,
  );
  const a = d.analyses.get(id);
  if (a) d.analyses.set(id, { ...a, quotation_id: q.id });
  return quotationDetail(q);
}

function followUps(id: string, query?: { cursor?: string | null; limit?: number | null }) {
  const rows = salesDb()
    .interactions.filter((i) => i.subject_id === id)
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  return page(rows, query ?? {});
}

function logFollowUp(body: OpInit<"log_interaction">["body"]): Interaction {
  if (!body) throw badRequest("Missing body");
  if (!body.summary.trim()) throw conflict("Write what happened.");
  const now = nowIso();
  const labels: Record<string, string> = { call: "Call", meeting: "Meeting", visit: "Visit", email: "Email", whatsapp: "WhatsApp", follow_up: "Follow-up", note: "Note" };
  const row: Interaction = {
    id: newId(),
    subject_type: body.subject_type,
    subject_id: body.subject_id,
    kind: body.kind,
    kind_label: labels[body.kind],
    direction: body.direction ?? "outbound",
    summary: body.summary,
    outcome: body.outcome ?? null,
    next_step: body.next_step ?? null,
    next_step_at: body.next_step_at ?? null,
    occurred_at: body.occurred_at,
    duration_minutes: body.duration_minutes ?? null,
    contact_id: body.contact_id ?? null,
    created_at: now,
    created_by: salesDb().settings.me,
    version: 1,
  };
  salesDb().interactions.unshift(row);
  return row;
}

const enquiriesBase: EnquiriesApi = {
  list: async (q) => {
    await knowMembers(q.owner);
    return mocked(() => {
      const p = page(filtered(q), q);
      return { items: p.items.map(requirementRow), next_cursor: p.next_cursor };
    });
  },
  board: async (q) => {
    await knowMembers(q.owner);
    return mocked(() => board(filtered(q).map(requirementRow), q.group_by, q.status?.length ? q.status : ALL_STATUSES, { showEmpty: q.show_empty, totalsVisible: false }));
  },
  get: (id) => mocked(() => requirementDetail(requireRequirement(id))),
  create: async (body) => {
    await knowMembers(body.owner_user_id);
    return mocked(() => requirementDetail(create(body)));
  },
  update: async (id, body, version) => {
    await knowMembers(body.owner_user_id);
    return mocked(() => requirementDetail(update(id, body, `W/"${version}"`)));
  },
  archive: (id, version) => mocked(() => archive(id, `W/"${version}"`)),
  restore: (id) => mocked(() => requirementDetail(restore(id))),
  transition: (id, body, version) => mocked(() => requirementDetail(transition(id, body.to, body.reason, version === undefined ? undefined : `W/"${version}"`))),
  analysis: (id) => mocked(() => analysis(id)),
  analyse: (id) => mocked(() => analyse(id)),
  draftQuotation: (id, body) => mocked(() => draftQuotation(id, body)),
  followUps: (id, query) => mocked(() => followUps(id, query)),
  logFollowUp: (body) => mocked(() => logFollowUp(body)),
};

type R = Requirement;
const req = (type: string) => ([id]: [string]): [string, "requirement", string][] => [[`requirement.${type}`, "requirement", id]];

/** The mock adapter; each write is announced on the mock stream like the backend's event bus does. */
export const enquiriesMock: EnquiriesApi = withEvents(enquiriesBase, {
  create: (_a: unknown, r: R) => [["requirement.created", "requirement", r.id]],
  update: req("updated"),
  archive: req("archived"),
  restore: req("restored"),
  transition: req("status_changed"),
  analyse: req("analysed"),
  draftQuotation: (_a: unknown, q: { id: string }) => [["quotation.created", "quotation", q.id]],
});

registerSalesStream();

export const enquiriesApi: EnquiriesApi = switchable({ mock: enquiriesMock, http: enquiriesHttp });

/* ------------------------------------------------------------------ generic `callOp` in mock mode */

let registered = false;

/** Serve the enquiry operations to generic code (`useOp("get_requirement")`) in mock mode. */
export function registerEnquiryMockOps(): void {
  if (registered) return;
  registered = true;
  const id = (init: { path?: unknown }) => (init.path as { requirement_id: string }).requirement_id;
  defineMockOp("list_requirements", (init) => {
    const q = init.query ?? {};
    return q.group_by ? enquiriesMock.board({ ...q, group_by: q.group_by }) : enquiriesMock.list(q);
  });
  defineMockOp("get_requirement", (init) => enquiriesMock.get(id(init)));
  defineMockOp("create_requirement", async (init) => {
    await knowMembers(init.body?.owner_user_id);
    return mocked(() => requirementDetail(create(init.body!)));
  });
  defineMockOp("update_requirement", async (init) => {
    await knowMembers(init.body?.owner_user_id);
    return mocked(() => requirementDetail(update(id(init), init.body ?? {}, init.ifMatch ?? "")));
  });
  defineMockOp("delete_requirement", (init) =>
    mocked(() => {
      archive(id(init), init.ifMatch);
      return undefined;
    }),
  );
  defineMockOp("restore_requirement", (init) => enquiriesMock.restore(id(init)));
  defineMockOp("transition_requirement", (init) => mocked(() => requirementDetail(transition(id(init), init.body!.to, init.body!.reason, init.ifMatch))));
  defineMockOp("requirement_analysis", (init) => enquiriesMock.analysis(id(init)));
  defineMockOp("analyse_requirement", (init) => enquiriesMock.analyse(id(init)));
  defineMockOp("draft_quotation", (init) => enquiriesMock.draftQuotation(id(init), init.body ?? undefined));
  defineMockOp("list_interactions", (init) => mocked(() => followUps(init.query!.subject_id ?? "", init.query)));
  defineMockOp("log_interaction", (init) => enquiriesMock.logFollowUp(init.body!));
}

registerEnquiryMockOps();
