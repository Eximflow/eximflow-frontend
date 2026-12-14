import { describe, expect, it } from "vitest";
import {
  contextHref,
  decisionsFor,
  heldPartyIds,
  holds,
  isOutdated,
  matchTone,
  missingLists,
  screeningResult,
  partyScreeningState,
  permissionFor,
  rollup,
  scorePercent,
  screenedName,
  screeningSummary,
  screeningTone,
  sortMatches,
  validateDecision,
} from "../logic/screening";

const lists = [{ list_code: "us_csl" as const, current: { id: "v-new" } as never }];
const used = (version_id: string) => [{ list_code: "us_csl" as const, list_name: "US CSL", version_id, version_label: "x" }];

describe("screening rules", () => {
  it("marks incomplete runs, including those predating the coverage field, until screened again", () => {
    const missing = ["eu_fsf", "ca_sema", "au_dfat"] as const;
    const unloaded = missing.map((list_code) => ({ list_code, enabled: true, current: null }));
    const run = { lists: used("v-new") };
    expect(missingLists(run, unloaded)).toEqual(missing);
    expect(screeningResult({ ...run, status: "clear" })).toBe("partial");
    expect(screeningResult({ ...run, status: "clear", missing_list_codes: [] })).toBe("clear");
    expect(screeningResult({ ...run, status: "clear" }, unloaded)).toBe("partial");
    expect(screeningResult({ ...run, status: "potential_match" }, unloaded)).toBe("potential_match");
    expect(missingLists({ ...run, missing_list_codes: [...missing] })).toEqual(missing);
    const loaded = unloaded.map((l) => ({ ...l, current: lists[0].current }));
    expect(missingLists(run, loaded)).toEqual(missing);
    expect(missingLists({ lists: loaded.map(({ list_code }) => ({ ...run.lists[0], list_code })) }, loaded)).toEqual([]);
    expect(missingLists(run, unloaded.map((l) => ({ ...l, enabled: false })))).toEqual([]);
  });
  it("AC3: a decision needs a choice and a reason of 10+ characters; authorising needs a reference", () => {
    expect(validateDecision({ status: "pending" }, { decision: "cleared", reason: "Different country and registration no." })).toEqual([]);
    expect(validateDecision({ status: "pending" }, { decision: "cleared", reason: "nope" }).map((i) => i.code)).toEqual(["reason_too_short"]);
    expect(validateDecision({ status: "pending" }, { reason: "long enough reason" }).map((i) => i.code)).toEqual(["decision_required"]);
    expect(validateDecision({ status: "cleared" }, { decision: "confirmed", reason: "long enough reason" })).toEqual([]);
    expect(validateDecision({ status: "superseded" }, { decision: "confirmed", reason: "long enough reason" }).map((i) => i.code)).toContain("already_decided");
    expect(validateDecision({ status: "confirmed" }, { decision: "authorised", reason: "Licence covers these goods." }).map((i) => i.code)).toEqual(["authorisation_reference_required"]);
    expect(validateDecision({ status: "confirmed" }, { decision: "authorised", reason: "Licence covers these goods.", authorisation_reference: "OFSI INT/2026/123" })).toEqual([]);
  });

  it("AC3: any match but a superseded one can be (re)decided, and the permission each decision needs", () => {
    expect(decisionsFor({ status: "pending" })).toEqual(["cleared", "confirmed", "authorised"]);
    expect(decisionsFor({ status: "confirmed" })).toEqual(["cleared", "confirmed", "authorised"]);
    expect(decisionsFor({ status: "cleared" })).toEqual(["cleared", "confirmed", "authorised"]);
    expect(decisionsFor({ status: "superseded" })).toEqual([]);
    expect(permissionFor("cleared")).toBe("screening:decide");
    expect(permissionFor("confirmed")).toBe("screening:decide");
    expect(permissionFor("authorised")).toBe("screening:authorise");
    expect(holds({ status: "pending" })).toBe(true);
    expect(holds({ status: "confirmed" })).toBe(true);
    expect(holds({ status: "authorised" })).toBe(false);
  });

  it("tones carry meaning: undecided strong blocks, possible warns, cleared and authorised are fine", () => {
    expect(matchTone({ status: "pending", match_type: "exact" })).toBe("block");
    expect(matchTone({ status: "pending", match_type: "possible" })).toBe("warn");
    expect(matchTone({ status: "cleared", match_type: "exact" })).toBe("ok");
    expect(matchTone({ status: "authorised", match_type: "exact" })).toBe("ok");
    expect(matchTone({ status: "confirmed", match_type: "possible" })).toBe("block");
    expect(screeningTone({ status: "potential_match", pending_count: 0, confirmed_count: 1 })).toBe("block");
    expect(screeningTone({ status: "potential_match", pending_count: 1, confirmed_count: 0 })).toBe("warn");
  });

  it("AC1: rolls a screening up from its matches (pending and confirmed counts) and sorts pending first", () => {
    expect(rollup([])).toEqual({ status: "clear", match_count: 0, pending_count: 0, confirmed_count: 0 });
    expect(rollup([{ status: "pending" }, { status: "cleared" }, { status: "confirmed" }])).toEqual({ status: "potential_match", match_count: 3, pending_count: 1, confirmed_count: 1 });
    const sorted = sortMatches([
      { status: "cleared", match_type: "exact", score: "1.00" },
      { status: "pending", match_type: "possible", score: "0.86" },
      { status: "confirmed", match_type: "possible", score: "0.80" },
      { status: "pending", match_type: "strong", score: "0.95" },
    ] as const);
    expect(sorted.map((m) => m.score)).toEqual(["0.95", "0.86", "0.80", "1.00"]);
    expect(scorePercent("0.94")).toBe(94);
  });

  it("a party is held while its newest run has an undecided match, confirmed while one is confirmed, outdated after a list update", () => {
    const s = (over: object) => ({ screened_at: "2026-11-01T00:00:00Z", pending_count: 0, confirmed_count: 0, status: "clear" as const, lists: used("v-new"), ...over });
    expect(partyScreeningState([])).toBe("never");
    expect(partyScreeningState([s({ pending_count: 1, status: "potential_match" })])).toBe("held");
    expect(partyScreeningState([s({ confirmed_count: 1, status: "potential_match" })])).toBe("confirmed");
    expect(partyScreeningState([s({ lists: used("v-old") })], lists)).toBe("outdated");
    expect(partyScreeningState([s({})], lists)).toBe("clear");
    expect(isOutdated({ lists: used("v-new") }, lists)).toBe(false);
  });

  it("summarises the log; the name is the first name screened; context links by type", () => {
    const rows = [
      { status: "clear" as const, pending_count: 0, confirmed_count: 0, party_id: "a" },
      { status: "potential_match" as const, pending_count: 2, confirmed_count: 0, party_id: "b" },
      { status: "potential_match" as const, pending_count: 0, confirmed_count: 1, party_id: "c" },
    ];
    expect(screeningSummary(rows)).toEqual({ total: 3, clear: 1, potential: 2, pending_matches: 2, confirmed_matches: 1, held_parties: 2 });
    expect([...heldPartyIds(rows)]).toEqual(["b", "c"]);
    expect(screenedName({ screened_names: ["Acme GmbH", "Acme AG"] })).toBe("Acme GmbH");
    expect(contextHref({ context_type: "sales_order", context_id: "so1" })).toBe("/sales/orders/so1");
    expect(contextHref({ context_type: "invoice", context_id: "i1" })).toBe("/payments/invoices/i1");
    expect(contextHref({ context_type: null, context_id: null })).toBeNull();
  });
});
