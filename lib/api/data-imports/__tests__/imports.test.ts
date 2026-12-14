import { beforeEach, describe, expect, it } from "vitest";
import { etagFor } from "@/lib/api/core";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { canConfirm, choicesFrom, countryCode, importsMock as m, mappingProblem, normaliseHeader, parseCsv, proposeMapping, SAMPLE_PARTIES_CSV, summaryText, validateRow, wizardStep } from "@/lib/api/data-imports";

beforeEach(() => resetSetupMocks());

const csvFile = (text: string, name = "parties.csv") => Object.assign(new Blob([text], { type: "text/csv" }), { name });

describe("import logic", () => {
  it("parses CSV with quotes and CRLF", () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n\n3,')).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["3", ""]]);
  });
  it("proposes a mapping from headers and values", () => {
    expect(normaliseHeader("GSTIN / VAT")).toBe("gstin vat");
    const p = proposeMapping(["Razón Social", "País", "E-mail", "Notes?", "Contact"], "parties", [["A", "DE", "a@b.example", "x", "j@k.example"]]);
    expect(p.map((x) => x.field)).toEqual(["legal_name", "country", "email", null, null]);
    expect(p[0].source).toBe("synonym");
    const q = proposeMapping(["Item Code", "Product", "HSN", "Code"], "products", [["X1", "Cumin", "0909.31", "Y"]]);
    expect(q.map((x) => x.field)).toEqual(["sku", "name", "hs_code", null]);
  });
  it("checks the mapping covers required columns", () => {
    expect(mappingProblem("products", [{ column: 0, field: "sku" }])).toMatch(/Product name/);
    expect(mappingProblem("contacts", [{ column: 0, field: "contact_name" }])).toMatch(/one of Legal name, Tax id/);
    expect(mappingProblem("parties", [{ column: 0, field: "legal_name" }, { column: 1, field: "legal_name" }])).toMatch(/Two columns/);
    expect(mappingProblem("parties", [{ column: 0, field: "legal_name" }, { column: 1, field: "ignore" }])).toBeNull();
  });
  it("validates rows", () => {
    expect(countryCode("Brasil")).toBe("BR");
    expect(validateRow("parties", { legal_name: "X", country: "Atlantis", email: "nope", payment_terms_days: "abc" }).map((e) => e.code)).toEqual(["country_unknown", "contact.email_invalid", "days_invalid"]);
    expect(validateRow("products", { sku: "A", name: "B", hs_code: "0909.31" })).toEqual([]);
    expect(validateRow("contacts", { contact_name: "Max" })[0].code).toBe("party_required");
    expect(wizardStep("validated")).toBe("fix");
  });
});

describe("imports mock adapter", () => {
  it("runs the wizard: upload → map → fix → confirm", async () => {
    const rec = await m.upload(csvFile(SAMPLE_PARTIES_CSV), "parties");
    expect(rec).toMatchObject({ status: "mapping_proposed", row_count: 7 });
    const columns = choicesFrom(rec.proposal);
    expect(columns.map((c) => c.field)).toEqual(["legal_name", "roles", "country", "tax_id", "contact_name", "email", "phone", "city", "default_currency", "payment_terms_days"]);
    const validated = await m.confirmMapping(rec.id, columns);
    expect(validated.summary).toMatchObject({ valid: 3, invalid: 3, duplicate: 1 });
    expect(summaryText(validated.summary, validated.status)).toBe("3 rows ready, 3 to fix, 1 already exist");
    const invalid = (await m.rows(rec.id, { status: ["invalid"] })).items;
    const brazil = invalid.find((r) => r.values.legal_name === "Fazenda Verde Alimentos")!;
    expect(brazil.errors.map((e) => e.field)).toEqual(["email", "payment_terms_days"]);
    const fixed = await m.updateRow(rec.id, brazil.row_number, { email: "camila.rocha@fazendaverde.example", payment_terms_days: "45" }, etagFor(brazil.version));
    expect(fixed).toMatchObject({ status: "valid", edited: ["email", "payment_terms_days"] });
    expect((await fails(m.updateRow(rec.id, brazil.row_number, { email: "x" }, etagFor(brazil.version)))).status).toBe(412);
    expect(canConfirm(await m.get(rec.id))).toBe(true);
    const done = await m.confirm(rec.id);
    expect(done).toMatchObject({ status: "completed", summary: { created: 4, invalid: 2, duplicate: 1 } });
    expect((await fails(m.confirm(rec.id))).code).toBe("already_done");
    expect((await fails(m.updateRow(rec.id, fixed.row_number, { city: "Campinas" }, etagFor(fixed.version)))).code).toBe("row_already_imported");
  });
  it("refuses bad files, mappings and people without master:write", async () => {
    expect((await fails(m.upload(csvFile("a,b", "x.pdf"), "parties"))).status).toBe(415);
    expect((await fails(m.upload(csvFile("only,headers\n"), "parties"))).code).toBe("empty");
    const rec = await m.upload(csvFile("SKU,Name\nA1,Widget"), "products");
    expect((await fails(m.confirmMapping(rec.id, [{ column: 0, field: "sku" }]))).code).toBe("missing_required");
    expect((await fails(m.confirm(rec.id))).code).toBe("mapping_not_confirmed");
    setMockActor({ role: "finance" });
    expect((await fails(m.upload(csvFile("SKU,Name\nA,B"), "products"))).status).toBe(403);
  });
});

it("maps every required column in the Operations shipment template", async () => {
  const { TEMPLATES } = await import("@/lib/api/imports");
  const template = TEMPLATES.open_shipments;
  const mapped = choicesFrom(proposeMapping(template.fields.map((f) => f.header), template.kind as "open_shipments"));
  expect(mappingProblem("open_shipments", mapped)).toBeNull();
  expect(mapped.map((m) => m.field)).toEqual(template.fields.map((f) => f.field));
});
