import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, DAY, mockNotFound, mockResponse, pickAdapter, request } from "@/lib/api/core";
import { demoPerson } from "@/lib/auth/demo-person";
import { useCurrentPerson } from "@/lib/auth/use-current-person";
import { newShipmentBundle, PORTS, registerPerson, shipmentBundles, type ShipmentBundle } from "./fixtures";
import { BUILT_IN_VIEWS, DEFAULT_PREFERENCE, STAGE_META, dayKey, filterShipments, groupShipments, moveInList, timeLabel, timelineRow, transitionRefusal, weekStart, withStage } from "./logic";
import type {
  ActionResult,
  CalendarEvent,
  CheckResult,
  NewShipmentInput,
  ShipmentDetail,
  ShipmentEvents,
  ShipmentFilters,
  ShipmentGroupBy,
  ShipmentList,
  ShipmentMap,
  ShipmentMessage,
  ShipmentRequirements,
  ShipmentSummary,
  ShipmentTask,
  ShipmentTimeline,
  TimelineStep,
  TransitionInput,
  ViewPreference,
} from "./types";

export type * from "./types";
export * from "./logic";
export { CARGO_CLASSES, DG_CLASSES, INCOTERMS, INCOTERM_INFO, ORIGIN_PORTS, PAYMENT_TERMS, PAYMENT_TERM_INFO, PORTS, requiredDocuments, transitDays } from "./fixtures";

export interface ShipmentsApi {
  list(filters: ShipmentFilters, groupBy: ShipmentGroupBy): Promise<ShipmentList>;
  timeline(filters: ShipmentFilters, from: string, to: string): Promise<ShipmentTimeline>;
  events(filters: ShipmentFilters, from: string, to: string): Promise<ShipmentEvents>;
  map(filters: ShipmentFilters): Promise<ShipmentMap>;
  preference(): Promise<ViewPreference>;
  savePreference(pref: ViewPreference): Promise<ViewPreference>;
  create(input: NewShipmentInput): Promise<ShipmentSummary>;
  /** Move to another stage. The backend refuses illegal steps (409) and unmet guards (422). */
  transition(id: string, input: TransitionInput): Promise<ShipmentSummary>;

  get(id: string): Promise<ShipmentDetail>;
  steps(id: string): Promise<TimelineStep[]>;
  requirements(id: string): Promise<ShipmentRequirements>;
  messages(id: string): Promise<ShipmentMessage[]>;
  tasks(id: string): Promise<ShipmentTask[]>;
  setTaskDone(id: string, taskId: string, done: boolean): Promise<ShipmentTask>;
  shareWithBuyer(id: string): Promise<ActionResult>;
  generateDocPack(id: string): Promise<ActionResult>;
  runCrossCheck(id: string): Promise<CheckResult>;
}

const enc = encodeURIComponent;
const q = (f: ShipmentFilters) => ({ view: f.view, stage: f.stage, risk: f.risk, customer: f.customer, cargo: f.cargo, port: f.port, q: f.q });

const http: ShipmentsApi = {
  list: (f, groupBy) => request("/shipments", { query: { ...q(f), group_by: groupBy } }),
  timeline: (f, from, to) => request("/shipments/timeline", { query: { ...q(f), from, to } }),
  // TODO(verify): brief §5 has `/shipments/calendar?week=`; the shared calendar needs a from/to range.
  events: (f, from, to) => request("/shipments/calendar", { query: { ...q(f), from, to } }),
  map: (f) => request("/shipments/map", { query: q(f) }),
  preference: () => request("/me/view-preferences/shipments"),
  savePreference: (pref) => request("/me/view-preferences/shipments", { method: "PUT", body: pref }),
  create: (input) => request("/shipments", { method: "POST", body: input }),
  transition: (id, input) => request(`/shipments/${enc(id)}/transitions`, { method: "POST", body: input }),

  get: (id) => request(`/shipments/${enc(id)}`),
  steps: (id) => request(`/shipments/${enc(id)}/timeline`),
  requirements: (id) => request(`/shipments/${enc(id)}/requirements`),
  messages: (id) => request(`/shipments/${enc(id)}/messages`),
  tasks: (id) => request(`/shipments/${enc(id)}/tasks`),
  // TODO(verify): task, share and check endpoints are not in backend brief §5 yet.
  setTaskDone: (id, taskId, done) => request(`/shipments/${enc(id)}/tasks/${enc(taskId)}`, { method: "PATCH", body: { done } }),
  shareWithBuyer: (id) => request(`/shipments/${enc(id)}/share`, { method: "POST", body: { party_role: "buyer" } }),
  generateDocPack: (id) => request("/documents/generate", { method: "POST", body: { type: "doc_pack", shipment_id: id } }),
  runCrossCheck: (id) => request(`/shipments/${enc(id)}/check`, { method: "POST" }),
};

// ---------- mock adapter: module-level state so mutations show up ----------

const PREF_KEY = "eximflow:view-pref:shipments";

interface MockDb {
  bundles: Map<string, ShipmentBundle>;
  pref: ViewPreference;
  seq: number;
}

let db: MockDb | null = null;

function readStoredPref(): ViewPreference {
  try {
    if (typeof window === "undefined") return DEFAULT_PREFERENCE;
    const raw = window.localStorage.getItem(PREF_KEY);
    return raw ? { ...DEFAULT_PREFERENCE, ...(JSON.parse(raw) as Partial<ViewPreference>) } : DEFAULT_PREFERENCE;
  } catch {
    return DEFAULT_PREFERENCE;
  }
}

function store(): MockDb {
  if (!db) {
    const bundles = new Map(shipmentBundles().map((b) => [b.detail.id, b]));
    db = { bundles, pref: readStoredPref(), seq: 430 };
  }
  return db;
}

/** Test helper: drop all mock mutations. */
export function resetShipmentsMock() {
  db = null;
}

function summaryOf(d: ShipmentDetail): ShipmentSummary {
  return {
    id: d.id,
    ref: d.ref,
    customer: d.customer,
    cargo: d.cargo,
    cargo_class: d.cargo_class,
    dg: d.dg,
    pol: d.pol,
    pod: d.pod,
    stage: d.stage,
    stage_label: d.stage_label,
    risk: d.risk,
    risk_reason: d.risk_reason,
    next_deadline: d.next_deadline,
    docs: d.docs,
    waiting_on: d.waiting_on,
    owner: d.owner,
    carrier: d.carrier,
    vessel: d.vessel,
    progress: d.progress,
    etd: d.etd,
    eta: d.eta,
    value: d.value,
    incoterm: d.incoterm,
    payment_terms: d.payment_terms,
    gates: d.gates,
  };
}

function allSummaries(): ShipmentSummary[] {
  return [...store().bundles.values()].map((b) => summaryOf(b.detail));
}

function filtered(f: ShipmentFilters): ShipmentSummary[] {
  return filterShipments(allSummaries(), f, demoPerson());
}

function bundleOf(id: string): ShipmentBundle {
  const b = store().bundles.get(id.toUpperCase());
  if (!b) mockNotFound(`Shipment ${id}`);
  return b;
}

function vesselName(v: string | null): string {
  if (!v) return "Vessel";
  return v.split(" ").filter((w) => !/\d/.test(w)).join(" ");
}

function calendarEvents(rows: ShipmentSummary[]): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const s of rows) {
    const steps = bundleOf(s.id).steps;
    for (const st of steps) {
      const done = st.state === "done";
      const base = { id: `${s.id}-${st.key}`, at: st.at, shipment_id: s.id, ref: s.ref };
      if (st.key === "sailed") out.push({ ...base, time_label: "ETD", label: `${vesselName(s.vessel)} sails`, kind: "sailing", tone: done ? "neutral" : "info" });
      else if (st.key === "arrival") out.push({ ...base, time_label: "ETA", label: st.title.replace("Arrival at", "Arrives"), kind: "arrival", tone: done ? "neutral" : "ok" });
      else if (st.key === "payment") out.push({ ...base, time_label: timeLabel(st.at), label: st.state === "risk" ? "Payment overdue" : "Payment due", kind: "payment", tone: done ? "neutral" : st.state === "risk" ? "block" : "warn" });
      else if (st.cutoff) out.push({ ...base, time_label: timeLabel(st.at), label: st.title.replace(" to carrier", " cut-off").replace(" · loaded on board", ""), kind: "cutoff", tone: done ? "neutral" : st.state === "risk" ? "block" : "warn" });
      else if (st.state === "risk") out.push({ ...base, time_label: timeLabel(st.at), label: st.title, kind: "task", tone: "block" });
    }
  }
  return out;
}

const STAGE_PILL_TONE: Record<ShipmentDetail["stage"], ShipmentDetail["pills"][number]["tone"]> = { planning: "neutral", booking: "info", docs: "info", customs: "warn", at_sea: "info", arrived: "ok", payment: "ok" };

const mock: ShipmentsApi = {
  list: (f, groupBy) => {
    const all = allSummaries();
    const rows = filtered(f);
    const me = demoPerson();
    const views = [
      ...BUILT_IN_VIEWS.map((v) => ({ key: v.key, label: v.label, count: filterShipments(all, { view: v.key }, me).length })),
      ...store().pref.saved_views.map((v) => ({ key: `custom:${v.id}`, label: v.label, count: filterShipments(all, v.filters, me).length, custom: true })),
    ];
    return mockResponse<ShipmentList>({
      groups: groupShipments(rows, groupBy),
      total: rows.length,
      views,
      facets: {
        cargo: [...new Set(all.map((s) => s.cargo_class))].sort(),
        ports: [...new Set(all.flatMap((s) => [s.pol, s.pod]))].sort(),
        customers: [...new Set(all.map((s) => s.customer))].sort((a, b) => a.localeCompare(b)),
      },
      totals: {
        active: all.length,
        attention: all.filter((s) => s.risk !== "on_track").length,
        at_sea: all.filter((s) => s.stage === "at_sea").length,
      },
    });
  },
  timeline: (f, from, to) => {
    const lo = Date.parse(from);
    const hi = Date.parse(to);
    const rows = filtered(f)
      .map((s) => timelineRow(s, bundleOf(s.id).steps))
      .filter((r) => Date.parse(r.prep_start) <= hi && Date.parse(r.payment_end) >= lo)
      .sort((a, b) => Date.parse(a.etd) - Date.parse(b.etd));
    return mockResponse({ from, to, rows });
  },
  events: (f, from, to) => {
    const lo = Date.parse(from);
    const hi = Date.parse(to);
    const events = calendarEvents(filtered(f))
      .filter((e) => Date.parse(e.at) >= lo && Date.parse(e.at) <= hi)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    return mockResponse({ from, to, events });
  },
  map: (f) => {
    const rows = filtered(f);
    const codes = new Set(rows.flatMap((s) => [s.pol, s.pod]));
    const lanes = [...new Map(rows.map((s) => [`${s.pol}-${s.pod}`, { pol: s.pol, pod: s.pod }])).values()];
    return mockResponse<ShipmentMap>({
      ports: [...codes].map((c) => PORTS[c]).filter(Boolean),
      lanes,
      vessels: rows.map((s) => ({
        id: s.id,
        ref: s.ref,
        customer: s.customer,
        cargo: s.cargo,
        stage_label: s.stage_label,
        risk: s.risk,
        pol: s.pol,
        pod: s.pod,
        vessel: s.carrier ? `${s.carrier} · ${s.vessel ?? "vessel to be confirmed"}` : "Not booked",
        progress: s.progress,
        next_deadline: s.next_deadline,
      })),
    });
  },
  preference: () => mockResponse(store().pref),
  savePreference: (pref) => {
    store().pref = pref;
    try {
      window.localStorage.setItem(PREF_KEY, JSON.stringify(pref));
    } catch {
      // storage unavailable: keep it for this session only
    }
    return mockResponse(pref);
  },
  create: (input) => {
    const s = store();
    const ref = `EXP-0${s.seq++}`;
    const b = newShipmentBundle(
      ref,
      // Whole dollars for the demo plan; the decimal string itself is never parsed as a float.
      { ...input, usd: Number((input.value?.amount ?? "0").split(".")[0] || "0") },
      registerPerson(demoPerson()),
    );
    s.bundles = new Map([[ref, b], ...s.bundles]);
    return mockResponse(summaryOf(b.detail));
  },
  transition: async (id, { to }) => {
    const b = bundleOf(id);
    const refusal = transitionRefusal(b.detail, to);
    if (refusal) throw new ApiError({ title: refusal.status === 409 ? "Invalid transition" : "Transition blocked", status: refusal.status, detail: refusal.detail });
    const d = withStage(b.detail, to);
    d.pills = [{ label: STAGE_META[to].label, tone: STAGE_PILL_TONE[to] }, ...d.pills.slice(1)];
    b.detail = d;
    return mockResponse(summaryOf(d));
  },

  get: async (id) => mockResponse(bundleOf(id).detail),
  steps: async (id) => mockResponse(bundleOf(id).steps),
  requirements: async (id) => mockResponse(bundleOf(id).requirements),
  messages: async (id) => mockResponse(bundleOf(id).messages),
  tasks: async (id) => mockResponse(bundleOf(id).tasks),
  setTaskDone: async (id, taskId, done) => {
    const b = bundleOf(id);
    const t = b.tasks.find((x) => x.id === taskId);
    if (!t) mockNotFound(`Task ${taskId}`);
    t.done = done;
    b.detail.counts.tasks_open = b.tasks.filter((x) => !x.done).length;
    return mockResponse(t);
  },
  shareWithBuyer: async (id) => {
    const b = bundleOf(id);
    const n = b.detail.ref.slice(4);
    const approvalId = `apr-${n}-buyer-update-${b.detail.approvals.length + 1}`;
    const buyer = b.detail.parties.find((p) => p.role === "Buyer");
    b.detail.approvals.unshift({
      id: approvalId,
      title: `Shipment update to ${b.detail.customer}`,
      summary: `Status, ETD/ETA and document checklist for ${buyer?.contact.split(" · ")[0] ?? "the buyer"}. Sends after you approve.`,
      created_at: new Date().toISOString(),
    });
    return mockResponse({ message: "Buyer update drafted · waiting in Approvals", approval_id: approvalId });
  },
  generateDocPack: async (id) => {
    const b = bundleOf(id);
    const n = b.detail.ref.slice(4);
    const ours = b.requirements.groups.flatMap((g) => g.docs).filter((d) => d.owner === "Us" && d.status === "todo");
    for (const d of ours) {
      d.status = "awaited";
      d.note = "Draft ready for approval";
    }
    const count = Math.max(ours.length, 1);
    const approvalId = `apr-${n}-doc-pack`;
    if (!b.detail.approvals.some((a) => a.id === approvalId)) {
      b.detail.approvals.unshift({
        id: approvalId,
        title: `Doc pack for ${b.detail.ref}`,
        summary: "Commercial invoice, packing list and shipping instructions drafted from the order and booking.",
        created_at: new Date().toISOString(),
      });
    }
    return mockResponse({ message: `Doc pack drafted · ${count} ${count === 1 ? "document" : "documents"} waiting in Approvals`, approval_id: approvalId });
  },
  runCrossCheck: async (id) => {
    const b = bundleOf(id);
    const docs = b.requirements.groups.flatMap((g) => g.docs);
    const present = docs.filter((d) => d.status !== "todo").length;
    const bad = docs.filter((d) => d.status === "mismatch");
    const result: CheckResult = {
      at: new Date().toISOString(),
      documents: present,
      mismatches: bad.length === 0 ? 0 : 2,
      summary:
        bad.length === 0
          ? `${present} documents agree on parties, quantities, weights and marks.`
          : "BL draft disagrees with the commercial invoice on consignee address and net weight.",
      document_id: bad[0]?.document_id ?? null,
    };
    b.detail.last_check = result;
    return mockResponse(result, 900);
  },
};

export const shipmentsApi = pickAdapter({ mock, http });

// ---------- query keys + hooks ----------

export const shipmentsKeys = {
  all: ["shipments"] as const,
  list: (f: ShipmentFilters, g: ShipmentGroupBy) => [...shipmentsKeys.all, "list", f, g] as const,
  timeline: (f: ShipmentFilters, from: string) => [...shipmentsKeys.all, "timeline", f, from] as const,
  events: (f: ShipmentFilters, from: string) => [...shipmentsKeys.all, "events", f, from] as const,
  map: (f: ShipmentFilters) => [...shipmentsKeys.all, "map", f] as const,
  preference: () => ["me", "view-preferences", "shipments"] as const,
  detail: (id: string) => [...shipmentsKeys.all, "detail", id] as const,
  steps: (id: string) => [...shipmentsKeys.detail(id), "timeline"] as const,
  requirements: (id: string) => [...shipmentsKeys.detail(id), "requirements"] as const,
  messages: (id: string) => [...shipmentsKeys.detail(id), "messages"] as const,
  tasks: (id: string) => [...shipmentsKeys.detail(id), "tasks"] as const,
};

export function useShipments(filters: ShipmentFilters, groupBy: ShipmentGroupBy, enabled = true) {
  return useQuery({ queryKey: shipmentsKeys.list(filters, groupBy), queryFn: () => shipmentsApi.list(filters, groupBy), placeholderData: (p) => p, enabled });
}

export function useShipmentTimeline(filters: ShipmentFilters, from: string, to: string, enabled = true) {
  return useQuery({ queryKey: shipmentsKeys.timeline(filters, from), queryFn: () => shipmentsApi.timeline(filters, from, to), placeholderData: (p) => p, enabled });
}

export function useShipmentEvents(filters: ShipmentFilters, from: string, to: string, enabled = true) {
  return useQuery({ queryKey: shipmentsKeys.events(filters, from), queryFn: () => shipmentsApi.events(filters, from, to), placeholderData: (p) => p, enabled });
}

export function useShipmentMap(filters: ShipmentFilters, enabled = true) {
  return useQuery({ queryKey: shipmentsKeys.map(filters), queryFn: () => shipmentsApi.map(filters), placeholderData: (p) => p, enabled });
}

export function useViewPreference() {
  return useQuery({ queryKey: shipmentsKeys.preference(), queryFn: shipmentsApi.preference, staleTime: Infinity });
}

export function useSaveViewPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: shipmentsApi.savePreference,
    onMutate: (pref) => qc.setQueryData(shipmentsKeys.preference(), pref),
    onSuccess: (pref) => {
      qc.setQueryData(shipmentsKeys.preference(), pref);
      qc.invalidateQueries({ queryKey: [...shipmentsKeys.all, "list"] });
    },
  });
}

export function useCreateShipment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: shipmentsApi.create,
    onSuccess: () => qc.invalidateQueries({ queryKey: shipmentsKeys.all }),
  });
}

type ListKey = ReturnType<typeof shipmentsKeys.list>;

/**
 * Move a shipment to another stage (board drag and drop). Lists and the open file change at once;
 * if the server refuses, they go back. Everything is refetched when it settles.
 */
export function useMoveShipment() {
  const qc = useQueryClient();
  const person = useCurrentPerson();
  const me = { id: person?.id ?? "", initials: person?.initials ?? "" };
  return useMutation({
    mutationFn: ({ id, to, reason }: { id: string } & TransitionInput) => shipmentsApi.transition(id, { to, reason }),
    onMutate: async ({ id, to }) => {
      const lists = [...shipmentsKeys.all, "list"];
      await qc.cancelQueries({ queryKey: lists });
      await qc.cancelQueries({ queryKey: shipmentsKeys.detail(id), exact: true });
      const prev = qc.getQueriesData<ShipmentList>({ queryKey: lists });
      for (const [key, data] of prev) {
        const [, , filters, groupBy] = key as unknown as ListKey;
        if (data) qc.setQueryData(key, moveInList(data, filters, groupBy, id, to, me));
      }
      const file = qc.getQueryData<ShipmentDetail>(shipmentsKeys.detail(id));
      if (file) qc.setQueryData(shipmentsKeys.detail(id), withStage(file, to));
      return { prev, file };
    },
    onError: (_err, { id }, ctx) => {
      for (const [key, data] of ctx?.prev ?? []) qc.setQueryData(key, data);
      if (ctx?.file) qc.setQueryData(shipmentsKeys.detail(id), ctx.file);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: shipmentsKeys.all });
      // Operations shows the same shipments (its own module imports this one, so name the key here).
      void qc.invalidateQueries({ queryKey: ["operations"] });
    },
  });
}

export function useShipment(id: string) {
  return useQuery({ queryKey: shipmentsKeys.detail(id), queryFn: () => shipmentsApi.get(id), retry: (n, err) => (err as { status?: number }).status !== 404 && n < 1 });
}

export function useShipmentSteps(id: string, enabled = true) {
  return useQuery({ queryKey: shipmentsKeys.steps(id), queryFn: () => shipmentsApi.steps(id), enabled });
}

export function useShipmentRequirements(id: string, enabled = true) {
  return useQuery({ queryKey: shipmentsKeys.requirements(id), queryFn: () => shipmentsApi.requirements(id), enabled });
}

export function useShipmentMessages(id: string, enabled = true) {
  return useQuery({ queryKey: shipmentsKeys.messages(id), queryFn: () => shipmentsApi.messages(id), enabled });
}

export function useShipmentTasks(id: string, enabled = true) {
  return useQuery({ queryKey: shipmentsKeys.tasks(id), queryFn: () => shipmentsApi.tasks(id), enabled });
}

export function useSetTaskDone(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, done }: { taskId: string; done: boolean }) => shipmentsApi.setTaskDone(id, taskId, done),
    onMutate: async ({ taskId, done }) => {
      // A refetch already in flight would land after this and undo the tick.
      await qc.cancelQueries({ queryKey: shipmentsKeys.tasks(id) });
      qc.setQueryData<ShipmentTask[]>(shipmentsKeys.tasks(id), (prev) => prev?.map((t) => (t.id === taskId ? { ...t, done } : t)));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: shipmentsKeys.detail(id) }),
  });
}

export function useShipmentAction(id: string, action: "share" | "docpack" | "check") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (): Promise<ActionResult | CheckResult> =>
      action === "share" ? shipmentsApi.shareWithBuyer(id) : action === "docpack" ? shipmentsApi.generateDocPack(id) : shipmentsApi.runCrossCheck(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: shipmentsKeys.detail(id) }),
  });
}

/** Today's Monday in the tenant time zone. */
export function currentWeek(now = Date.now()): string {
  return weekStart(dayKey(now));
}

export const TIMELINE_WINDOW = { before: 16 * DAY, after: 45 * DAY };
