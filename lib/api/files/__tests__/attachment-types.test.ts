import { expect, it } from "vitest";
import { ACCEPTED_TYPES, acceptsAttachment } from "..";

it("keeps CSV out of the attachment picker and rejects alternate CSV MIME types before upload", () => {
  expect(ACCEPTED_TYPES).not.toContain("text/csv");
  for (const type of ["text/csv", "application/vnd.ms-excel", ""]) {
    expect(acceptsAttachment({ name: "batch.CSV", type })).toBe(false);
  }
  expect(acceptsAttachment({ name: "certificate.pdf", type: "application/pdf" })).toBe(true);
});
