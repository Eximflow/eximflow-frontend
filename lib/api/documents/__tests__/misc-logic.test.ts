import { describe, expect, it } from "vitest";
import {
  canArchiveDispatch,
  dhlValid,
  dispatchMoveProblem,
  fedexCheckDigit,
  fedexValid,
  iataAwbValid,
  tntCheckDigit,
  tntValid,
  trackingUrl,
  transitDays,
  upsCheckDigit,
  upsValid,
  validateAwb,
} from "../logic/courier";
import { applyUpdate, isOverdue, refusedFields, sortForEditor, statusFromDocument, validateCreate, validateWaive } from "../logic/requirements";
import { hasProblems, lcCoverage, moveItem, notFinal, setActions, setTotals, suggestedOrder, validateItems } from "../logic/sets";
import { boardColumn, composeSubject, groupDocuments, sizeParts } from "../logic/status";
import { guessTypeFromName, mimeOf, validateFile, validateUploadMeta } from "../logic/upload";
import type { DocumentRead, RequiredDocument } from "../types";

describe("courier check digits", () => {
  it("IATA air waybills: serial mod 7", () => {
    expect(iataAwbValid("020-48213375")).toBe(false);
    const serial = "4821337";
    expect(iataAwbValid(`020-${serial}${Number(serial) % 7}`)).toBe(true);
  });

  it("DHL Express: first nine digits mod 7", () => {
    expect(dhlValid(`481203776${481203776 % 7}`)).toBe(true);
    expect(dhlValid(`481203776${(481203776 + 1) % 7}`)).toBe(false);
    expect(dhlValid("123")).toBe(false);
  });

  it("FedEx, UPS and TNT check digits round-trip and catch a typo", () => {
    const f = `77381204552${fedexCheckDigit("77381204552")}`;
    expect(fedexValid(f)).toBe(true);
    expect(fedexValid(`${f.slice(0, 10)}${(Number(f[10]) + 1) % 10}${f[11]}`)).toBe(false);
    const u = `1Z1Y2E37041234567`.slice(0, 17);
    const ups = `1Z${u.slice(2)}${upsCheckDigit(u.slice(2))}`;
    expect(upsValid(ups)).toBe(true);
    expect(upsValid(ups.replace("Y", "X"))).toBe(false);
    const t = `12345678${tntCheckDigit("12345678")}`;
    expect(tntValid(t)).toBe(true);
    expect(tntCheckDigit("00000000")).toBe(5);
  });

  it("validates by courier: format first, then the check digit", () => {
    expect(validateAwb("dhl", "")).toBe("required");
    expect(validateAwb("dhl", "12-34")).toBe("format");
    expect(validateAwb("dhl", `481203776${(481203776 + 2) % 7}`)).toBe("check_digit");
    expect(validateAwb("dhl", `4812 0377 6${481203776 % 7}`)).toBeNull();
    expect(validateAwb("aramex", "45123456789")).toBeNull();
    expect(validateAwb("other", "ab")).toBe("format");
    expect(trackingUrl("fedex", "7738 1204 5521")).toBe("https://www.fedex.com/fedextrack/?trknbr=773812045521");
    expect(trackingUrl("other", "X")).toBeNull();
  });
});

describe("dispatch status", () => {
  const now = new Date("2026-12-02T10:00:00Z");

  it("prepared → sent → delivered | returned, with dates that make sense", () => {
    expect(dispatchMoveProblem({ status: "prepared", sent_at: null }, "delivered", {}, now)).toBe("illegal_move");
    expect(dispatchMoveProblem({ status: "prepared", sent_at: null }, "sent", {}, now)).toBe("sent_at_required");
    expect(dispatchMoveProblem({ status: "prepared", sent_at: null }, "sent", { sent_at: "2026-12-05T00:00:00Z" }, now)).toBe("sent_in_future");
    expect(dispatchMoveProblem({ status: "prepared", sent_at: null }, "sent", { sent_at: "2026-12-01T00:00:00Z" }, now)).toBeNull();
    expect(dispatchMoveProblem({ status: "sent", sent_at: "2026-12-01T00:00:00Z" }, "delivered", { delivered_at: "2026-11-30T00:00:00Z" }, now)).toBe("delivered_before_sent");
    expect(dispatchMoveProblem({ status: "sent", sent_at: "2026-12-01T00:00:00Z" }, "delivered", {}, now)).toBeNull();
    expect(dispatchMoveProblem({ status: "delivered", sent_at: "x" }, "sent", {}, now)).toBe("illegal_move");
  });

  it("can't archive what's on its way; counts whole days in transit", () => {
    expect(canArchiveDispatch({ status: "sent" })).toBe(false);
    expect(canArchiveDispatch({ status: "delivered" })).toBe(true);
    expect(transitDays({ sent_at: "2026-11-28T09:00:00Z", delivered_at: null }, now)).toBe(4);
    expect(transitDays({ sent_at: null, delivered_at: null }, now)).toBeNull();
  });
});

describe("document sets", () => {
  const docs = [
    { id: "ci", shipment_id: "s1", archived_at: null, is_current: true },
    { id: "pl", shipment_id: "s1", archived_at: null, is_current: true },
    { id: "old", shipment_id: "s1", archived_at: null, is_current: false },
    { id: "other", shipment_id: "s2", archived_at: null, is_current: true },
  ];

  it("checks every item: once, current, this shipment, originals 0–10, copies 0–20, something to send", () => {
    const p = validateItems(
      [{ document_id: "ci", originals: 3, copies: 3 }, { document_id: "ci" }, { document_id: "old" }, { document_id: "other" }, { document_id: "pl", originals: 11 }, { document_id: "nope" }],
      docs,
      "s1",
    );
    expect(p.items.map((i) => i.problem)).toEqual(["duplicate", "not_current", "other_shipment", "originals_range", "not_found"]);
    expect(validateItems([{ document_id: "pl", originals: 0, copies: 0 }], docs, "s1").items[0].problem).toBe("nothing_to_send");
    expect(hasProblems(validateItems([], docs, "s1"))).toBe(true);
    expect(hasProblems(validateItems([{ document_id: "pl" }], docs, "s1"))).toBe(false);
  });

  const items = [
    { document_id: "pl", document_type_code: "PL", position: 1, originals: 1, copies: 3, page_count: 2, final: true, doc_number: null },
    { document_id: "ci", document_type_code: "CI", position: 2, originals: 3, copies: 3, page_count: 1, final: false, doc_number: null },
    { document_id: "cover", document_type_code: "LC_COVER", position: 3, originals: 1, copies: 0, page_count: null, final: true, doc_number: null },
  ];

  it("reorders, totals and orders as a bank expects", () => {
    expect(moveItem(items, 2, 0).map((i) => [i.document_id, i.position])).toEqual([
      ["cover", 1],
      ["pl", 2],
      ["ci", 3],
    ]);
    expect(setTotals(items)).toEqual({ documents: 3, originals: 5, copies: 6, pages: null });
    expect(setTotals(items.slice(0, 2))).toEqual({ documents: 2, originals: 4, copies: 6, pages: 3 });
    expect(setTotals([{ originals: 1, copies: 2, page_count: 1 }]).pages).toBe(1);
    expect(suggestedOrder(items).map((i) => i.document_type_code)).toEqual(["LC_COVER", "CI", "PL"]);
  });

  it("merges only final documents, sends only merged sets, and covers the LC's list", () => {
    expect(notFinal(items)).toEqual(["ci"]);
    expect(setActions({ status: "draft", archived_at: null, items })).toEqual({ edit: true, merge: false, send: false, archive: true });
    expect(setActions({ status: "merged", archived_at: null, items: items.map((i) => ({ ...i, final: true })) })).toEqual({ edit: true, merge: true, send: true, archive: true });
    expect(setActions({ status: "awaiting_approval", archived_at: null, items }).archive).toBe(false);
    expect(lcCoverage(items, ["CI", "PL", "BL", "COO"])).toEqual({ covered: ["CI", "PL"], missing: ["BL", "COO"], extra: ["LC_COVER"] });
  });
});

describe("required documents (DOC-12)", () => {
  const req = (o: Partial<RequiredDocument>): RequiredDocument => ({ document_type_code: "COO", name: "Certificate of origin", level: "mandatory", needed_by_stage: "docs", provider: "authority", status: "missing", added_manually: false, due_at: null, ...o }) as RequiredDocument;
  const now = new Date("2026-12-02T00:00:00Z");

  it("validates a new requirement", () => {
    expect(validateCreate({ document_type_code: "HALAL", needed_by_stage: "docs" }, [req({})], now)).toBeNull();
    expect(validateCreate({ document_type_code: "COO", needed_by_stage: "docs" }, [req({})], now)).toBe("already_required");
    expect(validateCreate({ document_type_code: "", needed_by_stage: "docs" }, [], now)).toBe("code_required");
    expect(validateCreate({ document_type_code: "X" }, [], now)).toBe("stage_required");
    expect(validateCreate({ document_type_code: "X", needed_by_stage: "docs", due_at: "2026-11-01T00:00:00Z" }, [], now)).toBe("due_in_past");
  });

  it("the rules decide name, level, stage and provider of their own requirements", () => {
    expect(refusedFields(req({}), { name: "X", due_at: "2026-12-10T00:00:00Z" })).toEqual(["name"]);
    expect(refusedFields(req({ added_manually: true }), { name: "X" })).toEqual([]);
    const next = applyUpdate(req({}), { name: "X", owner_user_id: "u1", note: "n" });
    expect(next).toMatchObject({ name: "Certificate of origin", owner_user_id: "u1", note: "n" });
  });

  it("waiving needs a reason and isn't for approved documents", () => {
    expect(validateWaive(req({}), "no")).toBe("reason_required");
    expect(validateWaive(req({ status: "approved" }), "Buyer said so")).toBe("approved");
    expect(validateWaive(req({}), "Buyer said so")).toBeNull();
  });

  it("status follows the document; overdue first in the editor", () => {
    expect(statusFromDocument(undefined)).toBe("missing");
    expect(statusFromDocument("rejected")).toBe("missing");
    expect(statusFromDocument("draft")).toBe("received");
    expect(statusFromDocument("discrepancy")).toBe("in_review");
    expect(statusFromDocument("issued")).toBe("approved");
    expect(statusFromDocument("not_required")).toBe("waived");
    const a = req({ name: "A", status: "in_review", due_at: "2026-12-01T00:00:00Z" });
    const b = req({ name: "B", status: "missing", due_at: "2026-12-09T00:00:00Z" });
    const c = req({ name: "C", status: "approved", due_at: "2026-11-01T00:00:00Z" });
    expect(isOverdue(a, now)).toBe(true);
    expect(isOverdue(c, now)).toBe(false);
    expect(sortForEditor([c, b, a], now).map((d) => d.name)).toEqual(["A", "B", "C"]);
  });
});

describe("upload", () => {
  it("takes PDF, PNG, JPEG and TIFF up to 25 MB", () => {
    expect(validateFile({ size: 1000, type: "application/pdf", name: "a.pdf" })).toBeNull();
    expect(validateFile({ size: 1000, type: "", name: "scan.TIFF" })).toBeNull();
    expect(mimeOf({ type: "", name: "x.jpg" })).toBe("image/jpeg");
    expect(validateFile({ size: 1000, type: "application/zip", name: "a.zip" })).toBe("type");
    expect(validateFile({ size: 26 * 1024 * 1024, type: "application/pdf" })).toBe("size");
    expect(validateFile({ size: 0, type: "application/pdf" })).toBe("empty");
  });

  it("a subject needs its id; a subject and a record link don't mix", () => {
    expect(validateUploadMeta({ subject_type: "party", subject_id: null })).toBe("subject_pair");
    expect(validateUploadMeta({ subject_type: "party", subject_id: "p", shipment_id: "s" })).toBe("subject_and_link");
    expect(validateUploadMeta({ shipment_id: "s" })).toBeNull();
  });

  it("guesses the type from the file name (the person confirms it)", () => {
    expect(guessTypeFromName("BL_draft_MAEU244870193_v2.pdf")).toBe("BL_DRAFT");
    expect(guessTypeFromName("MAEU244870193 OBL.pdf")).toBe("BL");
    expect(guessTypeFromName("Commercial-Invoice-0409.pdf")).toBe("CI");
    expect(guessTypeFromName("Packliste_0409.pdf")).toBe("PL");
    expect(guessTypeFromName("Phyto_PPQS_Chennai.pdf")).toBe("PHYTO");
    expect(guessTypeFromName("Factura comercial.pdf")).toBe("CI");
    expect(guessTypeFromName("scan_0001.pdf")).toBeNull();
  });
});

describe("status and grouping", () => {
  it("maps statuses to board columns and types to the record they're drafted from", () => {
    expect(boardColumn("requested")).toBe("to_do");
    expect(boardColumn("rejected")).toBe("discrepancy");
    expect(boardColumn("issued")).toBe("ready");
    expect(boardColumn("accepted")).toBe("done");
    expect(composeSubject("PI")).toBe("sales_order");
    expect(composeSubject("SUPPLIER_PO")).toBe("purchase_order");
    expect(composeSubject("CI")).toBe("shipment");
  });

  it("groups the list keeping every board column", () => {
    const d = (id: string, status: DocumentRead["status"]) => ({ id, status, document_type_code: "CI", shipment_id: "s", sales_order_id: null, purchase_order_id: null, source: "generated" }) as DocumentRead;
    const groups = groupDocuments([d("1", "issued"), d("2", "draft")], "status");
    expect(groups.map((g) => [g.key, g.items.length])).toEqual([
      ["to_do", 1],
      ["in_review", 0],
      ["discrepancy", 0],
      ["ready", 1],
      ["done", 0],
    ]);
    expect(sizeParts(1536)).toEqual({ value: 1.5, unit: "KB" });
    expect(sizeParts(25 * 1024 * 1024)).toEqual({ value: 25, unit: "MB" });
  });
});
