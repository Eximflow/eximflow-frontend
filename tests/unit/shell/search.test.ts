import { describe, expect, it } from "vitest";
import { lookupIndex, looksLikeRef, normaliseRef, searchIndex } from "@/lib/api/search";
import { isQuestion } from "@/components/shell/command-palette";
import { score } from "@/components/shell/palette-actions";
import { SUBJECT_ICON, subjectHref } from "@/components/shell/subject-links";

describe("record search (mock adapter)", () => {
  it("normalises numbers people type", () => {
    expect(normaliseRef("mscu 123456-7")).toBe("MSCU1234567");
    expect(normaliseRef("SB 7338701")).toBe("SB7338701");
  });

  it("finds container, BL and export declaration numbers exactly", () => {
    expect(lookupIndex("MSCU1234567").map((h) => h.subject_id)).toEqual(["EXP-0415"]);
    expect(lookupIndex("oneymaae0912345").map((h) => h.subject_id).sort()).toEqual(["EXP-0409", "doc-bl-0409"]);
    expect(lookupIndex("exp-0418")[0].subject_id).toBe("EXP-0418");
    expect(lookupIndex("zz")).toEqual([]);
  });

  it("ranks exact references above names above details", () => {
    const hits = searchIndex("EXP-0418");
    expect(hits[0].subject_id).toBe("EXP-0418");
    expect(hits[0].score).toBe(1);
    const words = searchIndex("germany");
    expect(words.length).toBeGreaterThan(2);
    expect(words.every((h, i) => i === 0 || h.score <= words[i - 1].score)).toBe(true);
  });

  it("filters by type", () => {
    expect(searchIndex("germany", ["party"]).every((h) => h.subject_type === "party")).toBe(true);
  });

  it("knows what looks like a record number", () => {
    expect(looksLikeRef("EXP-0418")).toBe(true);
    expect(looksLikeRef("QT-26-114")).toBe(true);
    expect(looksLikeRef("MSCU 123456-7")).toBe(true);
    expect(looksLikeRef("payments")).toBe(false);
  });
});

describe("palette helpers", () => {
  it("scores prefix over word over substring over letters", () => {
    expect(score("Payments", "pay")).toBe(4);
    expect(score("Letters of credit", "cre")).toBe(3);
    expect(score("Bank submissions", "missions")).toBe(2);
    expect(score("Purchase orders", "pords")).toBe(1);
    expect(score("Inbox", "zzz")).toBe(0);
  });

  it("treats questions as Purser requests", () => {
    expect(isQuestion("what could miss the vessel")).toBe(true);
    expect(isQuestion("overdue buyers?")).toBe(true);
    expect(isQuestion("payments")).toBe(false);
  });

  it("links every subject type to a route", () => {
    expect(subjectHref("shipment", "EXP-0418")).toBe("/shipments/EXP-0418");
    expect(subjectHref("approval", "apr-1")).toBe("/approvals?id=apr-1");
    expect(subjectHref("bank_guarantee", "g-1")).toBe("/guarantees/g-1");
    expect(SUBJECT_ICON.bank_guarantee).toBe("bank");
    expect(subjectHref("unknown", "x")).toBeNull();
    expect(subjectHref(null, "x")).toBeNull();
    expect(SUBJECT_ICON.shipment).toBe("ship");
  });
});
