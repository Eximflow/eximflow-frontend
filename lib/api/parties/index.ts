/**
 * Parties (Group D): parties, contacts, addresses, bank accounts, registrations (tax ids by country pack),
 * per-buyer document rules, learned facts, and the P1 merge / credit endpoints.
 *
 *   import { useParty, useUpdateParty, partiesApi, type Party } from "@/lib/api/parties";
 *   import { validateTaxIds, bankAccountState } from "@/lib/api/parties/logic";
 *
 */
export type * from "./types";
export type { PartiesApi, WriteOpts, ListOpts } from "./api";
export { partiesApi } from "./adapter";
export { httpPartiesApi } from "./http";
export { mockPartiesApi } from "./mock/adapter";
export { resetPartiesMock, setPartiesMockActor, partiesMockActor, type MockActor } from "./mock/state";
export { partiesKeys, partyEventKeys, invalidateForPartyEvent, type PartyPart, type PartyStreamEvent } from "./keys";
export * from "./hooks";
export { usePersonName, usePartyActor } from "./people";
