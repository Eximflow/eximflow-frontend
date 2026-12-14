import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { subjectHref } from "../subject-links";

it.each([
  ["lot", "/stock/lots"],
  ["job_work_order", "/purchasing/job-work"],
])("links %s search hits to the record page with an encoded id", (type, path) => {
  expect(existsSync("app/(app)" + path + "/[id]/page.tsx")).toBe(true);
  expect(subjectHref(type, "record/7?x")).toBe(path + "/record%2F7%3Fx");
  expect(subjectHref(type, null)).toBeNull();
});
