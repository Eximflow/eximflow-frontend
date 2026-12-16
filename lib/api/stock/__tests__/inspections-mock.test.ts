import { beforeEach, describe, expect, it } from "vitest";
import type { ApiError } from "@/lib/api/core/errors";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { pid, specRevisionFixtures } from "@/lib/api/products/fixtures";
import { dayKey } from "@/lib/dates";
import { mockStockApi as api, resetStockMock } from "../index";
import { defaultSpec, resultsBody, concessionIssue } from "../logic";
import { inspectionOutcomeOf, judgeResult } from "../judge";
import { lotId } from "../fixtures";

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}

const today = () => dayKey(Date.now());
const spec1 = () => specRevisionFixtures().find((s) => s.product_id === pid(1) && s.status === "active")!;
const param = (name: string) => spec1().parameters.find((p) => p.name === name)!;
/** Results for the five IPA parameters, by name. */
const entered = (v: Record<string, string>) => Object.entries(v).map(([name, result]) => ({ spec_parameter_id: param(name).id, result, confirmed: false }));
const GOOD = { Appearance: "Clear, colourless liquid", "Purity (GC)": "99.95", Water: "0.05", Colour: "5", "Density at 20 °C": "0.7858" };
const base = { product_id: pid(1), inspection_type: "incoming", lot_id: lotId(1), results_source: "internal_lab" } as const;

beforeEach(() => {
  resetProductsMock();
  resetStockMock();
  setMockPermissions(null);
});

describe("QC-01 mock: the backend judges", () => {
  it("lists a lot's inspections as summaries with the backend's outcome label", async () => {
    const page = await api.inspections({ lot_id: lotId(2) });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ status: "completed", outcome: "pass", outcome_label: "Passed", disposition: "accepted", counts: { parameters: 3, passed: 3, missing: 0 } });
    expect(page.items[0]).not.toHaveProperty("results");
    expect((await api.inspections({ outcome: "fail" })).items.map((i) => i.lot_id)).toEqual([lotId(5)]);
  });

  it("keeps missing QA pack width distinct from out-of-range and includes both limits", () => {
    const width = { ...param("Water"), name: "QA pack width", unit: "mm", required: true, min_value: "80", max_value: "90", min_inclusive: true, max_inclusive: true, round_to: null };
    expect(inspectionOutcomeOf([width], new Map())).toBe("incomplete");
    for (const [value, expected] of [["79", "fail"], ["80", "pass"], ["90", "pass"], ["91", "fail"]]) {
      const result = judgeResult(width, value);
      expect(result.outcome).toBe(expected);
      expect(inspectionOutcomeOf([width], new Map([[width.id, result.outcome]]))).toBe(expected);
    }
  });

  it("judges every result and the inspection from the spec, never from the request", async () => {
    const ok = await api.createInspection({ ...base, results: entered(GOOD) });
    expect(ok).toMatchObject({ status: "draft", outcome: "pass", outcome_label: "Passed", version: 1, spec_id: spec1().id, results_source: "internal_lab" });
    expect(ok.results.find((r) => r.parameter === "Water")).toMatchObject({ outcome: "pass", outcome_label: "Within specification" });
    const bad = await api.createInspection({ ...base, results: entered({ ...GOOD, Water: "0.5" }) });
    expect(bad.outcome).toBe("fail");
    expect(bad.results.find((r) => r.parameter === "Water")).toMatchObject({ outcome: "fail", reason: "above_max", reason_label: "Above the maximum." });
    // A required parameter without a result, or one that can't be judged, leaves it incomplete.
    const partial = await api.createInspection({ ...base, results: entered({ "Purity (GC)": "99.95" }) });
    expect(partial).toMatchObject({ outcome: "incomplete", counts: { missing: 4, passed: 1 } });
    const unsure = await api.createInspection({ ...base, results: entered({ ...GOOD, Water: "< 0.5" }) });
    expect(unsure.results.find((r) => r.parameter === "Water")).toMatchObject({ outcome: "not_evaluated", reason: "straddles_limit" });
    expect(unsure.outcome).toBe("incomplete");
  });

  it("does not change the lot", async () => {
    const before = await api.lot(lotId(5));
    await api.createInspection({ ...base, product_id: pid(2), lot_id: lotId(5), results: [] });
    expect(await api.lot(lotId(5))).toEqual(before);
  });

  it("refuses in the backend's order with its codes", async () => {
    expect((await err(api.createInspection({ ...base, product_id: pid(5) }))).code).toBe("spec_none_on_date");
    expect((await err(api.createInspection({ ...base, spec_id: specRevisionFixtures().find((s) => s.product_id === pid(2))!.id }))).code).toBe("spec_other_product");
    expect((await err(api.createInspection({ ...base, spec_id: specRevisionFixtures().find((s) => s.status === "draft")!.id }))).code).toBe("spec_not_in_force");
    expect((await err(api.createInspection({ ...base, results: [...entered({ Water: "0.1" }), ...entered({ Water: "0.2" })] }))).code).toBe("parameter_twice");
    expect((await err(api.createInspection({ ...base, results: [{ spec_parameter_id: pid(3), result: "1", confirmed: false }] }))).code).toBe("parameter_unknown");
    expect((await err(api.createInspection({ ...base, quantity: "10" }))).status).toBe(422);
    expect((await err(api.createInspection({ ...base, agency_party_id: pid(9) }))).code).toBe("agency_not_found");
    setMockPermissions(["trade:read"]);
    expect((await err(api.createInspection(base))).status).toBe(403);
  });

  it("completes only with results, locks them, and needs a reason to accept failed goods", async () => {
    const made = await api.createInspection({ ...base, results: [] });
    expect((await err(api.updateInspection(made.id, { status: "completed" }, made.version))).code).toBe("inspection_no_results");
    // If-Match: required and checked.
    expect((await err(api.updateInspection(made.id, { notes: "x" }, undefined as unknown as number))).status).toBe(428);
    expect((await err(api.updateInspection(made.id, { notes: "x" }, 7))).status).toBe(412);
    const filled = await api.updateInspection(made.id, { results: entered({ ...GOOD, Water: "0.5" }) }, made.version);
    expect(filled).toMatchObject({ outcome: "fail", version: 2 });
    const done = await api.updateInspection(made.id, { status: "completed" }, filled.version);
    expect(done).toMatchObject({ status: "completed", status_label: "Completed", outcome: "fail" });
    expect(done.completed_at).not.toBeNull();
    // Results are locked; a disposition is still allowed.
    expect((await err(api.updateInspection(made.id, { results: entered({ Water: "0.05" }) }, done.version))).code).toBe("inspection_closed");
    expect((await err(api.updateInspection(made.id, { status: "completed" }, done.version))).code).toBe("inspection_closed");
    expect((await err(api.updateInspection(made.id, { disposition: "accepted" }, done.version))).code).toBe("concession_reason_required");
    const accepted = await api.updateInspection(made.id, { disposition: "accepted", disposition_reason: "Buyer agreed in writing" }, done.version);
    expect(accepted).toMatchObject({ disposition: "accepted", disposition_reason: "Buyer agreed in writing", outcome: "fail", version: done.version + 1 });
    // Clearing the decision clears its reason.
    expect(await api.updateInspection(made.id, { disposition: null }, accepted.version)).toMatchObject({ disposition: null, disposition_reason: null });
  });

  it("a passed check can be accepted without a reason; the spec can't change once results exist", async () => {
    const made = await api.createInspection({ ...base, results: entered(GOOD) });
    const done = await api.updateInspection(made.id, { status: "completed", disposition: "accepted" }, made.version);
    expect(done).toMatchObject({ status: "completed", disposition: "accepted" });
    const other = await api.createInspection({ ...base, results: entered(GOOD) });
    const superseded = specRevisionFixtures().find((s) => s.product_id === pid(1) && s.status === "superseded")!;
    expect((await err(api.updateInspection(other.id, { spec_id: superseded.id }, other.version))).code).toBe("inspection_spec_change");
  });

  it("cancelling needs a reason and closes the check", async () => {
    const made = await api.createInspection({ ...base, results: [] });
    expect((await err(api.updateInspection(made.id, { status: "cancelled" }, made.version))).code).toBe("cancel_reason_required");
    const cancelled = await api.updateInspection(made.id, { status: "cancelled", cancel_reason: "Wrong lot" }, made.version);
    expect(cancelled.status).toBe("cancelled");
    expect((await err(api.updateInspection(made.id, { notes: "x" }, cancelled.version))).code).toBe("inspection_closed");
  });
});

describe("QC-01 logic", () => {
  it("reads results as ranges and units like the backend", () => {
    const water = param("Water"); // at most 0.1 %
    const purity = param("Purity (GC)"); // at least 99.9 %
    expect(judgeResult(water, "< 0.05")).toMatchObject({ outcome: "pass" });
    expect(judgeResult(water, "0.5 %")).toMatchObject({ outcome: "fail", reason: "above_max" });
    expect(judgeResult(purity, "NLT 99.9")).toMatchObject({ outcome: "pass" });
    expect(judgeResult(purity, "99.8")).toMatchObject({ outcome: "fail", reason: "below_min", value: "99.8" });
    expect(judgeResult(purity, "high")).toMatchObject({ outcome: "not_evaluated", reason: "unreadable" });
    // Units are converted like the backend: 99.95 ppm is 0.009995 %, below the 99.9 % minimum.
    expect(judgeResult(purity, "99.95", "ppm")).toMatchObject({ outcome: "fail", reason: "below_min" });
    expect(judgeResult(water, "0.05 % w/w")).toMatchObject({ outcome: "pass" });
    expect(judgeResult(water, "500 mg/kg")).toMatchObject({ outcome: "pass" });
    expect(judgeResult(water, "2000 ppm")).toMatchObject({ outcome: "fail", reason: "above_max" });
    expect(judgeResult(water, "0.05 g/L")).toMatchObject({ outcome: "not_evaluated", reason: "unit_not_convertible" });
    expect(judgeResult(param("Appearance"), "clear colourless liquid.")).toMatchObject({ outcome: "pass" });
    expect(judgeResult(param("Appearance"), "Cloudy")).toMatchObject({ outcome: "fail", reason: "not_accepted" });
  });

  it("picks the version in force on a date, and builds the results body", () => {
    const revisions = specRevisionFixtures().filter((s) => s.product_id === pid(1));
    expect(defaultSpec(revisions, today()).spec?.status).toBe("active");
    expect(defaultSpec(revisions, "2000-01-01")).toEqual({ spec: null, choose: false });
    const orphan = { a: { result: "5", remarks: "" }, b: { result: " ", remarks: "x" } };
    expect(resultsBody(orphan)).toBeNull();
    expect(resultsBody(orphan, new Set(["b"]))).toBeNull();
    expect(resultsBody({ a: { result: " 5 ", remarks: "" }, b: { result: "", remarks: " " }, c: { result: "", remarks: "" } }, new Set(["c"]))).toEqual([
      { spec_parameter_id: "a", result: "5", remarks: null, confirmed: false },
      { spec_parameter_id: "c", result: null, confirmed: false },
    ]);
    expect(concessionIssue("fail", "accepted", " ")).toMatchObject({ code: "concession_reason_required" });
    expect(concessionIssue("fail", "rejected", "")).toBeNull();
    expect(concessionIssue("pass", "accepted", "")).toBeNull();
  });
});
