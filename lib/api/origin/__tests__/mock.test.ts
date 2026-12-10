import { beforeEach, describe, expect, it } from "vitest";
import { isApiError } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import { mockOriginApi as api, resetOriginMock } from "../mock";

const IPA = "00000011-0000-7000-8000-000000000001";
const body = { agreement_code: "SYN-FTA", price_basis: "FOB" as const, price_amount: "1000", price_currency: "USD", inputs: [{ description: "Feed", hs_code: "27011900", origin: "DE", value: "400", currency: "USD" }] };

beforeEach(() => resetOriginMock());

describe("origin worksheets (mock)", () => {
  it("AC1: creates with the product's HS code and a passing result", async () => {
    const w = await api.create(IPA, body);
    expect(w.hs_code).toBe("29051220");
    expect(w.result_status).toBe("pass");
    expect(w.result.tariff_shift_ok).toBe(true);
  });

  it("AC2: a save recomputes the result", async () => {
    const w = await api.create(IPA, body);
    const next = await api.update(w.id, { inputs: [{ ...body.inputs[0], hs_code: "29051100", value: "700" }] }, w.version);
    expect(next.version).toBe(w.version + 1);
    expect(next.result.inputs[0].shift_ok).toBe(false);
    expect(next.result_status).toBe("fail");
  });

  it("AC3: confirm locks; editing archives it and answers with a new revision", async () => {
    const w = await api.create(IPA, body);
    const c = await api.confirm(w.id, w.version);
    expect(c.locked).toBe(true);
    await expect(api.confirm(w.id, c.version)).rejects.toMatchObject({ status: 409 });
    const v2 = await api.update(w.id, { price_amount: "1200" }, c.version);
    expect(v2.id).not.toBe(w.id);
    expect(v2.supersedes_id).toBe(w.id);
    expect(v2.revision_no).toBe(2);
    expect(v2.locked).toBe(false);
    const list = await api.list(IPA, { include_archived: true });
    expect(list.items.map((x) => x.id)).toEqual(expect.arrayContaining([w.id, v2.id]));
    expect(list.items.find((x) => x.id === w.id)?.archived_at).toBeTruthy();
    expect((await api.list(IPA)).items.map((x) => x.id)).not.toContain(w.id);
  });

  it("AC4: an input in another currency is 422 origin_input_currency_mismatch", async () => {
    const w = await api.create(IPA, body);
    const err = await api.update(w.id, { price_currency: "EUR" }, w.version).catch((e) => e);
    expect(isApiError(err) && err.code).toBe("origin_input_currency_mismatch");
  });

  it("refuses prices finer than the currency, a missing HS code and a validity that ends before it starts", async () => {
    await expect(api.create(IPA, { ...body, price_amount: "10.555" })).rejects.toMatchObject({ code: "origin_amount_precision" });
    await expect(api.create(IPA, { ...body, hs_code: "" } as typeof body)).rejects.toMatchObject({ code: "origin_hs_code_required" });
    await expect(api.create(IPA, { ...body, valid_from: "2026-05-01", valid_to: "2026-04-01" } as typeof body)).rejects.toMatchObject({ code: "origin_validity_order" });
    await expect(api.create(IPA, { ...body, valid_from: "2000-01-01" } as typeof body)).rejects.toMatchObject({ code: "origin_agreement_not_in_force" });
  });

  it("refuses an edit to a replaced version with subject_archived", async () => {
    const w = await api.create(IPA, body);
    const c = await api.confirm(w.id, w.version);
    await api.update(w.id, { price_amount: "1200" }, c.version);
    const old = (await api.list(IPA, { include_archived: true })).items.find((x) => x.id === w.id)!;
    await expect(api.update(w.id, { price_amount: "1300" }, old.version)).rejects.toMatchObject({ code: "subject_archived" });
  });

  it("refuses an unknown agreement, a stale version and confirming a failing worksheet", async () => {
    await expect(api.create(IPA, { ...body, agreement_code: "NOPE" })).rejects.toMatchObject({ code: "origin_agreement_unknown" });
    const w = await api.create(IPA, body);
    await expect(api.update(w.id, { price_amount: "5" }, 99)).rejects.toMatchObject({ status: 412 });
    const bad = await api.update(w.id, { inputs: [{ ...body.inputs[0], hs_code: "29051100", value: "900" }] }, w.version);
    await expect(api.confirm(w.id, bad.version)).rejects.toMatchObject({ code: "origin_worksheet_not_passing" });
    expect(etagFor(bad.version)).toBe(`W/"${bad.version}"`);
  });
});
