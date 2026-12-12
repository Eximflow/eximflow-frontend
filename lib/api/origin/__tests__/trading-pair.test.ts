import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { isApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { acceptedBases, changeAgreement, chapterOf, defaultPair, editionLabel, httpOriginApi, inForceFrom, isExcludedChapter, minValidFrom, mockOriginApi, needsPair, pairBody, resetOriginMock } from "@/lib/api/origin";
import { MOCK_AGREEMENTS } from "../evaluate";

const IPA = "00000011-0000-7000-8000-000000000001";
const TOWEL = "00000011-0000-7000-8000-000000000008";
const ag = (code: string) => MOCK_AGREEMENTS.find((a) => a.code === code)!;
const body = { price_basis: "EXW" as const, price_amount: "1000", price_currency: "USD", inputs: [] };

beforeEach(() => {
  resetOriginMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const code = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (e) {
    if (isApiError(e)) return { code: e.code, details: e.problem.details };
    throw e;
  }
  return null;
};

describe("trading pair helpers", () => {
  it("ac1_request_body", async () => {
    expect(pairBody({ exporting: "IN", importing: "" })).toEqual({ exporting_country: "IN", importing_country: null });
    expect(defaultPair(ag("SYN-FTA"), "in")).toEqual({ exporting: "IN", importing: "" });
    expect(defaultPair(ag("SYN-EU"), "IN")).toEqual({ exporting: "", importing: "" });
    expect(changeAgreement(ag("SYN-EU"), { basis: "FOB", pair: { exporting: "IN", importing: "SG" } })).toEqual({ basis: "EXW", basisChanged: true, pair: { exporting: "", importing: "" } });
    const w = await mockOriginApi.create(IPA, { agreement_code: "SYN-FTA", price_basis: "FOB", price_amount: "10", price_currency: "USD", inputs: [], exporting_country: "IN", importing_country: null });
    expect([w.exporting_country, w.importing_country]).toEqual(["IN", null]);
    const cleared = await mockOriginApi.update(w.id, { exporting_country: null }, w.version);
    expect(cleared.exporting_country).toBeNull();
  });

  it("ac3_and_ac4_bases_and_dates", () => {
    expect(acceptedBases(ag("SYN-EU"))).toEqual(["EXW"]);
    expect(acceptedBases(ag("SYN-PARTY"))).toEqual(["EXW", "FOB"]);
    expect(needsPair(ag("SYN-PARTY"))).toBe(true);
    expect(needsPair(ag("SYN-FTA"))).toBe(false);
    expect(inForceFrom(ag("SYN-PARTY"), "PH")).toBe("2023-06-02");
    expect(inForceFrom(ag("SYN-PARTY"), "MM")).toBeNull();
    expect(inForceFrom(ag("SYN-PARTY"), "IN")).toBe("2022-01-01");
    expect(minValidFrom(ag("SYN-PARTY"), { exporting: "IN", importing: "PH" })).toBe("2023-06-02");
    expect(minValidFrom(ag("SYN-PARTY"), { exporting: "", importing: "" })).toBe("2022-01-01");
  });

  it("editions_and_chapters", () => {
    expect(editionLabel("HS2007")).toBe("HS 2007");
    expect(chapterOf("5208.31")).toBe("52");
    expect(isExcludedChapter(ag("SYN-EU"), "52083190")).toBe(true);
    expect(isExcludedChapter(ag("SYN-EU"), "29051220")).toBe(false);
    expect(isExcludedChapter(ag("SYN-FTA"), "52083190")).toBe(false);
  });
});

describe("mock checks follow the server's order and codes", () => {
  it("ac9_http_and_mock_agree", async () => {
    // The same request body goes over the wire as the mock stores.
    let sent: Record<string, unknown> = {};
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async (_u: unknown, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }));
    const req = { agreement_code: "SYN-PARTY", ...body, exporting_country: "IN", importing_country: "PH" };
    await httpOriginApi.create(IPA, req);
    expect(sent).toMatchObject({ exporting_country: "IN", importing_country: "PH", price_basis: "EXW" });
    setApiMode(null);
    const w = await mockOriginApi.create(IPA, req);
    expect([w.exporting_country, w.importing_country]).toEqual([sent.exporting_country, sent.importing_country]);

    const run = (b: Record<string, unknown>) => code(() => mockOriginApi.create(IPA, { agreement_code: "SYN-PARTY", ...body, ...b } as never));
    expect(await run({ price_basis: "FOB", exporting_country: "IN", importing_country: "PH" })).toBeNull();
    expect(await code(() => mockOriginApi.create(IPA, { agreement_code: "SYN-EU", ...body, price_basis: "FOB" }))).toEqual({ code: "origin_price_basis_not_accepted", details: { code: "origin_price_basis_not_accepted", agreement_code: "SYN-EU" } });
    expect(await run({ exporting_country: "IN", importing_country: "DE" })).toEqual({ code: "origin_country_not_party", details: { code: "origin_country_not_party", field: "importing_country", agreement_code: "SYN-PARTY" } });
    expect(await run({ exporting_country: "IN" })).toMatchObject({ code: "origin_trading_parties_required", details: { field: "importing_country" } });
    expect(await run({ exporting_country: null })).toMatchObject({ code: "origin_trading_parties_required", details: { field: "exporting_country" } });
    expect(await run({ exporting_country: "IN", importing_country: "MM" })).toMatchObject({ code: "origin_party_not_in_force", details: { country: "MM" } });
    expect(await run({ exporting_country: "IN", importing_country: "PH", valid_from: "2023-01-01" })).toMatchObject({ code: "origin_agreement_not_in_force", details: { agreement_code: "SYN-PARTY" } });
    // Price basis is checked before the countries; the countries before the dates.
    expect(await run({ price_basis: "XXX", exporting_country: "DE" })).toMatchObject({ code: "origin_price_basis_not_accepted" });
    // HS edition: the product's own code, then an input's, with a 0-based index.
    const edition = (hs: string, inputs: unknown[] = []) => code(() => mockOriginApi.create(TOWEL, { agreement_code: "SYN-EU", ...body, hs_code: hs, inputs } as never));
    expect(await edition("630260")).toEqual({ code: "origin_hs_edition_changed", details: { code: "origin_hs_edition_changed", agreement_code: "SYN-EU" } });
    expect(await edition("520831", [{ description: "a", hs_code: "520100", origin: "IN", value: "1" }, { description: "b", hs_code: "999901", origin: "IN", value: "1" }])).toMatchObject({ code: "origin_hs_edition_changed", details: { index: 1 } });
    expect(await edition("520831")).toBeNull();
    // Cumulation countries (NO) originate, as on the server: their input is not checked against the edition.
    expect(await edition("520831", [{ description: "c", hs_code: "999901", origin: "NO", value: "1" }])).toBeNull();
    // The workspace country is the default exporter only when the field is left out; null means none.
    const d = await mockOriginApi.create(IPA, { agreement_code: "SYN-FTA", price_basis: "FOB", price_amount: "10", price_currency: "USD", inputs: [] });
    expect(d.exporting_country).toBe("IN");
    const n = await mockOriginApi.create(IPA, { agreement_code: "SYN-FTA", price_basis: "FOB", price_amount: "10", price_currency: "USD", inputs: [], exporting_country: null, importing_country: "sg" });
    expect([n.exporting_country, n.importing_country]).toEqual([null, "SG"]);
  });
});
