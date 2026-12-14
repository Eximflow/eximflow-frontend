import { describe, expect, it } from "vitest";
import {
  availableEvents,
  cancelRefusal,
  chargeIssues,
  chargeTotals,
  coerceField,
  compareChecklist,
  computeValues,
  correctionsFrom,
  createBody,
  declarationRow,
  decisionRefusal,
  errorsOf,
  eventRefusal,
  formFrom,
  inputFromForm,
  issuesByField,
  issuesFromError,
  jobStage,
  latestChecklist,
  lockedFields,
  matchesDeclarationFilter,
  packFormFields,
  prefillFromInvoice,
  registerTotals,
  statusForValues,
  updateBody,
  validateDeclaration,
  warningsOf,
  type DeclarationInput,
} from "../logic";
import { BILL_OF_ENTRY, SHIPPING_BILL, declarationTypes, gstinCheckChar, luhnMod36Valid, validateGstin, validateIec, validationSchema } from "../packs";
import type { Checklist, Declaration, EventKind } from "../types";

const TODAY = "2026-12-02";
const GSTIN = `27AAACM4471K1Z${gstinCheckChar("27AAACM4471K1Z")}`;

function sb(o: Partial<DeclarationInput> = {}): DeclarationInput {
  return {
    direction: "export",
    number: "4417823",
    declaration_date: "2026-11-22",
    customs_office: "INMUN1",
    value_basis: "FOB",
    currency: "USD",
    value: "121800.00",
    exchange_rate: "83.42",
    base_value: "10160556.00",
    base_currency: "INR",
    data: { sb_type: "drawback", igst_status: "lut", lut_arn: "AD270326001234X", gstin: GSTIN },
    lines: [{ line_no: 1, description: "Cumin", tariff_code: "09093129", quantity: "40000", quantity_unit: "KGS", value: "121800.00", data: { scheme_code: "19", rodtep: true, drawback: true, drawback_serial_no: "090901B" } }],
    ...o,
  };
}

const codes = (d: DeclarationInput, s = SHIPPING_BILL) => validateDeclaration(s, d).issues.map((i) => `${i.severity}:${i.field}:${i.code}`);

describe("India identifiers", () => {
  it("checks the GSTIN's Luhn mod 36 character, state code and shape", () => {
    expect(luhnMod36Valid(GSTIN)).toBe(true);
    expect(validateGstin(GSTIN)).toEqual({ value: GSTIN });
    expect(validateGstin(`27AAACM4471K1Z${GSTIN.endsWith("A") ? "B" : "A"}`)).toEqual({ error: "GSTIN's check character doesn't match; check for a typo." });
    expect(validateGstin(`99${GSTIN.slice(2)}`)).toMatchObject({ error: expect.stringMatching(/state code/) });
    expect(validateGstin("27-aaacm4471k-1z")).toMatchObject({ error: expect.stringMatching(/look right/) });
    expect(validateIec("aaacm4471k")).toEqual({ value: "AAACM4471K" });
    expect(validateIec("0512345678")).toEqual({ value: "0512345678" });
    expect("error" in validateIec("12345")).toBe(true);
  });
});

describe("declaration validation (shipping bill)", () => {
  it("passes a clean shipping bill", () => {
    expect(codes(sb())).toEqual([]);
  });

  it("checks number, date, office and values like the server", () => {
    expect(codes(sb({ declaration_date: null }))).toEqual(["error:declaration_date:number_and_date"]);
    expect(codes(sb({ number: "44178A" }))).toEqual(["error:number:number_format"]);
    expect(codes(sb({ number: "812233" }))).toEqual(["warning:number:number_unusual"]);
    expect(codes(sb({ customs_office: null }))).toEqual(["error:customs_office:office_required"]);
    expect(codes(sb({ customs_office: "NHAVA" }))).toEqual(["error:customs_office:office_format"]);
    expect(codes(sb({ exchange_rate: null, base_value: null }))).toEqual(["error:exchange_rate:rate_required"]);
    expect(codes(sb({ base_value: "10160558.00" }))).toEqual(["error:base_value:base_value_mismatch"]);
    expect(codes(sb({ value: "121700.00", base_value: "10152214.00" }))).toEqual(["warning:lines:lines_total_mismatch"]);
  });

  it("type-checks pack fields and refuses unknown ones", () => {
    expect(codes(sb({ data: { igst_status: "lut", lut_arn: "AD270326001234X", colour: "red" } }))).toEqual(["error:data.colour:field_unknown", "error:data.sb_type:field_required"]);
    expect(codes(sb({ data: { sb_type: "bonded", igst_status: "lut", lut_arn: "AD270326001234X" } }))).toEqual(["error:data.sb_type:field_invalid"]);
    expect(codes(sb({ lines: [{ ...sb().lines[0], tariff_code: "0909" }] }))).toEqual(["error:lines.1.tariff_code:tariff_code"]);
    expect(codes(sb({ lines: [sb().lines[0], { ...sb().lines[0], value: "0" }] }))).toContain("error:lines.1.line_no:line_duplicate");
  });

  it("runs the India rules once the shapes are right", () => {
    expect(codes(sb({ data: { sb_type: "drawback", igst_status: "lut" } }))).toEqual(["error:data.lut_arn:lut_arn_required"]);
    expect(codes(sb({ data: { sb_type: "drawback", igst_status: "igst_paid" } }))).toEqual(["error:data.igst_amount:igst_amount_required"]);
    expect(codes(sb({ data: { sb_type: "drawback", igst_status: "bond", igst_amount: "100" } }))).toEqual(["error:data.igst_amount:igst_amount_unexpected"]);
    const line = sb().lines[0];
    expect(codes(sb({ lines: [{ ...line, data: { scheme_code: "19" } }] }))).toEqual(["error:lines.1.data.drawback_serial_no:drawback_serial_required"]);
    expect(codes(sb({ lines: [{ ...line, data: { scheme_code: "03" } }] }))).toEqual(["error:lines.1.data.licence_number:licence_required"]);
    expect(codes(sb({ lines: [{ ...line, data: { scheme_code: "77" } }] }))).toEqual(["warning:lines.1.data.scheme_code:scheme_code_unknown"]);
    expect(codes(sb({ lines: [{ ...line, data: { licence_type: "AA" } }] }))).toEqual(["error:lines.1.data.licence_number:licence_incomplete"]);
    expect(codes(sb({ data: { ...sb().data, sb_type: "free" } }))).toEqual(["error:data.sb_type:free_sb_with_drawback"]);
    expect(codes(sb({ data: { ...sb().data, sb_type: "free" }, lines: [{ ...line, data: { scheme_code: "00", drawback: true } }] }))).toContain("error:lines.1.data.drawback:free_with_drawback");
  });

  it("normalises values (decimals exact, text tidy, ids upper-case)", () => {
    const r = validateDeclaration(SHIPPING_BILL, sb({ data: { sb_type: "drawback", igst_status: "igst_paid", igst_amount: " 2220396.50 ", iec: "aaacm4471k" } }));
    expect(errorsOf(r.issues)).toEqual([]);
    expect(r.data).toMatchObject({ igst_amount: "2220396.50", iec: "AAACM4471K" });
    expect(coerceField({ key: "d", label: "Date", kind: "date", required: false, choices: [], hint: "" }, "2026-02-30")).toEqual({ error: "Date must be a date (YYYY-MM-DD)." });
    expect(coerceField({ key: "b", label: "Flag", kind: "bool", required: false, choices: [], hint: "" }, "yes")).toEqual({ error: "Flag must be yes or no." });
    expect(coerceField({ key: "n", label: "Amount", kind: "decimal", required: false, choices: [], hint: "" }, "-1")).toEqual({ error: "Amount must be zero or more." });
    expect(coerceField({ key: "t", label: "Name", kind: "text", required: false, choices: [], hint: "" }, "  two   words ")).toEqual({ value: "two words" });
  });

  it("only runs the generic checks with the API's metadata (no patterns, no rules)", () => {
    const api = declarationTypes("IN").find((t) => t.code === "SHIPPING_BILL")!;
    expect(validateDeclaration(api, sb({ number: "ABC", data: { sb_type: "drawback", igst_status: "lut" } })).issues).toEqual([]);
    expect(validateDeclaration(api, sb({ data: {} })).issues.map((i) => i.code)).toEqual(["field_required", "field_required"]);
  });

  it("bill of entry and the generic schemas", () => {
    expect(codes(sb({ direction: "import", data: { boe_type: "home_consumption" }, lines: [{ line_no: 1, description: "Drums", tariff_code: "39231090", quantity: null, quantity_unit: null, value: "121800.00", data: {} }] }), BILL_OF_ENTRY)).toEqual([]);
    const eei = validationSchema("US", "EEI")!;
    expect(codes({ ...sb(), number: "X20261128004417", customs_office: "5301", currency: "USD", base_currency: "USD", exchange_rate: "1", base_value: "121800.00", data: {}, lines: [{ ...sb().lines[0], tariff_code: "2905120000", data: {} }] }, eei)).toEqual([]);
    expect(validationSchema("DE", "EXPORT_DECLARATION")!.events.map((e) => e.code)).toEqual(["release", "exit", "amendment"]);
    expect(validationSchema("FR", "EEI")).toBeNull();
  });

  it("indexes issues for the form and reads them from a 422", () => {
    const issues = validateDeclaration(SHIPPING_BILL, sb({ customs_office: null, number: "812233" })).issues;
    expect(issuesByField(issues)).toEqual({ number: expect.stringMatching(/unusual/), customs_office: expect.stringMatching(/Port code/) });
    expect(warningsOf(issues)).toHaveLength(1);
    expect(issuesFromError({ problem: { details: { code: "declaration_invalid", issues: [{ field: "number", code: "x", message: "m" }] } } })).toHaveLength(1);
    expect(issuesFromError(new Error("x"))).toEqual([]);
  });
});

describe("computed values and status", () => {
  it("works out the base value and the rate in the customs currency", () => {
    expect(computeValues({ value: "121800.00", currency: "USD", exchange_rate: "83.42", base_value: null }, "INR").base_value).toBe("10160556.00");
    expect(computeValues({ value: "100", currency: "INR", exchange_rate: null, base_value: null }, "INR")).toMatchObject({ exchange_rate: "1", base_value: "100" });
    expect(computeValues({ value: "14120000", currency: "JPY", exchange_rate: "0.5561", base_value: null }, "INR").base_value).toBe("7852132.00");
    expect(statusForValues({ number: "1", declaration_date: "2026-01-01" })).toBe("filed");
    expect(statusForValues({ number: "1", declaration_date: null })).toBe("draft");
  });
});

describe("guards (CUS-05)", () => {
  const kinds: EventKind[] = SHIPPING_BILL.events as EventKind[];
  const leo = kinds[0];
  const egm = kinds[1];
  const filed = { status: "filed" as const, declaration_date: "2026-11-25", cleared_on: null, exited_on: null };

  it("records LEO, then EGM with its number, in date order", () => {
    expect(eventRefusal(filed, leo, { date: "2026-11-26" }, TODAY)).toBeNull();
    expect(eventRefusal(filed, egm, { date: "2026-11-26", ref: "1" }, TODAY)).toBe("not_cleared");
    expect(eventRefusal(filed, egm, { date: "2026-11-26" }, TODAY)).toBe("event_ref_required");
    expect(eventRefusal(filed, leo, { date: "2026-11-24" }, TODAY)).toBe("event_before_declaration");
    expect(eventRefusal(filed, leo, { date: "2026-12-04" }, TODAY)).toBe("event_in_future");
    expect(eventRefusal(filed, leo, { date: "2026-12-03" }, TODAY)).toBeNull();
    const cleared = { ...filed, status: "cleared" as const, cleared_on: "2026-11-27" };
    expect(eventRefusal(cleared, leo, { date: "2026-11-28" }, TODAY)).toBe("already_cleared");
    expect(eventRefusal(cleared, egm, { date: "2026-11-26", ref: "1" }, TODAY)).toBe("event_before_clearance");
    expect(eventRefusal(cleared, egm, { date: "2026-11-28", ref: "1" }, TODAY)).toBeNull();
    expect(eventRefusal({ ...cleared, status: "completed", exited_on: "2026-11-28" }, egm, { date: "2026-11-29", ref: "1" }, TODAY)).toBe("already_exited");
    expect(eventRefusal({ ...filed, status: "draft" }, leo, { date: TODAY }, TODAY)).toBe("declaration_not_filed");
    expect(eventRefusal(filed, null, { date: TODAY }, TODAY)).toBe("event_kind_unknown");
  });

  it("offers the events that still apply", () => {
    expect(availableEvents({ status: "filed", exited_on: null }, kinds).map((k) => k.code)).toEqual(["leo", "amendment"]);
    expect(availableEvents({ status: "cleared", exited_on: null }, kinds).map((k) => k.code)).toEqual(["egm", "amendment"]);
    expect(availableEvents({ status: "draft", exited_on: null }, kinds)).toEqual([]);
  });

  it("cancels before clearance only and locks identity after it", () => {
    expect(cancelRefusal({ status: "filed" })).toBeNull();
    expect(cancelRefusal({ status: "cleared" })).toBe("declaration_cleared");
    expect(cancelRefusal({ status: "cancelled" })).toBe("declaration_cancelled");
    expect(lockedFields({ status: "completed" })).toEqual(["number", "declaration_date"]);
    expect(lockedFields({ status: "filed" })).toEqual([]);
  });
});

function declaration(o: Partial<Declaration> = {}): Declaration {
  return {
    id: "d1",
    shipment_id: "s1",
    shipment_ref: "EXP-0418",
    country: "IN",
    type_code: "SHIPPING_BILL",
    type_name: "Shipping bill",
    trade_direction: "export",
    status: "filed",
    status_since: "2026-11-22T00:00:00Z",
    base_currency: "INR",
    number: "4417823",
    declaration_date: "2026-11-22",
    customs_office: "INMUN1",
    value_basis: "FOB",
    currency: "USD",
    value: "121800.00",
    exchange_rate: "83.42",
    base_value: "10160556.00",
    data: { sb_type: "drawback", igst_status: "lut" },
    lines: [{ line_no: 1, description: "Cumin", tariff_code: "09093129", quantity: "40000", quantity_unit: "KGS", value: "121800.00", product_id: null, data: { rodtep: true } }],
    events: [],
    facts: { rodtep_claimed: true, drawback_claimed: false, igst_status: "lut" },
    warnings: [],
    cleared_on: null,
    exited_on: null,
    exit_ref: null,
    cancel_reason: null,
    notes: null,
    created_at: "2026-11-22T00:00:00Z",
    updated_at: "2026-11-22T00:00:00Z",
    version: 2,
    ...o,
  };
}

describe("form ↔ API", () => {
  it("round-trips a declaration and sends only what changed", () => {
    const d = declaration();
    const form = formFrom(d, { type_code: d.type_code });
    expect(updateBody(d, form)).toEqual({});
    form.customs_office = "innsa1";
    form.value = "121800";
    form.data = { sb_type: "drawback", igst_status: "igst_paid", igst_amount: "100" };
    expect(updateBody(d, form)).toEqual({ customs_office: "INNSA1", data: { igst_status: "igst_paid", igst_amount: "100" } });
    form.exchange_rate = "83.50";
    form.lines[0].value = "121000";
    const body = updateBody(d, form);
    expect(body).toMatchObject({ exchange_rate: "83.50", base_value: null });
    expect(body.lines).toHaveLength(1);
    form.data = { igst_status: "igst_paid" };
    expect(updateBody(d, form).data).toEqual({ sb_type: null, igst_status: "igst_paid" });
  });

  it("builds the create body and the validator input from a new form", () => {
    const form = formFrom(null, { type_code: "SHIPPING_BILL", country: "IN", currency: "USD", value: "100", exchange_rate: "83" });
    expect(createBody(form, "s1")).toMatchObject({ shipment_id: "s1", type_code: "SHIPPING_BILL", number: null, value: "100", lines: [] });
    expect(inputFromForm(form, "export", "INR")).toMatchObject({ base_value: "8300.00", number: null });
  });

  it("lists the pack's fields for PackForm", () => {
    const t = declarationTypes("IN").find((x) => x.code === "SHIPPING_BILL")!;
    expect(packFormFields(t).map((f) => f.path)).toEqual(["data.sb_type", "data.igst_status", "data.lut_arn", "data.igst_amount", "data.ad_code", "data.iec", "data.gstin"]);
    expect(packFormFields(t, 2)[0]).toMatchObject({ path: "lines.2.data.scheme_code", hint: "two digits" });
    expect(packFormFields(declarationTypes("US").find((x) => x.code === "EEI")!)).toEqual([]);
  });
});

describe("register (CUS-01)", () => {
  it("rows carry progress, pack flags and a stuck warning", () => {
    const row = declarationRow(declaration(), TODAY);
    expect(row).toMatchObject({ step: "filed", tone: "info", stuck: true, value: { amount: "121800.00", currency: "USD" }, baseValue: { amount: "10160556.00", currency: "INR" } });
    expect(row.flags).toEqual([
      { key: "rodtep_claimed", value: true },
      { key: "igst_status", value: "lut" },
    ]);
    expect(matchesDeclarationFilter(row, "awaiting_clearance")).toBe(true);
    const done = declarationRow(declaration({ id: "d2", status: "completed", exited_on: "2026-11-28", base_value: "0.10" }), TODAY);
    expect(done.step).toBe("exited");
    expect(matchesDeclarationFilter(done, "done")).toBe(true);
    const imported = declarationRow(declaration({ id: "d3", trade_direction: "import", status: "cleared" }), TODAY);
    expect(matchesDeclarationFilter(imported, "awaiting_exit")).toBe(false);
    expect(registerTotals([row, done, declarationRow(declaration({ id: "d4", status: "draft" }), TODAY)])).toEqual([{ currency: "INR", amount: "10160556.10" }]);
  });
});

describe("broker job and checklist (CUS-02/03)", () => {
  it("totals charges per currency exactly and checks them", () => {
    expect(chargeTotals([{ amount: "4500.00", currency: "INR", tax_amount: "810.00" }, { amount: 1200, currency: "INR", tax_amount: null }, { amount: "45", currency: "USD" }])).toEqual([
      { currency: "INR", amount: "5700.00", tax_amount: "810.00" },
      { currency: "USD", amount: "45.00", tax_amount: "0.00" },
    ]);
    expect(chargeIssues([{ description: "", currency: "INR", amount: "-1" }, { description: "x", amount: "abc", tax_amount: "-2" }])).toEqual([
      { index: 0, field: "description", code: "required" },
      { index: 0, field: "amount", code: "negative" },
      { index: 1, field: "currency", code: "required" },
      { index: 1, field: "amount", code: "not_a_number" },
      { index: 1, field: "tax_amount", code: "negative" },
    ]);
  });

  const cl = (version_no: number, status: Checklist["status"]): Checklist => ({ id: `c${version_no}`, version_no, status, document_id: "doc", file_name: null, note: null, corrections: [], created_at: "", created_by: null, decided_at: null, decided_by: null, decision_note: null });

  it("decides only the latest pending version, once", () => {
    const list = [cl(1, "returned"), cl(2, "superseded"), cl(3, "pending")];
    expect(latestChecklist(list)).toMatchObject({ latest: { version_no: 3 }, decidable: true });
    expect(decisionRefusal(list, 3)).toBeNull();
    expect(decisionRefusal(list, 2)).toBe("checklist_not_latest");
    expect(decisionRefusal(list, 1)).toBe("checklist_decided");
    expect(decisionRefusal(list, 9)).toBe("checklist_not_found");
  });

  it("compares the checklist with our data and drafts the corrections", () => {
    const rows = compareChecklist(
      [
        { field: "fob", label: "FOB value (USD)", value: "121800.00", decimal: true, tolerance: "0.01" },
        { field: "consignee", label: "Consignee", value: "Al Noor Foodstuff Trading LLC" },
        { field: "hs", label: "Tariff code", value: "09093129" },
      ],
      { fob: "126,450.00", consignee: "AL NOOR  FOODSTUFF TRADING LLC", hs: null },
    );
    expect(rows.map((r) => r.match)).toEqual([false, true, false]);
    expect(correctionsFrom(rows, { fob: "Enter FOB, not CFR." })).toEqual([
      { field: "FOB value (USD)", expected: "121800.00", found: "126,450.00", note: "Enter FOB, not CFR." },
      { field: "Tariff code", expected: "09093129", found: null, note: null },
    ]);
  });

  it("says where the broker job stands", () => {
    const base = { exists: true, broker_id: "b", documents_sent: [{ document_id: "d", file_name: null, note: null, sent_on: TODAY, via: "email" as const }], checklist_status: null, declarations: [] };
    expect(jobStage({ ...base, exists: false })).toBe("no_job");
    expect(jobStage({ ...base, broker_id: null })).toBe("no_broker");
    expect(jobStage({ ...base, documents_sent: [] })).toBe("documents_pending");
    expect(jobStage(base)).toBe("awaiting_checklist");
    expect(jobStage({ ...base, checklist_status: "pending" })).toBe("checklist_review");
    expect(jobStage({ ...base, checklist_status: "returned" })).toBe("checklist_returned");
    expect(jobStage({ ...base, checklist_status: "approved" })).toBe("approved");
    expect(jobStage({ ...base, declarations: [{ id: "x", type_code: "SB", type_name: "SB", number: "1", declaration_date: TODAY, status: "cleared", cleared_on: TODAY, exited_on: null }] })).toBe("cleared");
  });
});

describe("declaration form fields (PackForm)", () => {
  const labels = { date: "Date", currency: "Currency", rate: "Exchange rate", baseValue: "Value in customs currency", notes: "Notes" };

  it("uses the pack's labels for India and the generic ones for the US", async () => {
    const { declarationFieldSpecs } = await import("../logic");
    const sbFields = declarationFieldSpecs(declarationTypes("IN").find((t) => t.code === "SHIPPING_BILL")!, { labels, locked: ["number"] });
    expect(sbFields.find((field) => field.name === "value")?.required).toBe(true);
    expect(sbFields.slice(0, 4).map((f) => [f.name, f.label])).toEqual([
      ["number", "Shipping bill number"],
      ["declaration_date", "Date"],
      ["customs_office", "Port code"],
      ["value", "FOB value"],
    ]);
    expect(sbFields[0].readOnly).toBe(true);
    expect(sbFields.find((f) => f.name === "data.igst_status")).toMatchObject({ type: "select", required: true });
    const eei = declarationFieldSpecs(declarationTypes("US").find((t) => t.code === "EEI")!, { labels });
    expect(eei.map((f) => f.name)).toEqual(["number", "declaration_date", "customs_office", "value", "exchange_rate", "base_value", "notes"]);
  });

  it("maps form state to flat values and back", async () => {
    const { formValues, withFormValues } = await import("../logic");
    const form = formFrom(declaration(), { type_code: "SHIPPING_BILL" });
    const values = formValues(form);
    expect(values).toMatchObject({ number: "4417823", "data.igst_status": "lut" });
    const next = withFormValues(form, { ...values, "data.igst_status": "igst_paid", "data.sb_type": "", customs_office: "INNSA1" });
    expect(next.data).toEqual({ sb_type: null, igst_status: "igst_paid" });
    expect(next.customs_office).toBe("INNSA1");
  });
});

it("does not treat a CIF invoice including freight and insurance as FOB", () => {
  const invoice = { currency: "USD", value: "30200", lines: [] };
  const type = { code: "shipping_bill", country: "IN", value_basis: "FOB" };
  expect(prefillFromInvoice(type, invoice)).toMatchObject({ currency: "USD", value: "" });
  expect(prefillFromInvoice({ ...type, value_basis: "CIF" }, invoice).value).toBe("30200");
});
