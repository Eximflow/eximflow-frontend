/**
 * The parties mock adapter: the in-memory state (state.ts) behind the same interface as http, with latency and
 * deep copies (`mockResponse`) so the UI sees what it would see from the API.
 */
import { mockResponse } from "@/lib/api/core/mock";
import type { PartiesApi } from "../api";
import * as s from "./state";

/** Run a state call after the simulated latency; errors surface the same way (rejected promise). */
async function run<T>(fn: () => T): Promise<T> {
  await mockResponse(null);
  return structuredClone(fn());
}

export const mockPartiesApi: PartiesApi = {
  list: (filters, opts = {}) => run(() => s.listParties(filters, opts)),
  board: (groupBy, filters) => run(() => s.partyBoard(groupBy, filters)),
  get: (partyId) => run(() => s.getParty(partyId)),
  create: (body, opts = {}) => run(() => s.createParty(body, opts.idempotencyKey)),
  update: (partyId, body, opts) => run(() => s.updateParty(partyId, body, opts.ifMatch)),
  archive: (partyId, opts) => run(() => s.archiveParty(partyId, opts.ifMatch)),
  restore: (partyId) => run(() => s.restoreParty(partyId)),
  summary: (partyId) => run(() => s.partySummary(partyId)),

  listContacts: (partyId) => run(() => s.listContacts(partyId)),
  getContact: (partyId, contactId) => run(() => s.getContact(partyId, contactId)),
  addContact: (partyId, body, opts = {}) => run(() => s.addContact(partyId, body, opts.idempotencyKey)),
  updateContact: (partyId, contactId, body) => run(() => s.updateContact(partyId, contactId, body)),
  archiveContact: (partyId, contactId) => run(() => s.archiveContact(partyId, contactId)),
  restoreContact: (partyId, contactId) => run(() => s.restoreContact(partyId, contactId)),

  listAddresses: (partyId) => run(() => s.listAddresses(partyId)),
  getAddress: (partyId, addressId) => run(() => s.getAddress(partyId, addressId)),
  addAddress: (partyId, body, opts = {}) => run(() => s.addAddress(partyId, body, opts.idempotencyKey)),
  updateAddress: (partyId, addressId, body) => run(() => s.updateAddress(partyId, addressId, body)),
  archiveAddress: (partyId, addressId) => run(() => s.archiveAddress(partyId, addressId)),

  listBankAccounts: (partyId) => run(() => s.listBankAccounts(partyId)),
  getBankAccount: (partyId, accountId) => run(() => s.getBankAccount(partyId, accountId)),
  createBankAccount: (partyId, body, opts = {}) => run(() => s.createBankAccount(partyId, body, opts.idempotencyKey)),
  updateBankAccount: (partyId, accountId, body, opts) => run(() => s.updateBankAccount(partyId, accountId, body, opts.ifMatch)),
  archiveBankAccount: (partyId, accountId, opts) => run(() => s.archiveBankAccount(partyId, accountId, opts.ifMatch)),
  verifyBankAccount: (partyId, accountId, body) => run(() => s.verifyBankAccount(partyId, accountId, body)),

  listDocumentRequirements: (partyId, opts = {}) => run(() => s.listDocumentRequirements(partyId, opts.includeArchived)),
  createDocumentRequirement: (partyId, body, opts = {}) => run(() => s.createDocumentRequirement(partyId, body, opts.idempotencyKey)),
  updateDocumentRequirement: (partyId, ruleId, body, opts) => run(() => s.updateDocumentRequirement(partyId, ruleId, body, opts.ifMatch)),
  archiveDocumentRequirement: (partyId, ruleId, opts) => run(() => s.archiveDocumentRequirement(partyId, ruleId, opts.ifMatch)),

  listFacts: (partyId) => run(() => s.listFacts(partyId)),
  confirmFact: (factId, note) => run(() => s.confirmFact(factId, note)),
  rejectFact: (factId, note) => run(() => s.rejectFact(factId, note)),

  mergePreview: (partyId, params) => run(() => s.previewMerge(partyId, params.intoPartyId, params.takeFromDuplicate)),
  merge: (partyId, body, opts = {}) => run(() => s.mergeParties(partyId, body, opts.idempotencyKey)),
  listScreenings: (partyId) => run(() => s.listScreenings(partyId)),
  recordScreening: (partyId, body, opts = {}) => run(() => s.recordScreening(partyId, body, opts.idempotencyKey)),
  listCreditLimits: (partyId, opts = {}) => run(() => s.listCreditLimits(partyId, opts.includeArchived)),
  createCreditLimit: (partyId, body, opts = {}) => run(() => s.createCreditLimit(partyId, body, opts.idempotencyKey)),
  updateCreditLimit: (partyId, limitId, body, opts) => run(() => s.updateCreditLimit(partyId, limitId, body, opts.ifMatch)),
  archiveCreditLimit: (partyId, limitId, opts) => run(() => s.archiveCreditLimit(partyId, limitId, opts.ifMatch)),
  exposure: (partyId) => run(() => s.partyExposure(partyId)),
};
