import type { ImportJob } from "@/lib/api/imports";

// The API keeps invalid and duplicate rows in their own buckets even after confirmation.
export function skippedRows(job: Pick<ImportJob, "summary" | "row_count">) {
  const { created, skipped, invalid, duplicate } = job.summary;
  return Math.max(job.row_count - created, skipped + invalid + duplicate, 0);
}
