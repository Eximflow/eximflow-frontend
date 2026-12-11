/**
 * Commission agreements and the order's agent in mock mode, with the backend's rules (commission_agreement_service.py,
 * ADR 0411): master data (`master:read` / `master:write`), terms hidden (and writes refused, 403 `costs_hidden`) for
 * readers without cost and margin visibility, the basis decides rate or amount, one active agreement per order or
 * 409 `agreement_ambiguous` with candidates, none sets no agreement and warns, archive refused while an open order uses it.
 */
import { DAY, fromNow } from "@/lib/api/core/mock";
import { defineMockOp } from "@/lib/api/core/ops";
import { mockPartiesApi } from "@/lib/api/parties/mock/adapter";
import { REPRESENTATIVE_ROLE } from "@/lib/api/parties/logic/party";
import { customerById } from "@/lib/api/sales/fixtures/directory";
import { salesDb, salesOrderDetail } from "@/lib/api/sales/mock/db";
import { ensureLive } from "@/lib/api/sales/mock/errors";
import { ensureNotTerminal, requireSalesOrder } from "@/lib/api/sales/mock/records";
import { SALES_ORDER_OPEN } from "@/lib/api/sales/states";
import { add, cmp, isDecimal, minorUnits, round } from "@/lib/api/setup/decimal";
import { actorCan, audit, checkIfMatch, mockTable, mockUuid, nowIso, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { commissionAccrualFixtures, commissionAgreementFixtures } from "./fixtures";
import { isRateBasis, type AgreementCandidate, type CommissionAccrual, type CommissionAgreement, type CommissionAgreementCreate, type CommissionAgreementUpdate, type CommissionSummaryRow, type CommissionsApi } from "./types";

type Stored = CommissionAgreement & { archived_at: string | null; created_at: string };

export const commissionAgreementsTable = mockTable<Stored>(() => commissionAgreementFixtures().map((a, i) => ({ ...a, archived_at: null, created_at: fromNow(-(400 - i) * DAY) })), "Commission agreement");

export const commissionAccrualsTable = mockTable<CommissionAccrual>(commissionAccrualFixtures, "Commission item");

const SUBJECT = "commission_agreement";

/** Cost and margin visibility on sales orders (`canSeeCosts`): finance readers and traders. */
const costsVisible = () => actorCan("finance:read") || actorCan("trade:write");

function costsHidden() {
  return problem(403, "Your role can't see or change commission terms.", { code: "costs_hidden" });
}

function view(stored: Stored): CommissionAgreement {
  const { archived_at: _archivedAt, created_at: _createdAt, ...row } = stored;
  void _archivedAt;
  void _createdAt;
  if (costsVisible()) return { ...row, costs_visible: true, hidden_fields: [] };
  return { ...row, rate_pct: null, amount: null, costs_visible: false, hidden_fields: ["cost", "margin"] };
}

/** Amounts read as null without cost visibility. */
function accrualView(a: CommissionAccrual): CommissionAccrual {
  return costsVisible() ? { ...a, costs_visible: true } : { ...a, amount: null, basis_amount: null, costs_visible: false };
}

const code = (status: number, detail: string, c: string, details?: Record<string, unknown>) => problem(status, detail, { code: c, details });

async function agentOf(agentId: string): Promise<{ name: string }> {
  const party = await mockPartiesApi.get(agentId).catch(() => null);
  if (!party) throw code(422, "Choose an existing sales representative.", "agent_not_found");
  if (!party.roles.includes(REPRESENTATIVE_ROLE)) throw code(422, `${party.legal_name} isn't a sales representative. Give the party that role first.`, "party_role_mismatch");
  return { name: party.display_name || party.legal_name };
}

async function checkTerms(t: { basis: CommissionAgreement["basis"]; rate_pct?: string | number | null; amount?: string | number | null; currency?: string | null; valid_from: string; valid_to?: string | null; scope_countries?: string[] | null; scope_buyer_ids?: string[] | null }) {
  const rate = t.rate_pct === null || t.rate_pct === undefined || t.rate_pct === "" ? null : String(t.rate_pct);
  const amount = t.amount === null || t.amount === undefined || t.amount === "" ? null : String(t.amount);
  const currency = t.currency ? t.currency.toUpperCase() : null;
  if (isRateBasis(t.basis)) {
    if (rate === null || amount !== null || currency !== null) throw code(422, "A percentage basis takes a rate and no amount or currency.", "basis_fields_invalid");
    if (!isDecimal(rate) || cmp(rate, 0) <= 0 || cmp(rate, 100) > 0) throw code(422, "The rate must be above 0 and at most 100.", "basis_fields_invalid");
  } else {
    if (amount === null || currency === null || rate !== null) throw code(422, "A fixed basis takes an amount and its currency and no rate.", "basis_fields_invalid");
    if (!isDecimal(amount) || cmp(amount, 0) <= 0) throw code(422, "The amount must be above 0.", "basis_fields_invalid");
    if (!/^[A-Z]{3}$/.test(currency)) throw code(422, "That currency code isn't valid.", "currency_invalid");
    // A per-order amount is money in its currency; a per-unit one may be finer (0.0150).
    if (t.basis === "fixed_per_order" && cmp(round(amount, minorUnits(currency)), amount) !== 0) throw code(422, `An amount in ${currency} can't have that many decimals.`, "amount_precision");
  }
  if (t.valid_to && t.valid_to < t.valid_from) throw code(422, "The agreement can't end before it starts.", "agreement_dates");
  const countries = [...new Set((t.scope_countries ?? []).map((c) => c.trim().toUpperCase()))];
  const bad = countries.find((c) => !/^[A-Z]{2}$/.test(c));
  if (bad) throw code(422, `${bad} isn't a country code.`, "scope_country_invalid");
  const buyers = [...new Set(t.scope_buyer_ids ?? [])];
  for (const b of buyers) {
    const customer = customerById(b) ? true : (await mockPartiesApi.get(b).catch(() => null))?.roles.includes("customer");
    if (!customer) throw code(422, "Every buyer in scope must be an existing customer.", "scope_buyer_invalid");
  }
  // The server sends terms as four-decimal strings ("2.5000", "150.0000").
  return { rate_pct: rate === null ? null : round(rate, 4), amount: amount === null ? null : round(amount, 4), currency, scope_countries: countries, scope_buyer_ids: buyers };
}

const live = () => commissionAgreementsTable.all().filter((a) => !a.archived_at);

function findLive(id: string): Stored {
  const row = commissionAgreementsTable.find(id);
  if (row.archived_at) throw code(404, "Commission agreement not found.", "agreement_not_found");
  return row;
}

function covers(a: CommissionAgreement, buyerId: string, country: string | null, on: string): boolean {
  if (a.status !== "active") return false;
  if (on < a.valid_from || (a.valid_to && on > a.valid_to)) return false;
  if (a.scope_buyer_ids.length && !a.scope_buyer_ids.includes(buyerId)) return false;
  return !a.scope_countries.length || (!!country && a.scope_countries.includes(country.toUpperCase()));
}

export const commissionsMock: CommissionsApi = {
  async list(query = {}) {
    requirePermission("master:read");
    const rows = live()
      .filter((a) => !query.agent_id || a.agent_id === query.agent_id)
      .filter((a) => !query.status?.length || query.status.includes(a.status))
      .sort((a, b) => a.valid_from.localeCompare(b.valid_from) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
      .map(view);
    return respond(pageOf(rows, query.cursor, query.limit));
  },
  async get(id) {
    requirePermission("master:read");
    return respond(view(findLive(id)));
  },
  async create(body: CommissionAgreementCreate) {
    await respond(undefined);
    requirePermission("master:write");
    if (!costsVisible()) throw costsHidden();
    const rep = await agentOf(body.agent_id);
    const terms = await checkTerms({ ...body, scope_countries: body.scope_countries ?? [], scope_buyer_ids: body.scope_buyer_ids ?? [] });
    const row: Stored = {
      id: mockUuid(),
      agent_id: body.agent_id,
      agent_name: rep.name,
      name: body.name.trim(),
      basis: body.basis,
      ...terms,
      earned_on: body.earned_on ?? "payment_received",
      status: body.status ?? "active",
      valid_from: body.valid_from,
      valid_to: body.valid_to ?? null,
      notes: body.notes ?? null,
      costs_visible: true,
      hidden_fields: [],
      version: 1,
      archived_at: null,
      created_at: nowIso(),
    };
    commissionAgreementsTable.insert(row);
    audit({ subject_type: SUBJECT, subject_id: row.id, action: "create", summary: `Added agreement ${row.name} for ${rep.name}` });
    return view(row);
  },
  async update(id, body: CommissionAgreementUpdate, ifMatch) {
    await respond(undefined);
    requirePermission("master:write");
    if (!costsVisible()) throw costsHidden();
    const row = findLive(id);
    checkIfMatch(row.version, ifMatch);
    const sent = (k: keyof CommissionAgreementUpdate) => k in body && body[k] !== undefined;
    const basis = body.basis ?? row.basis;
    // Moving between a rate and a fixed amount drops the old kind's terms unless re-sent.
    const switched = isRateBasis(basis) !== isRateBasis(row.basis);
    const term = <K extends "rate_pct" | "amount" | "currency">(k: K) => (sent(k) ? body[k] : switched ? null : row[k]);
    const terms = await checkTerms({
      basis,
      rate_pct: term("rate_pct"),
      amount: term("amount"),
      currency: term("currency"),
      valid_from: body.valid_from ?? row.valid_from,
      valid_to: sent("valid_to") ? body.valid_to : row.valid_to,
      scope_countries: body.scope_countries ?? row.scope_countries,
      scope_buyer_ids: body.scope_buyer_ids ?? row.scope_buyer_ids,
    });
    const next: Stored = {
      ...row,
      ...terms,
      basis,
      name: body.name?.trim() || row.name,
      earned_on: body.earned_on ?? row.earned_on,
      status: body.status ?? row.status,
      valid_from: body.valid_from ?? row.valid_from,
      valid_to: sent("valid_to") ? (body.valid_to ?? null) : row.valid_to,
      notes: sent("notes") ? (body.notes ?? null) : row.notes,
      version: row.version + 1,
    };
    commissionAgreementsTable.put(next);
    audit({ subject_type: SUBJECT, subject_id: id, action: "update", summary: `Updated agreement ${next.name}` });
    return view(next);
  },
  async archive(id, ifMatch) {
    await respond(undefined);
    requirePermission("master:write");
    if (!costsVisible()) throw costsHidden();
    const row = findLive(id);
    const refs = salesDb()
      .salesOrders.list()
      .filter((so) => (so as { commission_agreement_id?: string | null }).commission_agreement_id === id && SALES_ORDER_OPEN.has(so.status))
      .map((so) => so.ref);
    if (refs.length) throw code(409, `Open orders still use this agreement: ${refs.join(", ")}.`, "agreement_in_use", { sales_orders: refs });
    checkIfMatch(row.version, ifMatch);
    commissionAgreementsTable.put({ ...row, archived_at: nowIso(), version: row.version + 1 });
    audit({ subject_type: SUBJECT, subject_id: id, action: "delete", summary: `Archived agreement ${row.name}` });
  },
  async listAccruals(query = {}) {
    requirePermission("finance:read");
    const rows = commissionAccrualsTable
      .all()
      .filter((a) => !query.agent_id || a.agent_id === query.agent_id)
      .filter((a) => !query.status || a.status === query.status)
      .filter((a) => !query.sales_order_id || a.sales_order_id === query.sales_order_id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id))
      .map(accrualView);
    return respond(pageOf(rows, query.cursor, query.limit));
  },
  async summary(query = {}) {
    requirePermission("finance:read");
    const visible = costsVisible();
    const groups = new Map<string, CommissionSummaryRow>();
    for (const a of commissionAccrualsTable.all()) {
      if (query.agent_id && a.agent_id !== query.agent_id) continue;
      const key = `${a.agent_id}|${a.currency}`;
      const g = groups.get(key) ?? { agent_id: a.agent_id, agent_name: a.agent_name, currency: a.currency, accrued: "0.0000", in_settlement: "0.0000", settled: "0.0000", costs_visible: true };
      if (a.status === "accrued") g.accrued = add(g.accrued ?? "0", a.amount ?? "0");
      if (a.status === "in_settlement") g.in_settlement = add(g.in_settlement ?? "0", a.amount ?? "0");
      if (a.status === "settled") g.settled = add(g.settled ?? "0", a.amount ?? "0");
      groups.set(key, g);
    }
    const rows = [...groups.values()].map((g) => (visible ? g : { ...g, accrued: null, in_settlement: null, settled: null, costs_visible: false }));
    rows.sort((a, b) => (a.agent_name ?? "").toLowerCase().localeCompare((b.agent_name ?? "").toLowerCase()) || a.currency.localeCompare(b.currency) || a.agent_id.localeCompare(b.agent_id));
    return respond(rows);
  },
  async settle(accrualIds) {
    await respond(undefined);
    requirePermission("finance:write");
    // The backend's order (commission_accrual_service.settle): cost visibility, every item exists, all owed, one agent, one currency, a positive total.
    if (!costsVisible()) throw costsHidden();
    const ids = [...new Set(accrualIds)];
    const rows = ids.map((id) => commissionAccrualsTable.maybe(id));
    if (rows.some((r) => !r)) throw code(404, "We couldn't find one of those commission items.", "accrual_not_found");
    const found = rows as CommissionAccrual[];
    const notOwed = found.filter((r) => r.status !== "accrued");
    if (notOwed.length) throw code(409, "Only commission that is owed can be settled. Some of these items are already on a payment, settled or taken back.", "accrual_not_settleable", { accrual_ids: notOwed.map((r) => r.id) });
    if (new Set(found.map((r) => r.agent_id)).size > 1) throw code(422, "Settle one sales representative's commission at a time.", "agent_mismatch");
    if (new Set(found.map((r) => r.currency)).size > 1) throw code(422, "Settle commission in one currency at a time.", "currency_mismatch");
    const total = found.reduce((sum, r) => add(sum, r.amount ?? "0"), "0");
    if (cmp(total, 0) <= 0) throw code(422, "These items add up to nothing to pay: choose more items.", "settlement_not_positive");
    // Known mock difference: the real backend also creates the drafted outgoing payment; the mock only mints its id (the purchasing mock has no representative payees).
    const paymentId = mockUuid();
    const accruals = found.map((r) => {
      const next: CommissionAccrual = { ...r, status: "in_settlement", outgoing_payment_id: paymentId };
      commissionAccrualsTable.put(next);
      return accrualView(next);
    });
    audit({ subject_type: "commission_accrual", subject_id: paymentId, action: "update", summary: `Put ${found.length} commission items on a payment to ${found[0]!.agent_name ?? "the sales representative"}` });
    return { outgoing_payment_id: paymentId, accruals };
  },
  async setOrderAgent(salesOrderId, body, ifMatch) {
    await respond(undefined);
    requirePermission("trade:write");
    const so = requireSalesOrder(salesOrderId);
    ensureLive(so);
    ensureNotTerminal("sales order", so.status, SALES_ORDER_OPEN);
    checkIfMatch(so.version, ifMatch);
    let agentName: string | null = null;
    let agreementId: string | null = null;
    const warnings: { code: string; message: string }[] = [];
    if (body.agent_id === null) {
      if (body.commission_agreement_id) throw code(422, "An agreement needs a sales representative.", "agreement_not_applicable");
    } else {
      agentName = (await agentOf(body.agent_id)).name;
      const country = customerById(so.customer_id)?.country ?? null;
      const on = (so.pi_date ?? so.created_at).slice(0, 10);
      const mine = live().filter((a) => a.agent_id === body.agent_id);
      if (body.commission_agreement_id) {
        const chosen = live().find((a) => a.id === body.commission_agreement_id);
        if (!chosen) throw code(404, "Commission agreement not found.", "agreement_not_found");
        if (chosen.agent_id !== body.agent_id || !covers(chosen, so.customer_id, country, on)) throw code(422, `${chosen.name} doesn't cover this order.`, "agreement_not_applicable");
        agreementId = chosen.id;
      } else {
        const found = mine.filter((a) => covers(a, so.customer_id, country, on));
        if (found.length > 1) {
          const candidates: AgreementCandidate[] = found.map((a) => ({ id: a.id, name: a.name, valid_from: a.valid_from, valid_to: a.valid_to }));
          throw code(409, `${agentName} has more than one agreement that covers this order. Choose one.`, "agreement_ambiguous", { candidates });
        }
        if (found[0]) agreementId = found[0].id;
        else warnings.push({ code: "no_agreement", message: `No active agreement of ${agentName} matches this order, so no commission is set.` });
      }
    }
    const changed = (so as { agent_id?: string | null }).agent_id !== body.agent_id || (so as { commission_agreement_id?: string | null }).commission_agreement_id !== agreementId;
    const next = changed ? salesDb().salesOrders.update(salesOrderId, { agent_id: body.agent_id, agent_name: agentName, commission_agreement_id: agreementId } as never) : so;
    if (changed) audit({ subject_type: "sales_order", subject_id: salesOrderId, action: "update", summary: body.agent_id ? `Set ${agentName} as the representative on ${so.ref}` : `Removed the representative from ${so.ref}` });
    return structuredClone({ ...salesOrderDetail(next), warnings }) as never;
  },
};

/** Serve the generated operations in mock mode too (`callOp`, pickers in other modules). */
export function registerCommissionsMockOps(): void {
  defineMockOp("list_commission_agreements", ({ query }) => commissionsMock.list(query as never));
  defineMockOp("get_commission_agreement", ({ path }) => commissionsMock.get(path!.agreement_id));
  defineMockOp("create_commission_agreement", ({ body }) => commissionsMock.create(body!));
  defineMockOp("update_commission_agreement", ({ path, body, ifMatch }) => commissionsMock.update(path!.agreement_id, body!, ifMatch ?? ""));
  defineMockOp("archive_commission_agreement", async ({ path, ifMatch }) => {
    await commissionsMock.archive(path!.agreement_id, ifMatch ?? "");
    return undefined as never;
  });
  defineMockOp("list_commission_accruals", ({ query }) => commissionsMock.listAccruals(query as never));
  defineMockOp("commission_summary", ({ query }) => commissionsMock.summary(query as never));
  defineMockOp("settle_commissions", ({ body, idempotencyKey }) => commissionsMock.settle(body!.accrual_ids, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("set_sales_order_agent", ({ path, body, ifMatch }) => commissionsMock.setOrderAgent(path!.sales_order_id, body!, ifMatch ?? ""));
}
registerCommissionsMockOps();
