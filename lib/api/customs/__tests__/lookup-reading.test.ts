import { describe, expect, it } from "vitest";
import { SHIPMENT_BY_REF } from "../directory";
import { bankAccounts, getShipment, searchParties, searchSalesOrders, searchShipments, shipmentDocuments } from "../lookup";
import { expectedFromShipment, readChecklist } from "../reading";
import { compareChecklist, correctionsFrom, validateLutArn } from "..";
import { toCsv } from "@/components/customs/csv";
import { createAiDraft } from "@/lib/api/ai-drafts";
import "@/components/customs/ai-draft";

const LABELS = { value: "Invoice value", currency: "Currency", port: "Port code", consignee: "Consignee", cargo: "Goods" };

describe("lookups (mock mode)", () => {
  it("searches shipments by ref or buyer, filtered by direction", async () => {
    const exports = await searchShipments("al noor", "export");
    expect(exports.map((s) => s.ref)).toContain("EXP-0418");
    expect(exports.every((s) => s.direction === "export")).toBe(true);
    const imports = await searchShipments("", "import");
    expect(imports.map((s) => s.ref)).toEqual(["IMP-0031"]);
  });

  it("reads one shipment with the facts the customs and bank screens need", async () => {
    const s = await getShipment(SHIPMENT_BY_REF["EXP-0412"]);
    expect(s).toMatchObject({ ref: "EXP-0412", direction: "export", originCountry: "IN", currency: "USD", value: "47000.00", portOfLoading: "INMUN", closed: false });
    expect(await getShipment("nope")).toBeNull();
  });

  it("lists parties by role, without archived ones", async () => {
    const brokers = await searchParties("customs_broker", "");
    expect(brokers.map((b) => b.name)).toContain("Shah & Co. Customs Brokers");
    expect(brokers.map((b) => b.name)).not.toContain("Konkan Clearing House (closed)");
    const banks = await searchParties("bank", "hansa");
    expect(banks).toHaveLength(1);
  });

  it("lists a shipment's documents, accounts and orders", async () => {
    const docs = await shipmentDocuments([SHIPMENT_BY_REF["EXP-0418"]]);
    expect(docs.some((d) => d.documentTypeCode === "BL")).toBe(true);
    expect((await bankAccounts()).every((a) => !a.label.includes("closed"))).toBe(true);
    expect((await searchSalesOrders("SO-26")).length).toBeGreaterThan(0);
  });
});

describe("checklist comparison (CUS-03)", () => {
  it("finds EXP-0412's checklist FOB differs from the invoice and returns it as a correction", async () => {
    const shipment = (await getShipment(SHIPMENT_BY_REF["EXP-0412"]))!;
    const expected = expectedFromShipment(shipment, LABELS);
    expect(expected.find((e) => e.field === "port_code")?.value).toBe("INMUN1");
    const read = await readChecklist("doc", shipment.id);
    const rows = compareChecklist(expected, Object.fromEntries(Object.entries(read).map(([k, v]) => [k, v.value])));
    const fob = rows.find((r) => r.field === "value")!;
    expect(fob.match).toBe(false);
    expect(fob.found).toBe("45200.00");
    expect(rows.filter((r) => !r.match)).toHaveLength(1);
    expect(correctionsFrom(rows, { value: "Invoice says 47,000" })).toEqual([{ field: "Invoice value", expected: "47000.00", found: "45200.00", note: "Invoice says 47,000" }]);
  });

  it("matches every field for a checklist that agrees", async () => {
    const shipment = (await getShipment(SHIPMENT_BY_REF["EXP-0418"]))!;
    const read = await readChecklist("doc", shipment.id);
    const rows = compareChecklist(expectedFromShipment(shipment, LABELS), Object.fromEntries(Object.entries(read).map(([k, v]) => [k, v.value])));
    expect(rows.every((r) => r.match)).toBe(true);
  });
});

describe("register CSV export", () => {
  it("quotes commas, quotes and new lines; blanks for missing values", () => {
    expect(toCsv(["A", "B"], [["x, y", 'say "hi"'], [null, 3]])).toBe('A,B\r\n"x, y","say ""hi"""\r\n,3');
  });
});

describe("Draft with AI for declarations (mock fixture)", () => {
  it("drafts an Indian shipping bill with a valid LUT ARN and evidence on every field", async () => {
    const draft = await createAiDraft("customs_declaration", { subject: { type: "shipment", id: SHIPMENT_BY_REF["EXP-0418"] }, current: { country: "IN", base_currency: "INR" } });
    const byPath = Object.fromEntries(draft.fields.map((f) => [f.path, f]));
    expect(byPath["data.igst_status"].value).toBe("lut");
    expect("value" in validateLutArn(byPath["data.lut_arn"].value)).toBe(true);
    expect(byPath["base_value"].value).toBe("10653412.50");
    expect(draft.fields.every((f) => f.evidence.length > 0)).toBe(true);
  });

  it("drafts a US EEI without India's pack fields", async () => {
    const draft = await createAiDraft("customs_declaration", { subject: { type: "shipment", id: SHIPMENT_BY_REF["USX-0007"] }, current: { country: "US", base_currency: "USD" } });
    expect(draft.fields.some((f) => f.path.startsWith("data."))).toBe(false);
    expect(draft.fields.find((f) => f.path === "exchange_rate")?.value).toBe("1");
  });
});

it("resolves the selected shipment to the same country as the direct declaration route", async () => {
  const [selected] = await searchShipments("EXP-0412");
  expect(await getShipment(selected.id)).toMatchObject({ id: selected.id, originCountry: "IN", direction: "export" });
});
