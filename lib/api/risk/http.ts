/**
 * The risk http adapter. Screening calls the generated operations (`callOp`); insurance is not in openapi.json
 * yet, so each of its calls uses `request()` on the path API_PLAN §15 names with the hand-written types.
 */
import { callOp } from "@/lib/api/core/ops";
import { request } from "@/lib/api/core/http";
import type { Query } from "@/lib/api/core/config";
import type { RiskApi } from "./api";
import type { DeclarationFilters, Page, PolicyFilters, Screening } from "./types";

const enc = encodeURIComponent;
const q = (filters: object, opts: { cursor?: string | null; limit?: number } = {}): Query => ({ ...(filters as Query), cursor: opts.cursor ?? undefined, limit: opts.limit });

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

  // MOCK: GET /insurance-policies not in openapi.json
  listPolicies: (filters: PolicyFilters, opts = {}) => request(`/insurance-policies`, { query: q(filters, opts), signal: opts.signal }),
  // MOCK: GET /insurance-policies/{policy_id} not in openapi.json
  getPolicy: (id, opts = {}) => request(`/insurance-policies/${enc(id)}`, { signal: opts.signal }),
  // MOCK: POST /insurance-policies not in openapi.json
  createPolicy: (body, opts = {}) => request(`/insurance-policies`, { method: "POST", body, idempotencyKey: opts.idempotencyKey }),
  // MOCK: PATCH /insurance-policies/{policy_id} not in openapi.json
  updatePolicy: (id, body, opts) => request(`/insurance-policies/${enc(id)}`, { method: "PATCH", body, ifMatch: opts.ifMatch }),
  // MOCK: DELETE /insurance-policies/{policy_id} not in openapi.json
  archivePolicy: async (id, opts) => {
    await request(`/insurance-policies/${enc(id)}`, { method: "DELETE", ifMatch: opts.ifMatch });
  },

  // MOCK: GET /insurance-declarations not in openapi.json
  listDeclarations: (filters: DeclarationFilters, opts = {}) => request(`/insurance-declarations`, { query: q(filters, opts), signal: opts.signal }),
  // MOCK: GET /insurance-declarations/{declaration_id} not in openapi.json
  getDeclaration: (id, opts = {}) => request(`/insurance-declarations/${enc(id)}`, { signal: opts.signal }),
  // MOCK: POST /insurance-declarations not in openapi.json
  createDeclaration: (body, opts = {}) => request(`/insurance-declarations`, { method: "POST", body, idempotencyKey: opts.idempotencyKey }),
  // MOCK: PATCH /insurance-declarations/{declaration_id} not in openapi.json
  updateDeclaration: (id, body, opts) => request(`/insurance-declarations/${enc(id)}`, { method: "PATCH", body, ifMatch: opts.ifMatch }),
  // MOCK: DELETE /insurance-declarations/{declaration_id} not in openapi.json
  archiveDeclaration: async (id, opts) => {
    await request(`/insurance-declarations/${enc(id)}`, { method: "DELETE", ifMatch: opts.ifMatch });
  },
  // MOCK: POST /insurance-declarations/{declaration_id}/transitions not in openapi.json
  transitionDeclaration: (id, body, opts) => request(`/insurance-declarations/${enc(id)}/transitions`, { method: "POST", body, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
};
