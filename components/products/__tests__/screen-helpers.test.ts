import { afterEach, describe, expect, it } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockCan, setMockPermissions } from "@/lib/api/products/mock-kit";
import { mockPurchasingApi, resetPurchasingMock } from "@/lib/api/purchasing";
import { generateMockPoDocument } from "@/lib/api/purchasing/mock";
import { renderSupplierPo } from "@/lib/api/purchasing/preview-mock";
import { poId } from "@/lib/api/purchasing/fixtures";
import { bestQuoteIds, checkQuote, rankQuotes, resetRfqMock, rfqApi, type RfqQuote } from "@/lib/api/purchasing/rfq";
import { formatBreaks, parseBreaks } from "../price-lists/lines-grid";
import { certLabel, certTone, parseCertLabel } from "../tabs/certificates-tab";
import { checkSpecDraft } from "../tabs/specs-tab";

afterEach(() => {
  setMockPermissions(null);
  setCurrentDemo(null);
  setApiMode(null);
  resetPurchasingMock();
  resetRfqMock();
});

describe("price-list quantity breaks (PRL-02 grid cell)", () => {
  it("round-trips breaks and accepts several separators and grouping", () => {
    const b = parseBreaks("12,800 = 1.42; 25600@1.39\n50000 → 1.35");
    expect(b).toEqual([
      { min_quantity: "12800", unit_price: "1.42" },
      { min_quantity: "25600", unit_price: "1.39" },
      { min_quantity: "50000", unit_price: "1.35" },
    ]);
    expect(formatBreaks(b!)).toBe("12800=1.42; 25600=1.39; 50000=1.35");
    expect(parseBreaks("")).toEqual([]);
  });

  it("refuses text it can't read", () => {
    expect(parseBreaks("500 drums at 1.35")).toBeNull();
  });
});

describe("certificates (PRD-03f)", () => {
  it("reads kind and expiry back from the link label", () => {
    expect(parseCertLabel(certLabel("Halal", "2027-03-31"))).toEqual({ kind: "halal", expires: "2027-03-31" });
    expect(parseCertLabel("Fiche de données de sécurité · expires 2027-02-01")).toEqual({kind:"sds",expires:"2027-02-01"});
    expect(parseCertLabel("SDS · صحيفة بيانات السلامة · expires 2028-01-01")).toEqual({kind:"sds",expires:"2028-01-01"});
    expect(parseCertLabel("Buyer purchase order")).toEqual({ kind: null, expires: null });
    // uploaded with the kind's name in the viewer's language
    expect(parseCertLabel(certLabel("Safety data sheet", "2027-01-09"), { sds: "Safety data sheet" })).toEqual({ kind: "sds", expires: "2027-01-09" });
    expect(parseCertLabel("Certificate of analysis", { coa: "Certificate of analysis" }).kind).toBe("coa");
    expect(parseCertLabel("SDS · expires 2026-12-20").kind).toBe("sds");
  });

  it("warns within 60 days and blocks once expired", () => {
    expect(certTone("2027-06-01", "2026-12-02")).toEqual({ tone: "ok", days: 181 });
    expect(certTone("2027-01-15", "2026-12-02").tone).toBe("warn");
    expect(certTone("2026-11-30", "2026-12-02")).toEqual({ tone: "block", days: -2 });
    expect(certTone(null, "2026-12-02").tone).toBe("neutral");
  });
});

describe("specification parameter (PRD-06)", () => {
  it("needs a parameter, a limit, and max not below min", () => {
    expect(checkSpecDraft({ parameter: "", min_value: "", max_value: "", text_limit: "" }).map((i) => i.code)).toEqual(["parameter_required", "limit_required"]);
    expect(checkSpecDraft({ parameter: "Assay", min_value: "99.9", max_value: "99", text_limit: "" }).map((i) => i.code)).toEqual(["limits_order"]);
    expect(checkSpecDraft({ parameter: "Appearance", min_value: "", max_value: "", text_limit: "Clear liquid" })).toEqual([]);
  });
});

describe("RFQ comparison (RFQ-01)", () => {
  const q = (id: string, price: string, currency: string, lead: number): RfqQuote => ({ id, supplier_id: id, supplier_name: id, supplier_country: null, unit_price: price, currency, lead_time_days: lead, valid_until: null, incoterm: null, notes: null, received_at: "2026-12-01T00:00:00Z" });

  it("ranks by price within a currency, then lead time, and marks the best per currency", () => {
    const quotes = [q("a", "1.08", "USD", 12), q("b", "0.99", "USD", 35), q("c", "0.99", "USD", 20), q("d", "182", "EUR", 28)];
    expect(rankQuotes(quotes).map((x) => x.id)).toEqual(["d", "c", "b", "a"]);
    const best = bestQuoteIds(quotes);
    expect(best.has("d")).toBe(true);
    expect(best.has("a")).toBe(false);
    expect(best.size).toBe(2);
  });

  it("checks a quote before saving", () => {
    expect(checkQuote({ supplier_id: "s", unit_price: "0", currency: "USD" })?.code).toBe("amount_positive");
    expect(checkQuote({ supplier_id: "s", unit_price: "1.2", currency: "USD" })).toBeNull();
  });

  it("mock: entering a quote moves the RFQ to quoted; awarding records the winner", async () => {
    const [, sent] = await rfqApi().list();
    const after = await rfqApi().addQuote(sent.id, { supplier_id: sent.supplier_ids[0], unit_price: "410", currency: "INR", lead_time_days: 14 });
    expect(after.status).toBe("quoted");
    const awarded = await rfqApi().award(sent.id, after.quotes[0].id);
    expect(awarded.status).toBe("awarded");
    expect(awarded.awarded_quote_id).toBe(after.quotes[0].id);
  });
});

describe("mock permissions follow the signed-in demo person", () => {
  it("uses the demo role, a test's override, else the owner", () => {
    expect(mockCan("records:archived")).toBe(true);
    setCurrentDemo("demo_viewer");
    expect(mockCan("master:write")).toBe(false);
    expect(mockCan("master:read")).toBe(true);
    setMockPermissions(["master:write"]);
    expect(mockCan("master:write")).toBe(true);
    setMockPermissions(null);
    setCurrentDemo("demo_purchasing");
    expect(mockCan("trade:write")).toBe(true);
  });
});

describe("supplier purchase order document (PO-03 mock)", () => {
  it("generates the next version and renders the order with its supplier and lines", async () => {
    const id = poId(2);
    const html = renderSupplierPo(id, "2026-12-02");
    expect(html).toContain("PO-26-0032");
    expect(html).toContain("Kerala Spice Growers Co-op");
    expect(html).toContain("Black pepper 550 GL");
    expect(generateMockPoDocument(id).document_version).toBe(1);
    expect(generateMockPoDocument(id).document_version).toBe(2);
    expect((await mockPurchasingApi.get(id)).document?.document_version).toBe(2);
  });

  it("generate_document is registered for SUPPLIER_PO in mock mode", async () => {
    const doc = (await callOp("generate_document", { body: { type: "SUPPLIER_PO", purchase_order_id: poId(1), ai_assist: false } })) as { document_version: number };
    expect(doc.document_version).toBe(1);
  });
});
