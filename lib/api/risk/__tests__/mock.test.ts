import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, etagFor, setApiMode } from "@/lib/api/core";
import { callOp } from "@/lib/api/core/ops";
import { PARTY_IDS } from "@/lib/api/parties/mock/fixtures";
import { subscribeMockStream, type StreamEvent } from "@/lib/api/stream";
import { riskApi, resetRiskMock, setRiskMockActor } from "../index";
import { POLICY_IDS } from "../mock/fixtures";
import { PARTIES, SHIPMENTS } from "../mock/world";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected the call to fail");
}

beforeEach(() => {
  resetRiskMock();
  setRiskMockActor(null);
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setRiskMockActor(null);
});

describe("screening mock", () => {
  it("AC5: lists the seven official lists with versions, which are on, and the notice", async () => {
    const res = await riskApi.listScreeningLists();
    expect(res.lists.map((l) => l.list_code)).toEqual(["us_csl", "uk_sl", "un_sc", "eu_fsf", "ca_sema", "au_dfat", "ch_seco"]);
    expect(res.lists.every((l) => l.current?.version_label)).toBe(true);
    expect(res.lists.find((l) => l.list_code === "ch_seco")?.enabled).toBe(false);
    expect(res.notice).toMatch(/official publication/);
  });

  it("AC1: filters the log on the server's terms (unresolved, latest only, status, party); newest first; pages", async () => {
    const unresolved = await riskApi.listScreenings({ unresolved: true });
    expect(unresolved.items.length).toBeGreaterThanOrEqual(4);
    expect(unresolved.items.every((s) => s.pending_count > 0 || s.confirmed_count > 0)).toBe(true);
    expect(unresolved.items.some((s) => s.confirmed_count > 0 && s.pending_count === 0)).toBe(true);
    const party = await riskApi.listScreenings({ party_id: PARTIES.rhein.id });
    expect(party.items.every((s) => s.party_id === PARTIES.rhein.id)).toBe(true);
    const sorted = party.items.map((s) => s.screened_at);
    expect([...sorted].sort().reverse()).toEqual(sorted);
    const latest = await riskApi.listScreenings({ latest_only: true });
    expect(new Set(latest.items.map((s) => s.party_id)).size).toBe(latest.items.length);
    expect((await riskApi.listScreenings({ status: "clear" })).items.every((s) => s.status === "clear")).toBe(true);
    const order = (await riskApi.listScreenings({ party_id: PARTIES.caspian.id })).items[0];
    expect(order).toMatchObject({ trigger: "order_confirmation", context_type: "sales_order", screened_names: [PARTIES.caspian.name] });
    const page1 = await riskApi.listScreenings({}, { limit: 5 });
    expect(page1.items).toHaveLength(5);
    expect(page1.next_cursor).toBe("5");
  });

  it("AC2: a run's matches carry the list name and version, listed name, programmes, countries, name kind and entry reference", async () => {
    const [run] = (await riskApi.listScreenings({ party_id: PARTIES.baltic.id })).items;
    const d = await riskApi.getScreening(run.id);
    expect(d.matches[0]).toMatchObject({ list_code: "uk_sl", list_name: "UK Sanctions List", version_label: "2026-11-28", listed_name: "Baltic Petro Logistics", matched_name: "Petrotrade Baltic OU", matched_name_kind: "former", entry_ref: "SYN-RUS0981", countries: ["EE", "LV"] });
    expect(d.matches[0].programmes.length).toBeGreaterThan(0);
  });

  it("AC4: screen now runs the matcher against the enabled lists, holds the party on a hit, and supersedes the old undecided matches", async () => {
    const events: StreamEvent[] = [];
    const off = subscribeMockStream((e) => events.push(e));
    const before = (await riskApi.listScreenings({ party_id: PARTIES.baltic.id })).items[0];
    const res = await riskApi.runScreening(PARTIES.baltic.id, { idempotencyKey: "k1" });
    off();
    expect(res).toMatchObject({ trigger: "manual", status: "potential_match", is_latest: true });
    expect(res.matches.some((m) => m.match_type === "exact" && m.matched_name_kind === "former")).toBe(true);
    expect(res.lists).toHaveLength(6);
    expect(events.map((e) => e.type)).toContain("screening.completed");
    const again = await riskApi.runScreening(PARTIES.baltic.id, { idempotencyKey: "k1" });
    expect(again.id).toBe(res.id);
    const old = await riskApi.getScreening(before.id);
    expect(old.is_latest).toBe(false);
    expect(old.matches.every((m) => m.status === "superseded")).toBe(true);
    const party = await riskApi.listPartyScreenings(PARTIES.baltic.id);
    expect(party.items[0].id).toBe(res.id);
    const clean = await riskApi.runScreening(PARTIES.lakeshore.id);
    expect(clean.status).toBe("clear");
  });

  it("a decision is carried to the next run and points at the original", async () => {
    const res = await riskApi.runScreening(PARTIES.savanna.id);
    expect(res.matches.length).toBeGreaterThan(0);
    expect(res.matches.every((m) => m.status === "cleared" && m.carried_from_id)).toBe(true);
    expect(res.pending_count).toBe(0);
  });

  it("AC4: screens a party of the party record (parties mock ids) too", async () => {
    const pid = PARTY_IDS["busan-textile"];
    expect((await riskApi.listPartyScreenings(pid)).items).toEqual([]);
    const res = await riskApi.runScreening(pid);
    expect(res).toMatchObject({ party_id: pid, screened_names: ["Busan Textile Co., Ltd."], screened_country: "KR" });
    expect((await riskApi.listPartyScreenings(pid)).items[0].id).toBe(res.id);
  });

  it("AC3: deciding needs screening:decide and If-Match; 412 on stale, 422 short reason; a decision can be changed", async () => {
    const [held] = (await riskApi.listScreenings({ unresolved: true, party_id: PARTIES.baltic.id })).items;
    const detail = await riskApi.getScreening(held.id);
    const m = detail.matches.find((x) => x.status === "pending")!;
    const body = { decision: "cleared" as const, reason: "Different registry number and directors (checked 2 Dec)." };

    setRiskMockActor("demo_ops");
    expect((await fails(riskApi.decideMatch(m.id, body, { ifMatch: etagFor(m.version) }))).kind).toBe("forbidden");
    setRiskMockActor("demo_finance");
    expect((await fails(riskApi.decideMatch(m.id, body, {}))).status).toBe(428);
    expect((await fails(riskApi.decideMatch(m.id, body, { ifMatch: etagFor(m.version + 3) }))).kind).toBe("precondition_failed");
    const short = await fails(riskApi.decideMatch(m.id, { ...body, reason: "ok" }, { ifMatch: etagFor(m.version) }));
    expect(short.kind).toBe("validation");
    expect(short.fieldErrors.reason).toBeDefined();

    const decided = await riskApi.decideMatch(m.id, body, { ifMatch: etagFor(m.version) });
    expect(decided).toMatchObject({ status: "cleared", decision_reason: body.reason, version: m.version + 1 });
    const after = await riskApi.getScreening(held.id);
    expect(after.pending_count).toBe(0);
    // A decision can be changed on the latest run (as the backend allows).
    const changed = await riskApi.decideMatch(m.id, { decision: "confirmed", reason: "Registry extract shows the same directors." }, { ifMatch: etagFor(decided.version) });
    expect(changed.status).toBe("confirmed");
    expect((await riskApi.getScreening(held.id)).confirmed_count).toBe(1);
  });

  it("AC3: authorising a confirmed match is for owners, with a reference; it releases the hold", async () => {
    const [run] = (await riskApi.listScreenings({ party_id: PARTIES.anatolia.id })).items;
    const m = (await riskApi.getScreening(run.id)).matches[0];
    expect(m.status).toBe("confirmed");
    const body = { decision: "authorised" as const, reason: "Goods are outside the measures (legal opinion attached)." };
    setRiskMockActor("demo_finance");
    const denied = await fails(riskApi.decideMatch(m.id, { ...body, authorisation_reference: "LGL-2026-14" }, { ifMatch: etagFor(m.version) }));
    expect(denied).toMatchObject({ kind: "forbidden", code: "authorise_owner_only" });
    setRiskMockActor("demo_owner");
    const noRef = await fails(riskApi.decideMatch(m.id, body, { ifMatch: etagFor(m.version) }));
    expect(noRef.fieldErrors.authorisation_reference).toBeDefined();
    const ok = await riskApi.decideMatch(m.id, { ...body, authorisation_reference: "LGL-2026-14" }, { ifMatch: etagFor(m.version) });
    expect(ok).toMatchObject({ status: "authorised", authorisation_reference: "LGL-2026-14" });
    expect((await riskApi.getScreening(run.id)).confirmed_count).toBe(0);
  });

  it("AC6: mock mode serves the same operations by id", async () => {
    const page = await callOp("list_screenings", { query: { unresolved: true } });
    expect(page.items.length).toBeGreaterThan(0);
    const lists = await callOp("list_screening_lists");
    expect(lists.notice).toBeTruthy();
    const d = await callOp("get_screening", { path: { screening_id: page.items[0].id } });
    expect(d.matches.length).toBeGreaterThan(0);
    const run = await callOp("screen_party", { path: { party_id: PARTIES.lakeshore.id } });
    expect(run.status).toBe("clear");
  });

  it("viewers can read but not screen", async () => {
    setRiskMockActor("demo_viewer");
    await expect(riskApi.listScreenings({})).resolves.toBeDefined();
    expect((await fails(riskApi.runScreening(PARTIES.rhein.id))).kind).toBe("forbidden");
  });
});

describe("insurance mock", () => {
  it("lists policies with live usage; expired last; filters by kind", async () => {
    const all = await riskApi.listPolicies({});
    expect(all.items.at(-1)?.status).toBe("expired");
    const open = all.items.find((p) => p.id === POLICY_IDS.open)!;
    expect(open.declarations_count).toBeGreaterThan(0);
    expect(Number(open.declared_total.amount)).toBeGreaterThan(0);
    expect((await riskApi.listPolicies({ kind: "credit" })).items.map((p) => p.policy_no)).toEqual(["NCA-CR-2026-3381"]);
  });

  it("creates with validation and refuses a duplicate policy number", async () => {
    const p = await riskApi.getPolicy(POLICY_IDS.open);
    const body = { kind: "marine_open" as const, policy_no: "HMI/MOC/27/00001", insurer_name: p.insurer_name, currency: "USD", valid_from: "2027-01-01", valid_to: "2027-12-31", marine: p.marine };
    setRiskMockActor("demo_ops");
    expect((await fails(riskApi.createPolicy(body))).kind).toBe("forbidden");
    setRiskMockActor(null);
    const created = await riskApi.createPolicy(body, { idempotencyKey: "pol-1" });
    expect(created).toMatchObject({ status: "upcoming", version: 1 });
    expect((await fails(riskApi.createPolicy({ ...body }))).code).toBe("policy_no_taken");
    const bad = await fails(riskApi.createPolicy({ ...body, policy_no: "X-2", valid_to: "2026-01-01" }));
    expect(bad.fieldErrors.valid_to).toBeDefined();
  });

  it("archiving a policy with open declarations is 409 policy_in_use (the backend's code)", async () => {
    const p = await riskApi.getPolicy(POLICY_IDS.open);
    const err = await fails(riskApi.archivePolicy(p.id, { ifMatch: etagFor(p.version) }));
    expect(err).toMatchObject({ status: 409, code: "policy_in_use" });
    const lapsed = await riskApi.getPolicy(POLICY_IDS.lapsed);
    await riskApi.archivePolicy(lapsed.id, { ifMatch: etagFor(lapsed.version) });
    expect((await riskApi.listPolicies({})).items.some((x) => x.id === lapsed.id)).toBe(false);
  });

  it("updating keeps versions and refuses a currency change once declared", async () => {
    const p = await riskApi.getPolicy(POLICY_IDS.open);
    expect((await fails(riskApi.updatePolicy(p.id, { notes: "x" }, { ifMatch: etagFor(p.version - 1) }))).kind).toBe("precondition_failed");
    const saved = await riskApi.updatePolicy(p.id, { notes: "Renewal due." }, { ifMatch: etagFor(p.version) });
    expect(saved.version).toBe(p.version + 1);
    expect((await fails(riskApi.updatePolicy(p.id, { currency: "EUR" }, { ifMatch: etagFor(saved.version) }))).code).toBe("currency_locked");
  });

  it("declares a shipment: computes figures, guards duplicates and limits, walks the states", async () => {
    const s = SHIPMENTS[3];
    const existing = (await riskApi.listDeclarations({ shipment_id: s.id })).items[0];
    expect(existing.status).toBe("draft");
    const dup = await fails(riskApi.createDeclaration({ policy_id: POLICY_IDS.open, shipment_id: s.id, shipment_ref: s.ref, buyer_name: "x", origin: "a", destination: "b", mode: "sea", departure_date: s.etd, goods_description: "g", incoterm: "CIP", invoice_value: { amount: "10", currency: "USD" } }));
    expect(dup).toMatchObject({ status: 409, code: "declaration_exists" });

    const edited = await riskApi.updateDeclaration(existing.id, { invoice_value: { amount: "50000.00", currency: "USD" } }, { ifMatch: etagFor(existing.version) });
    expect(edited.insured_value).toEqual({ amount: "55000.00", currency: "USD" });
    expect(edited.premium).toEqual({ amount: "41.25", currency: "USD" });

    const declared = await riskApi.transitionDeclaration(existing.id, { to: "declared" }, { ifMatch: etagFor(edited.version) });
    expect(declared.status).toBe("declared");
    expect((await fails(riskApi.updateDeclaration(existing.id, { goods_description: "x" }, { ifMatch: etagFor(declared.version) }))).code).toBe("not_editable");
    expect((await fails(riskApi.archiveDeclaration(existing.id, { ifMatch: etagFor(declared.version) }))).code).toBe("declaration_not_archivable");
    const noCert = await fails(riskApi.transitionDeclaration(existing.id, { to: "certified", certificate_no: "" }, { ifMatch: etagFor(declared.version) }));
    expect(noCert.kind).toBe("validation");
    const cert = await riskApi.transitionDeclaration(existing.id, { to: "certified", certificate_no: "HMI-C-26-120001" }, { ifMatch: etagFor(declared.version) });
    expect(cert.certificate_no).toBe("HMI-C-26-120001");
    expect((await fails(riskApi.transitionDeclaration(existing.id, { to: "declared" }, { ifMatch: etagFor(cert.version) }))).code).toBe("declaration_transition_invalid");
    const usage = await riskApi.getPolicy(POLICY_IDS.open);
    expect(usage.declarations_count).toBeGreaterThan(0);
  });

  it("flags a declaration above the per-shipment limit instead of refusing it", async () => {
    const s = SHIPMENTS[3];
    const saved = await riskApi.createDeclaration({ policy_id: POLICY_IDS.open, shipment_id: "0190f0d4-2000-7000-9000-000000000099", shipment_ref: "EXP-2026-0499", buyer_name: "x", origin: "a", destination: "b", mode: "sea", departure_date: s.etd, goods_description: "g", incoterm: "CIF", invoice_value: { amount: "800000", currency: "USD" } });
    expect(saved).toMatchObject({ status: "draft", over_limit: true, over_limit_kind: "per_shipment" });
    const fine = await riskApi.updateDeclaration(saved.id, { invoice_value: { amount: "50000", currency: "USD" } }, { ifMatch: etagFor(saved.version) });
    expect(fine).toMatchObject({ over_limit: false, over_limit_kind: null });
  });

  it("restore needs records:archived and an archived policy (400 not_archived)", async () => {
    const lapsed = await riskApi.getPolicy(POLICY_IDS.lapsed);
    expect((await fails(riskApi.restorePolicy(lapsed.id))).code).toBe("not_archived");
    await riskApi.archivePolicy(lapsed.id, { ifMatch: etagFor(lapsed.version) });
    setRiskMockActor("demo_finance");
    expect((await fails(riskApi.restorePolicy(lapsed.id))).kind).toBe("forbidden");
    setRiskMockActor("demo_admin");
    expect((await riskApi.restorePolicy(lapsed.id)).archived_at).toBeNull();
  });

  it("a cancelled declaration can be archived", async () => {
    const s = SHIPMENTS[3];
    const d = (await riskApi.listDeclarations({ shipment_id: s.id })).items[0];
    const cancelled = await riskApi.transitionDeclaration(d.id, { to: "cancelled", reason: "Buyer cancelled the order." }, { ifMatch: etagFor(d.version) });
    await riskApi.archiveDeclaration(d.id, { ifMatch: etagFor(cancelled.version) });
    expect((await riskApi.listDeclarations({ shipment_id: s.id })).items).toHaveLength(0);
  });
});
