import { beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { dayKey } from "@/lib/dates";
import { MOCK_GSTIN, taxReturnsMock } from "../mock";
import { previousMonth } from "../logic";

const PERIOD = previousMonth(dayKey(Date.now()));
const fp = `${PERIOD.slice(5)}${PERIOD.slice(0, 4)}`;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { problem?: { details?: { code?: string; reason?: string } } }) => `${e.problem?.details?.code}/${e.problem?.details?.reason ?? ""}`);
const file = (text: string, name = "gstr1.json") => new File([text], name, { type: "application/json" });

beforeEach(() => {
  setApiMode("mock");
  resetSetupMocks();
});

describe("the mock refuses what the backend refuses, in its order", () => {
  it("accepts any extension that is not a spreadsheet, and needs the filing period and GSTIN", async () => {
    // a .txt with a GSTR-1 inside is accepted: the backend refuses spreadsheets, not names
    expect((await taxReturnsMock.upload(file(JSON.stringify({ fp, gstin: MOCK_GSTIN, n: 1 }), "gstr1.txt"))).alreadyCurrent).toBe(false);
    expect(await code(taxReturnsMock.upload(file(JSON.stringify({ n: 2 }))))).toBe("tax_return_unreadable/not_gstr1");
    expect(await code(taxReturnsMock.upload(file("not json")))).toBe("tax_return_unreadable/unreadable");
    expect(await code(taxReturnsMock.upload(file("")))).toBe("tax_return_unreadable/empty");
    expect(await code(taxReturnsMock.upload(file("x", "gstr1.xlsx")))).toBe("tax_return_format/");
    expect(await code(taxReturnsMock.upload(file(JSON.stringify({ fp, gstin: "27AAACE0000F1Z0" }))))).toBe("tax_return_tax_id_unknown/");
  });

  it("answers an unknown GSTIN with the GSTIN in its details", async () => {
    const err = await taxReturnsMock.upload(file(JSON.stringify({ fp, gstin: "27AAACE0000F1Z0" }))).catch((e: { problem: { details: Record<string, unknown> } }) => e);
    expect((err as { problem: { details: Record<string, unknown> } }).problem.details.tax_id).toBe("27AAACE0000F1Z0");
  });

  it("leaves no_return_uploaded out of the counts, and serves such a row", async () => {
    const check = await taxReturnsMock.check({ kind_code: "IN_GSTR1", period: PERIOD });
    expect(Object.keys(check.counts).sort()).toEqual(["matched", "mismatch", "missing_from_return", "not_in_records"]);
    expect(check.rows.filter((r) => r.status === "no_return_uploaded").length).toBe(1);
  });
});
