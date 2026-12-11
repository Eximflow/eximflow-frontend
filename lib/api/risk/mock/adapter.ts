/**
 * The risk mock adapter: the in-memory state (state.ts) behind the same interface as http, with latency and deep
 * copies so the UI sees what it would see from the API. The screening operations are also registered by id
 * (`defineMockOp`), so `callOp("list_screenings")` and friends answer from the same state in mock mode.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { getParty } from "@/lib/api/parties/mock/state";
import type { RiskApi } from "../api";
import { run } from "../mock-kit";
import * as s from "./state";

// The party record (PTY-03) uses the parties mock's ids: screen those parties too.
s.registerScreeningPartyLookup((id) => {
  try {
    const p = getParty(id);
    return { name: p.legal_name, country: p.country };
  } catch {
    return null;
  }
});

export const mockRiskApi: RiskApi = {
  listScreeningLists: () => run(() => s.listScreeningLists()),
  listScreenings: (filters, opts = {}) => run(() => s.listScreenings(filters, opts)),
  getScreening: (id) => run(() => s.getScreening(id)),
  listPartyScreenings: (partyId, opts = {}) => run(() => s.listPartyScreenings(partyId, opts)),
  runScreening: (partyId, opts = {}) => run(() => s.runScreening(partyId, opts.idempotencyKey)),
  decideMatch: (matchId, body, opts) => run(() => s.decideMatch(matchId, body, opts.ifMatch)),

  listPolicies: (filters, opts = {}) => run(() => s.listPolicies(filters, opts)),
  getPolicy: (id) => run(() => s.getPolicy(id)),
  createPolicy: (body, opts = {}) => run(() => s.createPolicy(body, opts.idempotencyKey)),
  updatePolicy: (id, body, opts) => run(() => s.updatePolicy(id, body, opts.ifMatch)),
  archivePolicy: (id, opts) => run(() => s.archivePolicy(id, opts.ifMatch)),
  restorePolicy: (id) => run(() => s.restorePolicy(id)),

  listDeclarations: (filters, opts = {}) => run(() => s.listDeclarations(filters, opts)),
  getDeclaration: (id) => run(() => s.getDeclaration(id)),
  createDeclaration: (body, opts = {}) => run(() => s.createDeclaration(body, opts.idempotencyKey)),
  updateDeclaration: (id, body, opts) => run(() => s.updateDeclaration(id, body, opts.ifMatch)),
  archiveDeclaration: (id, opts) => run(() => s.archiveDeclaration(id, opts.ifMatch)),
  transitionDeclaration: (id, body, opts) => run(() => s.transitionDeclaration(id, body, opts.ifMatch)),
};

let opsRegistered = false;

/** The six screening operations by id, served from the same mock state (idempotent). */
export function registerScreeningMockOps(): void {
  if (opsRegistered) return;
  opsRegistered = true;
  defineMockOp("list_screening_lists", () => mockRiskApi.listScreeningLists());
  defineMockOp("list_screenings", ({ query }) => mockRiskApi.listScreenings({ party_id: query?.party_id ?? undefined, status: query?.status ?? undefined, unresolved: query?.unresolved ?? undefined, latest_only: query?.latest_only ?? undefined }, { cursor: query?.cursor || undefined, limit: query?.limit ?? undefined }));
  defineMockOp("get_screening", ({ path }) => mockRiskApi.getScreening(path!.screening_id));
  defineMockOp("list_party_screenings", ({ path, query }) => mockRiskApi.listPartyScreenings(path!.party_id, { cursor: query?.cursor || undefined, limit: query?.limit ?? undefined }));
  defineMockOp("screen_party", ({ path, idempotencyKey }) => mockRiskApi.runScreening(path!.party_id, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("decide_screening_match", ({ path, body, ifMatch, idempotencyKey }) => mockRiskApi.decideMatch(path!.screening_match_id, body!, { ifMatch, idempotencyKey: idempotencyKey || undefined }));
}
