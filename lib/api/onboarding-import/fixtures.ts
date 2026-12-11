import { DAY, MIN, fromNow } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/setup/mock-kit";
import type { FileReason, OnboardingFile, ProposalKind, SourceKind } from "./types";

/** What the mock "reads" out of a file once it finishes: kept beside the row, the way the server keeps its own tables. */
export interface MockFileState {
  file: OnboardingFile;
  /** Proposals the file yields per kind when it is read. */
  kinds: Partial<Record<ProposalKind, number>>;
  /** The bytes were kept (a failed or blocked file isn't). */
  stored: boolean;
}

export interface MockBatch {
  id: string;
  name: string | null;
  status: "open" | "closed";
  created_at: string;
  closed_at: string | null;
  version: number;
  files: MockFileState[];
}

export const OPEN_BATCH_ID = fixtureId(55, 1);
export const CLOSED_BATCH_ID = fixtureId(55, 2);

export const REASON_MESSAGES: Record<FileReason, string> = {
  ai_off: "Reading PDFs and scans is off for now. Add these by hand, or upload a spreadsheet.",
  budget_reached: "The reading allowance for this import is used up. Add the rest by hand or start a new import.",
  no_text: "No text could be found in this file.",
  render_failed: "This file couldn't be opened.",
  too_large: "This file is too large to read.",
  too_many_pages: "This file has too many pages to read.",
  unsupported_type: "This kind of file can't be read. Upload PDF, images, Excel, CSV or a Tally XML export.",
  virus_found: "This file was blocked by the virus check and wasn't kept.",
  empty: "This file is empty.",
  spreadsheet_kind_unclear: "We couldn't tell what this spreadsheet lists. Open it and choose.",
  spreadsheet_unreadable: "This spreadsheet couldn't be read.",
  tally_unreadable: "This Tally export couldn't be read.",
  read_failed: "Reading this file failed. Try uploading it again.",
  not_supported_yet: "Reading this kind of file isn't available yet.",
};

const MIME: Record<SourceKind, string> = {
  pdf: "application/pdf",
  image: "image/jpeg",
  spreadsheet: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  tally_xml: "text/xml",
  unsupported: "application/octet-stream",
};

export function sourceKindOf(name: string): SourceKind {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  if (ext === "pdf") return "pdf";
  if (["png", "jpg", "jpeg", "tif", "tiff"].includes(ext)) return "image";
  if (ext === "xlsx" || ext === "csv") return "spreadsheet";
  if (ext === "xml") return "tally_xml";
  return "unsupported";
}

export function mimeOf(kind: SourceKind, name: string): string {
  if (/\.csv$/i.test(name)) return "text/csv";
  if (/\.png$/i.test(name)) return "image/png";
  return MIME[kind];
}

export function mockFile(batchId: string, n: number, name: string, over: Partial<OnboardingFile> = {}): OnboardingFile {
  const source_kind = over.source_kind ?? sourceKindOf(name);
  return {
    id: fixtureId(56, n),
    onboarding_import_id: batchId,
    filename: name,
    mime_type: mimeOf(source_kind, name),
    size_bytes: 40_000 + n * 1_113,
    source_kind,
    status: "queued",
    reason: null,
    message: null,
    doc_type: null,
    facts: {},
    page_count: null,
    proposals_count: 0,
    import_id: null,
    cost_usd: "0.0000",
    created_at: fromNow(-2 * MIN + n * 1000),
    read_at: null,
    ...over,
  };
}

/** One open batch with files still being read (two PDFs, a spreadsheet, a Tally export) and one the backend refused; one finished batch. */
export function batchFixtures(): MockBatch[] {
  const open: MockBatch = {
    id: OPEN_BATCH_ID,
    name: "Old Expodite documents",
    status: "open",
    created_at: fromNow(-10 * MIN),
    closed_at: null,
    version: 1,
    files: [
      { file: mockFile(OPEN_BATCH_ID, 1, "INV-2025-118.pdf", { page_count: 2 }), kinds: { party: 1, product: 2 }, stored: true },
      { file: mockFile(OPEN_BATCH_ID, 2, "PL-2025-118.pdf", { page_count: 1 }), kinds: { product: 2 }, stored: true },
      { file: mockFile(OPEN_BATCH_ID, 3, "buyers.xlsx"), kinds: {}, stored: true },
      { file: mockFile(OPEN_BATCH_ID, 4, "tally-masters.xml"), kinds: { party: 8, product: 4 }, stored: true },
      { file: mockFile(OPEN_BATCH_ID, 5, "notes.docx", { status: "failed", reason: "unsupported_type", message: REASON_MESSAGES.unsupported_type, read_at: fromNow(-9 * MIN) }), kinds: {}, stored: false },
    ],
  };
  const done: MockBatch = {
    id: CLOSED_BATCH_ID,
    name: "First import",
    status: "closed",
    created_at: fromNow(-6 * DAY),
    closed_at: fromNow(-6 * DAY + 3_600_000),
    version: 3,
    files: [
      { file: mockFile(CLOSED_BATCH_ID, 11, "tally-export-2026.xml", { status: "read", proposals_count: 9, read_at: fromNow(-6 * DAY + 600_000) }), kinds: { party: 6, product: 3 }, stored: true },
      { file: mockFile(CLOSED_BATCH_ID, 12, "products.xlsx", { status: "read", import_id: fixtureId(53, 1), read_at: fromNow(-6 * DAY + 700_000) }), kinds: {}, stored: false },
    ],
  };
  return [open, done];
}
