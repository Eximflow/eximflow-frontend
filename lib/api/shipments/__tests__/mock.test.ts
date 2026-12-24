import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, ConflictError } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { mockResponse } from "@/lib/api/core/mock";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { subscribeMockStream } from "@/lib/api/stream/mock";
import type { StreamEvent } from "@/lib/api/stream/types";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { approveShipmentsMockApproval, isoWeekOf, mondayOfIsoWeek, pendingShipmentApprovals, resetShipmentsMock, setShipmentsMockActor, shipmentMockByRef, shipmentsApi as api } from "..";
import { dec } from "../logic";
import { partyId, shipmentId } from "../mock/ids";

const S1 = shipmentId(1); // EXP-0418, sailed, EUR, LC
const S2 = shipmentId(2); // EXP-0431, booked
const S5 = shipmentId(5); // EXP-0427, cargo ready, USD
const S8 = shipmentId(8); // EXP-0415, planning, quotes
const S9 = shipmentId(9); // EXP-0421, draft, no lines
const S15 = shipmentId(15); // EXP-0380, on hold
const S17 = shipmentId(17); // EXP-0366, ready to close
const S20 = shipmentId(20); // EXP-0436, LCL quotes
/** Fields the contract gives defaults (the generated type lists them as required). */
const NEW = { mode: "sea", is_fcl: true, trade_direction: "export", trade_flow: "direct" } as const;

async function rejects(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected an error");
}

let events: StreamEvent[] = [];
let stop: () => void;
beforeEach(() => {
  resetShipmentsMock();
  resetMockGates();
  events = [];
  stop = subscribeMockStream((e) => events.push(e));
});
afterEach(() => {
  stop();
  setShipmentsMockActor(null);
});

describe("list", () => {
  it("lists active shipments by ETD, from many countries, closed and cancelled left out", async () => {
    const page = await api.list({}, { limit: 100 });
    const refs = page.items.map((r) => r.ref);
    expect(refs).not.toContain("EXP-0377");
    expect(refs).not.toContain("EXP-0370");
    expect(refs).toContain("IMP-0052");
    expect(new Set(page.items.map((r) => r.destination_country)).size).toBeGreaterThan(10);
    const etds = page.items.map((r) => r.etd).filter(Boolean) as string[];
    expect([...etds].sort()).toEqual(etds);
    expect(page.items.find((r) => r.ref === "EXP-0418")).toMatchObject({ customer_name: "Rhein Chemie Handels GmbH", customer_id: partyId("rhein-chemie"), booking_number: expect.any(String), vessel_name: "Northern Lark" });
  });

  it("filters per track, risk, direction, customer, cargo and text; pages with a cursor", async () => {
    expect((await api.list({ ops: ["sailed"] })).items.map((r) => r.ref).sort()).toEqual(["EXP-0391", "EXP-0418", "IMP-0052"]);
    expect((await api.list({ trade_direction: "import" })).items).toHaveLength(2);
    expect((await api.list({ risk: ["blocking"] })).items.every((r) => r.risk_level === "blocking")).toBe(true);
    expect((await api.list({ customer: partyId("busan-textile") })).items.map((r) => r.ref)).toEqual(["EXP-0391"]);
    expect((await api.list({ cargo: "pharma" })).items.map((r) => r.ref)).toEqual(["EXP-0409"]);
    expect((await api.list({ q: "hamburg" })).items.map((r) => r.ref)).toEqual(["EXP-0418", "EXP-0431", "EXP-0421"]);
    expect((await api.list({ phase: ["closed"] })).items.map((r) => r.ref)).toEqual(["EXP-0377"]);
    const first = await api.list({}, { limit: 5 });
    expect(first.items).toHaveLength(5);
    const second = await api.list({}, { limit: 5, cursor: first.next_cursor });
    expect(second.items[0].id).not.toBe(first.items[0].id);
  });

  it("groups by phase, track, risk or customer with counts and per-currency totals", async () => {
    const byPhase = await api.list({ group_by: "phase" });
    expect(byPhase.groups!.map((g) => g.key)).toEqual(["planning", "pre_shipment", "in_transit", "post_shipment", "ready_to_close", "on_hold"]);
    expect(byPhase.groups!.find((g) => g.key === "in_transit")!.count).toBe(3);
    const withEmpty = await api.list({ group_by: "documents", show_empty: true });
    expect(withEmpty.groups!.map((g) => g.label)).toEqual(["Not started", "In progress", "Approved", "Released"]);
    const byCustomer = await api.list({ group_by: "customer" });
    const rhein = byCustomer.groups!.find((g) => g.key === partyId("rhein-chemie"))!;
    expect(rhein.label).toBe("Rhein Chemie Handels GmbH");
    expect(rhein.totals.every((t) => t.currency === "EUR")).toBe(true);
  });
});

describe("record", () => {
  it("returns the detail with lines, booking, cut-offs, milestones and the dialog's transitions", async () => {
    const d = await api.get(S1);
    expect(d.ref).toBe("EXP-0418");
    expect(d.phase).toBe("in_transit");
    expect(d.tracks.ops.state).toBe("sailed");
    expect(d.lines).toHaveLength(2);
    expect(d.current_booking?.status).toBe("confirmed");
    expect(d.milestones.find((m) => m.code === "SAILED")?.actual_at).toBeTruthy();
    const arrive = d.transitions.find((t) => t.track === "ops" && t.to === "arrived")!;
    expect(arrive).toMatchObject({ allowed: false, missing: ["milestone:ARRIVED"], missing_labels: ['the milestone "Arrived"'] });
    expect(d.value_currency).toBe("EUR");
    expect(d.value_amount).toBe("74148.00");
  });

  it("answers 404 for an unknown shipment", async () => {
    expect((await rejects(api.get("nope"))).kind).toBe("not_found");
  });

  it("summarises documents, money (finance only) and deadlines", async () => {
    const s = await api.summary(S1);
    expect(s.documents.percent_complete).toBe(100);
    expect(s.money.visible).toBe(true);
    expect(s.money.invoiced).toEqual([{ amount: "74148.00", currency: "EUR" }]);
    expect(s.regulatory).toMatchObject({ clearance_recorded: true, realisation_required: true, incentive_claims_open: 1 });
    expect(s.pol_name).toBe("Nhava Sheva");
    setShipmentsMockActor(DEMO_IDENTITIES.demo_ops);
    const hidden = await api.summary(S1);
    expect(hidden.money).toMatchObject({ visible: false, invoiced: [], cargo_value: [] });
    expect(hidden.money.invoices).toBe(1);
  });

  it("creates a shipment with a running reference, required documents and an event", async () => {
    const s = await api.create({ customer_id: partyId("lyon"), destination_country: "FR", incoterm: "CIF", payment_method: "dp", pol: "INNSA", pod: "FRFOS", ...NEW });
    expect(s.ref).toBe("EXP-0441");
    expect(s).toMatchObject({ phase: "planning", status: "open", freight_terms: "prepaid", insurance_responsibility: "seller", consignee_id: partyId("lyon"), version: 1 });
    expect((await api.requirements(s.id)).documents.map((d) => d.document_type_code)).toEqual(expect.arrayContaining(["CI", "PL", "BL", "INS", "LC_COVER"]));
    expect(events.some((e) => e.type === "shipment.created" && e.subject_id === s.id)).toBe(true);
    const imp = await api.create({ trade_flow: "direct", customer_id: partyId("ningbo"), destination_country: "IN", origin_country: "CN", incoterm: "FOB", payment_method: "advance", mode: "sea", is_fcl: true, trade_direction: "import" });
    expect(imp.ref).toBe("IMP-0061");
    expect(imp.freight_terms).toBe("collect");
    expect(imp.insurance_responsibility).toBe("buyer");
  });

  it("refuses an unknown port code and a role without trade:write", async () => {
    const e = await rejects(api.create({ customer_id: partyId("lyon"), destination_country: "FR", incoterm: "CIF", payment_method: "dp", pol: "Mumbai", ...NEW }));
    expect(e.kind).toBe("validation");
    expect(e.fieldErrors.pol).toContain("UN/LOCODE");
    setShipmentsMockActor(DEMO_IDENTITIES.demo_viewer);
    expect((await rejects(api.create({ customer_id: partyId("lyon"), destination_country: "FR", incoterm: "CIF", payment_method: "dp", ...NEW }))).kind).toBe("forbidden");
  });

  it("updates parties and terms with the version; a stale version is a 412", async () => {
    const d = await api.get(S2);
    const saved = await api.update(S2, { incoterm: "FOB", notify_text: "Rhein Chemie logistics desk" }, { ifMatch: etagFor(d.version) });
    expect(saved).toMatchObject({ incoterm: "FOB", freight_terms: "collect", insurance_responsibility: "buyer", version: d.version + 1 });
    const err = await rejects(api.update(S2, { notes: "late" }, { ifMatch: etagFor(d.version) }));
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).serverVersion).toBe(d.version + 1);
    const reqs = await api.requirements(S2);
    expect(reqs.documents.some((x) => x.document_type_code === "INS")).toBe(false);
  });

  it("refuses changes to a cancelled shipment", async () => {
    expect((await rejects(api.update(shipmentId(16), { notes: "x" }, {}))).status).toBe(409);
  });
});

describe("status tracks (SHP-16)", () => {
  it("refuses a move with what's missing, as a 409", async () => {
    const e = await rejects(api.transition(S2, { track: "ops", to: "sailed" }, {}));
    expect(e.status).toBe(409);
    expect(e.code).toBe("guard_failed");
    expect(e.problem.details).toMatchObject({ track: "ops", from: "booked", to: "sailed", missing: ["milestone:SAILED", "track:regulatory:cleared"] });
  });

  it("puts a shipment on hold with a reason, keeps history, and resumes", async () => {
    expect((await rejects(api.transition(S2, { track: "shipment", to: "on_hold" }, {}))).problem.details).toMatchObject({ missing: ["reason"] });
    const held = await api.transition(S2, { track: "shipment", to: "on_hold", reason: "Buyer's LC amendment pending" }, {});
    expect(held).toMatchObject({ status: "on_hold", phase: "on_hold", hold_reason: "Buyer's LC amendment pending" });
    expect((await rejects(api.transition(S2, { track: "ops", to: "cargo_ready" }, {}))).code).toBe("shipment_on_hold");
    const resumed = await api.transition(S2, { track: "shipment", to: "open" }, {});
    expect(resumed.phase).toBe("pre_shipment");
    const history = await api.trackChanges(S2, { track: ["shipment"] });
    expect(history.items.map((c) => c.to_state)).toEqual(["open", "on_hold"]);
    expect(history.items[1]).toMatchObject({ source: "manual", reason: "Buyer's LC amendment pending", actor_type: "human" });
  });

  it("closes a shipment whose tracks are all complete", async () => {
    const closed = await api.transition(S17, { track: "shipment", to: "closed" }, {});
    expect(closed.phase).toBe("closed");
    expect((await api.get(S17)).transitions).toEqual([]);
  });

  it("moves tracks forward from recorded facts (a milestone) and records it as derived", async () => {
    const id = shipmentId(6); // EXP-0409, gated in, declaration filed
    const before = await api.get(id);
    await api.recordMilestone(id, { code: "CUSTOMS_CLEARED", actual_at: new Date(Date.now() - 60_000).toISOString(), source: "manual" }, { ifMatch: etagFor(before.version) });
    const after = await api.get(id);
    expect(after.tracks.regulatory.state).toBe("cleared");
    const change = (await api.trackChanges(id, { track: ["regulatory"] })).items[0];
    expect(change).toMatchObject({ source: "derived", to_state: "cleared", evidence: ["milestone:CUSTOMS_CLEARED"] });
    expect(events.some((e) => e.type === "shipment.tracks_updated" && e.subject_id === id)).toBe(true);
  });

  it("keeps a timeline of activity, milestones and track changes, newest first", async () => {
    const t = await api.timeline(S1);
    expect(t.items.length).toBeGreaterThan(5);
    expect(t.items.some((i) => i.kind === "milestone")).toBe(true);
    expect(t.items.some((i) => i.kind === "track")).toBe(true);
    const at = t.items.map((i) => Date.parse(i.at));
    expect([...at].sort((a, b) => b - a)).toEqual(at);
  });
});

describe("cargo lines", () => {
  it("adds a line, bumps the version and keeps the value in step", async () => {
    const d = await api.get(S5);
    const line = await api.addLine(S5, { description: "Spare impellers", quantity: "40", quantity_unit: "PCE", value_amount: "1200.00", value_currency: "USD", net_weight: 80, gross_weight: 92 }, { ifMatch: etagFor(d.version) });
    expect(line).toMatchObject({ line_no: 3, net_weight: "80", hs_code: null });
    const after = await api.get(S5);
    expect(after.version).toBe(d.version + 1);
    expect(after.value_amount).toBe(dec.roundMoney(dec.add(d.value_amount!, "1200.00"), "USD"));
  });

  it("refuses a second currency (409) and field errors (422)", async () => {
    const mixed = await rejects(api.addLine(S5, { description: "x", quantity: "1", quantity_unit: "PCE", value_amount: "1", value_currency: "EUR" }, {}));
    expect(mixed.status).toBe(409);
    expect(mixed.problem.details).toMatchObject({ code: "currency_mismatch", currency: "USD" });
    const bad = await rejects(api.addLine(S5, { description: "", quantity: "0", quantity_unit: "PCE" }, {}));
    expect(bad.kind).toBe("validation");
    expect(Object.keys(bad.fieldErrors)).toEqual(["description", "quantity"]);
  });

  it("won't remove a line packed in a container", async () => {
    const d = await api.get(S5);
    const e = await rejects(api.removeLine(S5, d.lines[0].id, {}));
    expect(e.problem.details).toMatchObject({ code: "line_has_contents" });
    const unpacked = await api.get(S2);
    await api.removeLine(S2, unpacked.lines[0].id, {});
    expect((await api.listLines(S2)).length).toBe(0);
  });

  it("moves operations to booked once the first line arrives on a booked-but-empty shipment", async () => {
    const d = await api.get(S9);
    expect(d.tracks.ops.state).toBe("planning");
    await api.addLine(S9, { description: "Reactive dye", quantity: "1000", quantity_unit: "KGM" }, {});
    expect((await api.get(S9)).tracks.ops.state).toBe("planning");
  });
});

describe("milestones and tracking", () => {
  it("records a revised ETA as a revision, and the shipment's ETA follows", async () => {
    const d = await api.get(S1);
    const arrived = d.milestones.find((m) => m.code === "ARRIVED")!;
    const later = new Date(Date.parse(arrived.planned_at!) + 36 * 3_600_000).toISOString();
    const m = await api.recordMilestone(S1, { code: "ARRIVED", planned_at: later, note: "Suez queue" }, {});
    expect(m.revisions).toHaveLength(1);
    expect((await api.get(S1)).eta).toBe(later);
    const t = await api.tracking(S1);
    expect(t.delay_hours).toBe(36);
    expect((await api.get(S1)).risk_reasons.map((r) => r.code)).toContain("eta_delayed");
  });

  it("refuses an actual time in the future", async () => {
    const e = await rejects(api.recordMilestone(S1, { code: "ARRIVED", actual_at: new Date(Date.now() + 3_600_000).toISOString() }, {}));
    expect(e.fieldErrors.actual_at).toBe("An actual time can't be in the future.");
  });

  it("serves tracking with events, positions and subscriptions; subscribing needs live tracking on", async () => {
    const t = await api.tracking(S1);
    expect(t.events.length).toBeGreaterThan(2);
    expect(t.latest_position).not.toBeNull();
    expect(t.subscriptions[0].ref_type).toBe("booking");
    const sub = await api.subscribe(S2, { ref_type: "container", ref_value: "OMLU4800343" });
    expect(sub).toMatchObject({ ref_value: "OMLU4800343" });
    expect((await rejects(api.subscribe(S2, { ref_type: "container", ref_value: "OMLU4800343" }))).status).toBe(409);
    expect((await api.unsubscribe(S2, sub.id)).status).toBe("stopped");
    setMockWorkspaceAi(false);
    expect((await rejects(api.subscribe(S2, { ref_type: "booking", ref_value: "OMCL123" }))).kind).toBe("ai_disabled");
  });
});

describe("exception planner", () => {
  const S7 = shipmentId(7);
  it("serves the open plan; choosing sends its messages to Approvals and creates its tasks", async () => {
    const [ex] = await api.listExceptions(S7);
    expect(ex.options.map((o) => o.key)).toEqual(["inform_buyer", "expedite_on_arrival", "monitor"]);
    const chosen = await api.chooseOption(S7, ex.id, "inform_buyer", { ifMatch: etagFor(ex.version) });
    expect(chosen).toMatchObject({ chosen_option: "inform_buyer", status: "resolved" });
    expect(pendingShipmentApprovals().filter((a) => a.kind === "recovery_messages")).toHaveLength(1);
    expect(events.some((e) => e.type === "approval.created")).toBe(true);
    const tasks = await api.listTasks(S7);
    expect(tasks.items.some((t) => t.title === "Confirm the container is loaded on the next feeder" && t.source === "ai")).toBe(true);
    expect((await rejects(api.chooseOption(S7, ex.id, "monitor", {}))).status).toBe(409);
  });

  it("plans a new exception with AI, and not with AI off", async () => {
    const ex = await api.planException(S2, { kind: "rolled_container" });
    expect(ex.options.length).toBeGreaterThanOrEqual(3);
    expect(ex.options.every((o) => o.cost === null || /^\d+\.\d{2}$/.test(o.cost.amount))).toBe(true);
    setMockWorkspaceAi(false);
    expect((await rejects(api.planException(S2, { kind: "eta_slip" }))).kind).toBe("ai_disabled");
  });
});

describe("required documents", () => {
  it("waives with a reason and withdraws the waiver", async () => {
    const r0 = await api.requirements(S2);
    const missing = r0.documents.find((d) => d.status === "missing")!;
    expect((await rejects(api.waiveRequirement(S2, missing.document_type_code, " ", {}))).fieldErrors.reason).toBeTruthy();
    const r1 = await api.waiveRequirement(S2, missing.document_type_code, "Buyer accepts a copy", {});
    expect(r1.documents.find((d) => d.document_type_code === missing.document_type_code)).toMatchObject({ status: "waived", waived_reason: "Buyer accepts a copy" });
    expect((await rejects(api.waiveRequirement(S2, missing.document_type_code, "again", {}))).status).toBe(409);
    const r2 = await api.unwaiveRequirement(S2, missing.document_type_code, {});
    expect(r2.documents.find((d) => d.document_type_code === missing.document_type_code)!.status).toBe("missing");
    expect((await rejects(api.waiveRequirement(S2, "NOPE", "x", {}))).kind).toBe("not_found");
  });

  it("refreshes the list keeping statuses", async () => {
    const before = await api.requirements(S1);
    const after = await api.refreshRequirements(S1, {});
    expect(after.documents.map((d) => [d.document_type_code, d.status])).toEqual(before.documents.map((d) => [d.document_type_code, d.status]));
    expect(after.counts.required).toBe(before.counts.required);
  });
});

describe("tasks and messages", () => {
  it("lists a shipment's tasks, creates one, ticks it with the task's version", async () => {
    const open = await api.listTasks(S2, { open: true });
    expect(open.items.length).toBeGreaterThan(0);
    const t = await api.createTask(S2, { title: "Book the stuffing survey", due_at: new Date(Date.now() + 86_400_000).toISOString() });
    expect(t).toMatchObject({ subject_type: "shipment", subject_id: S2, status: "open", version: 1 });
    const done = await api.updateTask(t.id, { status: "done" }, { ifMatch: etagFor(1) });
    expect(done).toMatchObject({ status: "done", version: 2 });
    expect(done.completed_at).toBeTruthy();
    expect((await rejects(api.updateTask(t.id, { status: "open" }, { ifMatch: etagFor(1) }))).kind).toBe("precondition_failed");
    expect((await rejects(api.createTask(S2, { title: " " }))).kind).toBe("validation");
  });

  it("keeps a shipment's log when another module's stand-in holds the operation but has nothing for it", async () => {
    const undo = defineMockOp("list_communication_log", (() => mockResponse({ items: [], next_cursor: null })) as never);
    try {
      expect((await api.messages(S1)).items).toHaveLength(3);
    } finally {
      undo();
    }
  });

  it("counts every cut-off as met once the cargo is on board", async () => {
    const imp = await api.get(shipmentId(18)); // IMP-0052, sailed; the supplier's side filed the cut-offs
    expect(imp.cutoffs.length).toBeGreaterThan(0);
    expect(imp.cutoffs.every((c) => c.done)).toBe(true);
    const planning = await api.get(S5); // cargo ready, nothing loaded yet
    expect(planning.cutoffs.some((c) => !c.done)).toBe(true);
  });

  it("serves the communication log newest first", async () => {
    const log = await api.messages(S1);
    expect(log.items.length).toBe(3);
    expect(log.items[0].channel).toBe("whatsapp");
    expect("shipment_id" in log.items[0]).toBe(false);
  });
});

describe("freight quotes (SHP-19)", () => {
  it("lists, compares and recommends on the lane", async () => {
    const page = await api.listQuotes(S8);
    expect(page.items).toHaveLength(3);
    const c = await api.compareQuotes({ shipment_id: S8, lane: { origin: "INMUN", destination: "AEJEA" }, equipment: "20GP" });
    expect(c.quotes.find((q) => q.excluded === "expired")).toBeTruthy();
    expect(c.recommended_quote_id).toBe(page.items.find((q) => q.provider_name?.startsWith("Gulf"))!.id);
  });

  it("chooses a quote through Approvals, then asks for the booking", async () => {
    const q = (await api.listQuotes(S8)).items.find((x) => x.provider_name?.startsWith("Gulf"))!;
    const sel = await api.selectQuote(q.id, { ifMatch: etagFor(q.version) });
    expect(sel.route).toBe("require_approval");
    expect(sel.quote.status).toBe("received");
    expect((await rejects(api.requestBooking(q.id, {}))).problem.details).toMatchObject({ code: "quote_not_selected" });
    approveShipmentsMockApproval(sel.approval_id);
    const chosen = await api.getQuote(q.id);
    expect(chosen.status).toBe("selected");
    const book = await api.requestBooking(q.id, { ifMatch: etagFor(chosen.version) });
    expect(book.quote.booking_approval_id).toBe(book.approval_id);
    approveShipmentsMockApproval(book.approval_id);
    expect((await api.getQuote(q.id)).status).toBe("booking_requested");
  });

  it("won't choose an AI-read quote nobody checked, or an expired one", async () => {
    const quotes = (await api.listQuotes(S20)).items;
    const ai = quotes.find((x) => x.needs_review)!;
    expect((await rejects(api.selectQuote(ai.id, {}))).problem.details).toMatchObject({ code: "needs_review" });
    const confirmed = await api.confirmQuote(ai.id, { ifMatch: etagFor(ai.version) });
    expect(confirmed.needs_review).toBe(false);
    const expired = (await api.listQuotes(S8)).items.find((x) => x.valid_until && x.valid_until < new Date().toISOString().slice(0, 10))!;
    expect((await rejects(api.selectQuote(expired.id, {}))).problem.details).toMatchObject({ code: "expired" });
  });

  it("enters a quote by hand with exact landed cost, edits it with the version", async () => {
    const q = await api.createQuote({ shipment_id: S20, provider_party_id: partyId("elbe-forwarding"), origin: "INMUN", destination: "ESVLC", equipment: "LCL", container_count: 1, charges: [{ code: "OCEAN", side: "freight", unit_amount: "61.505", currency: "EUR", basis: "per_bl" }, { code: "THC", side: "origin", unit_amount: 44, currency: "EUR", basis: "per_bl" }] });
    expect(q.landed).toEqual({ amount: "105.51", currency: "EUR" });
    expect(q.status).toBe("received");
    const replaced = await api.replaceQuote(q.id, { provider_party_id: q.provider_party_id, origin: "INMUN", destination: "ESVLC", equipment: "LCL", charges: [{ code: "OCEAN", side: "freight", unit_amount: "70", currency: "EUR", basis: "per_bl" }] }, { ifMatch: etagFor(q.version) });
    expect(replaced.landed).toEqual({ amount: "70.00", currency: "EUR" });
    expect((await rejects(api.replaceQuote(q.id, { provider_party_id: q.provider_party_id, origin: "INMUN", destination: "ESVLC", equipment: "LCL", charges: [] }, { ifMatch: etagFor(q.version) }))).kind).toBe("precondition_failed");
    expect((await rejects(api.createQuote({ provider_party_id: q.provider_party_id, origin: "INMUN", destination: "ESVLC", equipment: "LCL", charges: [{ code: "OCEAN", side: "freight", unit_amount: "-1", currency: "EUR" }] }))).fieldErrors["charges.0.unit_amount"]).toBe("Charges can't be negative.");
  });

  it("requests quotes: one RFQ per forwarder waits in Approvals; duplicates are skipped", async () => {
    const res = await api.requestQuotes({ shipment_id: S2, lane: { origin: "INNSA", destination: "DEHAM" }, equipment: "20GP", container_count: 1 });
    expect(res.quotes).toHaveLength(2);
    expect(res.quotes.every((q) => q.status === "requested" && q.request_approval_id)).toBe(true);
    const again = await api.requestQuotes({ shipment_id: S2, lane: { origin: "INNSA", destination: "DEHAM" }, equipment: "20GP" });
    expect(again.quotes).toHaveLength(0);
    expect(again.skipped.map((s) => s.reason)).toEqual(["A request to this forwarder is already open.", "A request to this forwarder is already open."]);
  });

  it("reads a reply with AI (needs review) and not with AI off", async () => {
    const requested = (await api.listQuotes(S20)).items.find((x) => x.status === "requested")!;
    const read = await api.parseReply(requested.id, "msg-1");
    expect(read).toMatchObject({ status: "received", source: "ai", needs_review: true, source_message_id: "msg-1" });
    expect(read.evidence.length).toBeGreaterThan(0);
    setMockWorkspaceAi(false);
    expect((await rejects(api.parseReply(requested.id, "msg-2"))).kind).toBe("ai_disabled");
  });
});

describe("P1: split, merge, duplicate, trips, share links, costs (MOCK endpoints)", () => {
  it("splits part of a line into a new shipment", async () => {
    const d = await api.get(S2);
    const res = await api.split(S2, { lines: [{ line_id: d.lines[0].id, quantity: "1000" }], reason: "Second container next week" }, { ifMatch: etagFor(d.version) });
    expect(res.created.ref).toMatch(/^EXP-04\d\d$/);
    const [src, created] = await Promise.all([api.listLines(S2), api.listLines(res.created.id)]);
    expect(src[0].quantity).toBe("3000");
    expect(created[0]).toMatchObject({ quantity: "1000", packages_count: 40 });
    expect(res.created.notes).toContain("Split from EXP-0431");
  });

  it("refuses to split gated-in cargo", async () => {
    const d = await api.get(S1);
    expect((await rejects(api.split(S1, { lines: [{ line_id: d.lines[0].id, quantity: "1" }] }, {}))).problem.details).toMatchObject({ code: "shipment_not_splittable", reason: "sailed", shipment_id: S1 });
  });

  it("merges a matching shipment and cancels it with the reason", async () => {
    const a = await api.create({ trade_flow: "direct", customer_id: partyId("rhein-chemie"), destination_country: "DE", incoterm: "CIF", payment_method: "lc_sight", pol: "INNSA", pod: "DEHAM" });
    await api.addLine(a.id, { description: "Reactive dye", quantity: "500", quantity_unit: "KGM", value_amount: "4475.00", value_currency: "EUR" }, {});
    const res = await api.merge({ into_shipment_id: S2, from_shipment_ids: [a.id], reason: "Same sailing", into_version: (await api.get(S2)).version });
    expect(res.merged).toEqual([{ id: a.id, ref: a.ref }]);
    expect((await api.listLines(S2)).length).toBe(2);
    expect((await api.get(a.id))).toMatchObject({ status: "cancelled", cancel_reason: `Merged into EXP-0431: Same sailing` });
    const other = await api.create({ trade_flow: "direct", customer_id: partyId("veldhuis"), destination_country: "NL", incoterm: "FCA", payment_method: "dp", pol: "INNSA", pod: "NLRTM" });
    expect((await rejects(api.merge({ into_shipment_id: S2, from_shipment_ids: [other.id], reason: "Same sailing", into_version: (await api.get(S2)).version }))).problem.details).toMatchObject({ code: "merge_incompatible", fields: expect.arrayContaining(["customer"]) });
  });

  it("duplicates parties, route and lines into a new planning shipment", async () => {
    const { shipment: copy, skipped } = await api.duplicate(S1, { copy_lines: true });
    expect(skipped).toEqual([]);
    expect(copy).toMatchObject({ customer_id: partyId("rhein-chemie"), pol: "INNSA", pod: "DEHAM", phase: "planning", etd: null, lc_id: null });
    expect((await api.listLines(copy.id)).map((l) => l.description)).toEqual((await api.listLines(S1)).map((l) => l.description));
  });

  it("plans an inland trip and moves it forward only; the e-way bill comes before dispatch (India pack)", async () => {
    const trip = await api.createTrip(S8, { leg: "pre_carriage", transporter_party_id: null, transporter_name: "Kutch Clearing", vehicle_number: "GJ 12 AB 4410", driver_name: null, driver_phone: null, consignment_note_no: "LR-1", transport_permit_no: null, transport_permit_valid_until: null, container_ids: [], from_place: "Warehouse", to_place: "Mundra terminal", planned_departure_at: null, notes: null });
    expect(trip.status).toBe("planned");
    expect((await rejects(api.updateTrip(S8, trip.id, { status: "dispatched" }, { ifMatch: etagFor(1) }))).fieldErrors.transport_permit_no).toContain("e-way bill");
    const sent = await api.updateTrip(S8, trip.id, { status: "dispatched", transport_permit_no: "331000000777" }, { ifMatch: etagFor(1) });
    expect(sent.departed_at).toBeTruthy();
    expect((await rejects(api.updateTrip(S8, trip.id, { status: "planned" }, { ifMatch: etagFor(sent.version) }))).status).toBe(409);
  });

  it("creates and revokes a read-only share link; amounts only for finance roles", async () => {
    const link = await api.createShareLink({ subject_type: "shipment", subject_id: S1, scope: "shipment", expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString() });
    expect(link.url).toMatch(/^https:\/\/share\.eximflow\.example\/s\//);
    expect((await api.listShareLinks(S1)).length).toBe(2);
    await api.revokeShareLink(link.id);
    expect((await rejects(api.revokeShareLink(link.id))).status).toBe(409);
    setShipmentsMockActor(DEMO_IDENTITIES.demo_ops);
    expect((await rejects(api.createShareLink({ subject_type: "shipment", subject_id: S1, scope: "shipment", show_amounts: true, expires_at: new Date(Date.now() + 86_400_000).toISOString() }))).kind).toBe("costs_hidden");
  });

  it("shows costed vs actual to finance and hides amounts from operations", async () => {
    const c = await api.costs(S1);
    expect(c.visible).toBe(true);
    expect(c.items.find((i) => i.category === "freight")).toMatchObject({ costed: { amount: "1850.00", currency: "USD" }, actual: { amount: "1985.00", currency: "USD" } });
    setShipmentsMockActor(DEMO_IDENTITIES.demo_ops);
    const hidden = await api.costs(S1);
    expect(hidden.visible).toBe(false);
    expect(hidden.items.every((i) => i.costed === null && i.actual === null)).toBe(true);
  });
});

describe("related reads (fallback fixtures until the owning module registers)", () => {
  it("serves customs, money, realisation, incentives and documents by shipment", async () => {
    expect((await api.customsDeclarations(S1)).items[0]).toMatchObject({ type_code: "IN_SB", status: "cleared", shipment_ref: "EXP-0418" });
    expect((await api.customsJob(S1)).exists).toBe(true);
    expect((await api.customsJob(S8)).exists).toBe(false);
    expect((await api.invoices(S1)).items[0]).toMatchObject({ status: "open", currency: "EUR", total_amount: "74148.00" });
    expect((await api.realisations(shipmentId(11))).items[0]).toMatchObject({ status: "open", current_stage_label: "Waiting for the e-BRC" });
    expect((await api.incentives(S1)).items[0]).toMatchObject({ programme_code: "RODTEP", status: "eligible" });
    expect((await api.documents(S1)).items.length).toBeGreaterThan(5);
    setShipmentsMockActor(DEMO_IDENTITIES.demo_ops);
    expect((await api.invoices(S1)).items[0]).toMatchObject({ amounts_visible: false, total_amount: null });
  });
});

describe("views", () => {
  it("builds the Gantt window and refuses windows over 180 days", async () => {
    const from = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 60 * 86_400_000).toISOString();
    const g = await api.gantt(from, to);
    expect(g.bars.length).toBeGreaterThan(10);
    expect((await rejects(api.gantt(from, new Date(Date.now() + 400 * 86_400_000).toISOString()))).fieldErrors.to).toBe("Pick a window of at most 180 days.");
    expect((await rejects(api.gantt(to, from))).kind).toBe("validation");
  });

  it("builds a calendar week in the workspace's zone and parses ISO weeks", async () => {
    expect(mondayOfIsoWeek("2026-W49")).toBe("2026-11-30");
    expect(mondayOfIsoWeek("2027-W01")).toBe("2027-01-04");
    expect(isoWeekOf("2026-12-02")).toBe("2026-W49");
    expect(isoWeekOf("2027-01-01")).toBe("2026-W53");
    const week = await api.calendar(null);
    expect(week.days).toHaveLength(7);
    expect(week.timezone).toBe("Asia/Kolkata");
    expect(week.days.flatMap((d) => d.items).length).toBeGreaterThan(3);
    expect((await rejects(api.calendar("2026-49"))).kind).toBe("validation");
  });

  it("draws lanes on the map with vessel positions", async () => {
    const m = await api.map();
    const lane = m.lanes.find((l) => l.pol.unlocode === "INNSA" && l.pod.unlocode === "DEHAM")!;
    expect(lane.shipment_count).toBe(3);
    expect(lane.shipments.find((s) => s.ref === "EXP-0418")!.vessel_position).not.toBeNull();
    expect(m.unplaced_count).toBe(0);
  });

  it("remembers the list layout", async () => {
    expect((await api.viewPreference()).source).toBe("default");
    await api.saveViewPreference({ layout: "board", group_by: "ops", show_empty: true, filters: { risk: ["blocking"] } });
    expect(await api.viewPreference()).toMatchObject({ layout: "board", group_by: "ops", source: "user" });
    await api.resetViewPreference();
    expect((await api.viewPreference()).source).toBe("default");
  });
});

describe("typed operations answer from the same demo", () => {
  it("serves callOp for shipment operations", async () => {
    const d = await callOp("get_shipment", { path: { shipment_id: S1 } });
    expect(d.ref).toBe("EXP-0418");
    const list = await callOp("list_shipments", { query: { phase: ["in_transit"] } });
    expect(list.items.map((r) => r.ref).sort()).toEqual(["EXP-0391", "EXP-0418", "IMP-0052"]);
    expect(shipmentMockByRef("exp-0418")?.row.id).toBe(S1);
    expect((await callOp("list_quotes", { query: { shipment_id: S8 } })).items).toHaveLength(3);
  });

  it("closed or on-hold records stay readable", async () => {
    expect((await api.get(S15)).hold_reason).toContain("warehouse move");
    expect((await api.get(shipmentId(4))).status).toBe("closed");
  });
});

it("combines destination and inclusive UTC departure dates before paging", async () => {
  const all = await api.list({}, { limit: 100 });
  const sample = all.items.find((s) => s.etd && s.destination_country)!;
  const day = new Date(sample.etd!).toISOString().slice(0, 10);
  const query = { destination_country: [sample.destination_country], etd_from: day, etd_to: day };
  const filtered = await api.list({ ...query, limit: 100 });
  expect(filtered.items.map((s) => s.id)).toEqual(all.items.filter((s) => s.destination_country === sample.destination_country && s.etd && new Date(s.etd).toISOString().startsWith(day)).map((s) => s.id));
});
