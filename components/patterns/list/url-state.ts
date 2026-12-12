"use client";

/**
 * Everything a list page shows lives in the URL (plan §2 "URL state"): view, search, filters, quick filters,
 * grouping, sort, density, archived, applied saved view. Shareable, and the back button undoes a change.
 *
 *   ?v=board&q=noor&f=status:in:planning,booked&qf=mine&g=status&s=-eta,ref&d=c&arch=1&sv=view_123
 *
 * Only values that differ from the page's defaults are written, so a fresh page has a clean URL.
 */
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import type { QueryValue } from "@/lib/api/core/config";
import { useCurrentPerson } from "@/lib/auth/use-current-person";
import { clausesToQuery, decodeClause, encodeClause, matchAll, type FilterClause, type FilterField } from "./filters";

export type ListView = "list" | "split" | "board" | "timeline" | "calendar" | "map";
export type Density = "compact" | "comfortable";

export interface SortSpec {
  id: string;
  desc: boolean;
}

export interface QuickFilter {
  id: string;
  label: string;
  /** Clauses this chip adds. A `user` clause may use "me" for the signed-in person. */
  clauses: FilterClause[];
  /** Count shown on the chip, when the API returns one. */
  count?: number;
}

export interface ListSnapshot {
  view: ListView;
  q: string;
  filters: FilterClause[];
  quick: string[];
  group: string | null;
  sort: SortSpec[];
  density: Density;
  archived: boolean;
  savedView: string | null;
}

export type ListDefaults = Partial<ListSnapshot>;

export const BASE_DEFAULTS: ListSnapshot = {
  view: "list",
  q: "",
  filters: [],
  quick: [],
  group: null,
  sort: [],
  density: "comfortable",
  archived: false,
  savedView: null,
};

const VIEWS: ListView[] = ["list", "split", "board", "timeline", "calendar", "map"];

export function encodeSort(sort: readonly SortSpec[]): string {
  return sort.map((s) => (s.desc ? "-" : "") + s.id).join(",");
}

export function decodeSort(raw: string | null): SortSpec[] {
  if (!raw) return [];
  return raw
    .split(",")
    .filter(Boolean)
    .map((p) => (p.startsWith("-") ? { id: p.slice(1), desc: true } : { id: p, desc: false }));
}

const key = (prefix: string, k: string) => (prefix ? `${prefix}.${k}` : k);

export function parseListParams(params: URLSearchParams | { get(k: string): string | null; getAll(k: string): string[] }, defaults: ListDefaults = {}, prefix = ""): ListSnapshot {
  const d = { ...BASE_DEFAULTS, ...defaults };
  const v = params.get(key(prefix, "v")) as ListView | null;
  const fRaw = params.getAll(key(prefix, "f"));
  const sRaw = params.get(key(prefix, "s"));
  const gRaw = params.get(key(prefix, "g"));
  const qfRaw = params.get(key(prefix, "qf"));
  const dRaw = params.get(key(prefix, "d"));
  return {
    view: v && VIEWS.includes(v) ? v : d.view,
    q: params.get(key(prefix, "q")) ?? d.q,
    filters: fRaw.length ? fRaw.map(decodeClause).filter((c): c is FilterClause => !!c) : d.filters,
    quick: qfRaw !== null ? qfRaw.split(",").filter(Boolean) : d.quick,
    group: gRaw !== null ? (gRaw === "none" ? null : gRaw) : d.group,
    sort: sRaw !== null ? decodeSort(sRaw) : d.sort,
    density: dRaw === "c" ? "compact" : dRaw === "r" ? "comfortable" : d.density,
    archived: params.get(key(prefix, "arch")) === "1" ? true : d.archived,
    savedView: params.get(key(prefix, "sv")) ?? d.savedView,
  };
}

/** Write `snap` onto `base` (other params are kept), omitting values equal to the defaults. */
export function serializeListParams(snap: ListSnapshot, defaults: ListDefaults = {}, base: URLSearchParams = new URLSearchParams(), prefix = ""): URLSearchParams {
  const d = { ...BASE_DEFAULTS, ...defaults };
  const out = new URLSearchParams(base);
  for (const k of ["v", "q", "f", "qf", "g", "s", "d", "arch", "sv"]) out.delete(key(prefix, k));
  if (snap.view !== d.view) out.set(key(prefix, "v"), snap.view);
  if (snap.q.trim() && snap.q !== d.q) out.set(key(prefix, "q"), snap.q);
  const enc = snap.filters.map(encodeClause);
  if (enc.join("|") !== d.filters.map(encodeClause).join("|")) for (const f of enc) out.append(key(prefix, "f"), f);
  if (snap.quick.join(",") !== d.quick.join(",")) out.set(key(prefix, "qf"), snap.quick.join(","));
  if (snap.group !== d.group) out.set(key(prefix, "g"), snap.group ?? "none");
  if (encodeSort(snap.sort) !== encodeSort(d.sort)) out.set(key(prefix, "s"), encodeSort(snap.sort));
  if (snap.density !== d.density) out.set(key(prefix, "d"), snap.density === "compact" ? "c" : "r");
  if (snap.archived) out.set(key(prefix, "arch"), "1");
  if (snap.savedView) out.set(key(prefix, "sv"), snap.savedView);
  return out;
}

export interface UseListStateOptions<Row> {
  /** Page key: saved views and view preferences are stored under it ("shipments", "parties"). */
  page: string;
  defaults?: ListDefaults;
  fields?: FilterField<Row>[];
  quickFilters?: QuickFilter[];
  /** Two lists on one page (a record's tab) need separate URL keys: `prefix: "lines"` → `lines.f=…`. */
  prefix?: string;
  /** Map the sort to the API's `sort` param (default "-eta,ref"); return {} to sort client-side only. */
  sortToQuery?: (sort: SortSpec[]) => Record<string, QueryValue>;
}

export interface ListState<Row = unknown> extends ListSnapshot {
  page: string;
  defaults: ListSnapshot;
  fields: FilterField<Row>[];
  quickFilters: QuickFilter[];
  /** Filters + the active quick filters' clauses. */
  clauses: FilterClause[];
  /** The query params for the list endpoint (`q`, filters, `sort`, `group_by`, `include_archived`). */
  apiQuery: Record<string, QueryValue>;
  /** Anything differs from the defaults (shows "Clear all" and "Save view"). */
  isFiltered: boolean;
  set: (patch: Partial<ListSnapshot>, opts?: { history?: "push" | "replace" }) => void;
  setFilters: (filters: FilterClause[]) => void;
  toggleQuick: (id: string) => void;
  reset: () => void;
  /** Filter, search and sort rows on the client (mock adapters and small lists). */
  apply: (rows: readonly Row[], opts?: { search?: (row: Row) => string }) => Row[];
}

function sameSnapshot(a: ListSnapshot, b: ListSnapshot): boolean {
  return serializeListParams(a, b).toString() === "";
}

function sortRows<Row>(rows: Row[], sort: SortSpec[], fields: FilterField<Row>[]): Row[] {
  if (!sort.length) return rows;
  const get = (row: Row, id: string) => {
    const f = fields.find((x) => x.id === id);
    return f?.value ? f.value(row) : (row as Record<string, unknown>)[id];
  };
  return [...rows].sort((a, b) => {
    for (const s of sort) {
      const x = get(a, s.id);
      const y = get(b, s.id);
      const c = compareValues(x, y);
      if (c) return s.desc ? -c : c;
    }
    return 0;
  });
}

/** Compare cell values for sorting: decimals exactly, dates and text naturally, empty last. */
export function compareValues(x: unknown, y: unknown): number {
  const ex = x === null || x === undefined || x === "";
  const ey = y === null || y === undefined || y === "";
  if (ex || ey) return ex && ey ? 0 : ex ? 1 : -1;
  if (typeof x === "number" && typeof y === "number") return x - y;
  const sx = typeof x === "object" && x && "amount" in x ? String((x as { amount: string }).amount) : String(x);
  const sy = typeof y === "object" && y && "amount" in y ? String((y as { amount: string }).amount) : String(y);
  if (/^-?\d+(\.\d+)?$/.test(sx) && /^-?\d+(\.\d+)?$/.test(sy)) {
    const a = Number.parseFloat(sx);
    const b = Number.parseFloat(sy);
    if (a !== b) return a < b ? -1 : 1;
  }
  return sx.localeCompare(sy, undefined, { numeric: true, sensitivity: "base" });
}

export function useListState<Row = unknown>(opts: UseListStateOptions<Row>): ListState<Row> {
  const meId = useCurrentPerson()?.id;
  const params = useSearchParams();
  const pathname = usePathname();
  const { page, prefix = "", fields = [], quickFilters = [], sortToQuery } = opts;
  const defaultsKey = JSON.stringify(opts.defaults ?? {});
  // eslint-disable-next-line react-hooks/exhaustive-deps -- defaults compared by value
  const defaults = useMemo<ListSnapshot>(() => ({ ...BASE_DEFAULTS, ...(opts.defaults ?? {}) }), [defaultsKey]);
  const paramsKey = params.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- params compared by string
  const snap = useMemo(() => parseListParams(params, defaults, prefix), [paramsKey, defaults, prefix]);

  const set = useCallback(
    (patch: Partial<ListSnapshot>, o: { history?: "push" | "replace" } = {}) => {
      const current = parseListParams(new URLSearchParams(window.location.search), defaults, prefix);
      const next = { ...current, ...patch };
      // Any change other than applying a view detaches the page from its saved view.
      if (!("savedView" in patch) && !sameSnapshot(next, current)) next.savedView = null;
      const qs = serializeListParams(next, defaults, new URLSearchParams(window.location.search), prefix).toString();
      const url = `${pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
      if ((o.history ?? (patch.q !== undefined ? "replace" : "push")) === "push") window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [defaults, pathname, prefix],
  );

  const quickClauses = useMemo(() => quickFilters.filter((qf) => snap.quick.includes(qf.id)).flatMap((qf) => qf.clauses), [quickFilters, snap.quick]);
  const clauses = useMemo(() => [...snap.filters, ...quickClauses], [snap.filters, quickClauses]);

  const apiQuery = useMemo(() => {
    const q: Record<string, QueryValue> = clausesToQuery(clauses, fields as FilterField<unknown>[]);
    if (snap.q.trim()) q.q = snap.q.trim();
    Object.assign(q, sortToQuery ? sortToQuery(snap.sort) : snap.sort.length ? { sort: encodeSort(snap.sort) } : {});
    if (snap.group) q.group_by = snap.group;
    if (snap.archived) q.include_archived = true;
    return q;
  }, [clauses, fields, snap.q, snap.sort, snap.group, snap.archived, sortToQuery]);

  const apply = useCallback(
    (rows: readonly Row[], o: { search?: (row: Row) => string } = {}) => {
      const q = snap.q.trim().toLowerCase();
      // While /me is loading a "me" clause has no person to match: nothing matches (never a fixed fallback id).
      const needsMe = clauses.some((c) => c.values.includes("me") && fields.find((f) => f.id === c.field)?.type === "user");
      let out = needsMe && !meId ? [] : rows.filter((r) => matchAll(r, clauses, fields, { me: meId }));
      if (q) out = out.filter((r) => (o.search ? o.search(r) : JSON.stringify(r)).toLowerCase().includes(q));
      return sortRows(out, snap.sort, fields);
    },
    [clauses, fields, snap.q, snap.sort, meId],
  );

  const isFiltered = snap.filters.length > 0 || snap.quick.length > 0 || snap.q.trim() !== "" || snap.archived;

  return {
    ...snap,
    page,
    defaults,
    fields,
    quickFilters,
    clauses,
    apiQuery,
    isFiltered,
    set,
    setFilters: (filters) => set({ filters }),
    toggleQuick: (id) => set({ quick: snap.quick.includes(id) ? snap.quick.filter((x) => x !== id) : [...snap.quick, id] }),
    reset: () => set({ q: "", filters: [], quick: [], archived: false, savedView: null }),
    apply,
  };
}
