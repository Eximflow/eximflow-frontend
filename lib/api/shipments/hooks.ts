"use client";

/**
 * TanStack Query hooks for shipments. Screens use only these.
 *
 * - Reads: one hook per view/tab; infinite lists return `{ items, hasMore, loadMore }` (pair with `<LoadMore>`).
 * - Writes to the shipment take the shipment's ETag; when the caller doesn't pass `ifMatch`, the hook uses the
 *   version of the shipment in the cache (so a stale tab still gets the 412 conflict dialog).
 * - Optimistic where a person expects an instant change (track moves, task ticks, line edits, waivers, the
 *   remembered layout): the cache changes at once and rolls back if the server refuses.
 * - Creates keep one Idempotency-Key per logical create until they succeed.
 */
import { isShipmentId } from "./shipment-key";
import { useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useCursorList } from "@/lib/api/core/pagination";
import type { ReadOpts } from "./api";
import { shipmentsApi } from "./client";
import { shipmentsKeys } from "./keys";
import { TRACK_STATE_LABELS } from "./logic/tracks";
import type {
  CommunicationLog,
  ExceptionKind,
  FreightCompareRequest,
  FreightQuote,
  FreightQuoteInput,
  FreightQuotePage,
  FreightQuoteRequestInput,
  InlandTripCreate,
  InlandTripUpdate,
  MilestoneRecordInput,
  MilestoneUpdateInput,
  RecoveryOptionKey,
  ShareLinkCreate,
  ShipmentCreateInput,
  ShipmentDetail,
  ShipmentDuplicateRequest,
  ShipmentFromOrder,
  ShipmentLine,
  ShipmentLineCreate,
  ShipmentLineUpdate,
  ShipmentList,
  ShipmentListQuery,
  ShipmentMergeRequest,
  ShipmentRequirements,
  ShipmentRow,
  ShipmentSplitRequest,
  ShipmentUpdate,
  Task,
  TaskCreateInput,
  TaskPage,
  TaskUpdate,
  Track,
  TrackChangePage,
  TrackingSubscribe,
  TransitionRequest,
  ViewPreference,
  ViewPreferenceInput,
} from "./types";

const enabledFor = (id: string | null | undefined, enabled = true) => enabled && !!id;

/** The If-Match for a shipment: the caller's, else the cached record's version. */
export function shipmentEtag(qc: QueryClient, id: string, ifMatch?: string): string | undefined {
  if (ifMatch) return ifMatch;
  const v = qc.getQueryData<ShipmentDetail>(shipmentsKeys.detail(id))?.version;
  return v === undefined ? undefined : etagFor(v);
}

type Snapshot = [QueryKey, unknown][];

async function snapshot(qc: QueryClient, keys: QueryKey[]): Promise<Snapshot> {
  await Promise.all(keys.map((k) => qc.cancelQueries({ queryKey: k })));
  return keys.flatMap((k) => qc.getQueriesData({ queryKey: k }));
}

function restore(qc: QueryClient, snap: Snapshot | undefined) {
  for (const [k, v] of snap ?? []) qc.setQueryData(k, v);
}

function invalidate(qc: QueryClient, keys: QueryKey[]) {
  return Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k })));
}

/* =============================== shipments =============================== */

/** SHP-01 list layout: cursor pages of rows (`items`, `loadMore`). */
export function useShipmentList(query: ShipmentListQuery, options: { enabled?: boolean; limit?: number } = {}) {
  const q = { ...query, group_by: "none" as const };
  return useCursorList<ShipmentRow, ShipmentList>({
    queryKey: shipmentsKeys.infinite(q),
    fetchPage: (cursor, signal) => shipmentsApi.list(q, { cursor, limit: options.limit, signal }),
    enabled: options.enabled,
  });
}

/** SHP-01 board / grouped list: one response with `groups` (counts and totals per group). */
export function useShipmentBoard(query: ShipmentListQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: shipmentsKeys.list(query),
    queryFn: ({ signal }) => shipmentsApi.list(query, { signal, limit: 200 }),
    placeholderData: (prev) => prev,
    enabled: options.enabled ?? true,
  });
}

export { isShipmentId };

/**
 * The shipment id for a route param: `/shipments/EXP-0418` (the reference, what people share) or
 * `/shipments/<uuid>` (subject links). References resolve once through `GET /lookup` and stay cached.
 * `notFound` is true when the reference matches no shipment.
 */
export function useShipmentKey(key: string): { id: string | null; isLoading: boolean; notFound: boolean; error: unknown } {
  const direct = isShipmentId(key);
  const ref = decodeURIComponent(key).trim().toUpperCase();
  const q = useQuery({
    queryKey: [...shipmentsKeys.all, "resolve", ref],
    queryFn: ({ signal }) => shipmentsApi.resolveRef(ref, { signal }),
    enabled: !direct && !!ref,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  if (direct) return { id: key, isLoading: false, notFound: false, error: null };
  return { id: q.data ?? null, isLoading: q.isLoading, notFound: q.isSuccess && !q.data, error: q.error };
}

export function useShipment(id: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: shipmentsKeys.detail(id ?? ""),
    queryFn: ({ signal }) => shipmentsApi.get(id!, { signal }),
    enabled: enabledFor(id, options.enabled),
    retry: (n, err) => (err as { status?: number }).status !== 404 && n < 1,
  });
}

export function useShipmentSummary(id: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.part(id ?? "", "summary"), queryFn: ({ signal }) => shipmentsApi.summary(id!, { signal }), enabled: enabledFor(id, options.enabled) });
}

/** SHP-03m status history (filter by track). */
export function useShipmentTrackChanges(id: string, tracks?: readonly Track[], options: { enabled?: boolean } = {}) {
  return useCursorList<TrackChangePage["items"][number], TrackChangePage>({
    queryKey: [...shipmentsKeys.trackChanges(id, tracks), "infinite"],
    fetchPage: (cursor, signal) => shipmentsApi.trackChanges(id, { track: tracks ? [...tracks] : undefined }, { cursor, signal }),
    enabled: enabledFor(id, options.enabled),
  });
}

export function useShipmentTimeline(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.part(id, "timeline"), queryFn: ({ signal }) => shipmentsApi.timeline(id, { signal }), enabled: enabledFor(id, options.enabled) });
}

export function useShipmentsGantt(from: string, to: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.gantt(from, to), queryFn: ({ signal }) => shipmentsApi.gantt(from, to, { signal }), placeholderData: (p) => p, enabled: options.enabled ?? true });
}

export function useShipmentsCalendar(week: string | null, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.calendar(week), queryFn: ({ signal }) => shipmentsApi.calendar(week, { signal }), placeholderData: (p) => p, enabled: options.enabled ?? true });
}

export function useShipmentsMap(options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.map(), queryFn: ({ signal }) => shipmentsApi.map({ signal }), enabled: options.enabled ?? true });
}

/** The remembered layout, grouping and filters of the shipments list (mine, else the team's, else default). */
export function useShipmentViewPreference() {
  return useQuery({ queryKey: shipmentsKeys.preference(), queryFn: ({ signal }) => shipmentsApi.viewPreference({ signal }), staleTime: Infinity });
}

export function useSaveShipmentViewPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ViewPreferenceInput) => shipmentsApi.saveViewPreference(body),
    onMutate: async (body) => {
      const snap = await snapshot(qc, [shipmentsKeys.preference()]);
      qc.setQueryData<ViewPreference>(shipmentsKeys.preference(), (prev) => ({ page: "shipments", layout: body.layout ?? prev?.layout ?? "list", group_by: body.group_by ?? null, show_empty: body.show_empty ?? false, filters: body.filters ?? {}, source: "user", updated_at: new Date().toISOString() }));
      return { snap };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snap),
    onSuccess: (pref) => qc.setQueryData(shipmentsKeys.preference(), pref),
  });
}

export function useResetShipmentViewPreference() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => shipmentsApi.resetViewPreference(), onSettled: () => invalidate(qc, [shipmentsKeys.preference()]) });
}

/** SHP-02 blank shipment (export or import). */
export function useCreateShipment() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: ShipmentCreateInput) => shipmentsApi.create(body, { idempotencyKey: idem.key() }),
    onSuccess: async () => {
      idem.reset();
      await invalidate(qc, [shipmentsKeys.all]);
    },
  });
}

/** SHP-02 default path: from a confirmed sales order. */
export function useCreateShipmentFromOrder() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ salesOrderId, body }: { salesOrderId: string; body: ShipmentFromOrder }) => shipmentsApi.createFromOrder(salesOrderId, body, { idempotencyKey: idem.key() }),
    onSuccess: async () => {
      idem.reset();
      await invalidate(qc, [shipmentsKeys.all, ["orders"]]);
    },
  });
}

/** SHP-04 parties and terms, route, dates, owner. Optimistic on the open record. */
export function useUpdateShipment(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, ifMatch }: { body: ShipmentUpdate; ifMatch?: string }) => shipmentsApi.update(id, body, { ifMatch: shipmentEtag(qc, id, ifMatch) }),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, [shipmentsKeys.detail(id)]);
      const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
      qc.setQueryData<ShipmentDetail>(shipmentsKeys.detail(id), (d) => (d ? ({ ...d, ...patch } as ShipmentDetail) : d));
      return { snap };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snap),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists()]),
  });
}

/**
 * For the W-05 conflict pattern (`useRecordWrite`): save a patch against a given version, reload the latest, and
 * refresh the record and lists after a save. SHP-04 uses it so a 412 opens "Keep mine / Take theirs".
 */
export function useShipmentWriter(id: string) {
  const qc = useQueryClient();
  return {
    save: async (patch: ShipmentUpdate, ifMatch: string): Promise<ShipmentDetail> => {
      await shipmentsApi.update(id, patch, { ifMatch });
      return qc.fetchQuery({ queryKey: shipmentsKeys.detail(id), queryFn: ({ signal }) => shipmentsApi.get(id, { signal }), staleTime: 0 });
    },
    reload: () => shipmentsApi.get(id),
    refresh: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists(), shipmentsKeys.part(id, "requirements"), shipmentsKeys.part(id, "summary")]),
  };
}

/** Apply a track move to a cached row/detail (optimistic; the server's response replaces it). */
export function withTrackMove<T extends Pick<ShipmentRow, "tracks" | "status">>(s: T, move: TransitionRequest): T {
  if (move.track === "shipment") return { ...s, status: move.to as T["status"] };
  const lane = s.tracks[move.track];
  return { ...s, tracks: { ...s.tracks, [move.track]: { ...lane, state: move.to, label: TRACK_STATE_LABELS[move.track][move.to] ?? move.to, since: new Date().toISOString() } } };
}

/** SHP-16 move one status track (or hold / resume / cancel / close the shipment). Optimistic on detail and lists. */
export function useTransitionShipment(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ifMatch, ...body }: TransitionRequest & { ifMatch?: string }) => shipmentsApi.transition(id, body, { ifMatch: shipmentEtag(qc, id, ifMatch) }),
    onMutate: async (vars) => {
      const move: TransitionRequest = { track: vars.track, to: vars.to, reason: vars.reason };
      const snap = await snapshot(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists()]);
      qc.setQueryData<ShipmentDetail>(shipmentsKeys.detail(id), (d) => (d ? withTrackMove(d, move) : d));
      for (const [key, data] of qc.getQueriesData<ShipmentList | { pages: ShipmentList[] }>({ queryKey: shipmentsKeys.lists() })) {
        if (!data) continue;
        const patchList = (l: ShipmentList): ShipmentList => ({ ...l, items: l.items.map((r) => (r.id === id ? withTrackMove(r, move) : r)), groups: l.groups?.map((g) => ({ ...g, items: g.items.map((r) => (r.id === id ? withTrackMove(r, move) : r)) })) ?? l.groups });
        qc.setQueryData(key, "pages" in data ? { ...data, pages: data.pages.map(patchList) } : patchList(data));
      }
      return { snap };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snap),
    onSettled: () => invalidate(qc, [shipmentsKeys.all, ["operations"]]),
  });
}

/** SHP-01 bulk edit (assign owner): update any listed shipment against the row's version. */
export function useUpdateAnyShipment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, body }: { id: string; version: number; body: ShipmentUpdate }) => shipmentsApi.update(id, body, { ifMatch: etagFor(version) }),
    onSettled: (_d, _e, v) => invalidate(qc, [shipmentsKeys.lists(), shipmentsKeys.detail(v.id)]),
  });
}

/**
 * SHP-01 board drag: move a track on any shipment in the list (the id travels with the move). Optimistic on the
 * lists; a refusal (409 with `details.missing`) rolls the card back.
 */
export function useTransitionAnyShipment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, ...body }: TransitionRequest & { id: string; version: number }) => shipmentsApi.transition(id, body, { ifMatch: etagFor(version) }),
    onMutate: async (vars) => {
      const move: TransitionRequest = { track: vars.track, to: vars.to, reason: vars.reason };
      const snap = await snapshot(qc, [shipmentsKeys.lists()]);
      for (const [key, data] of qc.getQueriesData<ShipmentList | { pages: ShipmentList[] }>({ queryKey: shipmentsKeys.lists() })) {
        if (!data) continue;
        const patchList = (l: ShipmentList): ShipmentList => ({ ...l, items: l.items.map((r) => (r.id === vars.id ? withTrackMove(r, move) : r)), groups: l.groups?.map((g) => ({ ...g, items: g.items.map((r) => (r.id === vars.id ? withTrackMove(r, move) : r)) })) ?? l.groups });
        qc.setQueryData(key, "pages" in data ? { ...data, pages: data.pages.map(patchList) } : patchList(data));
      }
      return { snap };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snap),
    onSettled: () => invalidate(qc, [shipmentsKeys.all, ["operations"]]),
  });
}

/* =============================== cargo lines =============================== */

export function useShipmentLines(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.part(id, "lines"), queryFn: ({ signal }) => shipmentsApi.listLines(id, { signal }), enabled: enabledFor(id, options.enabled) });
}

const linesKey = (id: string) => shipmentsKeys.part(id, "lines");

export function useAddLine(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ body, ifMatch }: { body: ShipmentLineCreate; ifMatch?: string }) => shipmentsApi.addLine(id, body, { ifMatch: shipmentEtag(qc, id, ifMatch), idempotencyKey: idem.key() }),
    onSuccess: (line) => {
      idem.reset();
      qc.setQueryData<ShipmentLine[]>(linesKey(id), (prev) => (prev ? [...prev, line] : prev));
    },
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists()]),
  });
}

export function useUpdateLine(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ lineId, body, ifMatch }: { lineId: string; body: ShipmentLineUpdate; ifMatch?: string }) => shipmentsApi.updateLine(id, lineId, body, { ifMatch: shipmentEtag(qc, id, ifMatch) }),
    onMutate: async ({ lineId, body }) => {
      const snap = await snapshot(qc, [linesKey(id)]);
      const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined).map(([k, v]) => [k, typeof v === "number" ? String(v) : v]));
      qc.setQueryData<ShipmentLine[]>(linesKey(id), (prev) => prev?.map((l) => (l.id === lineId ? ({ ...l, ...patch } as ShipmentLine) : l)));
      return { snap };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snap),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists()]),
  });
}

export function useRemoveLine(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ lineId, ifMatch }: { lineId: string; ifMatch?: string }) => shipmentsApi.removeLine(id, lineId, { ifMatch: shipmentEtag(qc, id, ifMatch) }),
    onMutate: async ({ lineId }) => {
      const snap = await snapshot(qc, [linesKey(id)]);
      qc.setQueryData<ShipmentLine[]>(linesKey(id), (prev) => prev?.filter((l) => l.id !== lineId));
      return { snap };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snap),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists()]),
  });
}

/* =============================== milestones, tracking, exceptions =============================== */

export function useShipmentMilestones(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.part(id, "milestones"), queryFn: ({ signal }) => shipmentsApi.listMilestones(id, { signal }), enabled: enabledFor(id, options.enabled) });
}

export function useRecordMilestone(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, ifMatch }: { body: MilestoneRecordInput; ifMatch?: string }) => shipmentsApi.recordMilestone(id, body, { ifMatch: shipmentEtag(qc, id, ifMatch) }),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists()]),
  });
}

export function useUpdateMilestone(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ milestoneId, body, ifMatch }: { milestoneId: string; body: MilestoneUpdateInput; ifMatch?: string }) => shipmentsApi.updateMilestone(id, milestoneId, body, { ifMatch: shipmentEtag(qc, id, ifMatch) }),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists()]),
  });
}

export function useRemoveMilestone(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ milestoneId, ifMatch }: { milestoneId: string; ifMatch?: string }) => shipmentsApi.removeMilestone(id, milestoneId, { ifMatch: shipmentEtag(qc, id, ifMatch) }),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists()]),
  });
}

export function useShipmentTracking(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.part(id, "tracking"), queryFn: ({ signal }) => shipmentsApi.tracking(id, { signal }), enabled: enabledFor(id, options.enabled) });
}

export function useTrackingSubscriptions(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.part(id, "subscriptions"), queryFn: ({ signal }) => shipmentsApi.listSubscriptions(id, { signal }), enabled: enabledFor(id, options.enabled) });
}

export function useSubscribeTracking(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: TrackingSubscribe) => shipmentsApi.subscribe(id, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id)]),
  });
}

export function useUnsubscribeTracking(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (subscriptionId: string) => shipmentsApi.unsubscribe(id, subscriptionId), onSettled: () => invalidate(qc, [shipmentsKeys.detail(id)]) });
}

export function useShipmentExceptions(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.part(id, "exceptions"), queryFn: ({ signal }) => shipmentsApi.listExceptions(id, { signal }), enabled: enabledFor(id, options.enabled) });
}

export function useShipmentException(id: string, exceptionId: string | null) {
  return useQuery({ queryKey: shipmentsKeys.exception(id, exceptionId ?? ""), queryFn: ({ signal }) => shipmentsApi.getException(id, exceptionId!, { signal }), enabled: !!id && !!exceptionId });
}

/** Exception planner (plan §6.10): AI prepares recovery options. Check `useAiFeature("live_tracking")` first. */
export function usePlanException(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: { kind: ExceptionKind; note?: string | null }) => shipmentsApi.planException(id, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, [shipmentsKeys.part(id, "exceptions"), shipmentsKeys.part(id, "tracking")]),
  });
}

/** Choose a recovery option: its messages wait in Approvals, its tasks are created. */
export function useChooseRecoveryOption(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ exceptionId, option, ifMatch }: { exceptionId: string; option: RecoveryOptionKey; ifMatch?: string }) => shipmentsApi.chooseOption(id, exceptionId, option, { ifMatch }),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.tasks(id), ["approvals"], ["me", "nav-counts"]]),
  });
}

/* =============================== required documents =============================== */

const reqKey = (id: string) => shipmentsKeys.part(id, "requirements");

export function useShipmentRequirements(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: reqKey(id), queryFn: ({ signal }) => shipmentsApi.requirements(id, { signal }), enabled: enabledFor(id, options.enabled) });
}

export function useRefreshRequirements(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ifMatch }: { ifMatch?: string } = {}) => shipmentsApi.refreshRequirements(id, { ifMatch: shipmentEtag(qc, id, ifMatch) }),
    onSuccess: (r) => qc.setQueryData(reqKey(id), r),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id)]),
  });
}

/** DOC-09 cross-check of this shipment's documents (the result opens in the documents module). */
export function useRunShipmentCheck(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: () => shipmentsApi.runCheck(id, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, [reqKey(id), shipmentsKeys.detail(id), ["discrepancies"], ["check-runs"]]),
  });
}

export function useWaiveRequirement(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code, reason, ifMatch }: { code: string; reason: string; ifMatch?: string }) => shipmentsApi.waiveRequirement(id, code, reason, { ifMatch: shipmentEtag(qc, id, ifMatch) }),
    onMutate: async ({ code, reason }) => {
      const snap = await snapshot(qc, [reqKey(id)]);
      qc.setQueryData<ShipmentRequirements>(reqKey(id), (r) => (r ? { ...r, documents: r.documents.map((d) => (d.document_type_code === code ? { ...d, status: "waived", status_label: "Waived", waived_reason: reason } : d)) } : r));
      return { snap };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snap),
    onSuccess: (r) => qc.setQueryData(reqKey(id), r),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists()]),
  });
}

export function useUnwaiveRequirement(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code, ifMatch }: { code: string; ifMatch?: string }) => shipmentsApi.unwaiveRequirement(id, code, { ifMatch: shipmentEtag(qc, id, ifMatch) }),
    onSuccess: (r) => qc.setQueryData(reqKey(id), r),
    onSettled: () => invalidate(qc, [shipmentsKeys.detail(id), shipmentsKeys.lists()]),
  });
}

/* =============================== tasks and messages =============================== */

export function useShipmentTasks(id: string, query: { open?: boolean; include_archived?: boolean } = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<Task, TaskPage>({
    queryKey: [...shipmentsKeys.tasks(id), query],
    fetchPage: (cursor, signal) => shipmentsApi.listTasks(id, query, { cursor, signal }),
    enabled: enabledFor(id, options.enabled),
  });
}

export function useCreateShipmentTask(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: TaskCreateInput) => shipmentsApi.createTask(id, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, [shipmentsKeys.tasks(id), shipmentsKeys.detail(id), ["tasks"]]),
  });
}

/** Edit or tick a task; the tick shows at once. */
export function useUpdateShipmentTask(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ task, body }: { task: Pick<Task, "id" | "version">; body: TaskUpdate }) => shipmentsApi.updateTask(task.id, body, { ifMatch: etagFor(task.version) }),
    onMutate: async ({ task, body }) => {
      const snap = await snapshot(qc, [shipmentsKeys.tasks(id)]);
      const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
      for (const [key, data] of qc.getQueriesData<{ pages: TaskPage[] }>({ queryKey: shipmentsKeys.tasks(id) })) {
        if (data?.pages) qc.setQueryData(key, { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((t) => (t.id === task.id ? ({ ...t, ...patch } as Task) : t)) })) });
      }
      return { snap };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snap),
    onSettled: () => invalidate(qc, [shipmentsKeys.tasks(id), shipmentsKeys.detail(id), ["tasks"]]),
  });
}

/** SHP-03l communication log (newest first). */
export function useShipmentMessages(id: string, options: { enabled?: boolean } = {}) {
  return useCursorList<CommunicationLog["items"][number], CommunicationLog>({
    queryKey: [...shipmentsKeys.messages(id), "infinite"],
    fetchPage: (cursor, signal) => shipmentsApi.messages(id, { cursor, signal }),
    enabled: enabledFor(id, options.enabled),
  });
}

/* =============================== freight quotes (SHP-19) =============================== */

export function useShipmentQuotes(id: string, query: { status?: FreightQuote["status"] } = {}, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: [...shipmentsKeys.quotes(id), query], queryFn: ({ signal }) => shipmentsApi.listQuotes(id, query, { signal, limit: 100 }), enabled: enabledFor(id, options.enabled) });
}

export function useFreightQuote(quoteId: string | null) {
  return useQuery({ queryKey: shipmentsKeys.quote(quoteId ?? ""), queryFn: ({ signal }) => shipmentsApi.getQuote(quoteId!, { signal }), enabled: !!quoteId });
}

/** Compare the shipment's quotes on a lane (landed cost, free days, recommendation). */
export function useCompareQuotes(body: FreightCompareRequest | null) {
  return useQuery({ queryKey: shipmentsKeys.compare(body), queryFn: () => shipmentsApi.compareQuotes(body!), enabled: !!body });
}

function useQuoteMutation<V, R>(shipmentId: string | null, fn: (v: V, idem: string) => Promise<R>, opts: { optimistic?: (v: V) => Partial<FreightQuote> & { id: string } } = {}) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  const listKey = shipmentId ? shipmentsKeys.quotes(shipmentId) : ["freight-quotes"];
  return useMutation({
    mutationFn: (v: V) => fn(v, idem.key()),
    onMutate: async (v) => {
      if (!opts.optimistic) return { snap: [] as Snapshot };
      const snap = await snapshot(qc, [listKey]);
      const patch = opts.optimistic(v);
      for (const [key, data] of qc.getQueriesData<FreightQuotePage>({ queryKey: listKey })) {
        if (data?.items) qc.setQueryData(key, { ...data, items: data.items.map((q) => (q.id === patch.id ? { ...q, ...patch } : q)) });
      }
      return { snap };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snap),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, [listKey, ["freight-quotes"], ["approvals"], ["me", "nav-counts"]]),
  });
}

export const useCreateFreightQuote = (shipmentId: string) => useQuoteMutation(shipmentId, (body: FreightQuoteInput, key) => shipmentsApi.createQuote({ ...body, shipment_id: shipmentId }, { idempotencyKey: key }));
export const useReplaceFreightQuote = (shipmentId: string) => useQuoteMutation(shipmentId, ({ quote, body }: { quote: Pick<FreightQuote, "id" | "version">; body: FreightQuoteInput }) => shipmentsApi.replaceQuote(quote.id, body, { ifMatch: etagFor(quote.version) }));
export const useConfirmFreightQuote = (shipmentId: string) =>
  useQuoteMutation(shipmentId, (quote: Pick<FreightQuote, "id" | "version">) => shipmentsApi.confirmQuote(quote.id, { ifMatch: etagFor(quote.version) }), { optimistic: (q) => ({ id: q.id, needs_review: false }) });
/** Choose a quote: the decision waits in Approvals (the result carries the approval id). */
export const useSelectFreightQuote = (shipmentId: string) => useQuoteMutation(shipmentId, (quote: Pick<FreightQuote, "id" | "version">, key) => shipmentsApi.selectQuote(quote.id, { ifMatch: etagFor(quote.version), idempotencyKey: key }));
/** Ask the chosen forwarder for a booking: the request waits in Approvals. */
export const useRequestBooking = (shipmentId: string) => useQuoteMutation(shipmentId, (quote: Pick<FreightQuote, "id" | "version">, key) => shipmentsApi.requestBooking(quote.id, { ifMatch: etagFor(quote.version), idempotencyKey: key }));
/** Request quotes from forwarders: one RFQ each, each waits in Approvals before it's sent. */
export const useRequestQuotes = (shipmentId: string) => useQuoteMutation(shipmentId, (body: Omit<FreightQuoteRequestInput, "shipment_id">, key) => shipmentsApi.requestQuotes({ ...body, shipment_id: shipmentId }, { idempotencyKey: key }));
/** AI reads a forwarder's reply into the quote (check `useAiFeature("freight_quotes")`; manual twin: replace). */
export const useParseQuoteReply = (shipmentId: string) => useQuoteMutation(shipmentId, ({ quoteId, messageId }: { quoteId: string; messageId: string }) => shipmentsApi.parseReply(quoteId, messageId));

/* =============================== P1: split, merge, duplicate, trips, share, costs =============================== */

export function useSplitShipment(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ body, ifMatch }: { body: ShipmentSplitRequest; ifMatch?: string }) => shipmentsApi.split(id, body, { ifMatch: shipmentEtag(qc, id, ifMatch), idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, [shipmentsKeys.all]),
  });
}

export function useMergeShipments() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: ShipmentMergeRequest) => shipmentsApi.merge(body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, [shipmentsKeys.all]),
  });
}

export function useDuplicateShipment(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: ShipmentDuplicateRequest) => shipmentsApi.duplicate(id, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, [shipmentsKeys.lists()]),
  });
}

export function useShipmentTrips(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.part(id, "trips"), queryFn: ({ signal }) => shipmentsApi.listTrips(id, { signal }), enabled: enabledFor(id, options.enabled) });
}

export function useCreateTrip(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: InlandTripCreate) => shipmentsApi.createTrip(id, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, [shipmentsKeys.part(id, "trips"), shipmentsKeys.detail(id)]),
  });
}

export function useUpdateTrip(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ trip, body }: { trip: { id: string; version: number }; body: InlandTripUpdate }) => shipmentsApi.updateTrip(id, trip.id, body, { ifMatch: etagFor(trip.version) }),
    onSettled: () => invalidate(qc, [shipmentsKeys.part(id, "trips"), shipmentsKeys.detail(id)]),
  });
}

export function useShareLinks(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.part(id, "share-links"), queryFn: ({ signal }) => shipmentsApi.listShareLinks(id, { signal }), enabled: enabledFor(id, options.enabled) });
}

export function useCreateShareLink(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: Omit<ShareLinkCreate, "subject_type" | "subject_id">) => shipmentsApi.createShareLink({ ...body, subject_type: "shipment", subject_id: id }, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, [shipmentsKeys.part(id, "share-links"), shipmentsKeys.part(id, "timeline")]),
  });
}

export function useRevokeShareLink(id: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (linkId: string) => shipmentsApi.revokeShareLink(linkId), onSettled: () => invalidate(qc, [shipmentsKeys.part(id, "share-links")]) });
}

/** SHP-03i costed vs actual (amounts only with finance:read; `visible: false` → "Hidden for your role"). */
export function useShipmentCosts(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: shipmentsKeys.part(id, "costs"), queryFn: ({ signal }) => shipmentsApi.costs(id, { signal }), enabled: enabledFor(id, options.enabled) });
}

export type { ReadOpts };
