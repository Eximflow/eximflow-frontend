import { expect, it } from "vitest";
import data from "@/messages/en/data.json";
import { canRequestDownload } from "../logic";

it("uses each export's deadline instead of promising a fixed day", () => {
  const job = { status: "ready" as const, expires_at: "2026-12-22T15:08:26Z" };
  expect(data.exports.meta).toContain("{when}");
  expect(canRequestDownload(job, Date.parse("2026-12-16T15:08:27Z"))).toBe(true);
  expect(canRequestDownload(job, Date.parse(job.expires_at))).toBe(false);
});
