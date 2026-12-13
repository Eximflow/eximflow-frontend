import { expect, it } from "vitest";
import { companyCountry, companyDefaults } from "../company-defaults";

it("uses a real country only and suggests Indian defaults for an unconfigured workspace", () => {
  expect(companyCountry("ZZ", "ZZ")).toBe("");
  expect(companyCountry("ZZ", "IN")).toBe("IN");
  expect(companyCountry("IN", "ZZ")).toBe("IN");
  expect(companyDefaults("")).toEqual({});
  expect(companyDefaults("IN")).toEqual({ base_currency: "INR", fiscal_year_start_month: "4", timezone: "Asia/Kolkata" });
});
