import { mockPage } from "@/lib/api/core/mock";
import { defineMockOp, type OpResult } from "@/lib/api/core/ops";
import { checkIfMatch, mockUuid, nowIso, onMockReset, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { mockAiFeatures } from "@/lib/api/me/mock";
import { UNFINISHED_IMPORT_ID } from "@/lib/api/data-imports/fixtures";
import { batchFixtures, mimeOf, mockFile, REASON_MESSAGES, sourceKindOf, type MockBatch, type MockFileState } from "./fixtures";
import { MAX_FILES_PER_BATCH, FILES_PER_REQUEST, PROPOSAL_KINDS, type FileReason, type OnboardingFile, type OnboardingImport, type ProposalCounts } from "./types";

const MAX_FILE_BYTES = 25 * 1024 * 1024;

let batches: MockBatch[] = batchFixtures();
const blobs = new Map<string, Blob>();
const created = new Map<string, string>();
let fileSeq = 100;

/** Back to the seed (tests, the dev catalogue). */
export function resetOnboardingImportMock(): void {
  batches = batchFixtures();
  blobs.clear();
  created.clear();
  fileSeq = 100;
}
onMockReset(resetOnboardingImportMock);

/** Demos and e2e runs read PDFs with `ef_mock_oi_ai=on` (the feature starts off, like the deployment). */
function readerForcedOn(): boolean {
  return typeof document !== "undefined" && /(?:^|; )ef_mock_oi_ai=on/.test(document.cookie);
}

/** The kind of document a mock PDF "reads" as, from its name (the real reading looks at the pages). */
export function mockDocTypeOf(filename: string): string {
  if (/proforma|^pi[-_ .]/i.test(filename)) return "proforma_invoice";
  if (/packing|^pl[-_ .]/i.test(filename)) return "packing_list";
  if (/quot/i.test(filename)) return "quotation";
  if (/certificate[-_ ]?of[-_ ]?origin|^coo[-_ .]/i.test(filename)) return "certificate_of_origin";
  return "commercial_invoice";
}

const noCounts = (): ProposalCounts => ({ proposed: 0, created: 0, linked: 0, rejected: 0 });

function find(id: string): MockBatch {
  const b = batches.find((x) => x.id === id);
  if (!b) throw problem(404, "This import wasn't found.", { code: "onboarding_import_not_found" });
  return b;
}

/** The batch as the server reads it: counts, proposals and the AI switch all derive from the files. */
function read(b: MockBatch): OnboardingImport {
  const files = b.files.map((f) => f.file);
  const count = (s: OnboardingFile["status"]) => files.filter((f) => f.status === s).length;
  const feature = mockAiFeatures().features.find((f) => f.key === "onboarding_import");
  const reading_on = readerForcedOn() || !!feature?.enabled;
  // Like the backend: only kinds that have something to review are listed.
  const byKind: Partial<Record<(typeof PROPOSAL_KINDS)[number], ProposalCounts>> = {};
  for (const f of b.files) {
    if (f.file.status !== "read") continue;
    for (const [k, n] of Object.entries(f.kinds)) {
      if (!n) continue;
      const key = k as (typeof PROPOSAL_KINDS)[number];
      byKind[key] = { ...noCounts(), ...byKind[key], proposed: (byKind[key]?.proposed ?? 0) + n };
    }
  }
  const proposed = Object.values(byKind).reduce((sum, c) => sum + (c?.proposed ?? 0), 0);
  return {
    id: b.id,
    name: b.name,
    status: b.status,
    reading: count("queued") + count("reading") > 0,
    files: { queued: count("queued"), reading: count("reading"), read: count("read"), needs_manual: count("needs_manual"), failed: count("failed"), total: files.length },
    proposals: { ...noCounts(), proposed },
    proposals_by_kind: byKind as OnboardingImport["proposals_by_kind"],
    home_country: "IN",
    budget_usd: "5.0000",
    cost_usd: "0.0000",
    ai: { enabled: reading_on, reason: reading_on ? "on" : (feature?.reason ?? "feature_off_for_deployment") },
    summary: {},
    created_at: b.created_at,
    created_by: null,
    closed_at: b.closed_at,
    last_consolidated_at: null,
    version: b.version,
  };
}

/** One poll's worth of reading: queued files start, files being read finish. */
function advance(b: MockBatch): void {
  const ai = read(b).ai.enabled;
  // Several reads can complete within one millisecond. Keep their completion order
  // deterministic so equal proposal counts select the last file actually read.
  let lastRead = Math.max(0, ...b.files.map(({ file }) => file.read_at ? Date.parse(file.read_at) : 0));
  b.files = b.files.map((s) => {
    const f = s.file;
    if (f.status === "queued") return { ...s, file: { ...f, status: "reading" } };
    if (f.status !== "reading") return s;
    lastRead = Math.max(lastRead + 1, Date.parse(nowIso()));
    const done = { read_at: new Date(lastRead).toISOString() };
    if (f.source_kind === "spreadsheet") {
      if (/unclear/i.test(f.filename)) return { ...s, file: { ...f, ...done, status: "needs_manual", reason: "spreadsheet_kind_unclear", message: REASON_MESSAGES.spreadsheet_kind_unclear } };
      return { ...s, file: { ...f, ...done, status: "read", import_id: UNFINISHED_IMPORT_ID } };
    }
    if (f.source_kind === "tally_xml") {
      const total = Object.values(s.kinds).reduce((a, n) => a + (n ?? 0), 0);
      return { ...s, file: { ...f, ...done, status: "read", doc_type: "tally_masters", proposals_count: total } };
    }
    if (!ai) return { ...s, file: { ...f, ...done, status: "needs_manual", reason: "ai_off", message: REASON_MESSAGES.ai_off } };
    const total = Object.values(s.kinds).reduce((a, n) => a + (n ?? 0), 0);
    const doc_type = mockDocTypeOf(f.filename);
    return { ...s, file: { ...f, ...done, status: "read", doc_type, page_count: f.page_count ?? 1, proposals_count: total || 1, facts: { doc_type, currency: "USD", incoterm: "FOB" } } };
  });
}

function newFile(b: MockBatch, f: File): { state?: MockFileState; skipped?: { filename: string; reason: FileReason; message: string } } {
  const kind = sourceKindOf(f.name);
  if (f.size === 0) return { skipped: { filename: f.name, reason: "empty", message: REASON_MESSAGES.empty } };
  const twin = b.files.find((s) => s.file.filename === f.name && s.file.size_bytes === f.size);
  if (twin) return { state: twin };
  fileSeq += 1;
  const base = mockFile(b.id, fileSeq, f.name, { id: mockUuid(), size_bytes: f.size, source_kind: kind, mime_type: f.type || mimeOf(kind, f.name), created_at: nowIso() });
  const fail = (reason: FileReason): MockFileState => ({ file: { ...base, status: "failed", reason, message: REASON_MESSAGES[reason], read_at: nowIso() }, kinds: {}, stored: false });
  if (f.size > MAX_FILE_BYTES) return { state: fail("too_large") };
  if (/eicar|virus/i.test(f.name)) return { state: fail("virus_found") };
  if (kind === "unsupported") return { state: fail("unsupported_type") };
  const kinds = kind === "tally_xml" ? { party: 6, product: 3 } : kind === "spreadsheet" ? {} : { party: 1, product: 1 };
  blobs.set(base.id, f);
  return { state: { file: base, kinds, stored: true } };
}

export const onboardingImportMock = {
  list: (query?: { cursor?: string | null; limit?: number | null }) => {
    requirePermission("master:write");
    const rows = [...batches].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(read);
    return respond(mockPage(rows, { cursor: query?.cursor, limit: query?.limit ?? undefined }));
  },
  get: (id: string) => {
    requirePermission("master:write");
    return respond(read(find(id)));
  },
  create: (name: string | null | undefined, key?: string | false) => {
    requirePermission("master:write");
    const known = typeof key === "string" ? created.get(key) : undefined;
    if (known) return respond(read(find(known)));
    const b: MockBatch = { id: mockUuid(), name: name?.trim() || null, status: "open", created_at: nowIso(), closed_at: null, version: 1, files: [] };
    batches = [b, ...batches];
    if (typeof key === "string") created.set(key, b.id);
    return respond(read(b));
  },
  /** The batch's file rows as they are now, without advancing the reading (what the candidates are picked from). */
  currentFiles: (id: string) => {
    requirePermission("master:write");
    return find(id).files.map((s) => s.file);
  },
  /** Advances reading: every call is one poll. */
  files: (id: string, query?: { status?: string | null; cursor?: string | null; limit?: number | null }) => {
    requirePermission("master:write");
    const b = find(id);
    advance(b);
    const rows = b.files.map((s) => s.file).filter((f) => !query?.status || f.status === query.status);
    return respond(mockPage(rows, { cursor: query?.cursor, limit: query?.limit ?? 200 }));
  },
  upload: (id: string, form: FormData | undefined) => {
    requirePermission("master:write");
    const b = find(id);
    const files = (form?.getAll("files") ?? []).filter((x): x is File => x instanceof Blob);
    // The backend's order: closed, no files, too many in one request, only empty files, too many in the batch.
    if (b.status === "closed") throw problem(409, "This import is finished. Start a new one to add more files.", { code: "onboarding_import_closed" });
    if (!files.length) throw problem(422, "Choose at least one file to upload.", { code: "no_files" });
    if (files.length > FILES_PER_REQUEST) throw problem(422, `Upload at most ${FILES_PER_REQUEST} files at a time.`, { code: "onboarding_import_too_many_files_in_request", details: { limit: FILES_PER_REQUEST } });
    if (files.every((f) => f.size === 0)) {
      const names = files.map((f) => f.name);
      throw problem(422, `These files are empty: ${names.join(", ")}.`, { code: "empty_file", details: { filenames: names } });
    }
    if (b.files.length + files.filter((f) => f.size > 0).length > MAX_FILES_PER_BATCH) throw problem(422, `An import takes at most ${MAX_FILES_PER_BATCH} files.`, { code: "onboarding_import_too_many_files", details: { limit: MAX_FILES_PER_BATCH } });
    const items: OnboardingFile[] = [];
    const skipped: { filename: string; reason: FileReason; message: string }[] = [];
    for (const f of files) {
      const r = newFile(b, f);
      if (r.skipped) skipped.push(r.skipped);
      if (r.state) {
        if (!b.files.includes(r.state)) b.files = [...b.files, r.state];
        items.push(r.state.file);
      }
    }
    return respond({ items, skipped });
  },
  close: (id: string, ifMatch: string | undefined) => {
    requirePermission("master:write");
    const b = find(id);
    // The backend's order: closed, still reading, then the version.
    if (b.status === "closed") throw problem(409, "This import is finished.", { code: "onboarding_import_closed" });
    if (read(b).reading) throw problem(409, "Some files are still being read. Finish when reading is done.", { code: "onboarding_import_reading" });
    checkIfMatch(b.version, ifMatch);
    b.status = "closed";
    b.closed_at = nowIso();
    b.version += 1;
    return respond(read(b));
  },
};

/** The file's bytes, or the 404 the server gives for a file it didn't keep. */
export async function mockOnboardingFileContent(importId: string, fileId: string): Promise<Blob> {
  requirePermission("master:write");
  const s = find(importId).files.find((x) => x.file.id === fileId);
  if (!s) throw problem(404, "This file wasn't found.", { code: "file_not_found" });
  if (!s.stored) throw problem(404, "This file wasn't kept.", { code: "file_not_stored" });
  return blobs.get(fileId) ?? new Blob([`Synthetic copy of ${s.file.filename}`], { type: s.file.mime_type });
}

export function registerOnboardingImportMockOps(): void {
  defineMockOp("list_onboarding_imports", ({ query }) => onboardingImportMock.list(query));
  defineMockOp("create_onboarding_import", ({ body, idempotencyKey }) => onboardingImportMock.create(body?.name, idempotencyKey));
  defineMockOp("get_onboarding_import", ({ path }) => onboardingImportMock.get(path!.onboarding_import_id));
  defineMockOp("list_onboarding_files", ({ path, query }) => onboardingImportMock.files(path!.onboarding_import_id, query));
  defineMockOp("upload_onboarding_files", ({ path, form }) => onboardingImportMock.upload(path!.onboarding_import_id, form) as Promise<OpResult<"upload_onboarding_files">>);
  defineMockOp("close_onboarding_import", ({ path, ifMatch }) => onboardingImportMock.close(path!.onboarding_import_id, ifMatch));
}
registerOnboardingImportMockOps();
