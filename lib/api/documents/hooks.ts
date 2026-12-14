"use client";

/**
 * TanStack Query hooks for Group I (documents and templates). Screens use only these. Writes to versioned records
 * take the version the person loaded (sent as If-Match); creates keep one Idempotency-Key per logical create until it
 * succeeds. Edits apply optimistically and roll back on error (the screen shows the toast or the conflict dialog).
 */
import { useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { etagFor } from "@/lib/api/core/etag";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { DEFAULT_PAGE_SIZE, useCursorList } from "@/lib/api/core/pagination";
import { documentsApi } from "./adapter";
import { documentsKeys } from "./keys";
import { documentEtag } from "./logic/guards";
import { outOfDateMap } from "./logic/staleness"; // #229 out-of-date
import { replaceField } from "./logic/fields";
import { apply as applyOverrides, OverrideError } from "./logic/overrides";
import { applyUpdate } from "./logic/requirements";
import { renumber } from "./logic/sets";
import type {
  ComposeDocType,
  CourierDispatch,
  CourierDispatchCreate,
  CourierDispatchUpdate,
  Discrepancy,
  DiscrepancyFilters,
  DiscrepancyPage,
  DocumentData,
  DocumentDataUpdate,
  DocumentDetail,
  DocumentField,
  DocumentFields,
  DocumentFilters,
  DocumentPage,
  DocumentRead,
  DocumentReview,
  DocumentSet,
  DocumentSetCreate,
  DocumentSetSend,
  DocumentSetUpdate,
  DocumentTemplate,
  DocumentTemplateCreate,
  DocumentTemplatePage,
  DocumentTemplateUpdate,
  DocumentUpdate,
  ExportFormat,
  FieldCorrection,
  GenerateRequest,
  GeneratedDocumentPage,
  GeneratedFilters,
  ReissueRequest,
  Json,
  RequirementCreate,
  RequirementUpdate,
  ShipmentRequirements,
  TemplatePreviewRequest,
  TemplateVariant,
  TemplateVariantCreate,
  TemplateVariantUpdate,
  ThresholdSet,
  CalibrationRequest,
  UploadDocumentInput,
  CorrectionRequestCreate,
  CheckRunRequest,
} from "./types";

/* ---------------- cache helpers ---------------- */

type Snapshot = [QueryKey, unknown][];

async function snapshot(qc: QueryClient, ...keys: readonly (readonly unknown[])[]): Promise<Snapshot> {
  await Promise.all(keys.map((queryKey) => qc.cancelQueries({ queryKey })));
  return keys.flatMap((queryKey) => qc.getQueriesData({ queryKey }));
}

function rollback(qc: QueryClient, snap: Snapshot | undefined) {
  snap?.forEach(([key, data]) => qc.setQueryData(key, data));
}

const invalidate = (qc: QueryClient, ...keys: readonly (readonly unknown[])[]) => Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));

/** Apply `fn` to every item of every cached cursor list under `key`; return null to drop it. */
export function patchPages<T extends { id: string }>(qc: QueryClient, key: readonly unknown[], fn: (item: T) => T | null): void {
  qc.setQueriesData<InfiniteData<{ items: T[]; next_cursor?: string | null }>>({ queryKey: key }, (data) =>
    data?.pages ? { ...data, pages: data.pages.map((pg) => ({ ...pg, items: pg.items.map(fn).filter((x): x is T => x !== null) })) } : data,
  );
}

const STATIC = 10 * 60_000;

/* ---------------- catalogues ---------------- */

/** DOC-02 / DOC-03: document types (names, categories, what we generate, expected fields). */
export function useDocumentTypes() {
  return useQuery({ queryKey: documentsKeys.types, queryFn: ({ signal }) => documentsApi.documentTypes({ signal }), staleTime: STATIC });
}

/** DOC-02 / DOC-05: the canonical fields a document can carry (labels, groups, data types). */
export function useCanonicalFields() {
  return useQuery({ queryKey: documentsKeys.canonicalFields, queryFn: ({ signal }) => documentsApi.canonicalFields({ signal }), staleTime: STATIC });
}

/* ---------------- documents (DOC-01, DOC-02, DOC-05) ---------------- */

/** DOC-01: the cursor-paginated list (`items`, `loadMore()`, `hasMore`). */
export function useDocuments(filters: DocumentFilters = {}, options: { limit?: number; enabled?: boolean } = {}) {
  const limit = options.limit ?? DEFAULT_PAGE_SIZE;
  return useCursorList<DocumentRead, DocumentPage>({
    queryKey: documentsKeys.list(filters, limit),
    fetchPage: (cursor, signal) => documentsApi.list(filters, { cursor, limit, signal }),
    enabled: options.enabled,
  });
}

/** DOC-05: the document with its page images and every version of its lineage. */
export function useDocument(id: string | null | undefined) {
  return useQuery({
    queryKey: documentsKeys.detail(id ?? ""),
    queryFn: ({ signal }) => documentsApi.get(id as string, { signal }),
    enabled: !!id,
    // The image URLs expire after five minutes. Refresh only the active document.
    refetchOnMount: "always",
    refetchInterval: ({ state }) => {
      if (state.data?.render_status === "pending" || state.data?.render_status === "rendering") return state.dataUpdateCount < 15 ? 3_000 : false;
      return state.data?.pages.length && getApiMode() === "http" ? 4 * 60_000 : false;
    },
  });
}

/** DOC-02: upload (multipart). "Upload another" reuses the hook (the key resets after each success). */
export function useUploadDocument() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (input: UploadDocumentInput) => documentsApi.upload(input, { idempotencyKey: idem.key() }),
    onSuccess: (doc) => {
      idem.reset();
      return invalidate(qc, documentsKeys.lists(), ...(doc.supersedes_id ? [documentsKeys.detail(doc.supersedes_id)] : []), ...(doc.shipment_id ? [documentsKeys.requirements(doc.shipment_id)] : []));
    },
  });
}

/** DOC-02 / DOC-05 metadata edit. Pass the document as loaded (its `row_version` is the If-Match). */
export function useUpdateDocument(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, doc }: { body: DocumentUpdate; doc: Pick<DocumentRead, "row_version"> }) => documentsApi.update(id, body, { ifMatch: documentEtag(doc) }),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, documentsKeys.detail(id), documentsKeys.lists());
      qc.setQueryData<DocumentDetail>(documentsKeys.detail(id), (d) => (d ? { ...d, ...(body as Partial<DocumentDetail>) } : d));
      patchPages<DocumentRead>(qc, documentsKeys.lists(), (d) => (d.id === id ? { ...d, ...(body as Partial<DocumentRead>) } : d));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (doc) => {
      qc.setQueryData<DocumentDetail>(documentsKeys.detail(id), (d) => (d ? { ...d, ...doc } : d));
    },
    onSettled: () => invalidate(qc, documentsKeys.lists(), documentsKeys.detail(id)),
  });
}

/** DOC-05 archive (every version). A 409 `has_dependents` lists the waiting message; the dialog shows it. */
export function useArchiveDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => documentsApi.archive(id),
    onMutate: async (id) => {
      const snap = await snapshot(qc, documentsKeys.lists());
      patchPages<DocumentRead>(qc, documentsKeys.lists(), (d) => (d.id === id ? null : d));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: (_d, _e, id) => invalidate(qc, documentsKeys.lists(), documentsKeys.detail(id), documentsKeys.generated.all),
  });
}

/** DOC-05: approve, or send back with a reason. The shipment's required documents follow. */
export function useReviewDocument(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DocumentReview) => documentsApi.review(id, body),
    onMutate: async (body) => {
      const snap = await snapshot(qc, documentsKeys.detail(id), documentsKeys.lists());
      const status = body.decision === "approve" ? "approved" : "rejected";
      qc.setQueryData<DocumentDetail>(documentsKeys.detail(id), (d) => (d ? { ...d, status } : d));
      patchPages<DocumentRead>(qc, documentsKeys.lists(), (d) => (d.id === id ? { ...d, status } : d));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (doc) => (doc.shipment_id ? invalidate(qc, documentsKeys.requirements(doc.shipment_id)) : undefined),
    onSettled: () => invalidate(qc, documentsKeys.detail(id), documentsKeys.lists()),
  });
}

/** DOC-01 / DOC-05 download: a short-lived URL, fetched when the person clicks. */
export function useDownloadDocument() {
  return useMutation({ mutationFn: (id: string) => documentsApi.download(id) });
}

/** DOC-05 "Prepare pages again" when rendering failed. */
export function useRenderDocument(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => documentsApi.render(id), onSuccess: () => invalidate(qc, documentsKeys.detail(id)) });
}

/* ---------------- fields and AI reading (DOC-05, DOC-13) ---------------- */

export function useDocumentFields(id: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.part(id ?? "", "fields"), queryFn: ({ signal }) => documentsApi.fields(id as string, { signal }), enabled: !!id });
}

/** Correct a value (or type one the AI didn't find). Optimistic: the field shows the new value and "Corrected" at once. */
export function useCorrectField(id: string) {
  const qc = useQueryClient();
  const key = documentsKeys.part(id, "fields");
  return useMutation({
    mutationFn: ({ field, value, reason }: { field: Pick<DocumentField, "key" | "row_index"> & Partial<Pick<DocumentField, "version">>; value: string | null; reason?: string | null }) =>
      documentsApi.correctField(id, field.key, field.row_index ?? null, { value, reason: reason ?? null } as FieldCorrection, { ifMatch: field.version ? etagFor(field.version) : undefined }),
    onMutate: async ({ field, value }) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<DocumentFields>(key, (d) => {
        if (!d) return d;
        const existing = d.groups.flatMap((g) => g.fields).find((f) => f.key === field.key && (f.row_index ?? null) === (field.row_index ?? null));
        return existing ? replaceField(d, { ...existing, value, normalized: value, status: value === existing.value ? existing.status : "corrected" }) : d;
      });
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (f) => qc.setQueryData<DocumentFields>(key, (d) => (d ? replaceField(d, f) : d)),
    onSettled: () => invalidate(qc, key, documentsKeys.part(id, "extraction")),
  });
}

/** Confirm what the AI read. Optimistic (J/K/Enter runs faster than a round trip). */
export function useConfirmField(id: string) {
  const qc = useQueryClient();
  const key = documentsKeys.part(id, "fields");
  return useMutation({
    mutationFn: (field: Pick<DocumentField, "key" | "row_index" | "version">) => documentsApi.confirmField(id, field.key, field.row_index ?? null, { ifMatch: etagFor(field.version) }),
    onMutate: async (field) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<DocumentFields>(key, (d) => {
        if (!d) return d;
        const existing = d.groups.flatMap((g) => g.fields).find((f) => f.key === field.key && (f.row_index ?? null) === (field.row_index ?? null));
        return existing ? replaceField(d, { ...existing, status: existing.status === "corrected" ? "corrected" : "confirmed" }) : d;
      });
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (f) => qc.setQueryData<DocumentFields>(key, (d) => (d ? replaceField(d, f) : d)),
  });
}

const READING = new Set(["queued", "running"]);

/** DOC-13: the latest AI reading; polls every 1.5 s while queued or running, then refreshes the fields. */
export function useExtraction(id: string | null | undefined, options: { enabled?: boolean } = {}) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: documentsKeys.part(id ?? "", "extraction"),
    queryFn: async ({ signal }) => {
      const run = await documentsApi.extraction(id as string, { signal });
      const prev = qc.getQueryData<{ status: string }>(documentsKeys.part(id as string, "extraction"));
      // Exact keys: the extraction query itself lives under the detail prefix, so a prefix refetch would loop.
      if (prev && READING.has(prev.status) && !READING.has(run.status)) {
        void qc.invalidateQueries({ queryKey: documentsKeys.part(id as string, "fields") });
        void qc.invalidateQueries({ queryKey: documentsKeys.detail(id as string), exact: true });
      }
      return run;
    },
    enabled: !!id && options.enabled !== false,
    refetchInterval: (q) => (q.state.data && READING.has(q.state.data.status) ? 1_500 : false),
    retry: false,
  });
}

/** DOC-13 "Read again" (fields a person confirmed are kept). Needs Document reading switched on. */
export function useExtractDocument(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => documentsApi.extract(id), onSuccess: (run) => qc.setQueryData(documentsKeys.part(id, "extraction"), run) });
}

export function useThresholds() {
  return useQuery({ queryKey: documentsKeys.thresholds, queryFn: ({ signal }) => documentsApi.thresholds({ signal }) });
}

export function useSetThreshold() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ fieldKey, body, version }: { fieldKey: string; body: ThresholdSet; version?: number }) => documentsApi.setThreshold(fieldKey, body, { ifMatch: version ? etagFor(version) : undefined }),
    onSuccess: () => invalidate(qc, documentsKeys.thresholds),
  });
}

export function useDeleteThreshold() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (fieldKey: string) => documentsApi.deleteThreshold(fieldKey), onSuccess: () => invalidate(qc, documentsKeys.thresholds) });
}

export function useCalibrateThresholds() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (body: CalibrationRequest) => documentsApi.calibrateThresholds(body), onSuccess: () => invalidate(qc, documentsKeys.thresholds) });
}

/* ---------------- generated documents (DOC-03, DOC-04, DOC-06, DOC-07, DOC-08) ---------------- */

/** DOC-03: draft a document from master data. It's proposed for finalising (an approval), never sent. */
export function useGenerateDocument() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: GenerateRequest) => documentsApi.generate(body, { idempotencyKey: idem.key() }),
    onSuccess: (gen) => {
      idem.reset();
      return invalidate(qc, documentsKeys.lists(), documentsKeys.generated.all, documentsKeys.approvals, ...(gen.shipment_id ? [documentsKeys.requirements(gen.shipment_id)] : []));
    },
  });
}

/**
 * DOC-03 / DOC-04 / QUO-04 / PI-02 / PO-03: the HTML a generation would produce (nothing stored). Keeps the last
 * preview on screen while the next one loads; pass a debounced request.
 */
export function useDocumentPreview(req: GenerateRequest | null, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: documentsKeys.preview(req ?? ({} as GenerateRequest)),
    queryFn: ({ signal }) => documentsApi.preview(req as GenerateRequest, { signal }),
    enabled: !!req && options.enabled !== false,
    placeholderData: (prev) => prev,
    staleTime: 30_000,
  });
}

export function useGeneratedDocuments(filters: GeneratedFilters = {}, options: { limit?: number; enabled?: boolean } = {}) {
  const limit = options.limit ?? DEFAULT_PAGE_SIZE;
  return useCursorList<GeneratedDocumentPage["items"][number], GeneratedDocumentPage>({
    queryKey: [...documentsKeys.generated.list(filters), limit],
    fetchPage: (cursor, signal) => documentsApi.generatedList(filters, { cursor, limit, signal }),
    enabled: options.enabled,
  });
}

export function useGeneratedDocument(id: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.generated.detail(id ?? ""), queryFn: ({ signal }) => documentsApi.generated(id as string, { signal }), enabled: !!id });
}

export function useGeneratedHtml(id: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.generated.html(id ?? ""), queryFn: ({ signal }) => documentsApi.generatedHtml(id as string, { signal }), enabled: !!id });
}

// #229 out-of-date start
/**
 * The out-of-date issued documents (optionally of one shipment) as a map by document id: one extra query beside the
 * list, never blocking it. Pages through the filtered list (it is short). Flags are eventually consistent (~1.5 min).
 */
export function useOutOfDateDocuments(shipmentId?: string | null, options: { enabled?: boolean } = {}) {
  const filters: GeneratedFilters = { shipment_id: shipmentId ?? null, out_of_date: true };
  return useQuery({
    queryKey: [...documentsKeys.generated.list(filters), "out-of-date-map"],
    queryFn: async ({ signal }) => {
      const items: GeneratedDocumentPage["items"] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 20; i++) {
        const page: GeneratedDocumentPage = await documentsApi.generatedList(filters, { cursor, limit: 200, signal });
        items.push(...page.items);
        cursor = page.next_cursor ?? null;
        if (!cursor) break;
      }
      return items;
    },
    select: outOfDateMap,
    enabled: options.enabled,
  });
}

/** Reissue an issued document from today's data: a new proposed version in the same lineage (If-Match = its version). */
export function useReissueDocument() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, version, body }: { id: string; version: number; body?: ReissueRequest }) => documentsApi.reissue(id, body ?? {}, { ifMatch: etagFor(version), idempotencyKey: idem.key() }),
    onSuccess: (res) => {
      idem.reset();
      const gen = res.generated_document;
      return invalidate(qc, documentsKeys.lists(), documentsKeys.generated.all, documentsKeys.approvals, documentsKeys.sets.all, ...(gen.shipment_id ? [documentsKeys.requirements(gen.shipment_id)] : []));
    },
  });
}
// #229 out-of-date end

/** Word/Excel copy of an invoice, packing list or proforma (a file, fetched on click). */
export function useExportGenerated() {
  return useMutation({ mutationFn: ({ id, format }: { id: string; format: ExportFormat }) => documentsApi.exportGenerated(id, format) });
}

/** DOC-04: the data behind a generated document, the person's changes over master data, and its findings. */
export function useDocumentData(id: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.part(id ?? "", "data"), queryFn: ({ signal }) => documentsApi.data(id as string, { signal }), enabled: !!id });
}

/**
 * DOC-04 save. Optimistic: the data (and so the preview) shows the change at once; findings refresh from the
 * server's re-check. `version` is the data version the person loaded.
 */
export function useUpdateDocumentData(id: string) {
  const qc = useQueryClient();
  const key = documentsKeys.part(id, "data");
  return useMutation({
    mutationFn: ({ body, version }: { body: DocumentDataUpdate; version: number }) => documentsApi.updateData(id, body, { ifMatch: etagFor(version) }),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<DocumentData>(key, (d) => {
        if (!d) return d;
        try {
          const data = applyOverrides(d.base as Record<string, Json>, body.overrides as Record<string, Json>);
          return { ...d, data: data as DocumentData["data"] };
        } catch (e) {
          if (e instanceof OverrideError) return d;
          throw e;
        }
      });
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (data) => {
      qc.setQueryData(key, data);
      return invalidate(qc, documentsKeys.detail(id), documentsKeys.generated.all, documentsKeys.lists());
    },
  });
}

/** DOC-06: lock the document. Refused (409) while a blocking finding is open. */
export function useFinalizeDocument(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => documentsApi.finalize(id),
    onSuccess: (res) => {
      qc.setQueryData<DocumentDetail>(documentsKeys.detail(id), (d) => (d ? { ...d, ...res.document } : d));
      return invalidate(qc, documentsKeys.detail(id), documentsKeys.lists(), documentsKeys.generated.all, documentsKeys.approvals, documentsKeys.sets.all, ...(res.document.shipment_id ? [documentsKeys.requirements(res.document.shipment_id)] : []));
    },
  });
}

/** DOC-07: a new version of a finalised generated document (same number); the old one stays read-only. */
export function useReviseDocument(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (reason: string) => documentsApi.revise(id, reason, { idempotencyKey: idem.key() }),
    onSuccess: (rev) => {
      idem.reset();
      return invalidate(qc, documentsKeys.detail(id), documentsKeys.detail(rev.document.id), documentsKeys.lists(), documentsKeys.generated.all, documentsKeys.approvals);
    },
  });
}

/** DOC-08: every version, with who, when, why and the generated status. */
export function useDocumentVersions(id: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.part(id ?? "", "versions"), queryFn: ({ signal }) => documentsApi.versions(id as string, { signal }), enabled: !!id });
}

/** DOC-08: field-level diff against another version (default: the one it replaced). */
export function useDocumentDiff(id: string | null | undefined, against?: string | null) {
  return useQuery({
    queryKey: documentsKeys.part(id ?? "", "diff", { against: against ?? null }),
    queryFn: ({ signal }) => documentsApi.diff(id as string, against ?? null, { signal }),
    enabled: !!id,
    retry: false,
  });
}

/* ---------------- document check (DOC-09, DOC-13) ---------------- */

export function useDiscrepancies(filters: DiscrepancyFilters = {}, options: { limit?: number; enabled?: boolean } = {}) {
  const limit = options.limit ?? DEFAULT_PAGE_SIZE;
  return useCursorList<Discrepancy, DiscrepancyPage>({
    queryKey: [...documentsKeys.check.list(filters), limit],
    fetchPage: (cursor, signal) => documentsApi.discrepancies(filters, { cursor, limit, signal }),
    enabled: options.enabled,
  });
}

export function useDiscrepancy(id: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.check.discrepancy(id ?? ""), queryFn: ({ signal }) => documentsApi.discrepancy(id as string, { signal }), enabled: !!id });
}

function afterCheck(qc: QueryClient, shipmentId: string) {
  return invalidate(qc, documentsKeys.check.discrepancies, documentsKeys.check.consistency(shipmentId), documentsKeys.requirements(shipmentId), documentsKeys.generated.all, ["check-runs"]);
}

/** Run the document check on a shipment by hand (deterministic; works with AI off). */
export function useRunShipmentCheck(shipmentId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => documentsApi.runShipmentCheck(shipmentId), onSuccess: () => afterCheck(qc, shipmentId) });
}

export function useCreateCheckRun() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (body: CheckRunRequest) => documentsApi.createCheckRun(body), onSuccess: (run) => afterCheck(qc, run.shipment_id) });
}

export function useCheckRun(id: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.check.run(id ?? ""), queryFn: ({ signal }) => documentsApi.checkRun(id as string, { signal }), enabled: !!id });
}

/** Accept or dismiss one discrepancy. Optimistic in every cached list. */
export function useDecideDiscrepancy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, decision, note }: { id: string; decision: "accept" | "dismiss"; note?: string | null }) => (decision === "accept" ? documentsApi.acceptDiscrepancy(id, note) : documentsApi.dismissDiscrepancy(id, note)),
    onMutate: async ({ id, decision, note }) => {
      const snap = await snapshot(qc, documentsKeys.check.discrepancies);
      const status = decision === "accept" ? "accepted" : "dismissed";
      patchPages<Discrepancy>(qc, documentsKeys.check.discrepancies, (d) => (d.id === id ? { ...d, status, resolution_note: note ?? null } : d));
      qc.setQueryData<Discrepancy>(documentsKeys.check.discrepancy(id), (d) => (d ? { ...d, status, resolution_note: note ?? null } : d));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (d) => afterCheck(qc, d.shipment_id),
  });
}

/** Draft a correction request: it waits in Approvals (never sent directly). */
export function useRequestCorrection() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CorrectionRequestCreate }) => documentsApi.requestCorrection(id, body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return invalidate(qc, documentsKeys.approvals);
    },
  });
}

/** DOC-13: the check with its AI review (name/address analysis, correction drafts into Approvals). */
export function useAiCheckShipment(shipmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => documentsApi.aiCheckShipment(shipmentId),
    onSuccess: () => Promise.all([afterCheck(qc, shipmentId), invalidate(qc, documentsKeys.approvals)]),
  });
}

/** DOC-09: the field-by-field matrix across the shipment's documents. */
export function useConsistency(shipmentId: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.check.consistency(shipmentId ?? ""), queryFn: ({ signal }) => documentsApi.consistency(shipmentId as string, { signal }), enabled: !!shipmentId });
}

/* ---------------- required documents (DOC-12) ---------------- */

export function useShipmentRequirements(shipmentId: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.requirements(shipmentId ?? ""), queryFn: ({ signal }) => documentsApi.requirements(shipmentId as string, { signal }), enabled: !!shipmentId });
}

function useRequirementWrite<V>(shipmentId: string, fn: (v: V, opts: { idempotencyKey?: string }) => Promise<ShipmentRequirements>, optimistic?: (r: ShipmentRequirements, v: V) => ShipmentRequirements) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  const key = documentsKeys.requirements(shipmentId);
  return useMutation({
    mutationFn: (v: V) => fn(v, { idempotencyKey: idem.key() }),
    onMutate: async (v) => {
      const snap = await snapshot(qc, key);
      if (optimistic) qc.setQueryData<ShipmentRequirements>(key, (r) => (r ? optimistic(r, v) : r));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (r) => {
      idem.reset();
      qc.setQueryData(key, r);
    },
  });
}

export function useAddRequirement(shipmentId: string) {
  return useRequirementWrite<RequirementCreate>(shipmentId, (body, o) => documentsApi.addRequirement(shipmentId, body, o));
}

/** Owner, due date, note (any requirement); name, level, stage, provider (only those a person added). Optimistic. */
export function useUpdateRequirement(shipmentId: string) {
  return useRequirementWrite<{ code: string; body: RequirementUpdate }>(
    shipmentId,
    ({ code, body }) => documentsApi.updateRequirement(shipmentId, code, body),
    (r, { code, body }) => ({ ...r, documents: r.documents.map((d) => (d.document_type_code === code ? applyUpdate(d, body) : d)) }),
  );
}

export function useWaiveRequirement(shipmentId: string) {
  return useRequirementWrite<{ code: string; reason: string }>(
    shipmentId,
    ({ code, reason }) => documentsApi.waiveRequirement(shipmentId, code, reason),
    (r, { code, reason }) => ({ ...r, documents: r.documents.map((d) => (d.document_type_code === code ? { ...d, status: "waived", waived_reason: reason } : d)) }),
  );
}

export function useUnwaiveRequirement(shipmentId: string) {
  return useRequirementWrite<string>(shipmentId, (code) => documentsApi.unwaiveRequirement(shipmentId, code));
}

export function useRefreshRequirements(shipmentId: string) {
  return useRequirementWrite<void>(shipmentId, () => documentsApi.refreshRequirements(shipmentId));
}

/* ---------------- templates and brand (TPL-01, TPL-02, TPL-03) ---------------- */

export function useTemplates(type: ComposeDocType | null = null, options: { limit?: number; enabled?: boolean } = {}) {
  const limit = options.limit ?? 100;
  return useCursorList<DocumentTemplate, DocumentTemplatePage>({
    queryKey: [...documentsKeys.templates.list(type), limit],
    fetchPage: (cursor, signal) => documentsApi.templates(type, { cursor, limit, signal }),
    enabled: options.enabled,
  });
}

export function useTemplate(id: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.templates.detail(id ?? ""), queryFn: ({ signal }) => documentsApi.template(id as string, { signal }), enabled: !!id });
}

export function useBuiltinTemplates(enabled = true) {
  return useQuery({ queryKey: documentsKeys.templates.builtin, enabled, queryFn: ({ signal }) => documentsApi.builtinTemplates({ signal }), staleTime: STATIC });
}

/** What each designer block can print (get_template_layout_schema): fetched once per session, it only changes with a release. */
export function useTemplateLayoutSchema() {
  return useQuery({ queryKey: documentsKeys.templateLayoutSchema, queryFn: ({ signal }) => documentsApi.templateLayoutSchema({ signal }), staleTime: Infinity });
}

export function useCreateTemplate() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: DocumentTemplateCreate) => documentsApi.createTemplate(body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return invalidate(qc, documentsKeys.templates.all);
    },
  });
}

/** TPL-02 save. Optimistic on the template; making it the default updates the others on refetch. */
export function useUpdateTemplate(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: DocumentTemplateUpdate; version: number }) => documentsApi.updateTemplate(id, body, { ifMatch: etagFor(version) }),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, documentsKeys.templates.detail(id));
      const clean = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null && v !== undefined));
      qc.setQueryData<DocumentTemplate>(documentsKeys.templates.detail(id), (t) => (t ? { ...t, ...clean } : t));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (t) => {
      qc.setQueryData(documentsKeys.templates.detail(id), t);
      return invalidate(qc, documentsKeys.templates.all);
    },
  });
}

export function useArchiveTemplate() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, version }: { id: string; version: number }) => documentsApi.archiveTemplate(id, { ifMatch: etagFor(version) }), onSuccess: () => invalidate(qc, documentsKeys.templates.all) });
}

export function useRestoreTemplate() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => documentsApi.restoreTemplate(id), onSuccess: () => invalidate(qc, documentsKeys.templates.all) });
}

/** TPL-02 live preview against sample data (a 422 carries the line of a broken template). Pass a debounced request. */
export function useTemplatePreview(req: TemplatePreviewRequest | null) {
  return useQuery({
    queryKey: documentsKeys.templates.preview(req),
    queryFn: ({ signal }) => documentsApi.previewTemplate(req as TemplatePreviewRequest, { signal }),
    enabled: !!req,
    placeholderData: (prev) => prev,
    retry: false,
  });
}

export function useBrand() {
  return useQuery({ queryKey: documentsKeys.templates.brand, queryFn: ({ signal }) => documentsApi.brand({ signal }) });
}

export function useUploadBrandImage(kind: "logo" | "letterhead") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => (kind === "logo" ? documentsApi.uploadLogo(file, file.name) : documentsApi.uploadLetterhead(file, file.name)),
    onSuccess: () => invalidate(qc, documentsKeys.templates.brand),
  });
}

/** TPL-03: per-buyer variants of a document type (wording, layout options, language). */
export function useTemplateVariants(type: ComposeDocType | null | undefined) {
  return useQuery({ queryKey: documentsKeys.templates.variants((type ?? "CI") as ComposeDocType), queryFn: ({ signal }) => documentsApi.variants(type as ComposeDocType, { signal }), enabled: !!type });
}

export function useCreateVariant(type: ComposeDocType) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: TemplateVariantCreate) => documentsApi.createVariant(type, body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return invalidate(qc, documentsKeys.templates.variants(type));
    },
  });
}

export function useUpdateVariant(type: ComposeDocType) {
  const qc = useQueryClient();
  const key = documentsKeys.templates.variants(type);
  return useMutation({
    mutationFn: ({ id, body, version }: { id: string; body: TemplateVariantUpdate; version: number }) => documentsApi.updateVariant(type, id, body, { ifMatch: etagFor(version) }),
    onMutate: async ({ id, body }) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<TemplateVariant[]>(key, (list) =>
        list?.map((v) => (v.id === id ? { ...v, ...(body.locale ? { locale: body.locale } : {}), options: { ...v.options, ...(body.options ?? {}) }, wording: { ...v.wording, ...Object.fromEntries(Object.entries(body.wording ?? {}).filter(([, x]) => x !== undefined)) } } : v)),
      );
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => invalidate(qc, key),
  });
}

export function useArchiveVariant(type: ComposeDocType) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, version }: { id: string; version: number }) => documentsApi.archiveVariant(type, id, { ifMatch: etagFor(version) }), onSuccess: () => invalidate(qc, documentsKeys.templates.variants(type)) });
}

/* ---------------- document sets (DOC-10) ---------------- */

export function useDocumentSets(shipmentId: string | null = null) {
  return useCursorList<DocumentSet>({ queryKey: documentsKeys.sets.list(shipmentId), fetchPage: (cursor, signal) => documentsApi.documentSets(shipmentId, { cursor, signal }) });
}

export function useDocumentSet(id: string | null | undefined) {
  return useQuery({
    queryKey: documentsKeys.sets.detail(id ?? ""),
    queryFn: ({ signal }) => documentsApi.documentSet(id as string, { signal }),
    enabled: !!id,
    refetchInterval: ({ state }) => state.dataUpdateCount < 15 && state.data?.items.some((item) => item.page_count == null) ? 3_000 : false,
  });
}

export function useCreateDocumentSet() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: DocumentSetCreate) => documentsApi.createDocumentSet(body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return invalidate(qc, documentsKeys.sets.all);
    },
  });
}

/** Save the set (reorder, originals/copies, recipient). Optimistic: the new order shows at once. */
export function useUpdateDocumentSet(id: string) {
  const qc = useQueryClient();
  const key = documentsKeys.sets.detail(id);
  return useMutation({
    mutationFn: ({ body, version }: { body: DocumentSetUpdate; version: number }) => documentsApi.updateDocumentSet(id, body, { ifMatch: etagFor(version) }),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<DocumentSet>(key, (s) => {
        if (!s) return s;
        const items = body.items
          ? renumber(body.items.map((it) => ({ ...(s.items.find((x) => x.document_id === it.document_id) ?? { document_id: it.document_id, document_type_code: "OTHER", doc_number: null, page_count: null, final: false, position: 0 }), originals: it.originals ?? 1, copies: it.copies ?? 0 })))
          : s.items;
        return { ...s, ...(body.name ? { name: body.name } : {}), ...(body.note !== undefined ? { note: body.note } : {}), items };
      });
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (s) => {
      qc.setQueryData(key, s);
      return invalidate(qc, documentsKeys.sets.all);
    },
  });
}

/** Merge into one PDF (If-Match). Run again after items change; 409 `set_has_drafts` lists the documents that aren't final. */
export function useMergeDocumentSet(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (version: number) => documentsApi.mergeDocumentSet(id, { ifMatch: etagFor(version) }),
    onSuccess: (s) => (qc.setQueryData(documentsKeys.sets.detail(id), s), invalidate(qc, documentsKeys.sets.all, documentsKeys.lists())),
  });
}

// set reissue start
/**
 * Redraft every out-of-date document of the set from today's data (If-Match = the set's version; one key per attempt).
 * All or nothing: on success the set comes back in draft with the new versions in the same positions.
 */
export function useReissueDocumentSet(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (version: number) => documentsApi.reissueDocumentSet(id, { ifMatch: etagFor(version), idempotencyKey: idem.key() }),
    onSuccess: (res) => {
      idem.reset();
      qc.setQueryData(documentsKeys.sets.detail(id), res.document_set);
      return invalidate(qc, documentsKeys.sets.all, documentsKeys.lists(), documentsKeys.generated.all, documentsKeys.approvals);
    },
  });
}
// set reissue end

/** Send the merged file; the backend answers with the outbound message (its status says what happened to it). */
export function useSendDocumentSet(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: DocumentSetSend) => documentsApi.sendDocumentSet(id, body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return invalidate(qc, documentsKeys.sets.all, documentsKeys.approvals);
    },
  });
}

export function useArchiveDocumentSet() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, version }: { id: string; version: number }) => documentsApi.archiveDocumentSet(id, { ifMatch: etagFor(version) }), onSuccess: () => invalidate(qc, documentsKeys.sets.all) });
}

/* ---------------- courier dispatches (DOC-11) ---------------- */

export function useCourierDispatches(shipmentId: string | null = null) {
  return useCursorList<CourierDispatch>({ queryKey: documentsKeys.dispatches.list(shipmentId), fetchPage: (cursor, signal) => documentsApi.dispatches(shipmentId, { cursor, signal }) });
}

export function useCourierDispatch(id: string | null | undefined) {
  return useQuery({ queryKey: documentsKeys.dispatches.detail(id ?? ""), queryFn: ({ signal }) => documentsApi.dispatch(id as string, { signal }), enabled: !!id });
}

export function useCreateDispatch() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CourierDispatchCreate) => documentsApi.createDispatch(body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return invalidate(qc, documentsKeys.dispatches.all);
    },
  });
}

/** Mark sent / delivered / returned, or fix details. Optimistic status. */
export function useUpdateDispatch(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: CourierDispatchUpdate; version: number }) => documentsApi.updateDispatch(id, body, { ifMatch: etagFor(version) }),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, documentsKeys.dispatches.all);
      patchPages<CourierDispatch>(qc, documentsKeys.dispatches.all, (d) => (d.id === id ? { ...d, ...(body.status ? { status: body.status } : {}) } : d));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => invalidate(qc, documentsKeys.dispatches.all),
  });
}

export function useArchiveDispatch() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, version }: { id: string; version: number }) => documentsApi.archiveDispatch(id, { ifMatch: etagFor(version) }), onSuccess: () => invalidate(qc, documentsKeys.dispatches.all) });
}
