/**
 * The risk http adapter: every call goes through the generated operations (`callOp`). The insurance responses are
 * typed with the hand-written shapes in types.ts, which match the schema (checked in the PR description).
 */
import { callOp } from "@/lib/api/core/ops";
import type { RiskApi } from "./api";
import type { InsuranceDeclaration, InsurancePolicy, Page, Screening } from "./types";


export const httpRiskApi: RiskApi = {
  listScreeningLists: (opts = {}) => callOp("list_screening_lists", { signal: opts.signal }),
  listScreenings: async (filters, opts = {}) =>
    (await callOp("list_screenings", { query: { ...filters, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal })) as Page<Screening>,
  getScreening: (id, opts = {}) => callOp("get_screening", { path: { screening_id: id }, signal: opts.signal }),
  listPartyScreenings: async (partyId, opts = {}) =>
    (await callOp("list_party_screenings", { path: { party_id: partyId }, query: { cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal })) as Page<Screening>,
  runScreening: (partyId, opts = {}) => callOp("screen_party", { path: { party_id: partyId }, idempotencyKey: opts.idempotencyKey }),
  decideMatch: (matchId, body, opts) =>
    callOp("decide_screening_match", { path: { screening_match_id: matchId }, body, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),

  listPolicies: async (filters, opts = {}) =>
    (await callOp("list_insurance_policies", { query: { ...filters, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal })) as unknown as Page<InsurancePolicy>,
  getPolicy: async (id, opts = {}) => (await callOp("get_insurance_policy", { path: { policy_id: id }, signal: opts.signal })) as unknown as InsurancePolicy,
  createPolicy: async (body, opts = {}) => (await callOp("create_insurance_policy", { body: body as never, idempotencyKey: opts.idempotencyKey })) as unknown as InsurancePolicy,
  updatePolicy: async (id, body, opts) => (await callOp("update_insurance_policy", { path: { policy_id: id }, body: body as never, ifMatch: opts.ifMatch })) as unknown as InsurancePolicy,
  archivePolicy: async (id, opts) => {
    await callOp("archive_insurance_policy", { path: { policy_id: id }, ifMatch: opts.ifMatch });
  },
  restorePolicy: async (id) => (await callOp("restore_insurance_policy", { path: { policy_id: id } })) as unknown as InsurancePolicy,

  listDeclarations: async (filters, opts = {}) =>
    (await callOp("list_insurance_declarations", { query: { ...filters, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal })) as unknown as Page<InsuranceDeclaration>,
  getDeclaration: async (id, opts = {}) => (await callOp("get_insurance_declaration", { path: { declaration_id: id }, signal: opts.signal })) as unknown as InsuranceDeclaration,
  // The server derives `shipment_ref` from the shipment; never send it.
  createDeclaration: async (body, opts = {}) => {
    const { shipment_ref: _ref, ...rest } = body;
    void _ref;
    return (await callOp("create_insurance_declaration", { body: rest as never, idempotencyKey: opts.idempotencyKey })) as unknown as InsuranceDeclaration;
  },
  updateDeclaration: async (id, body, opts) => {
    const { shipment_ref: _ref, ...rest } = body;
    void _ref;
    return (await callOp("update_insurance_declaration", { path: { declaration_id: id }, body: rest as never, ifMatch: opts.ifMatch })) as unknown as InsuranceDeclaration;
  },
  archiveDeclaration: async (id, opts) => {
    await callOp("archive_insurance_declaration", { path: { declaration_id: id }, ifMatch: opts.ifMatch });
  },
  transitionDeclaration: async (id, body, opts) =>
    (await callOp("transition_insurance_declaration", { path: { declaration_id: id }, body: body as never, ifMatch: opts.ifMatch })) as unknown as InsuranceDeclaration,
};
