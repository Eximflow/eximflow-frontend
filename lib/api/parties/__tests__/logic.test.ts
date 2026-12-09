import { describe, expect, it } from "vitest";
import { addDecimals, compareDecimal, fromUnits, minorUnits, percentOf, subtractDecimal, toCurrencyAmount, toUnits } from "../logic/decimal";
import { initials, normalizeEmail, primaryContact, reachableChannels, sortContacts, toE164, validateContact, withPrimary } from "../logic/contacts";
import { addressLines, defaultAddress, groupAddresses, validateAddress, withDefault } from "../logic/addresses";
import { findDuplicates, groupKeys, groupLabel, matchesQuery, nameKey, nameSimilarity, normalizeEmailDomain, normalizeWebsite, partyName, partyStatus, toOverview, toPartyRow, validateParty } from "../logic/party";
import { availableTypes, conditionCount, conditionsText, documentTypeName, setsText, sortRules, validateRule } from "../logic/document-requirements";
import { confidencePercent, decisionRefusal, decided, factEvidence, pendingCount, sortFacts, toFactView } from "../logic/memory";
import { activeLimit, bindingLimit, computeExposure, limitStatus, sumBase, utilisationPct, validateCreditLimit, wouldExceed } from "../logic/credit";
import { compareForMerge, conflictingTaxIds, defaultTakeFromDuplicate, mergedParty, mergeRefusal } from "../logic/merge";
import { blocksTrade, screeningState, validateScreening } from "../logic/screening";
import { partiesSeed, PARTY_IDS } from "../mock/fixtures";
import type { LearnedFact, Party, PartySummary } from "../types";

const seed = partiesSeed();
const byKey = (key: string) => seed.parties.find((p) => p.id === PARTY_IDS[key]) as Party;

describe("exact decimals", () => {
  it("adds, subtracts and compares without floats", () => {
    expect(addDecimals(["0.1", "0.2"])).toBe("0.30");
    expect(addDecimals(["198250.00", "-41200.005"], 3)).toBe("157049.995");
    expect(subtractDecimal("750000", "484650.00")).toBe("265350.00");
    expect(compareDecimal("10.00", "9.999")).toBe(1);
    expect(fromUnits(toUnits("-0.004"), 2)).toBe("0.00");
  });

  it("rounds to the currency's minor units (ISO 4217)", () => {
    expect(minorUnits("JPY")).toBe(0);
    expect(minorUnits("KWD")).toBe(3);
    expect(toCurrencyAmount("8450000.4", "JPY")).toBe("8450000");
    expect(toCurrencyAmount("12.3456", "KWD")).toBe("12.346");
    expect(toCurrencyAmount("12.345", "USD")).toBe("12.35");
  });

  it("percentages exact to 2 places", () => {
    expect(percentOf("484650", "750000")).toBe("64.62");
    expect(percentOf("1", "3")).toBe("33.33");
    expect(percentOf("2", "3")).toBe("66.67");
    expect(percentOf("1", "0")).toBeNull();
  });
});

describe("contacts", () => {
  it("phones become E.164; emails keep the local part and lower-case the domain", () => {
    expect(toE164("+49 (40) 3090-1122")).toBe("+494030901122");
    expect(toE164("0049 40 3090 1122")).toBe("+494030901122");
    expect(toE164("040 3090")).toBeNull();
    expect(normalizeEmail(" J.Albrecht@Rhein-Chemie.EXAMPLE ")).toBe("J.Albrecht@rhein-chemie.example");
    expect(normalizeEmail("no-at-sign")).toBeNull();
    expect(normalizeEmail("a@b")).toBeNull();
  });

  it("needs a way to reach the contact, and the preferred channel must have a value", () => {
    expect(validateContact({ name: "Ana" }).issues).toEqual([{ field: "_", code: "unreachable" }]);
    expect(validateContact({ name: "Ana", email: "ana@x.example", preferred_channel: "whatsapp" }).issues).toEqual([{ field: "preferred_channel", code: "channel_without_value" }]);
    expect(validateContact({ name: " ", phone: "123" }).issues.map((i) => i.code)).toEqual(["name_required", "phone_invalid"]);
    const ok = validateContact({ name: "Wanjiru Kamau", whatsapp: "+254 712 345678", preferred_channel: "whatsapp" });
    expect(ok.issues).toEqual([]);
    expect(ok.value.whatsapp).toBe("+254712345678");
  });

  it("one primary per party, primary first in lists", () => {
    const list = [
      { id: "a", name: "Zed", is_primary: true, archived_at: null },
      { id: "b", name: "Amy", is_primary: false, archived_at: null },
      { id: "c", name: "Bob", is_primary: false, archived_at: "x" },
    ];
    expect(withPrimary(list, "b").map((c) => c.is_primary)).toEqual([false, true, false]);
    expect(sortContacts(list).map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(primaryContact(list)?.id).toBe("a");
    expect(reachableChannels({ email: "x@y.example", phone: null, whatsapp: "+15550100" })).toEqual(["email", "whatsapp"]);
    expect(initials("Park Min-jun")).toBe("PM");
    expect(initials("Imran")).toBe("IM");
  });
});

describe("addresses", () => {
  it("checks postal codes and regions by the address's own country", () => {
    expect(validateAddress({ kind: "registered", line1: "1 Main", city: "Savannah", country: "us", postal_code: "31415" }).issues).toEqual([{ field: "region", code: "region_required", params: { region: "state" } }]);
    expect(validateAddress({ kind: "registered", line1: "Coolsingel 120", city: "Rotterdam", country: "NL", postal_code: "3011 ag" }).issues).toEqual([]);
    expect(validateAddress({ kind: "registered", line1: "x", city: "Hamburg", country: "DE", postal_code: "2045" }).issues[0]).toMatchObject({ code: "postal_invalid", params: { example: "20457" } });
    // No format for this country: free text, no assumption.
    expect(validateAddress({ kind: "registered", line1: "x", city: "Lima", country: "PE", postal_code: "LIMA 27" }).issues).toEqual([]);
    expect(validateAddress({ kind: "registered", line1: "", city: "", country: "" }).issues.map((i) => i.code)).toEqual(["line1_required", "city_required", "country_required"]);
  });

  it("prints lines in the country's order", () => {
    expect(addressLines({ line1: "Speicherstadt 14", line2: null, city: "Hamburg", region: null, postal_code: "20457", country: "DE" })).toEqual(["Speicherstadt 14", "20457 Hamburg"]);
    expect(addressLines({ line1: "2100 Louisville Road", line2: "Suite 400", city: "Savannah", region: "GA", postal_code: "31415", country: "US" })).toEqual(["2100 Louisville Road", "Suite 400", "Savannah, GA 31415"]);
  });

  it("one default per kind", () => {
    const list = [
      { id: "1", kind: "shipping" as const, is_default: true },
      { id: "2", kind: "shipping" as const, is_default: false },
      { id: "3", kind: "billing" as const, is_default: true },
    ];
    expect(withDefault(list, "2").map((a) => a.is_default)).toEqual([false, true, true]);
    expect(defaultAddress(list, "shipping")?.id).toBe("1");
    expect(defaultAddress(list, "pickup")).toBeNull();
    expect(groupAddresses(list).map((g) => g.kind)).toEqual(["billing", "shipping"]);
  });
});

describe("party", () => {
  it("validates a create like the API (required fields, credit pair, tax ids by pack)", () => {
    const r = validateParty({ legal_name: " ", roles: [], country: "x", tax_ids: [] }, "create");
    expect(r.issues.map((i) => i.code)).toEqual(["legal_name_required", "roles_required", "country_required"]);
    const pair = validateParty({ legal_name: "A", roles: ["customer"], country: "DE", credit_limit_amount: "1000" }, "create");
    expect(pair.issues).toEqual([{ field: "credit_limit_amount", code: "credit_limit_pair" }]);
    const tax = validateParty({ legal_name: "A", roles: ["customer", "customer"], country: "US", tax_ids: [{ type: "EIN", value: "07-1234567" }], email_domains: ["@Buyer.Example", "buyer.example"], website: "buyer.example" }, "create");
    expect(tax.issues).toEqual([{ field: "tax_ids.0.value", code: "tax_id_prefix", params: expect.any(Object) }]);
    expect(tax.value).toMatchObject({ roles: ["customer"], email_domains: ["buyer.example"], website: "https://buyer.example" });
  });

  it("re-checks the current tax ids when the country changes", () => {
    const rhein = byKey("rhein-chemie");
    const r = validateParty({ country: "US" }, "update", rhein);
    expect(r.issues.map((i) => i.code)).toContain("tax_id_type_unknown");
    expect(validateParty({ notes: "x" }, "update", rhein).issues).toEqual([]);
  });

  it("search covers names, tax ids and email domains", () => {
    const rhein = byKey("rhein-chemie");
    expect(matchesQuery(rhein, "rhein")).toBe(true);
    expect(matchesQuery(rhein, rhein.tax_ids[0].value.slice(2, 8))).toBe(true);
    expect(matchesQuery(rhein, "rhein-chemie.example")).toBe(true);
    expect(matchesQuery(rhein, "noor")).toBe(false);
  });

  it("groups and labels like the board", () => {
    const elbe = byKey("elbe-forwarding");
    expect(groupKeys(elbe, "role")).toEqual(["freight_forwarder", "customs_broker"]);
    expect(groupLabel("role", "freight_forwarder")).toBe("Freight forwarder");
    expect(groupLabel("country", "DE", () => "Germany")).toBe("Germany");
    expect(partyStatus(byKey("milano"))).toBe("inactive");
    expect(partyStatus(byKey("valencia"))).toBe("archived");
  });

  it("finds the duplicate of Rhein Chemie by name, shared EORI and email domain", () => {
    expect(nameKey("Rhein-Chemie Handels GmbH")).toBe(nameKey("Rhein Chemie Handels GmbH"));
    expect(nameSimilarity("Busan Textile Co., Ltd.", "Busan Textiles")).toBeGreaterThan(0.75);
    const dup = byKey("dup-rhein");
    const matches = findDuplicates(dup, seed.parties);
    expect(matches[0].party.id).toBe(PARTY_IDS["rhein-chemie"]);
    expect(matches[0].reasons).toEqual(expect.arrayContaining(["same_tax_id", "same_name", "same_email_domain"]));
    expect(matches[0].score).toBe(100);
    expect(findDuplicates({ legal_name: "Völlig Neue Firma", country: "DE", tax_ids: [], email_domains: [] }, seed.parties)).toEqual([]);
  });

  it("maps to row and overview view models; money hidden for roles that can't see it", () => {
    const row = toPartyRow(byKey("rhein-chemie"));
    expect(row).toMatchObject({ name: "Rhein Chemie", incoterm: "CIF Hamburg", creditLimit: { amount: "750000.00", currency: "EUR" }, status: "active" });
    expect(partyName({ legal_name: "A GmbH", display_name: " " })).toBe("A GmbH");
    const summary: PartySummary = {
      party_id: "p", open_quotations: 1, open_sales_orders: 2, open_sales_order_value: [{ currency: "EUR", amount: "10.00", count: 2, overdue_amount: "0" }], open_purchase_orders: 0, active_shipments: 1,
      shipments_in_transit: 1, receivables: [{ currency: "EUR", amount: "100.00", count: 2, overdue_amount: "40.00" }], receivables_visible: true, open_invoices: 2, overdue_invoices: 1, last_contact_at: null, bank_accounts: 2, unverified_bank_accounts: 1,
    };
    const v = toOverview(summary);
    expect(v.overdue).toEqual([{ amount: "40.00", currency: "EUR" }]);
    expect(v.attention).toEqual(["overdue_invoices", "unverified_bank_accounts"]);
    expect(toOverview({ ...summary, receivables_visible: false, receivables: [] }).receivables).toBeNull();
    expect(normalizeEmailDomain("Jonas@Rhein-Chemie.Example")).toBe("rhein-chemie.example");
    expect(normalizeWebsite("not a site")).toBeNull();
  });
});

describe("document rules", () => {
  const rules = seed.rules.filter((r) => r.party_id === PARTY_IDS["al-noor"]);

  it("one live rule per document type; counts and conditional rules checked", () => {
    expect(validateRule({ document_type_code: "COO" }, rules)).toEqual([{ field: "document_type_code", code: "type_taken" }]);
    expect(validateRule({ document_type_code: "COO" }, rules, rules.find((r) => r.document_type_code === "COO")!.id)).toEqual([]);
    expect(validateRule({ document_type_code: "PL", originals: -1, copies: 60, level: "conditional" }, rules).map((i) => i.code)).toEqual(["originals_range", "copies_range", "conditional_needs_conditions"]);
    expect(availableTypes(rules)).not.toContain("HEALTH");
  });

  it("describes sets and conditions in plain words, sorted by stage", () => {
    expect(setsText({ originals: 3, copies: 1 })).toBe("3 originals + 1 copy");
    expect(conditionsText({ incoterms: ["CIF", "CIP"], destination_countries: ["DE"], lc_present: true })).toBe("Incoterms CIF, CIP · to DE · under an LC");
    expect(conditionCount({ incoterms: [], lc_present: null, hs_prefixes: ["29"] })).toBe(1);
    expect(documentTypeName("INSP", "Certificate of conformity (PVoC)")).toBe("Certificate of conformity (PVoC)");
    expect(documentTypeName("COO_PREF")).toBe("Certificate or statement of origin (preferential)");
    const sorted = sortRules(seed.rules.filter((r) => r.party_id === PARTY_IDS["savannah"]));
    expect(sorted.map((r) => r.needed_by_stage)).toEqual(["booking", "docs"]);
  });
});

describe("learned facts", () => {
  const facts = seed.facts.filter((f) => f.scope_id === PARTY_IDS["rhein-chemie"]);

  it("only a proposed fact can be decided, by someone with master:write", () => {
    const proposed = facts.find((f) => f.status === "proposed")!;
    const confirmed = facts.find((f) => f.status === "confirmed")!;
    expect(decisionRefusal(proposed, { permissions: ["master:write"] })).toBeNull();
    expect(decisionRefusal(confirmed, { permissions: ["master:write"] })).toBe("not_proposed");
    expect(decisionRefusal(proposed, { permissions: ["master:read"] })).toBe("no_permission");
  });

  it("view model: confidence %, evidence, review-by; proposed first", () => {
    const v = toFactView(facts.find((f) => f.text.startsWith("Their customs broker"))!);
    expect(v.confidence).toBe(91);
    expect(v.evidence.map((e) => e.ref)).toEqual(["EXP-0352", "EXP-0371", "EXP-0384"]);
    expect(v.reviewBy).not.toBeNull();
    expect(confidencePercent("0.875")).toBe(88);
    expect(sortFacts(facts).map((f) => f.status).slice(0, 2)).toEqual(["proposed", "proposed"]);
    expect(pendingCount(facts)).toBe(2);
    expect(factEvidence({ provenance: [{ summary: "x" }] })[0].label).toBe("x");
  });

  it("decided() moves a fact for the optimistic update", () => {
    const f = facts.find((x) => x.status === "proposed") as LearnedFact;
    const d = decided(f, "reject", "Wrong buyer", "2026-12-02T00:00:00.000Z");
    expect(d).toMatchObject({ status: "rejected", decided_at: "2026-12-02T00:00:00.000Z", decision_note: "Wrong buyer", version: f.version + 1 });
  });
});

describe("credit and exposure", () => {
  const limits = seed.creditLimits.filter((l) => l.party_id === PARTY_IDS["rhein-chemie"]);

  it("the active limit is the latest that covers the day", () => {
    const on = new Date().toISOString().slice(0, 10);
    expect(activeLimit(limits, on)?.amount).toBe("750000.00");
    expect(limitStatus({ valid_from: "2027-01-01", valid_to: null }, "2026-12-02")).toBe("upcoming");
    expect(limitStatus({ valid_from: "2026-01-01", valid_to: "2026-06-30" }, "2026-12-02")).toBe("expired");
    expect(activeLimit([{ valid_from: "2026-01-01", valid_to: null, archived_at: "2026-02-01T00:00:00Z" }], "2026-12-02")).toBeNull();
  });

  const lim = (amount: string, currency: string, id = "l1") => ({ id, amount, currency, source: "internal" as const, valid_to: null });
  const c = (amount: string, currency: string, count = 1) => ({ amount, currency, count });

  it("exposure adds amounts in the base currency, lists the rest as unconverted, never mixes them", () => {
    const e = computeExposure({
      partyId: "p",
      limits: [lim("750000.00", "EUR")],
      baseCurrency: "EUR",
      openOrders: [c("286400.00", "EUR"), c("999.00", "USD")],
      unpaidInvoices: [c("198250.00", "EUR")],
      asOf: "2026-12-09",
    });
    expect(e).toMatchObject({ total: "484650.00", headroom: "265350.00", status: "within_limit", binding_limit_id: "l1", base_currency: "EUR" });
    expect(e.unconverted).toEqual([{ amount: "999.00", currency: "USD", count: 1, base_amount: null }]);
    expect(e.limits[0]).toMatchObject({ utilisation_pct: "64.62", headroom: "265350.00" });
    expect(wouldExceed(e, { amount: "265350.01", currency: "EUR" })).toBe(true);
    expect(wouldExceed(e, { amount: "265350.00", currency: "EUR" })).toBe(false);
    const over = computeExposure({ partyId: "p", limits: [lim("100", "USD")], baseCurrency: "USD", openOrders: [c("100.01", "USD")], unpaidInvoices: [], asOf: "2026-12-09" });
    expect(over.status).toBe("over_limit");
    expect(computeExposure({ partyId: "p", limits: [], baseCurrency: "JPY", openOrders: [c("8450000", "JPY")], unpaidInvoices: [], asOf: "2026-12-09" })).toMatchObject({ status: "no_limit", total: "8450000", headroom: null });
  });

  it("the binding limit is the one with the least headroom", () => {
    const e = computeExposure({ partyId: "p", limits: [lim("500", "USD", "a"), lim("300", "USD", "b")], baseCurrency: "USD", openOrders: [c("250", "USD")], unpaidInvoices: [], asOf: "2026-12-09" });
    expect(e.binding_limit_id).toBe("b");
    expect(bindingLimit(e)?.id).toBe("b");
    expect(utilisationPct(e)).toBe("83.33");
    expect(sumBase(e.open_orders, "USD")).toBe("250.00");
  });

  it("validates a limit form", () => {
    expect(validateCreditLimit({ amount: "0", currency: "eur", valid_from: "2026-12-10", valid_to: "2026-12-01", source: "credit_insurer" }).map((i) => i.code)).toEqual(["amount_positive", "currency_required", "valid_to_before_from", "provider_required"]);
  });
});

describe("merge", () => {
  const survivor = byKey("rhein-chemie");
  const duplicate = byKey("dup-rhein");

  it("compares fields and fills the survivor's blanks by default", () => {
    const rows = compareForMerge(survivor, duplicate);
    expect(rows.find((r) => r.field === "legal_name")).toMatchObject({ conflict: true });
    expect(defaultTakeFromDuplicate(rows)).toEqual([]);
    expect(defaultTakeFromDuplicate(compareForMerge({ ...survivor, website: null }, { ...duplicate, website: "https://x.example" }))).toEqual(["website"]);
  });

  it("unions roles, tax ids and domains; refuses self-merge and archived records", () => {
    const m = mergedParty(survivor, { ...duplicate, roles: ["consignee"] }, ["notes"]);
    expect(m.roles).toEqual(["customer", "consignee"]);
    expect(m.tax_ids).toHaveLength(2);
    expect(m.notes).toBe(duplicate.notes);
    expect(mergeRefusal(survivor, survivor, { permissions: ["master:write"] })).toBe("same_party");
    expect(mergeRefusal(byKey("valencia"), survivor, { permissions: ["master:write"] })).toBe("archived");
    expect(conflictingTaxIds({ tax_ids: [{ type: "VAT", value: "A" }] }, { tax_ids: [{ type: "VAT", value: "B" }] })).toEqual(["VAT"]);
  });
});

describe("screening", () => {
  it("a match needs a note; the latest check decides; clear goes stale after 90 days", () => {
    expect(validateScreening({ lists: [], result: "match" }).map((i) => i.code)).toEqual(["lists_required", "date_required", "note_required"]);
    const now = Date.parse("2026-12-02T00:00:00Z");
    expect(screeningState([], now)).toBe("never");
    expect(screeningState([{ screened_at: "2026-11-01T00:00:00Z", result: "clear" }], now)).toBe("clear");
    expect(screeningState([{ screened_at: "2026-06-01T00:00:00Z", result: "clear" }], now)).toBe("stale");
    expect(screeningState([{ screened_at: "2026-06-01T00:00:00Z", result: "clear" }, { screened_at: "2026-11-20T00:00:00Z", result: "match" }], now)).toBe("match");
    expect(blocksTrade("match")).toBe(true);
    expect(blocksTrade("potential_match")).toBe(false);
  });
});
