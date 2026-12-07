import { describe, expect, it } from "vitest";
import messages from "@/messages/en/parties.json";
import { PARTY_ROLES, PARTY_ISSUE_TEXT } from "../logic/party";
import { CONTACT_ISSUE_TEXT } from "../logic/contacts";
import { ADDRESS_ISSUE_TEXT, ADDRESS_KINDS } from "../logic/addresses";
import { VERIFICATION_METHODS, VERIFY_REFUSAL_TEXT } from "../logic/banking";
import { LEGALISATIONS, PROVIDERS, RULE_ISSUE_TEXT, STAGES } from "../logic/document-requirements";
import { FACT_REFUSAL_TEXT } from "../logic/memory";
import { CREDIT_ISSUE_TEXT } from "../logic/credit";
import { MERGE_REFUSAL_TEXT } from "../logic/merge";
import { SCREENING_ISSUE_TEXT } from "../logic/screening";

const keys = (o: object) => Object.keys(o).sort();

describe("parties catalogue covers every code the logic returns", () => {
  it("enumerations", () => {
    // `agent` (sales representative) has a label but is not yet a picker role: #143 adds it to PARTY_ROLES.
    expect(keys(messages.roles).filter((r) => r !== "agent")).toEqual([...PARTY_ROLES].sort());
    expect(keys(messages.addressKinds)).toEqual([...ADDRESS_KINDS].sort());
    expect(keys(messages.bank.methods)).toEqual([...VERIFICATION_METHODS].sort());
    expect(keys(messages.documentRules.stages)).toEqual([...STAGES].sort());
    expect(keys(messages.documentRules.legalisation)).toEqual([...LEGALISATIONS].sort());
    expect(keys(messages.documentRules.providers)).toEqual([...PROVIDERS].sort());
  });

  it("issues and refusals", () => {
    expect(keys(messages.issues)).toEqual(keys(PARTY_ISSUE_TEXT));
    expect(keys(messages.contacts.issues)).toEqual(keys(CONTACT_ISSUE_TEXT));
    expect(keys(messages.addresses.issues)).toEqual(keys(ADDRESS_ISSUE_TEXT));
    expect(keys(messages.bank.refusals)).toEqual(keys(VERIFY_REFUSAL_TEXT));
    expect(keys(messages.documentRules.issues)).toEqual(keys(RULE_ISSUE_TEXT));
    expect(keys(messages.facts.refusals)).toEqual(keys(FACT_REFUSAL_TEXT));
    expect(keys(messages.credit.issues)).toEqual(keys(CREDIT_ISSUE_TEXT));
    expect(keys(messages.merge.refusals)).toEqual(keys(MERGE_REFUSAL_TEXT));
    expect(keys(messages.screening.issues)).toEqual(keys(SCREENING_ISSUE_TEXT));
  });
});
