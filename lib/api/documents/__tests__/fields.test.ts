import { describe, expect, it } from "vitest";
import {
  allFields,
  autoAcceptReasons,
  calibrate,
  confidenceTone,
  evidenceBoxes,
  fieldId,
  fieldIdOfBox,
  fieldOrigin,
  firstBoxId,
  normalizeText,
  parseFieldId,
  pendingCount,
  replaceField,
  reviewProgress,
  reviewQueue,
  sortedReasons,
  statusFromSignals,
  summarize,
  toFieldViews,
  validateThreshold,
} from "../logic/fields";
import type { DocumentField, DocumentFields } from "../types";

function field(key: string, o: Partial<DocumentField> = {}): DocumentField {
  return {
    id: key,
    key,
    label: key,
    field_group: "goods",
    data_type: "text",
    is_high_stakes: false,
    value: "v",
    normalized: "v",
    confidence: 0.95,
    status: "auto_accepted",
    row_index: null,
    ai_run_id: "run",
    model: "m",
    prompt_version: "p",
    reviewed_at: null,
    reviewed_by: null,
    version: 1,
    evidence: [{ page_number: 1, quote: "v", bbox: { x0: 0.1, y0: 0.2, x1: 0.5, y1: 0.25 }, boxes: [{ x0: 0.1, y0: 0.2, x1: 0.5, y1: 0.25 }], source: "text", reader_model: "m" }],
    ...o,
  };
}

describe("field ids", () => {
  it("line fields carry their row", () => {
    expect(fieldId(field("goods.hs_code"))).toBe("goods.hs_code");
    expect(fieldId(field("lines.description", { row_index: 2 }))).toBe("lines.description[2]");
    expect(parseFieldId("lines.description[2]")).toEqual({ key: "lines.description", row_index: 2 });
    expect(parseFieldId("goods.hs_code")).toEqual({ key: "goods.hs_code", row_index: null });
  });
});

describe("summaries and review order", () => {
  const fs = [
    field("a", { confidence: 0.99 }),
    field("b", { status: "needs_review", confidence: 0.7 }),
    field("c", { status: "needs_review", confidence: 0.84 }),
    field("d", { is_high_stakes: true, confidence: 0.93 }),
    field("e", { status: "confirmed", confidence: 0.6 }),
  ];

  it("counts statuses and finds the lowest confidence", () => {
    expect(summarize(fs)).toEqual({ auto_accepted: 2, needs_review: 2, confirmed: 1, corrected: 0, total: 5, lowest_confidence: 0.6, lowest_confidence_field: "e" });
    expect(pendingCount(fs)).toBe(2);
    expect(reviewProgress(summarize(fs))).toBe(60);
    expect(reviewProgress({ ...summarize([]), total: 0 })).toBe(100);
  });

  it("puts what needs a person first, lowest confidence first, then unconfirmed high-stakes values", () => {
    expect(reviewQueue(fs).map((f) => f.key)).toEqual(["b", "c", "d", "e", "a"]);
  });

  it("orders groups as the review screen shows them", () => {
    const doc = { groups: [{ group: "transport", label: "", lowest_confidence: null, fields: [field("t")] }, { group: "parties", label: "", lowest_confidence: null, fields: [field("p")] }] } as Pick<DocumentFields, "groups">;
    expect(allFields(doc).map((f) => f.key)).toEqual(["p", "t"]);
  });

  it("replaces one field and recomputes the summary (optimistic edits)", () => {
    const doc: DocumentFields = { document_id: "d", document_type_code: "BL", missing: [{ key: "b", label: "b" }], groups: [{ group: "goods", label: "Goods", lowest_confidence: 0.7, fields: [fs[0], fs[1]] }], summary: summarize([fs[0], fs[1]]) };
    const next = replaceField(doc, { ...fs[1], status: "corrected", value: "x" });
    expect(next.summary.corrected).toBe(1);
    expect(next.summary.needs_review).toBe(0);
    expect(next.missing).toEqual([]);
  });
});

describe("tones and origin", () => {
  it("colours confidence against the threshold", () => {
    expect(confidenceTone(0.95)).toBe("ok");
    expect(confidenceTone(0.8)).toBe("warn");
    expect(confidenceTone(0.6)).toBe("block");
    expect(confidenceTone(null)).toBe("neutral");
  });

  it("knows who set a value", () => {
    expect(fieldOrigin(field("a"))).toBe("ai");
    expect(fieldOrigin(field("a", { status: "confirmed" }))).toBe("ai_confirmed");
    expect(fieldOrigin(field("a", { status: "corrected" }))).toBe("person");
  });
});

describe("evidence boxes", () => {
  it("makes one box per span, clamped to the page and with corners in order", () => {
    const f = field("goods.hs_code", { status: "needs_review", confidence: 0.6, evidence: [{ page_number: 2, quote: "3206", bbox: null, boxes: [{ x0: 0.9, y0: 0.5, x1: 0.4, y1: 1.2 }, { x0: -0.1, y0: 0.1, x1: 0.2, y1: 0.2 }], source: "ocr", reader_model: null }] });
    const boxes = evidenceBoxes([f]);
    expect(boxes).toEqual([
      { id: "goods.hs_code#0.0", page: 2, bbox: [0.4, 0.5, 0.9, 1], label: "goods.hs_code", tone: "block" },
      { id: "goods.hs_code#0.1", page: 2, bbox: [0, 0.1, 0.2, 0.2], label: "goods.hs_code", tone: "block" },
    ]);
    expect(fieldIdOfBox(boxes[0].id)).toBe("goods.hs_code");
  });

  it("uses bbox when there are no boxes, and nothing without evidence", () => {
    const f = field("a", { evidence: [{ page_number: 1, quote: "x", bbox: { x0: 0, y0: 0, x1: 0.1, y1: 0.1 }, boxes: [], source: "text", reader_model: null }] });
    expect(evidenceBoxes([f])[0].tone).toBe("ai");
    expect(firstBoxId(f)).toBe("a#0.0");
    expect(firstBoxId(field("b", { evidence: [] }))).toBeNull();
  });

  it("maps fields to list rows, flagging values the records disagree with", () => {
    const rows = toFieldViews([field("consignee.text", { value: "Demo Chemie" }), field("goods.hs_code", { value: "3206.11", data_type: "code", status: "confirmed" }), field("x", { value: null })], { "consignee.text": "TO THE ORDER OF DEMO NORDBANK", "goods.hs_code": "3206.11" });
    expect(rows[0]).toMatchObject({ status: "mismatch", expected: "TO THE ORDER OF DEMO NORDBANK", confidence: 0.95, boxId: "consignee.text#0.0" });
    expect(rows[1]).toMatchObject({ status: "ok", mono: true });
    expect(rows[1].confidence).toBeUndefined();
    expect(rows[2].status).toBe("missing");
  });

  it("compares text without case, accents or punctuation", () => {
    expect(normalizeText("Paulista Química Ltda.")).toBe("paulista quimica ltda");
    expect(normalizeText("  TO THE ORDER OF\nNORDBANK AG ")).toBe("to the order of nordbank ag");
  });
});

describe("AI reading signals and thresholds", () => {
  const ok = { evidence_found: true, evidence_aligned: true, validator_passed: true, second_opinion: "agree" as const, score: 0.95, threshold: 0.9 };

  it("auto-accepts only when every signal agrees", () => {
    expect(autoAcceptReasons(ok)).toEqual([]);
    expect(statusFromSignals(autoAcceptReasons(ok))).toBe("auto_accepted");
    expect(autoAcceptReasons({ ...ok, score: 0.8 })).toEqual(["below_threshold"]);
    expect(autoAcceptReasons({ ...ok, threshold: null })).toEqual(["not_calibrated"]);
    expect(autoAcceptReasons({ ...ok, evidence_found: false, second_opinion: "disagree" }, { instructions: true })).toEqual(["instructions_in_document", "no_evidence_box", "second_opinion_disagrees"]);
    expect(statusFromSignals(["below_threshold"])).toBe("needs_review");
  });

  it("sorts reasons most important first", () => {
    expect(sortedReasons(["not_calibrated", "second_opinion_disagrees", "below_threshold", "below_threshold"])).toEqual(["second_opinion_disagrees", "below_threshold", "not_calibrated"]);
  });

  it("accepts thresholds between 0.50 and 0.99", () => {
    expect(validateThreshold(0.9)).toBeNull();
    expect(validateThreshold("0.5")).toBeNull();
    expect(validateThreshold(0.3)).toBe("range");
    expect(validateThreshold(1)).toBe("range");
    expect(validateThreshold("abc")).toBe("range");
  });

  it("calibrates the lowest threshold that reaches the target precision with enough support", () => {
    const examples = [
      ...Array.from({ length: 40 }, (_, i) => ({ score: 0.9 + (i % 10) / 100, correct: true })),
      ...Array.from({ length: 10 }, () => ({ score: 0.7, correct: false })),
    ];
    const out = calibrate(examples, 0.98, 30);
    expect(out.threshold).toBe(0.9);
    expect(out.precision).toBe(1);
    expect(out.coverage).toBe(0.8);
    expect(out.support).toBe(40);
    expect(calibrate(examples.slice(0, 10), 0.98, 30).skipped).toBe("too_few");
    expect(calibrate(examples.map((e) => ({ ...e, correct: e.score > 0.95 })), 0.98, 30).skipped).toBe("unreachable");
  });
});
