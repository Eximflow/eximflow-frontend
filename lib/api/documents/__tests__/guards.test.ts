import { describe, expect, it } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/permissions-map";
import {
  aiMayOverwrite,
  blockingFindings,
  canArchive,
  canDecideDiscrepancy,
  canEditData,
  hasGeneratedData,
  canEditMetadata,
  canExtract,
  canFinalize,
  canReview,
  canReviewFields,
  canRevise,
  documentEtag,
  statusAfterConfirm,
  statusAfterCorrect,
  validateRevisionReason,
  writable,
} from "../logic/guards";
import type { FindingSummary } from "../types";

const draft = { archived_at: null, locked_at: null, is_current: true, source: "generated" as const, render_status: "ready" as const };
const finding = (severity: FindingSummary["severity"], rule_name = "Consignee as the LC requires"): FindingSummary => ({ severity, rule_name, rule_key: "r", field_key: "consignee.text", explanation: "", subject_source: "CI", suggested_fix: null });

describe("read-only documents", () => {
  it("archived and finalised documents can't be written", () => {
    expect(writable(draft)).toEqual({ ok: true });
    expect(writable({ ...draft, archived_at: "2026-12-01T00:00:00Z" })).toEqual({ ok: false, reason: "archived" });
    expect(writable({ ...draft, locked_at: "2026-12-01T00:00:00Z" })).toEqual({ ok: false, reason: "locked" });
  });

  it("the If-Match of a document's metadata is its row_version", () => {
    expect(documentEtag({ row_version: 7 })).toBe('W/"7"');
    expect(documentEtag({})).toBe('W/"1"');
  });
});

describe("metadata edits", () => {
  it("refuse older versions and fields a generated document's data decides", () => {
    expect(canEditMetadata({ ...draft, is_current: false })).toEqual({ ok: false, reason: "not_current" });
    expect(canEditMetadata(draft, { doc_number: "X", issuer_name: "Y" })).toEqual({ ok: false, reason: "generated_field", detail: ["doc_number"] });
    expect(canEditMetadata({ ...draft, source: "received" }, { doc_number: "X" })).toEqual({ ok: true });
  });

  it("need documents:write", () => {
    expect(canEditMetadata(draft, undefined, ROLE_PERMISSIONS.viewer)).toEqual({ ok: false, reason: "permission" });
    expect(canArchive(draft, ROLE_PERMISSIONS.operations)).toEqual({ ok: true });
  });
});

describe("finalise", () => {
  it("is refused while a blocking finding is open, naming the rules once each", () => {
    const g = canFinalize(draft, { generated: { status: "blocked", findings: [finding("blocking"), finding("blocking"), finding("warning", "Notify")] } });
    expect(g).toEqual({ ok: false, reason: "blocking_open", detail: ["Consignee as the LC requires"] });
    expect(blockingFindings([finding("warning"), finding("blocking")])).toHaveLength(1);
  });

  it("works with warnings only, and twice is a no-op", () => {
    expect(canFinalize(draft, { generated: { status: "proposed", findings: [finding("warning")] } })).toEqual({ ok: true });
    expect(canFinalize({ ...draft, locked_at: "2026-12-01T00:00:00Z" }, { generated: { status: "issued", findings: [finding("blocking")] } })).toEqual({ ok: true });
  });

  it("checks open blocking discrepancies on a received document", () => {
    expect(canFinalize({ ...draft, source: "received" } as never, { openBlocking: [{ rule_name: "HS code" }] })).toEqual({ ok: false, reason: "blocking_open", detail: ["HS code"] });
  });

  it("needs documents:finalize (finance has it, viewers don't)", () => {
    expect(canFinalize(draft, { permissions: ROLE_PERMISSIONS.finance })).toEqual({ ok: true });
    expect(canFinalize(draft, { permissions: ROLE_PERMISSIONS.viewer })).toEqual({ ok: false, reason: "permission" });
  });

  it("refuses superseded and older versions", () => {
    expect(canFinalize(draft, { generated: { status: "superseded", findings: [] } })).toEqual({ ok: false, reason: "superseded" });
    expect(canFinalize({ ...draft, is_current: false })).toEqual({ ok: false, reason: "not_current" });
  });
});

describe("revise", () => {
  it("only the current, finalised version of a generated document", () => {
    const final = { ...draft, locked_at: "2026-12-01T00:00:00Z" };
    expect(canRevise(final)).toEqual({ ok: true });
    expect(canRevise(draft)).toEqual({ ok: false, reason: "not_finalized" });
    expect(canRevise({ ...final, source: "received" })).toEqual({ ok: false, reason: "not_generated" });
    expect(canRevise({ ...final, is_current: false })).toEqual({ ok: false, reason: "not_current" });
  });

  it("needs a reason of a few characters", () => {
    expect(validateRevisionReason("  ")).toBe("reason_required");
    expect(validateRevisionReason("Buyer's PO number")).toBeNull();
  });
});

describe("data editor, review, fields, AI reading, discrepancies", () => {
  it("edits data only on a current, unlocked generated document", () => {
    expect(canEditData(draft)).toEqual({ ok: true });
    const merged = { ...draft, document_type_code: "DOCUMENT_SET" };
    expect(hasGeneratedData(merged)).toBe(false);
    expect(hasGeneratedData({ ...draft, document_type_code: "SI" })).toBe(true);
    expect(canEditData(merged)).toEqual({ ok: false, reason: "not_generated" });
    expect(canRevise({ ...merged, locked_at: "x" })).toEqual({ ok: false, reason: "not_generated" });
    expect(canEditData({ ...draft, source: "received" })).toEqual({ ok: false, reason: "not_generated" });
    expect(canEditData({ ...draft, locked_at: "x" })).toEqual({ ok: false, reason: "locked" });
  });

  it("sending a document back needs a reason", () => {
    expect(canReview(draft, "reject", "")).toEqual({ ok: false, reason: "reason_required" });
    expect(canReview(draft, "reject", "Wrong consignee")).toEqual({ ok: true });
    expect(canReview(draft, "approve")).toEqual({ ok: true });
  });

  it("fields of a finalised document are read-only", () => {
    expect(canReviewFields({ ...draft, locked_at: "x" })).toEqual({ ok: false, reason: "locked" });
  });

  it("reading again needs AI on, a received document and rendered pages", () => {
    const received = { ...draft, source: "received" as const };
    expect(canExtract(received, true)).toEqual({ ok: true });
    expect(canExtract(received, false)).toEqual({ ok: false, reason: "ai_off" });
    expect(canExtract(draft, true)).toEqual({ ok: false, reason: "not_generated" });
    expect(canExtract({ ...received, render_status: "rendering" }, true)).toEqual({ ok: false, reason: "rendering" });
  });

  it("only open discrepancies are decided, by trade:write", () => {
    expect(canDecideDiscrepancy({ status: "open" })).toEqual({ ok: true });
    expect(canDecideDiscrepancy({ status: "accepted" })).toEqual({ ok: false, reason: "not_open" });
    expect(canDecideDiscrepancy({ status: "open" }, ROLE_PERMISSIONS.finance)).toEqual({ ok: false, reason: "permission" });
  });
});

describe("field status (app/core/field_status.py)", () => {
  it("confirming keeps a correction; correcting without a change confirms", () => {
    expect(statusAfterConfirm("needs_review")).toBe("confirmed");
    expect(statusAfterConfirm("auto_accepted")).toBe("confirmed");
    expect(statusAfterConfirm("corrected")).toBe("corrected");
    expect(statusAfterCorrect("needs_review", true)).toBe("corrected");
    expect(statusAfterCorrect("needs_review", false)).toBe("confirmed");
  });

  it("AI reading again never overwrites a person", () => {
    expect(aiMayOverwrite("auto_accepted")).toBe(true);
    expect(aiMayOverwrite("needs_review")).toBe(true);
    expect(aiMayOverwrite("confirmed")).toBe(false);
    expect(aiMayOverwrite("corrected")).toBe(false);
  });
});
