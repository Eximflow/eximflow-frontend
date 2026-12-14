import { beforeEach, describe, expect, it } from "vitest";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { quotationDetail, resetSalesMock, salesDb, todayIso } from "@/lib/api/sales/mock/db";
import {
  acceptBody,
  acceptReadiness,
  compareVersions,
  convertDefaults,
  counterOfferPreview,
  emptyGridRow,
  liveTotals,
  linesFromRows,
  marginIndicator,
  parseNumberCell,
  parsePaste,
  previewOutcome,
  quotationActions,
  responseBody,
  rowsFromLines,
  sendReadiness,
  termsFrom,
  updateBody,
  validateConvert,
  validateResponse,
  validateRows,
  validity,
  type QuotationActionContext,
} from "../logic";

beforeEach(() => resetSalesMock());

const q = (n: number) => quotationDetail(salesDb().quotations.get(sid("q", n)));
const ctx: QuotationActionContext = { canWrite: true, canDecideApprovals: true, canRestore: true, canSeeCosts: true, aiEnabled: true, today: todayIso() };

describe("grid cells", () => {
  it("parses numbers typed or pasted from Excel", () => {
    expect(parseNumberCell("1,250.50")).toBe("1250.5");
    expect(parseNumberCell("$ 2.98")).toBe("2.98");
    expect(parseNumberCell("12%")).toBe("12");
    expect(parseNumberCell("1.250,5", true)).toBe("1250.5");
    expect(parseNumberCell("3,5")).toBe("3.5");
    expect(parseNumberCell("1,000")).toBe("1000");
    expect(parseNumberCell("abc")).toBeNull();
    expect(parseNumberCell("")).toBeNull();
  });

  it("maps pasted rows by their header and validates each cell", () => {
    const text = "Item\tQty\tUnit\tUnit price\tDisc %\nCotton towel 500 gsm\t1,200\tpcs\t3.95\t2\nJute bag\t-5\t\t1.15000\t\n";
    const { rows, columns } = parsePaste(text);
    expect(columns).toEqual(["description", "quantity", "unit", "unit_price", "discount_pct"]);
    expect(rows[0]).toMatchObject({ description: "Cotton towel 500 gsm", quantity: "1200", unit: "pcs", unit_price: "3.95", discount_pct: "2" });
    const errors = validateRows(rows);
    expect(errors[rows[0].key]).toBeUndefined();
    expect(errors[rows[1].key]).toEqual({ quantity: "Quantities must be more than zero.", unit: "Enter the unit." });
  });

  it("round-trips saved lines and drops blank rows; costs only when visible", () => {
    const rows = [...rowsFromLines(q(1).lines), emptyGridRow()];
    const withCosts = linesFromRows(rows, { includeCosts: true });
    expect(withCosts).toHaveLength(2);
    expect(withCosts[0]).toMatchObject({ quantity: "19000", unit: "pcs", discount_pct: "0" });
    expect(withCosts[0].unit_cost).toBeTruthy();
    expect("unit_cost" in linesFromRows(rows, { includeCosts: false })[0]).toBe(false);
  });
});

describe("live totals", () => {
  it("matches the stored amounts exactly", () => {
    const quote = q(1);
    const live = liveTotals(rowsFromLines(quote.lines), termsFrom(quote));
    expect(live.amounts?.total_amount).toBe(quote.total_amount);
    expect(live.amounts?.margin_pct).toBe(quote.margin_pct);
    expect(live.charges).toEqual({ freight: "required", insurance: "required" });
  });

  it("says what is missing and shows pricing errors without throwing", () => {
    const quote = q(11);
    expect(liveTotals(rowsFromLines(quote.lines), termsFrom(quote)).missingText).toBe("the price on line 2, insurance");
    const terms = { ...termsFrom(q(5)), incoterm: "FOB" as const };
    expect(liveTotals(rowsFromLines(q(5).lines), terms).error).toBe("FOB prices don't include freight. Remove it or change the Incoterm.");
  });

  it("builds the PATCH body from the editor", () => {
    const quote = q(5);
    const body = updateBody(rowsFromLines(quote.lines), { ...termsFrom(quote), freight_amount: "1,900" }, { valid_until: "2027-01-31" }, { includeCosts: true });
    expect(body).toMatchObject({ freight_amount: "1900", insurance_amount: null, valid_until: "2027-01-31", incoterm: "DAP" });
  });
});

describe("readiness, actions and indicators", () => {
  it("mirrors the server's send checks", () => {
    expect(sendReadiness(q(5), todayIso()).ready).toBe(true);
    expect(sendReadiness(q(11), todayIso()).problems.map((p) => p.code)).toEqual(["pricing_incomplete"]);
    expect(sendReadiness(q(7), todayIso()).problems.map((p) => p.message)).toEqual(["The margin is below the floor; approval is requested."]);
    expect(sendReadiness({ ...q(5), incoterm_place: "" }, todayIso()).problems[0].code).toBe("incoterm_place_required");
    expect(sendReadiness(q(1), todayIso()).problems[0].code).toBe("bad_transition");
  });

  it("mirrors the accept checks", () => {
    expect(acceptReadiness(q(1), todayIso()).ready).toBe(true);
    const unmatched = { ...q(1), lines: q(1).lines.map((l, i) => (i === 1 ? { ...l, product_id: null } : l)) };
    expect(acceptReadiness(unmatched, todayIso()).problems[0]).toMatchObject({ code: "lines_need_products", lines: [2] });
    expect(acceptReadiness({ ...q(1), valid_until: "2020-01-01" }, todayIso()).problems[0].code).toBe("quotation_expired");
  });

  it("enables actions by status and role, with reasons", () => {
    const draft = quotationActions(q(5), ctx);
    expect(draft.edit.allowed && draft.send.allowed && draft.archive.allowed).toBe(true);
    expect(draft.convert.allowed).toBe(false);

    const sent = quotationActions(q(1), ctx);
    expect(sent.edit.reason).toBe("This quotation can't be changed once it is sent. Revise it instead.");
    expect(sent.convert.allowed && sent.revise.allowed && sent.recordResponse.allowed).toBe(true);

    const below = quotationActions(q(7), ctx);
    expect(below.send.allowed).toBe(false);
    expect(below.decideMargin.allowed).toBe(true);
    expect(below.requestMarginApproval.reason).toBe("Approval is already requested.");

    const viewer = quotationActions(q(5), { ...ctx, canWrite: false, canDecideApprovals: false, canSeeCosts: false });
    expect(viewer.send.reason).toBe("Your role can view quotations but not change them.");
    expect(viewer.costSheet.allowed).toBe(false);
  });

  it("flags expiring and expired validity", () => {
    expect(validity(q(1), todayIso())).toMatchObject({ daysLeft: 2, expiringSoon: true, tone: "warn" });
    expect(validity(q(9), todayIso())).toMatchObject({ expired: true, expiringSoon: false, label: "Expired 3 days ago" });
    expect(validity({ status: "sent", valid_until: null }, todayIso()).label).toBe("No validity set");
  });

  it("shows the margin against the floor, hidden for roles without costs", () => {
    expect(marginIndicator(q(7))).toMatchObject({ tone: "block", label: "Below floor · approval requested" });
    expect(marginIndicator(q(5))).toMatchObject({ tone: "ok", visible: true });
    expect(marginIndicator({ ...q(5), costs_visible: false })).toMatchObject({ visible: false, label: "Hidden for your role" });
  });
});

describe("version compare, responses and convert", () => {
  it("diffs two revisions field by field and line by line", () => {
    const diff = compareVersions(q(3), q(4));
    expect(diff.header.map((h) => h.field)).toEqual(expect.arrayContaining(["valid_until", "total_amount"]));
    expect(diff.lines).toEqual([
      expect.objectContaining({ kind: "changed", line_no: 1, changes: expect.arrayContaining([expect.objectContaining({ field: "unit_price", to: "3.7500" })]) }),
    ]);
  });

  it("validates a response and previews the counter-offer revision", () => {
    const quote = q(1);
    const form = quote.lines.map((l) => ({ line_id: l.id, decision: "counter" as const, counter_unit_price: "", counter_quantity: "", note: "" }));
    expect(validateResponse(form)).toEqual({ "lines.0": "A counter-offer needs a price or a quantity.", "lines.1": "A counter-offer needs a price or a quantity." });
    form[0].counter_unit_price = "2.65";
    form[1] = { ...form[1], decision: "accepted" as never };
    const body = responseBody(form, { channel: "email" });
    expect(body.lines[1]).toMatchObject({ decision: "accepted", counter_unit_price: null });
    expect(previewOutcome(body.lines.map((l) => l.decision))).toBe("mixed");
    expect(previewOutcome(["counter", "rejected"])).toBe("countered");

    const response = salesDb().responses.get(sid("q", 3))![0];
    const preview = counterOfferPreview(q(3), response);
    expect(preview.lines[0].to.unit_price).toBe("3.7500");
    expect(preview.total?.total_amount).toBe("45000.00");
  });

  it("defaults the convert form from the payment terms and validates the advance", () => {
    expect(convertDefaults(q(1))).toMatchObject({ advance_mode: "pct", advance_pct: "30", payment_method: "mixed" });
    expect(convertDefaults(q(2))).toMatchObject({ advance_mode: "none", payment_method: "lc_sight" });
    const f = { ...convertDefaults(q(1)), advance_mode: "amount" as const, advance_amount: "999999999" };
    expect(validateConvert(f, q(1)).advance_amount).toBe("The advance can't be more than the order total.");
    expect(acceptBody({ ...convertDefaults(q(1)), customer_po_number: " RH-1 ", issue_pi: true })).toEqual({
      customer_po_number: "RH-1",
      customer_po_date: null,
      payment_method: "mixed",
      advance_pct: "30",
      advance_amount: null,
      latest_ship_date: null,
      issue_pi: true,
    });
  });
});

it("removes API scale padding without rounding nonzero digits on CIF reload", () => {
  const quote = q(1);
  const rows = rowsFromLines([{ ...quote.lines[0], quantity: "20000.000000", discount_pct: "0.0000", unit_price: "1.430000" }]);
  expect(rows[0]).toMatchObject({ quantity: "20000", discount_pct: "", unit_price: "1.43" });
  expect(termsFrom({ ...quote, freight_amount: "1100.0000", insurance_amount: "100.0000", discount_amount: "1.0010" }))
    .toMatchObject({ freight_amount: "1100", insurance_amount: "100", discount_amount: "1.001" });
});
