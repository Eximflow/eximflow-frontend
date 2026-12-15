import { describe, expect, it } from "vitest";
import {
  assessRisk,
  baselineEta,
  canMoveTrip,
  cargoTotals,
  convertMass,
  convertVolume,
  dec,
  duplicateBody,
  etaDelayHours,
  etaHistory,
  groupByStage,
  headerVM,
  milestoneChoices,
  milestoneState,
  nextDeadlines,
  outstanding,
  outstandingForCustoms,
  percentComplete,
  reviseMilestone,
  shipmentValue,
  sortMilestones,
  splitLine,
  tabHref,
  tabOfPath,
  tabsFor,
  toCard,
  trackLanes,
  validateLine,
  validateMerge,
  mergeIncompatibleFields,
  mergeSourceOk,
  consigneeLabel,
  mergeCurrency,
  type Mergeable,
  validateMilestone,
  validateShareLink,
  validateSplit,
  validateTrip,
  validateWaiveReason,
  waiveActions,
  shareLinkActive,
} from "../logic";
import type { Milestone, RequiredDocument, Shipment, ShipmentLine, ShipmentRow, ShipmentTracks } from "../types";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-02T06:00:00Z");

const line = (p: Partial<ShipmentLine> = {}): ShipmentLine => ({
  id: "l1",
  shipment_id: "s1",
  line_no: 1,
  description: "Reactive dye",
  hs_code: "3204.16",
  origin_country: "IN",
  quantity: "6000",
  quantity_unit: "KGM",
  packages_count: 240,
  package_type: "Drum",
  net_weight: "6000.000",
  gross_weight: "6432.000",
  weight_unit: "KGM",
  volume: "14.400",
  volume_unit: "MTQ",
  value_amount: "53700.00",
  value_currency: "EUR",
  marks_and_numbers: null,
  product_id: null,
  sales_order_line_id: null,
  ...p,
});

const tracks = (p: Partial<{ ops: string; documents: string; money: string; regulatory: string }> = {}): ShipmentTracks =>
  ({
    ops: { state: p.ops ?? "planning", label: "x", complete: p.ops === "delivered", since: "2026-11-01T00:00:00Z" },
    documents: { state: p.documents ?? "not_started", label: "x", complete: p.documents === "released", since: "2026-11-01T00:00:00Z" },
    money: { state: p.money ?? "not_invoiced", label: "x", complete: false, since: "2026-11-01T00:00:00Z" },
    regulatory: { state: p.regulatory ?? "not_started", label: "x", complete: p.regulatory === "not_applicable", since: "2026-11-01T00:00:00Z" },
  }) as ShipmentTracks;

describe("decimal", () => {
  it("adds, subtracts and multiplies exactly", () => {
    expect(dec.add("0.1", "0.2")).toBe("0.3");
    expect(dec.add("10.10", "0.205")).toBe("10.305");
    expect(dec.sub("1", "1.25")).toBe("-0.25");
    expect(dec.mul("1250.00", "18")).toBe("22500.00");
    expect(dec.sum(["1.1", "2.2", "3.3"])).toBe("6.6");
  });

  it("rounds half up and divides to a precision", () => {
    expect(dec.round("10.005", 2)).toBe("10.01");
    expect(dec.round("-10.005", 2)).toBe("-10.01");
    expect(dec.round("2.4", 0)).toBe("2");
    expect(dec.round("7", 2)).toBe("7.00");
    expect(dec.div("10", "3", 4)).toBe("3.3333");
    expect(dec.div("2", "3", 2)).toBe("0.67");
    expect(() => dec.div("1", "0")).toThrow();
  });

  it("rounds money to the currency's minor unit", () => {
    expect(dec.roundMoney("1500.5", "JPY")).toBe("1501");
    expect(dec.roundMoney("10.0049", "USD")).toBe("10.00");
    expect(dec.roundMoney("1.2345", "KWD")).toBe("1.235");
  });

  it("compares, normalises and refuses non-decimals", () => {
    expect(dec.cmp("1.50", "1.5")).toBe(0);
    expect(dec.gt("2", "1.999")).toBe(true);
    expect(dec.normalize("12.500")).toBe("12.5");
    expect(dec.isDecimal("1e5")).toBe(false);
    expect(dec.isDecimal("-.5")).toBe(true);
  });

  it("totals per currency without converting", () => {
    expect(dec.totalsByCurrency([{ a: "10.10", c: "EUR" }, { a: "5", c: "USD" }, { a: "0.90", c: "EUR" }], (x) => ({ amount: x.a, currency: x.c }))).toEqual([
      { amount: "11.00", currency: "EUR" },
      { amount: "5.00", currency: "USD" },
    ]);
  });
});

describe("cargo", () => {
  it("converts units exactly", () => {
    expect(convertMass("1", "TNE", "KGM")).toBe("1000");
    expect(convertMass("100", "LBR", "KGM")).toBe("45.359237");
    expect(convertVolume("1000", "LTR", "MTQ")).toBe("1");
    expect(convertMass("1", "BAG", "KGM")).toBeNull();
  });

  it("totals lines in kg and m³ per quantity unit and value currency", () => {
    const t = cargoTotals([line(), line({ id: "l2", line_no: 2, quantity: "2", quantity_unit: "TNE", net_weight: "2", gross_weight: "2.1", weight_unit: "TNE", volume: "500", volume_unit: "LTR", packages_count: 80, value_amount: "300.00" })]);
    expect(t).toMatchObject({ lines: 2, packages: 320, net_kg: "8000.000", gross_kg: "8532.000", cbm: "14.900", value: [{ amount: "54000.00", currency: "EUR" }], unconverted: [] });
    expect(t.quantities).toEqual([
      { value: "6000", unit: "KGM" },
      { value: "2", unit: "TNE" },
    ]);
  });

  it("keeps the shipment value only when the lines share a currency", () => {
    expect(shipmentValue([line(), line({ id: "l2", value_amount: "0.50" })])).toEqual({ value_amount: "53700.50", value_currency: "EUR" });
    expect(shipmentValue([line(), line({ id: "l2", value_currency: "USD" })])).toEqual({ value_amount: null, value_currency: null });
  });

  it("validates a line like the coordinator does", () => {
    const codes = (input: Parameters<typeof validateLine>[0], others: ShipmentLine[] = [], existing?: ShipmentLine) => validateLine(input, others, existing).map((i) => i.code);
    expect(codes({ description: "", quantity: "0", quantity_unit: "" })).toEqual(["description_required", "quantity_positive", "unit_required"]);
    expect(codes({ description: "Dye", quantity: "10", quantity_unit: "KGM", value_amount: "10" })).toEqual(["value_currency_together"]);
    expect(codes({ description: "Dye", quantity: "10", quantity_unit: "KGM", value_amount: "10", value_currency: "USD" }, [line()])).toEqual(["currency_mismatch"]);
    expect(codes({ description: "Dye", quantity: "10", quantity_unit: "KGM", net_weight: "11", gross_weight: "10" })).toEqual(["net_over_gross"]);
    expect(codes({ description: "Dye", quantity: "10", quantity_unit: "KGM", hs_code: "32A" })).toEqual(["hs_code_format"]);
    // An update only checks the fields it changes against the stored line.
    expect(codes({ value_currency: "USD" }, [line()], line())).toEqual([]);
  });
});

describe("risk", () => {
  const base = { now: NOW, ops: "booked" as const, status: "open" as const, etd: null, has_confirmed_booking: true, cutoffs: [], overdue_tasks: 0, open_blocking_discrepancies: 0, payment_overdue: false, tracking_delay_hours: 0 };

  it("is on track without signals and on closed shipments", () => {
    expect(assessRisk(base)).toEqual({ level: "on_track", reasons: [] });
    expect(assessRisk({ ...base, status: "closed", payment_overdue: true }).level).toBe("on_track");
  });

  it("grades cut-offs: passed or < 24 h block, < 72 h watch, done or after sailing ignored", () => {
    const at = (h: number) => new Date(NOW + h * HOUR).toISOString();
    const r = assessRisk({ ...base, cutoffs: [{ kind: "si", at: at(-1), done: false }, { kind: "vgm", at: at(10), done: false }, { kind: "cy", at: at(48), done: false }, { kind: "doc", at: at(-5), done: true }] });
    expect(r.level).toBe("blocking");
    expect(r.reasons.map((x) => [x.code, x.message])).toEqual([
      ["cutoff_passed", "SI cut-off passed without being done"],
      ["cutoff_imminent", "VGM cut-off in 10 h"],
      ["cutoff_soon", "Gate-in cut-off in 48 h"],
    ]);
    expect(assessRisk({ ...base, ops: "sailed", cutoffs: [{ kind: "si", at: at(-1), done: false }] }).level).toBe("on_track");
  });

  it("flags a missing booking near ETD, overdue tasks, delays, mismatches and late payment", () => {
    const etd = (d: number) => new Date(NOW + d * 24 * HOUR).toISOString();
    expect(assessRisk({ ...base, ops: "planning", has_confirmed_booking: false, etd: etd(5) }).reasons[0]).toMatchObject({ code: "no_booking_near_etd", severity: "watch", message: "No confirmed booking and ETD is in 5 days" });
    expect(assessRisk({ ...base, ops: "planning", has_confirmed_booking: false, etd: etd(2) }).level).toBe("blocking");
    expect(assessRisk({ ...base, ops: "planning", has_confirmed_booking: false, etd: etd(-1) }).reasons[0].code).toBe("no_booking_etd_passed");
    const r = assessRisk({ ...base, overdue_tasks: 1, tracking_delay_hours: 30, open_blocking_discrepancies: 2, payment_overdue: true });
    expect(r.reasons.map((x) => x.code)).toEqual(["blocking_discrepancies", "payment_overdue", "eta_delayed", "overdue_tasks"]);
    expect(r.reasons[0].message).toBe("2 blocking document mismatches open");
  });
});

describe("milestones", () => {
  const ms = (p: Partial<Milestone>): Milestone => ({ id: "m", shipment_id: "s", code: "ARRIVED", label: "Arrived", planned_at: null, actual_at: null, location: null, note: null, source: "manual", revisions: [], ...p });

  it("orders, offers choices per direction and grades state", () => {
    expect(sortMilestones([ms({ code: "SAILED" }), ms({ code: "CARGO_READY" })]).map((m) => m.code)).toEqual(["CARGO_READY", "SAILED"]);
    expect(milestoneChoices("export")).not.toContain("IMPORT_CLEARED");
    expect(milestoneChoices("import")).not.toContain("CUSTOMS_CLEARED");
    expect(milestoneChoices("export", true)).toContain("DG_SUBMITTED");
    expect(milestoneState(ms({ actual_at: "2026-11-01T00:00:00Z" }), NOW)).toBe("done");
    expect(milestoneState(ms({ planned_at: new Date(NOW - HOUR).toISOString() }), NOW)).toBe("late");
    expect(milestoneState(ms({ planned_at: new Date(NOW + 2 * HOUR).toISOString() }), NOW)).toBe("due");
    expect(milestoneState(ms({}), NOW)).toBe("unplanned");
  });

  it("keeps each change of a time as a revision, and measures the ETA slip", () => {
    const first = ms({ planned_at: "2026-12-10T00:00:00Z" });
    const ctx = { now: "2026-12-02T00:00:00Z", revisionId: "r1", actorId: "u1" };
    const once = reviseMilestone(first, { planned_at: "2026-12-11T12:00:00Z", remark: "Port congestion" }, ctx)!;
    expect(once.revisions).toHaveLength(1);
    expect(once.revisions![0]).toMatchObject({ planned_before: "2026-12-10T00:00:00Z", planned_after: "2026-12-11T12:00:00Z", remark: "Port congestion", actor_type: "human" });
    expect(reviseMilestone(once, { planned_at: "2026-12-11T12:00:00Z" }, ctx)).toBeNull();
    expect(reviseMilestone(once, { note: "Berth 4" }, ctx)!.revisions).toHaveLength(1);
    expect(baselineEta(once)).toBe("2026-12-10T00:00:00Z");
    expect(etaDelayHours(once)).toBe(36);
    expect(etaHistory(once).map((h) => h.eta)).toEqual([first.planned_at]);
    const jan = ms({ planned_at: "2027-01-20T00:00:00Z" });
    const changed = reviseMilestone(jan, { planned_at: "2027-01-21T00:00:00Z" }, ctx)!;
    expect(etaHistory(changed).map((h) => h.eta)).toEqual(["2027-01-20T00:00:00Z"]);
    expect(changed.planned_at).toBe("2027-01-21T00:00:00Z");
    expect(baselineEta(changed)).toBe(jan.planned_at);
    expect(etaDelayHours(changed)).toBe(24);
  });

  it("refuses an actual time in the future", () => {
    expect(validateMilestone({ code: "SAILED", actual_at: new Date(NOW + 2 * HOUR).toISOString() }, NOW)).toEqual([{ field: "actual_at", message: "An actual time can't be in the future." }]);
    expect(validateMilestone({ code: "SAILED" }, NOW)[0].field).toBe("planned_at");
    expect(validateMilestone({ code: "SAILED", actual_at: new Date(NOW).toISOString() }, NOW)).toEqual([]);
  });
});

describe("required documents and deadlines", () => {
  const doc = (code: string, status: RequiredDocument["status"], stage: RequiredDocument["needed_by_stage"], p: Partial<RequiredDocument> = {}): RequiredDocument =>
    ({ document_type_code: code, name: code, status, status_label: status, level: "mandatory", needed_by_stage: stage, blocks_customs: false, provider: "us", current_document_id: null, lead_time_days: null, sources: [], reasons: [], notes: [], depends_on: [], waived_at: null, waived_by: null, waived_reason: null, ...p }) as RequiredDocument;
  const docs = [doc("CI", "approved", "docs"), doc("PL", "received", "docs"), doc("BL", "missing", "at_sea"), doc("COO", "missing", "docs", { level: "conditional" }), doc("INS", "waived", "docs")];

  it("shows a readable trace document label while retaining the rule code and custom labels", () => {
    const item = doc("UFLPA_TRACE", "missing", "docs");
    const group = groupByStage([item, { ...item, name: "Supplier trace file" }])[0];
    expect(group.docs[0]).toMatchObject({ name: "UFLPA trace", document_type_code: "UFLPA_TRACE" });
    expect(group.docs[1].name).toBe("Supplier trace file");
  });

  it("counts progress and what still blocks customs", () => {
    expect(outstanding(docs)).toEqual(["PL", "BL"]);
    expect(outstandingForCustoms(docs)).toEqual(["PL"]);
    expect(percentComplete(docs)).toBe(40);
    expect(groupByStage(docs).map((g) => [g.stage, g.docs.length])).toEqual([
      ["docs", 4],
      ["at_sea", 1],
    ]);
    expect(waiveActions(docs[0])).toEqual({ waive: false, unwaive: false });
    expect(waiveActions(docs[4])).toEqual({ waive: false, unwaive: true });
    expect(validateWaiveReason(" ")).toBe("Give a reason for waiving this document.");
  });

  it("lists deadlines across tracks, overdue first", () => {
    const at = (h: number) => new Date(NOW + h * HOUR).toISOString();
    const list = nextDeadlines(
      {
        cutoffs: [{ kind: "si", at: at(30), done: false, label: "SI cut-off" }, { kind: "vgm", at: at(10), done: true, label: "VGM cut-off" }],
        requirements: [doc("PL", "missing", "docs", { due_at: at(-2) })],
        milestones: [{ id: "m", shipment_id: "s", code: "SAILED", label: "Sailed", planned_at: at(50), actual_at: null, location: null, note: null, source: "manual", revisions: [] }],
      },
      NOW,
    );
    expect(list.map((d) => [d.kind, d.overdue])).toEqual([
      ["document_due", true],
      ["cutoff", false],
      ["sailing", false],
    ]);
  });
});

describe("P1 guards", () => {
  const ship = { status: "open", tracks: tracks({ ops: "booked" }) } as Pick<Shipment, "status" | "tracks">;

  it("splits a line pro rata so the parts add up", () => {
    const { moved, kept } = splitLine(line(), "2000");
    expect(moved).toMatchObject({ quantity: "2000", net_weight: "2000.000", gross_weight: "2144.000", volume: "4.800", value_amount: "17900.00", packages_count: 80 });
    expect(kept).toMatchObject({ quantity: "4000", net_weight: "4000.000", value_amount: "35800.00", packages_count: 160 });
    const odd = splitLine(line({ value_amount: "100.00", quantity: "3" }), "1");
    expect(dec.add(odd.moved.value_amount!, odd.kept.value_amount!)).toBe("100.00");
  });

  it("validates a split", () => {
    const codes = (req: Parameters<typeof validateSplit>[2], s = ship, packed = new Set<string>()) => validateSplit(s, [line(), line({ id: "l2", line_no: 2 })], req, packed).map((i) => i.code);
    expect(codes({ lines: [] })).toEqual(["nothing"]);
    expect(codes({ lines: [{ line_id: "l1", quantity: "7000" }] })).toEqual(["over_quantity"]);
    expect(codes({ lines: [{ line_id: "l1", quantity: "6000" }, { line_id: "l2", quantity: "6000" }] })).toEqual(["everything"]);
    expect(codes({ lines: [{ line_id: "l1", quantity: "10" }] }, { status: "open", tracks: tracks({ ops: "sailed" }) })).toEqual(["too_late"]);
    expect(codes({ lines: [{ line_id: "l1", quantity: "10" }] }, ship, new Set(["l1"]))).toEqual(["line_has_contents"]);
    expect(codes({ lines: [{ line_id: "l1", quantity: "10" }] })).toEqual([]);
  });

  describe("validateMerge: the backend's merge rules (ShipmentCoordinator.merge, split_merge)", () => {
    const s = (p: Partial<Mergeable>): Mergeable => ({ id: "a", ref: "EXP-1", status: "open", customer_id: "c", entity_id: "e1", consignee_id: "p1", consignee_text: null, incoterm: "CIF", trade_direction: "export", tracks: tracks(), value_currency: "EUR", ...p }) as Mergeable;
    const src = (p: Partial<Mergeable> = {}) => s({ id: "b", ref: "EXP-2", ...p });
    const codes = (into: Mergeable, from: Mergeable[], reason = "Same vessel") => validateMerge(into, from, { reason }).map((i) => i.code);

    it("accepts shipments that agree", () => {
      expect(validateMerge(s({}), [src()], { reason: "Same vessel" })).toEqual([]);
    });
    it("does not compare route or mode (the backend allows them to differ)", () => {
      const other = { ...src(), pol: "INMUN", pod: "NLRTM", mode: "air" } as Mergeable;
      expect(codes(s({ pol: "INNSA", pod: "DEHAM", mode: "sea" } as Partial<Mergeable>), [other])).toEqual([]);
    });
    it("merge_source_ops: a source must be in planning (booked and cargo_ready are refused)", () => {
      expect(codes(s({}), [src({ tracks: tracks({ ops: "booked" }) })])).toEqual(["too_late"]);
      expect(codes(s({}), [src({ tracks: tracks({ ops: "cargo_ready" }) })])).toEqual(["too_late"]);
      expect(codes(s({}), [src({ tracks: tracks({ ops: "planning" }) })])).toEqual([]);
      expect(mergeSourceOk({ status: "open", tracks: tracks({ ops: "booked" }) })).toBe(false);
    });
    it("merge_target_ops: the target may be in planning, booked or cargo_ready, not later", () => {
      for (const ops of ["planning", "booked", "cargo_ready"]) expect(codes(s({ tracks: tracks({ ops }) }), [src()])).toEqual([]);
      expect(codes(s({ tracks: tracks({ ops: "gated_in" }) }), [src()])).toEqual(["too_late"]);
    });
    it("terminal shipments (closed, cancelled) are refused as target and as source", () => {
      expect(codes(s({ status: "closed" }), [src()])).toEqual(["closed"]);
      expect(codes(s({}), [src({ status: "cancelled" })])).toEqual(["too_late"]);
    });
    it("same: a shipment can't be merged into itself", () => {
      expect(codes(s({}), [s({})])).toEqual(["same"]);
    });
    it("nothing and reason_required", () => {
      expect(codes(s({}), [])).toEqual(["nothing"]);
      expect(codes(s({}), [src()], "  ")).toEqual(["reason_required"]);
    });
    it("schema 422s: reason of at least 3 characters after trimming, at most 10 sources, each once", () => {
      expect(codes(s({}), [src()], "ok")).toEqual(["reason_short"]);
      expect(codes(s({}), [src()], "  ok  ")).toEqual(["reason_short"]);
      expect(codes(s({}), [src()], " abc ")).toEqual([]);
      const many = (n: number) => Array.from({ length: n }, (_, i) => src({ id: `b${i}`, ref: `EXP-${i + 2}` }));
      expect(codes(s({}), many(10))).toEqual([]);
      expect(codes(s({}), many(11))).toEqual(["too_many"]);
      expect(codes(s({}), [src(), src()])).toEqual(["duplicate"]);
    });
    it("carries the ref, role and fields so the dialog can render its translated sentence", () => {
      const [target] = validateMerge(s({ tracks: tracks({ ops: "gated_in" }) }), [src()], { reason: "Same vessel" });
      expect(target.params).toEqual({ ref: "EXP-1", role: "target" });
      const [source] = validateMerge(s({}), [src({ tracks: tracks({ ops: "booked" }) })], { reason: "Same vessel" });
      expect(source).toMatchObject({ message: "EXP-2 is past planning or no longer open, so it can't be merged into another.", params: { ref: "EXP-2", role: "source" } });
      const [diff] = validateMerge(s({}), [src({ incoterm: "FOB", entity_id: "e2" })], { reason: "Same vessel" });
      expect(diff.params).toEqual({ ref: "EXP-2", fields: ["incoterm", "entity"] });
    });
    it("mergeCurrency: the lines' one currency, else the header's", () => {
      expect(mergeCurrency([{ value_currency: "USD" }, { value_currency: "USD" }], "EUR")).toBe("USD");
      expect(mergeCurrency([{ value_currency: null }], "EUR")).toBe("EUR");
      expect(mergeCurrency([], null)).toBeNull();
      expect(mergeCurrency([{ value_currency: "USD" }, { value_currency: "EUR" }], "EUR")).toBe("EUR");
    });
    it("incompatible customer", () => {
      expect(mergeIncompatibleFields(s({}), [src({ customer_id: "z" })])).toEqual(["customer"]);
    });
    it("incompatible consignee: by party, else by free text with case and spacing ignored", () => {
      expect(mergeIncompatibleFields(s({}), [src({ consignee_id: "p2" })])).toEqual(["consignee"]);
      expect(mergeIncompatibleFields(s({}), [src({ consignee_id: null, consignee_text: "Acme GmbH" })])).toEqual(["consignee"]);
      const a = s({ consignee_id: null, consignee_text: "Acme  GmbH\nBerlin" });
      expect(mergeIncompatibleFields(a, [src({ consignee_id: null, consignee_text: " acme gmbh berlin " })])).toEqual([]);
      expect(mergeIncompatibleFields(a, [src({ consignee_id: null, consignee_text: "Other Ltd" })])).toEqual(["consignee"]);
      expect(consigneeLabel({ consignee_id: null, consignee_text: "   " })).toBeNull();
      // casefold: "STRASSE 1" and "Straße 1" are the same consignee (ß folds to ss)
      expect(mergeIncompatibleFields(s({ consignee_id: null, consignee_text: "STRASSE 1" }), [src({ consignee_id: null, consignee_text: "Straße 1" })])).toEqual([]);
    });
    it("incompatible trade_direction and incoterm", () => {
      expect(mergeIncompatibleFields(s({}), [src({ trade_direction: "import" }), src({ incoterm: "FOB" })])).toEqual(["trade_direction", "incoterm"]);
    });
    it("incompatible entity", () => {
      expect(mergeIncompatibleFields(s({}), [src({ entity_id: "e2" })])).toEqual(["entity"]);
      expect(codes(s({}), [src({ entity_id: "e2" })])).toEqual(["different"]);
    });
    it("incompatible currency, compared across the target and all sources together", () => {
      expect(mergeIncompatibleFields(s({}), [src({ value_currency: "USD" })])).toEqual(["currency"]);
      // target has no value yet, but two sources disagree
      const empty = s({ value_currency: null });
      expect(mergeIncompatibleFields(empty, [src({ value_currency: "USD" }), src({ id: "c", value_currency: "EUR" })])).toEqual(["currency"]);
      expect(codes(empty, [src({ value_currency: "USD" }), src({ id: "c", ref: "EXP-3", value_currency: "EUR" })])).toEqual(["different"]);
      // a shipment with no valued line has no currency yet and agrees with anything
      expect(mergeIncompatibleFields(empty, [src({ value_currency: "USD" })])).toEqual([]);
      // the lines' currency wins over the header's
      expect(mergeIncompatibleFields(s({ currency: "EUR" }), [src({ currency: "USD", value_currency: "EUR" })])).toEqual(["currency"]);
    });
    it("reports the fields in the backend's order, in the message", () => {
      const issues = validateMerge(s({}), [src({ entity_id: "e2", incoterm: "FOB", customer_id: "z", value_currency: "USD" })], { reason: "Same vessel" });
      expect(issues.map((i) => i.message)).toEqual(["EXP-2 has a different customer, currency, Incoterm, legal entity."]);
      expect(mergeIncompatibleFields(s({}), [src({ entity_id: "e2", incoterm: "FOB", customer_id: "z", value_currency: "USD" })])).toEqual(["customer", "currency", "incoterm", "entity"]);
    });
    it("a field the row doesn't carry (undefined) is left to the server", () => {
      const row = { id: "b", ref: "EXP-2", status: "open", customer_id: "c", trade_direction: "export", tracks: tracks(), value_currency: "EUR" } as Mergeable;
      expect(mergeIncompatibleFields(s({}), [row])).toEqual([]);
    });
  });

  it("copies parties, route and terms for a duplicate but not dates or links", () => {
    const body = duplicateBody({ customer_id: "c", destination_country: "DE", incoterm: "CIF", payment_method: "lc_sight", trade_direction: "export", consignee_id: "c", pol: "INNSA", pod: "DEHAM", etd: "2026-12-01T00:00:00Z", lc_id: "lc", sales_order_id: "so" } as Shipment, { copy_route: false });
    expect(body).toMatchObject({ customer_id: "c", consignee_id: "c", pol: null, pod: null, etd: null, lc_id: null, sales_order_id: null });
  });

  it("moves trips forward only and asks for the pack's permit before the truck leaves", () => {
    expect(canMoveTrip("planned", "dispatched")).toBe(true);
    expect(canMoveTrip("delivered", "planned")).toBe(false);
    const t = { transporter_name: "Kutch", from_place: "Warehouse", to_place: "Port", status: "dispatched" as const };
    expect(validateTrip(t, { permitRequired: true, permitLabel: "The e-way bill" })[0].message).toBe("The e-way bill is needed before the truck leaves.");
    expect(validateTrip(t, { permitRequired: false })).toEqual([]);
    expect(validateTrip({ ...t, transporter_name: "" }).map((i) => i.field)).toEqual(["transporter_name"]);
  });

  it("checks share link expiry", () => {
    const at = (d: number) => new Date(NOW + d * 24 * HOUR).toISOString();
    const req = { subject_type: "shipment" as const, subject_id: "s", scope: "shipment" as const };
    expect(validateShareLink({ ...req, expires_at: at(14) }, NOW)).toEqual([]);
    expect(validateShareLink({ ...req, expires_at: at(-1) }, NOW)[0].code).toBe("past");
    expect(validateShareLink({ ...req, expires_at: at(120) }, NOW)[0].code).toBe("too_long");
    expect(validateShareLink({ ...req, scope: "document_set", expires_at: at(2) }, NOW)[0].code).toBe("nothing");
    expect(shareLinkActive({ revoked_at: null, expires_at: at(1) }, NOW)).toBe(true);
    expect(shareLinkActive({ revoked_at: at(-1), expires_at: at(1) }, NOW)).toBe(false);
  });
});

describe("view models", () => {
  it("draws four lanes with pips, the current one marked", () => {
    const lanes = trackLanes(tracks({ ops: "cargo_ready", regulatory: "not_applicable" }), { realisationRequired: false });
    expect(lanes.map((l) => l.track)).toEqual(["ops", "documents", "money", "regulatory"]);
    expect(lanes[0].pips.map((p) => p.pip)).toEqual(["done", "done", "current", "todo", "todo", "todo", "todo"]);
    expect(lanes[0].progress).toBeCloseTo(2 / 6);
    expect(lanes[2].pips.map((p) => p.state)).not.toContain("realised");
    expect(lanes[3].pips.every((p) => p.pip === "skipped")).toBe(true);
  });

  it("maps a row to a card and a detail to the header", () => {
    const row = { id: "s1", ref: "EXP-0418", customer_id: "c", customer_name: null, trade_direction: "export", pol: "INNSA", pod: "DEHAM", phase: "in_transit", status: "open", tracks: tracks({ ops: "sailed" }), risk_level: "watch", risk_reasons: [{ code: "eta_delayed", severity: "watch", message: "Arrival is 30 h later than first planned" }], etd: new Date(NOW - 5 * 24 * HOUR).toISOString(), eta: new Date(NOW + 5 * 24 * HOUR).toISOString(), value_amount: "1.00", value_currency: "EUR", vessel_name: "Northern Lark", voyage_no: "0471W", version: 3 } as ShipmentRow;
    const card = toCard(row, NOW);
    expect(card).toMatchObject({ href: "/shipments/EXP-0418", customer: "Not stated", route: "INNSA → DEHAM", vessel: "Northern Lark 0471W", phase: { label: "In transit", tone: "info" }, risk: { tone: "warn", reason: "Arrival is 30 h later than first planned" }, progress: 0.5 });
    const h = headerVM({ ...row, lines: [], bookings: [], containers: [], milestones: [], cutoffs: [], current_booking: null, open_tasks: [], phase_label: "In transit", transitions: [{ track: "money", to: "invoiced", label: "Invoiced", allowed: true, backward: false, needs_reason: false, missing: [], missing_labels: [] }] } as never);
    expect(h.nextMove?.to).toBe("invoiced");
    expect(h.readOnly).toBe(false);
  });

  it("routes tabs and hides realisation for imports", () => {
    expect(tabHref("s1", "plan")).toBe("/shipments/s1");
    expect(tabHref("s1", "freight")).toBe("/shipments/s1/freight");
    expect(tabOfPath("/shipments/s1/compliance")).toBe("compliance");
    expect(tabOfPath("/shipments/s1")).toBe("plan");
    expect(tabsFor("import")).not.toContain("compliance");
    expect(tabsFor("export")).toHaveLength(14);
  });
});
