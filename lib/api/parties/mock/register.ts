/**
 * Registers the parties mock behind the generic typed operations (`callOp`, `useOp`, `useInfiniteOp`), so code
 * outside this module — the party picker, ⌘K search, other domains — gets the same demo data in mock mode.
 */
import { defineMockOp, hasMockOp } from "@/lib/api/core/ops";
import { listCommunicationLogMock } from "./communication";
import { registerPartySubjectSeeds } from "./subject-seeds";
import { mockPartiesApi as m } from "./adapter";
import type { PartyFilters } from "../types";

let registered = false;

export function registerPartiesMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_parties", ({ query = {} }) => {
    const { group_by, show_empty, cursor, limit, ...filters } = query as NonNullable<typeof query>;
    return group_by ? m.board(group_by, { ...(filters as PartyFilters), show_empty }) : m.list(filters as PartyFilters, { cursor, limit: limit ?? undefined });
  });
  defineMockOp("get_party", ({ path }) => m.get(path!.party_id));
  defineMockOp("create_party", ({ body, idempotencyKey }) => m.create(body!, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("update_party", ({ path, body, ifMatch }) => m.update(path!.party_id, body!, { ifMatch }));
  defineMockOp("delete_party", async ({ path, ifMatch }) => {
    await m.archive(path!.party_id, { ifMatch });
    return undefined as never;
  });
  defineMockOp("restore_party", ({ path }) => m.restore(path!.party_id));
  defineMockOp("get_party_summary", ({ path }) => m.summary(path!.party_id));

  defineMockOp("list_contacts", ({ path }) => m.listContacts(path!.party_id));
  defineMockOp("get_contact", ({ path }) => m.getContact(path!.party_id, path!.contact_id));
  defineMockOp("add_contact", ({ path, body, idempotencyKey }) => m.addContact(path!.party_id, body!, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("update_contact", ({ path, body }) => m.updateContact(path!.party_id, path!.contact_id, body!));
  defineMockOp("delete_contact", async ({ path }) => {
    await m.archiveContact(path!.party_id, path!.contact_id);
    return undefined as never;
  });
  defineMockOp("restore_contact", ({ path }) => m.restoreContact(path!.party_id, path!.contact_id));

  defineMockOp("list_addresses", ({ path }) => m.listAddresses(path!.party_id));
  defineMockOp("get_address", ({ path }) => m.getAddress(path!.party_id, path!.address_id));
  defineMockOp("add_address", ({ path, body, idempotencyKey }) => m.addAddress(path!.party_id, body!, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("update_address", ({ path, body }) => m.updateAddress(path!.party_id, path!.address_id, body!));
  defineMockOp("delete_address", async ({ path }) => {
    await m.archiveAddress(path!.party_id, path!.address_id);
    return undefined as never;
  });

  defineMockOp("list_party_bank_accounts", ({ path }) => m.listBankAccounts(path!.party_id));
  defineMockOp("get_party_bank_account", ({ path }) => m.getBankAccount(path!.party_id, path!.bank_account_id));
  defineMockOp("create_party_bank_account", ({ path, body, idempotencyKey }) => m.createBankAccount(path!.party_id, body!, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("update_party_bank_account", ({ path, body, ifMatch }) => m.updateBankAccount(path!.party_id, path!.bank_account_id, body!, { ifMatch }));
  defineMockOp("archive_party_bank_account", async ({ path, ifMatch }) => {
    await m.archiveBankAccount(path!.party_id, path!.bank_account_id, { ifMatch });
    return undefined as never;
  });
  defineMockOp("verify_party_bank_account", ({ path, body }) => m.verifyBankAccount(path!.party_id, path!.bank_account_id, body!));

  defineMockOp("list_party_document_requirements", ({ path, query }) => m.listDocumentRequirements(path!.party_id, { includeArchived: query?.include_archived }));
  defineMockOp("create_party_document_requirement", ({ path, body, idempotencyKey }) => m.createDocumentRequirement(path!.party_id, body!, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("update_party_document_requirement", ({ path, body, ifMatch }) => m.updateDocumentRequirement(path!.party_id, path!.document_requirement_id, body!, { ifMatch }));
  defineMockOp("delete_party_document_requirement", async ({ path, ifMatch }) => {
    await m.archiveDocumentRequirement(path!.party_id, path!.document_requirement_id, { ifMatch });
    return undefined as never;
  });

  defineMockOp("party_memory", ({ path }) => m.listFacts(path!.party_id));
  defineMockOp("confirm_memory", ({ path, body }) => m.confirmFact(path!.memory_id, body?.note));
  defineMockOp("reject_memory", ({ path, body }) => m.rejectFact(path!.memory_id, body?.note));

  defineMockOp("preview_party_merge", ({ path, query }) => m.mergePreview(path!.party_id, { intoPartyId: query!.into_party_id, takeFromDuplicate: query!.take_from_duplicate ?? undefined }));
  defineMockOp("merge_party", ({ path, body, idempotencyKey }) => m.merge(path!.party_id, body!, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("list_credit_limits", ({ path, query }) => m.listCreditLimits(path!.party_id, { includeArchived: query?.include_archived }));
  defineMockOp("create_credit_limit", ({ path, body, idempotencyKey }) => m.createCreditLimit(path!.party_id, body!, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("update_credit_limit", ({ path, body, ifMatch }) => m.updateCreditLimit(path!.party_id, path!.credit_limit_id, body!, { ifMatch }));
  defineMockOp("delete_credit_limit", async ({ path, ifMatch }) => {
    await m.archiveCreditLimit(path!.party_id, path!.credit_limit_id, { ifMatch });
    return undefined as never;
  });
  defineMockOp("get_exposure", ({ path }) => m.exposure(path!.party_id));

  // Stand-in: the messages domain owns this operation; until its mock lands, a party's log comes from here.
  if (!hasMockOp("list_communication_log")) defineMockOp("list_communication_log", listCommunicationLogMock as never);
  // Files and History on a party show KYC documents and party field changes, not the generic demo set.
  registerPartySubjectSeeds();
}

/** Test helper: allow registering again after a test unregistered everything. */
export function resetPartiesMockRegistration(): void {
  registered = false;
}
