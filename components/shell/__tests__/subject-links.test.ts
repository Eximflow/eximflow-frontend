import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { subjectHref } from "../subject-links";

it.each([
  ["lot", "/stock/lots"],
  ["job_work_order", "/purchasing/job-work"],
  ["claim", "/claims"],
  ["case", "/cases"],
  ["return", "/returns"],
  ["customs_declaration", "/customs"],
  ["bank_submission", "/bank-submissions"],
])("links %s search hits to the record page with an encoded id", (type, path) => {
  expect(existsSync("app/(app)" + path + "/[id]/page.tsx")).toBe(true);
  expect(subjectHref(type, "record/7?x")).toBe(path + "/record%2F7%3Fx");
  expect(subjectHref(type, null)).toBeNull();
});

it.each([
  ["vendor_bill", "VB/26-27/0001", "/payments/costs?segment=supplier&id=record%2F7%3Fx"],
  ["goods_receipt", "GRN/26-27/0001", "/purchasing/receipts?q=GRN%2F26-27%2F0001"],
  ["supplier_rfq", "RFQ/1", "/purchasing/rfqs?q=RFQ%2F1"],
  ["scrip", "SC&1", "/payments/incentives/scrips?q=SC%261"],
  ["realisation_certificate", "RC/1", "/payments/realisation/certificates?q=RC%2F1"],
  ["company_registration", "IEC", "/settings/registrations?id=record%2F7%3Fx"],
  ["fx_contract", "FX/1", "/payments/forwards?id=record%2F7%3Fx"],
])("opens %s in its existing drawer or reference-filtered register", (type, label, href) => {
  expect(existsSync("app/(app)" + href.split("?")[0] + "/page.tsx")).toBe(true);
  expect(subjectHref(type, "record/7?x", label)).toBe(href);
});

it("does not manufacture a destination without the required context", () => {
  expect(subjectHref("goods_receipt", "id")).toBeNull();
  expect(subjectHref("inspection", "id", "QC/1")).toBeNull();
  expect(subjectHref("toString", "id")).toBeNull();
});
