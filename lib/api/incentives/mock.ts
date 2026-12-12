/** Incentives mock adapter over the shared money mock database, plus typed-operation handlers for mock mode. */
import { defineMockOp } from "@/lib/api/core/ops";
import { mocked, switchable } from "@/lib/api/payments/adapter";
import * as m from "@/lib/api/payments/mock";
import { notFound } from "@/lib/api/payments/adapter";
import { customsMock } from "@/lib/api/customs/mock";
import type { Incentive, IncentivesApi } from "./api";
import { incentivesHttp } from "./http";
// --- #366 refund blockers
import { ruleForAccount, type RefundAccountRule } from "@/lib/api/bank-accounts/refund";
import { mockPage } from "@/lib/api/core/mock";
import { INCENTIVE_STATUS_LABELS } from "@/lib/api/payments/copy";
import { problem } from "@/lib/api/setup/mock-kit";
import { dayKey } from "@/lib/dates";
import { previousMonth } from "@/lib/api/tax-returns/logic";
// --- end #366

/** The declaration is read from the customs mock (the one the register shows); a missing one is the licence mock's 422. */
async function linkFromDeclaration(id: string, body: Parameters<IncentivesApi["linkLicenceDeclaration"]>[1], version: string | number | null | undefined) {
  const declaration = await customsMock.get(body.customs_declaration_id).catch(() => null);
  return mocked(() => m.linkLicenceDeclaration(id, body, declaration, version));
}

// --- #366 the three refund blockers (BE #880/#881), worded and ordered as the server does: its own pre-check blockers first, then the
// refund bank one, then the tax-return one. The bank blocker follows the real rule (the bank-accounts mock's rules and accounts, read
// lazily). The two tax-return ones sit on two demo IGST claims, made when the money state is seeded so every reader sees the same set.
const IGST = "IGST_REFUND";
const OPEN = new Set(["eligible", "blocked", "claimed"]);
const BANK_MESSAGE = "PFMS hasn't validated the bank account you registered on ICEGATE for IGST refunds, so customs can't pay this refund. Correct the account on ICEGATE so it matches your bank's records exactly, then mark it validated here.";
const RETURN_NAME = "GSTR-1 (Table 6A exports)";
const MISMATCH_FIX = "Amend the invoice number in GSTR-1 Table 9A in your next return, or correct the invoice here if ours is wrong. (refund error SB005)";
const CLAIM_BLOCKED = "Resolve the blockers before claiming.";
const DEMO_RETURN_CLAIMS = [
  { ref: "7801234", shipment: 1, code: "tax_return_mismatch" },
  { ref: "7801240", shipment: 3, code: "tax_return_missing" },
] as const;

interface RefundContext {
  rules: RefundAccountRule[];
  accounts: { currency: string; archived_at?: string | null; refund_account_status: string }[];
}

/** The bank-accounts mock, loaded when a handler runs (never at import: no static cross-domain mock import). */
async function refundContext(): Promise<RefundContext> {
  const { bankAccountsTable, bankAccountsMock } = await import("@/lib/api/bank-accounts/mock");
  return { rules: await bankAccountsMock.refundRules(), accounts: bankAccountsTable.all() };
}

/** Where the demo shipping bills were reported: the workspace's previous month. */
const demoPeriod = (): string => previousMonth(dayKey(Date.now()));

/** Two IGST claims whose shipping bills the mock GSTR-1 check flags (7801234 mismatch, 7801240 missing). */
function ensureDemoClaims(): void {
  const existing = m.db().incentives;
  const before = existing.length;
  for (const d of DEMO_RETURN_CLAIMS) {
    if (existing.some((c) => c.declaration_ref === d.ref)) continue;
    const shipment = m.directory.SHIPMENTS[d.shipment];
    if (existing.some((c) => c.shipment_id === shipment.id && c.programme_code === IGST)) continue;
    m.asSystem(() => m.createIncentive({ programme_code: IGST, shipment_id: shipment.id, currency: "INR", expected_amount: "31500.00", declaration_data: shipment.declaration as never, declaration_ref: d.ref, declaration_date: `${demoPeriod()}-07` }));
  }
  // createIncentive puts a claim first; keep the seeded order and put the demo ones last, so nothing that reads "the first IGST claim" moves.
  const added = existing.length - before;
  if (added > 0) existing.push(...existing.splice(0, added));
}
// Seed the demo claims with the rest of the money state (a reset seeds again), whoever reads it first.
m.setMoneySeeder(() => {
  const seeded = m.buildMoneySeed();
  m.withState(seeded, ensureDemoClaims);
  return seeded;
});

function refundBlockers(c: Incentive, ctx: RefundContext): Incentive["blockers"] {
  if (c.programme_code !== IGST || !OPEN.has(c.status)) return [];
  const out: Incentive["blockers"] = [];
  const mine = ctx.accounts.filter((a) => !a.archived_at && ruleForAccount(ctx.rules, a));
  if (mine.some((a) => a.refund_account_status === "not_validated") && !mine.some((a) => a.refund_account_status === "validated")) out.push({ code: "refund_bank_not_validated", message: BANK_MESSAGE, action: "none" });
  const demo = DEMO_RETURN_CLAIMS.find((d) => d.ref === c.declaration_ref);
  const period = c.declaration_date?.slice(0, 7);
  if (demo && period) {
    out.push({
      code: demo.code,
      action: "none",
      message:
        demo.code === "tax_return_mismatch"
          ? `${RETURN_NAME} for ${period} doesn't match this export declaration, so the refund will be held. ${MISMATCH_FIX}`
          : `${RETURN_NAME} for ${period} has no line for declaration ${demo.ref}, so the refund will be held. Report the export in that return, or amend it in a later one.`,
    });
  }
  return out;
}

function withRefundBlockers(c: Incentive, ctx: RefundContext): Incentive {
  const extra = refundBlockers(c, ctx);
  if (!extra.length) return c;
  const status = c.status === "eligible" ? "blocked" : c.status;
  return { ...c, blockers: [...c.blockers, ...extra], status, status_label: INCENTIVE_STATUS_LABELS[status] };
}

/** The list as the server returns it: blockers and status first, then the status filter and the page. */
async function listDecorated(q: Parameters<IncentivesApi["list"]>[0] = {}) {
  const ctx = await refundContext();
  return mocked(() => {
    const all = m.listIncentives({ programme: q.programme, shipment_id: q.shipment_id, limit: 500 }).items.map((c) => withRefundBlockers(c, ctx));
    const rows = all.filter((c) => !q.status?.length || q.status.includes(c.status));
    return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
  });
}

async function getDecorated(id: string) {
  const ctx = await refundContext();
  return mocked(() => withRefundBlockers(m.getIncentive(id), ctx));
}

async function updateDecorated(id: string, body: Parameters<IncentivesApi["update"]>[1], version: string | number | null | undefined) {
  const ctx = await refundContext();
  return mocked(() => {
    // The server refuses to move a held claim to claimed (409, no field).
    if (body.status === "claimed" && refundBlockers(m.getIncentive(id), ctx).length) throw problem(409, CLAIM_BLOCKED, { code: "claim_blocked" });
    return withRefundBlockers(m.updateIncentive(id, body, version), ctx);
  });
}
// --- end #366

export const incentivesMock: IncentivesApi = {
  list: (q) => listDecorated(q), // #366
  get: (id) => getDecorated(id), // #366
  create: (body) => mocked(() => m.createIncentive(body)),
  update: (id, body, version) => updateDecorated(id, body, version), // #366
  scrips: (q) => mocked(() => m.listScrips(q)),
  createScrip: (body) => mocked(() => m.createScrip(body)),
  updateScrip: (id, body, version) => mocked(() => m.updateScrip(id, body, version)),
  reverseScripMovement: (id, movementId, reason, version) => mocked(() => m.reverseScripMovement(id, movementId, reason, version)),
  utiliseScrip: (id, body, version) => mocked(() => m.utiliseScrip(id, body, version)),
  transferScrip: (id, body, version) => mocked(() => m.transferScrip(id, body, version)),
  licences: (q) => mocked(() => m.listLicences(q)),
  licence: (id) => mocked(() => m.getLicence(id)),
  createLicence: (body) => mocked(() => m.createLicence(body)),
  updateLicence: (id, body, version) => mocked(() => m.updateLicence(id, body, version)),
  archiveLicence: (id, version) => mocked(() => m.archiveLicence(id, version)),
  licenceLinks: (id) => mocked(() => m.listLicenceLinks(id)),
  linkLicence: (id, body, version) => mocked(() => m.linkLicence(id, body, version)),
  linkLicenceDeclaration: (id, body, version) => linkFromDeclaration(id, body, version),
  deleteLicenceLink: (id, linkId, version) => mocked(() => m.deleteLicenceLink(id, linkId, version)),
  transitionLicence: (id, body, version) => mocked(() => m.transitionLicence(id, body, version)),
  calendar: (q) => mocked(() => m.complianceCalendar(q)),
};

export const incentivesApi: IncentivesApi = switchable({ mock: incentivesMock, http: incentivesHttp });

const raiseScripNotFound = (): never => {
  throw notFound("scrip_not_found");
};

let registered = false;

export function registerIncentiveMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_incentives", ({ query }) => incentivesMock.list(query));
  defineMockOp("get_incentive", ({ path }) => incentivesMock.get(path!.incentive_id));
  defineMockOp("create_incentive", ({ body }) => mocked(() => m.createIncentive(body!)));
  defineMockOp("list_scrips", ({ query }) => mocked(() => m.listScrips(query)));
  defineMockOp("create_scrip", ({ body }) => mocked(() => m.createScrip(body!)));
  defineMockOp("get_scrip", ({ path }) => mocked(() => m.listScrips({ limit: 200 }).items.find((x) => x.id === path!.scrip_id) ?? raiseScripNotFound()));
  defineMockOp("update_scrip", ({ path, body, ifMatch }) => mocked(() => m.updateScrip(path!.scrip_id, body!, ifMatch)));
  defineMockOp("utilise_scrip", ({ path, body, ifMatch }) => mocked(() => m.utiliseScrip(path!.scrip_id, body!, ifMatch)));
  defineMockOp("transfer_scrip", ({ path, body, ifMatch }) => mocked(() => m.transferScrip(path!.scrip_id, body!, ifMatch)));
  defineMockOp("reverse_scrip_movement", ({ path, query, ifMatch }) => mocked(() => m.reverseScripMovement(path!.scrip_id, path!.movement_id, query!.reason, ifMatch)));
  defineMockOp("update_incentive", ({ path, body, ifMatch }) => updateDecorated(path!.incentive_id, body!, ifMatch)); // #366
  defineMockOp("list_licences", ({ query }) => mocked(() => m.listLicences(query)));
  defineMockOp("get_licence", ({ path }) => mocked(() => m.getLicence(path!.licence_id)));
  defineMockOp("create_licence", ({ body }) => mocked(() => m.createLicence(body!)));
  defineMockOp("update_licence", ({ path, body, ifMatch }) => mocked(() => m.updateLicence(path!.licence_id, body!, ifMatch)));
  defineMockOp("archive_licence", ({ path, ifMatch }) => mocked(() => (m.archiveLicence(path!.licence_id, ifMatch), undefined)));
  defineMockOp("list_licence_links", ({ path }) => mocked(() => m.listLicenceLinks(path!.licence_id)));
  defineMockOp("create_licence_link", ({ path, body, ifMatch }) => mocked(() => m.linkLicence(path!.licence_id, body!, ifMatch)));
  defineMockOp("link_licence_declaration", ({ path, body, ifMatch }) => linkFromDeclaration(path!.licence_id, body!, ifMatch));
  defineMockOp("delete_licence_link", ({ path, ifMatch }) => mocked(() => m.deleteLicenceLink(path!.licence_id, path!.link_id, ifMatch)));
  defineMockOp("transition_licence", ({ path, body, ifMatch }) => mocked(() => m.transitionLicence(path!.licence_id, body!, ifMatch)));
  defineMockOp("list_compliance_calendar", ({ query }) => mocked(() => m.complianceCalendar(query)));
}
