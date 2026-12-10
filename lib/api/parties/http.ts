/**
 * The parties http adapter: the typed client (`api`, paths and types from openapi.json) for everything the
 * backend publishes; `request()` with hand-written types for the P1 endpoints marked `// MOCK:`.
 */
import { api } from "@/lib/api/core/typed";
import { request } from "@/lib/api/core/http";
import type { PartiesApi } from "./api";
import type { PartyBoard, PartyPage } from "./types";

const enc = encodeURIComponent;

export const httpPartiesApi: PartiesApi = {
  list: async (filters, opts = {}) =>
    (await api.get("/parties", { query: { ...filters, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal })) as PartyPage,
  board: async (groupBy, filters, opts = {}) => (await api.get("/parties", { query: { ...filters, group_by: groupBy }, signal: opts.signal })) as PartyBoard,
  get: (partyId, opts = {}) => api.get("/parties/{party_id}", { path: { party_id: partyId }, signal: opts.signal }),
  create: (body, opts = {}) => api.post("/parties", { body, idempotencyKey: opts.idempotencyKey }),
  update: (partyId, body, opts) => api.patch("/parties/{party_id}", { path: { party_id: partyId }, body, ifMatch: opts.ifMatch }),
  archive: async (partyId, opts) => {
    await api.delete("/parties/{party_id}", { path: { party_id: partyId }, ifMatch: opts.ifMatch });
  },
  restore: (partyId) => api.post("/parties/{party_id}/restore", { path: { party_id: partyId } }),
  summary: (partyId, opts = {}) => api.get("/parties/{party_id}/summary", { path: { party_id: partyId }, signal: opts.signal }),

  listContacts: (partyId, opts = {}) => api.get("/parties/{party_id}/contacts", { path: { party_id: partyId }, signal: opts.signal }),
  getContact: (partyId, contactId) => api.get("/parties/{party_id}/contacts/{contact_id}", { path: { party_id: partyId, contact_id: contactId } }),
  addContact: (partyId, body, opts = {}) => api.post("/parties/{party_id}/contacts", { path: { party_id: partyId }, body: { is_primary: false, ...body }, idempotencyKey: opts.idempotencyKey }),
  updateContact: (partyId, contactId, body) => api.patch("/parties/{party_id}/contacts/{contact_id}", { path: { party_id: partyId, contact_id: contactId }, body }),
  archiveContact: async (partyId, contactId) => {
    await api.delete("/parties/{party_id}/contacts/{contact_id}", { path: { party_id: partyId, contact_id: contactId } });
  },
  restoreContact: (partyId, contactId) => api.post("/parties/{party_id}/contacts/{contact_id}/restore", { path: { party_id: partyId, contact_id: contactId } }),

  listAddresses: (partyId, opts = {}) => api.get("/parties/{party_id}/addresses", { path: { party_id: partyId }, signal: opts.signal }),
  getAddress: (partyId, addressId) => api.get("/parties/{party_id}/addresses/{address_id}", { path: { party_id: partyId, address_id: addressId } }),
  addAddress: (partyId, body, opts = {}) => api.post("/parties/{party_id}/addresses", { path: { party_id: partyId }, body: { is_default: false, ...body }, idempotencyKey: opts.idempotencyKey }),
  updateAddress: (partyId, addressId, body) => api.patch("/parties/{party_id}/addresses/{address_id}", { path: { party_id: partyId, address_id: addressId }, body }),
  archiveAddress: async (partyId, addressId) => {
    await api.delete("/parties/{party_id}/addresses/{address_id}", { path: { party_id: partyId, address_id: addressId } });
  },

  listBankAccounts: (partyId, opts = {}) => api.get("/parties/{party_id}/bank-accounts", { path: { party_id: partyId }, signal: opts.signal }),
  getBankAccount: (partyId, accountId) => api.get("/parties/{party_id}/bank-accounts/{bank_account_id}", { path: { party_id: partyId, bank_account_id: accountId } }),
  createBankAccount: (partyId, body, opts = {}) => api.post("/parties/{party_id}/bank-accounts", { path: { party_id: partyId }, body: { is_default: false, ...body }, idempotencyKey: opts.idempotencyKey }),
  updateBankAccount: (partyId, accountId, body, opts) =>
    api.patch("/parties/{party_id}/bank-accounts/{bank_account_id}", { path: { party_id: partyId, bank_account_id: accountId }, body, ifMatch: opts.ifMatch }),
  archiveBankAccount: async (partyId, accountId, opts) => {
    await api.delete("/parties/{party_id}/bank-accounts/{bank_account_id}", { path: { party_id: partyId, bank_account_id: accountId }, ifMatch: opts.ifMatch });
  },
  verifyBankAccount: (partyId, accountId, body) => api.post("/parties/{party_id}/bank-accounts/{bank_account_id}/verify", { path: { party_id: partyId, bank_account_id: accountId }, body }),

  listDocumentRequirements: (partyId, opts = {}) =>
    api.get("/parties/{party_id}/document-requirements", { path: { party_id: partyId }, query: { include_archived: opts.includeArchived }, signal: opts.signal }),
  createDocumentRequirement: (partyId, body, opts = {}) =>
    api.post("/parties/{party_id}/document-requirements", {
      path: { party_id: partyId },
      body: { is_active: true, level: "mandatory", needed_by_stage: "docs", provider: "seller", ...body },
      idempotencyKey: opts.idempotencyKey }),
  updateDocumentRequirement: (partyId, ruleId, body, opts) =>
    api.patch("/parties/{party_id}/document-requirements/{document_requirement_id}", { path: { party_id: partyId, document_requirement_id: ruleId }, body, ifMatch: opts.ifMatch }),
  archiveDocumentRequirement: async (partyId, ruleId, opts) => {
    await api.delete("/parties/{party_id}/document-requirements/{document_requirement_id}", { path: { party_id: partyId, document_requirement_id: ruleId }, ifMatch: opts.ifMatch });
  },

  listFacts: (partyId, opts = {}) => api.get("/parties/{party_id}/memory", { path: { party_id: partyId }, signal: opts.signal }),
  confirmFact: (factId, note) => api.post("/memory/{memory_id}/confirm", { path: { memory_id: factId }, body: note ? { note } : null }),
  rejectFact: (factId, note) => api.post("/memory/{memory_id}/reject", { path: { memory_id: factId }, body: note ? { note } : null }),

  // MOCK: POST /parties/{party_id}/merge not in openapi.json
  merge: (partyId, body, opts = {}) => request(`/parties/${enc(partyId)}/merge`, { method: "POST", body, idempotencyKey: opts.idempotencyKey }),
  // MOCK: GET /parties/{party_id}/credit-limits not in openapi.json
  listCreditLimits: (partyId, opts = {}) => request(`/parties/${enc(partyId)}/credit-limits`, { signal: opts.signal }),
  // MOCK: POST /parties/{party_id}/credit-limits not in openapi.json
  createCreditLimit: (partyId, body, opts = {}) => request(`/parties/${enc(partyId)}/credit-limits`, { method: "POST", body, idempotencyKey: opts.idempotencyKey }),
  // MOCK: PATCH /parties/{party_id}/credit-limits/{credit_limit_id} not in openapi.json
  updateCreditLimit: (partyId, limitId, body, opts) => request(`/parties/${enc(partyId)}/credit-limits/${enc(limitId)}`, { method: "PATCH", body, ifMatch: opts.ifMatch }),
  // MOCK: GET /parties/{party_id}/exposure not in openapi.json
  exposure: (partyId, opts = {}) => request(`/parties/${enc(partyId)}/exposure`, { signal: opts.signal }),
};
