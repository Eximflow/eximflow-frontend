import { beforeEach, describe, expect, it } from "vitest";
import { callOp, isApiError } from "@/lib/api/core";
import { balancePct, balanceTone, codeMatchesHint, licenceTone, liveDrawdowns, reviewState, shownCode, resetExportControlsMock } from "../index";

beforeEach(() => resetExportControlsMock());

describe("classification rules", () => {
  it("ac4_review_is_due_within_30_days_and_overdue_after", () => {
    expect(reviewState("2026-12-01", "2026-12-10")).toEqual({ due: true, overdue: true, days: -9 });
    expect(reviewState("2027-01-05", "2026-12-10").due).toBe(true);
    expect(reviewState("2027-12-01", "2026-12-10")).toMatchObject({ due: false, overdue: false });
    expect(reviewState(null, "2026-12-10")).toEqual({ due: false, overdue: false, days: null });
  });

  it("the code pattern is a hint: a bad pattern accepts anything, an empty code is not judged", () => {
    expect(codeMatchesHint("^[0-9][A-E][0-9]{3}$", "5A002")).toBe(true);
    expect(codeMatchesHint("^[0-9][A-E][0-9]{3}$", "hello")).toBe(false);
    expect(codeMatchesHint("([", "anything")).toBe(true);
    expect(codeMatchesHint("^X$", "")).toBe(true);
  });

  it("ac1_not_listed_shows_the_regime_code", () => {
    expect(shownCode({ code: null, display_code: "EAR99", not_listed: true })).toBe("EAR99");
    expect(shownCode({ code: null, display_code: null, not_listed: true }, { not_listed_code: "EAR99" })).toBe("EAR99");
    expect(shownCode({ code: "5A002", display_code: null, not_listed: false })).toBe("5A002");
  });
});

describe("licence rules", () => {
  it("balances are a share of the cap and tone follows what is left", () => {
    expect(balancePct("250000", "67500")).toBe(27);
    expect(balancePct("100", "-5")).toBe(0);
    expect(balancePct(null, "5")).toBeNull();
    expect(balanceTone(0)).toBe("block");
    expect(balanceTone(10)).toBe("warn");
    expect(balanceTone(60)).toBe("ok");
    expect(balanceTone(null)).toBe("neutral");
  });

  it("status tone and reversed drawdowns", () => {
    expect(licenceTone("valid")).toBe("ok");
    expect(licenceTone("expired")).toBe("block");
    expect(licenceTone("exhausted")).toBe("warn");
    expect(licenceTone("not_yet_valid")).toBe("info");
    expect(liveDrawdowns({ drawdowns: [{ reversed_at: null }, { reversed_at: "2026-01-01T00:00:00Z" }] as never })).toHaveLength(1);
  });
});

describe("mock operations", () => {
  const product_id = "prd_x";

  it("ac1_classifying_5A002_saves_with_list_version_and_review_date", async () => {
    await callOp("delete_product_export_control", { path: { product_id, classification_id: (await callOp("list_product_export_controls", { path: { product_id } })).items[0].id } });
    const created = await callOp("create_product_export_control", { path: { product_id }, body: { regime: "ear", code: "5A002", method: "advisor", review_on: "2027-12-01", not_listed: false } });
    expect(created).toMatchObject({ code: "5A002", display_code: "5A002", list_version: "2026", review_on: "2027-12-01", regime_name: "US EAR" });
    const list = await callOp("list_product_export_controls", { path: { product_id } });
    expect(list.items.find((c) => c.regime === "ear")?.id).toBe(created.id);
  });

  it("ac1_not_listed_returns_the_display_code", async () => {
    const list = await callOp("list_product_export_controls", { path: { product_id } });
    await callOp("delete_product_export_control", { path: { product_id, classification_id: list.items[0].id } });
    const row = await callOp("create_product_export_control", { path: { product_id }, body: { regime: "ear", not_listed: true, method: "self" } });
    expect(row).toMatchObject({ not_listed: true, code: null, display_code: "EAR99" });
  });

  it("ac2_a_bad_code_is_a_422_with_the_field", async () => {
    const err = await callOp("create_product_export_control", { path: { product_id }, body: { regime: "scomet", code: "nonsense", method: "self", not_listed: false } }).catch((e) => e);
    expect(isApiError(err, "validation")).toBe(true);
    expect(Object.keys((err as { fieldErrors: Record<string, string> }).fieldErrors)).toEqual(["code"]);
  });

  it("a stale version on update is a conflict", async () => {
    const [first] = (await callOp("list_product_export_controls", { path: { product_id } })).items;
    await callOp("update_product_export_control", { path: { product_id, classification_id: first.id }, body: { notes: "a" }, ifMatch: `W/"${first.version}"` });
    const err = await callOp("update_product_export_control", { path: { product_id, classification_id: first.id }, body: { notes: "b" }, ifMatch: `W/"${first.version}"` }).catch((e) => e);
    expect(isApiError(err, "precondition_failed")).toBe(true);
  });

  it("ac3_register_has_every_status_and_balances", async () => {
    const page = await callOp("list_export_licences", { query: {} });
    expect(new Set(page.items.map((l) => l.status))).toEqual(new Set(["valid", "expired", "exhausted", "not_yet_valid"]));
    const ear = page.items.find((l) => l.number === "D2026-014477")!;
    expect(ear.value_balance).toBe("67500");
    expect(ear.status).toBe("valid");
    expect((await callOp("list_export_licences", { query: { regime: "scomet" } })).items).toHaveLength(1);
  });

  it("ac3_statements_can_be_added_and_removed", async () => {
    const [l] = (await callOp("list_export_licences", { query: {} })).items;
    const before = (await callOp("list_export_licence_end_user_statements", { path: { licence_id: l.id } })).items.length;
    const s = await callOp("create_export_licence_end_user_statement", { path: { licence_id: l.id }, body: { party_id: "pty_1", document_id: "doc_1" } });
    expect((await callOp("list_export_licence_end_user_statements", { path: { licence_id: l.id } })).items).toHaveLength(before + 1);
    await callOp("delete_export_licence_end_user_statement", { path: { licence_id: l.id, statement_id: s.id } });
    expect((await callOp("list_export_licence_end_user_statements", { path: { licence_id: l.id } })).items).toHaveLength(before);
  });
});
