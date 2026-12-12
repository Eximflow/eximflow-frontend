"use client";

/**
 * Saved views (personal and team) and remembered view preferences per list page.
 *   GET/POST /saved-views · PATCH/DELETE /saved-views/{id} · GET/PUT/DELETE /me/view-preferences/{page}
 * A view stores the list's whole state: layout, grouping and (inside `filters`) the encoded clauses, search,
 * quick filters, sort, density and columns, so applying it restores the page exactly.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useMutation } from "@tanstack/react-query";
import { createMockStore, defineMockOp, etagOf, mockResponse, mockError, fromNow, DAY, HOUR, request, getApiMode } from "@/lib/api/core";
import { useOp, useOpMutation } from "@/lib/api/core/hooks";
import type { Schema } from "@/lib/api/core/typed";
import { RESTRICTED } from "@/lib/api/reports/adapt";
import { demoPerson } from "@/lib/auth/demo-person";

export type SavedView = Schema<"SavedViewRead">;
export type ViewPage = Schema<"ViewPage">;
export type ViewLayout = Schema<"ViewLayout">;
export type ViewPreference = Schema<"ViewPreferenceRead">;
export type SavedViewScope = Schema<"SavedViewScope">;

/**
 * List pages the contract's `ViewPage` enum knows (every key except `report:*`, which reports pass themselves).
 * `satisfies` checks each entry against the generated enum; a test checks every `useListState({ page })` key is here.
 */
export const VIEW_PAGES = ["shipments", "orders", "payments", "parties", "inbox", "approvals",
  "activity", "bank-submissions", "certificates", "claims", "customs-declarations", "documents", "forwards", "goods-receipts", "incentives", "invoices", "letters-of-credit", "licences", "price-lists", "products", "purchase-orders", "realisation-requests", "realisations", "receipts", "reminders", "remittances", "rfqs", "sales-enquiries", "sales-orders", "sales-pipeline", "sales-quotations", "screening", "scrips", "share-links", "stock", "tasks", "vendor-bills", "voice-notes", "returns", "guarantees", "job-work", "igst-check", "commissions"] as const satisfies readonly ViewPage[];

/** The list state a view carries inside `filters` (the rest is `layout` and `group_by`). */
export interface ViewFilters {
  f?: string[];
  q?: string;
  qf?: string[];
  s?: string;
  d?: "compact" | "comfortable";
  arch?: boolean;
  /** Column order, hidden columns and widths for the table layout. */
  cols?: { order?: string[]; hidden?: string[]; widths?: Record<string, number> };
}

// ---------- mock adapter ----------

const SEED: SavedView[] = [
  view("sv_demo_001", "shipments", "At sea this week", "team", { f: ["phase:in:in_transit"], s: "eta" }, "list", null, -9 * DAY),
  view("sv_demo_002", "shipments", "My blocked shipments", "user", { f: ["owner:in:me"], qf: ["blocked"] }, "list", "phase", -3 * DAY),
  view("sv_demo_003", "shipments", "Board by phase", "user", {}, "board", "phase", -26 * HOUR),
  view("sv_demo_004", "parties", "Buyers in Europe", "team", { f: ["role:in:buyer", "country:in:DE,NL,FR,ES,IT"] }, "list", "country", -12 * DAY),
  view("sv_demo_005", "orders", "Open quotations over 50k", "team", { f: ["value:gte:50000"] }, "list", "status", -6 * DAY),
  view("sv_demo_006", "patterns-demo", "Due this week (team)", "team", { qf: ["due_week"], s: "due" }, "list", null, -4 * DAY),
  view("sv_demo_007", "patterns-demo", "Large orders by buyer", "user", { f: ["value:gte:40000"], s: "-value" }, "list", "buyer", -2 * DAY),
];

function view(id: string, page: string, name: string, scope: SavedViewScope, filters: ViewFilters, layout: ViewLayout, group_by: string | null, ago: number): SavedView {
  return {
    id,
    page: page as ViewPage,
    name,
    scope,
    filters: filters as SavedView["filters"],
    layout,
    group_by,
    show_empty: false,
    owner_user_id: scope === "user" ? demoPerson().id : null,
    created_at: fromNow(ago),
    updated_at: fromNow(ago),
    version: 1,
  };
}

export const savedViewsStore = createMockStore<SavedView & { archived_at?: string | null }>(SEED, { idPrefix: "sv", label: "Saved view" });
const prefs = new Map<string, ViewPreference>();
const teamDefaults = new Map<string, ViewPreference>();

function defaultPref(page: string): ViewPreference {
  return { page: page as ViewPage, filters: {}, group_by: null, layout: "list", show_empty: false, source: "default", updated_at: null };
}

defineMockOp("list_saved_views", ({ query }) =>
  mockResponse(
    savedViewsStore
      .list({ filter: (v) => (!query?.page || v.page === query.page) && (v.scope === "team" || v.owner_user_id === demoPerson().id), sort: (a, b) => a.name.localeCompare(b.name) })
      .map(strip),
  ),
);
defineMockOp("get_saved_view", ({ path }) => mockResponse(strip(savedViewsStore.get(path!.saved_view_id))));
/** Columns a team view may not name: the backend checks them against the least-privileged role (`unknown_sort` / `unknown_column`). */
function checkTeamReportView(page: string, scope: string, sort: string | null | undefined, columns: string[] | null | undefined) {
  if (scope !== "team" || !page.startsWith("report:")) return;
  const restricted = RESTRICTED[page.slice("report:".length) as keyof typeof RESTRICTED] ?? [];
  if (sort && restricted.includes(sort.replace(/^-/, ""))) throw mockError(422, "A team view can't sort by this column", { code: "unknown_sort" }, "Unprocessable");
  if (columns?.some((c) => restricted.includes(c))) throw mockError(422, "A team view can't include this column", { code: "unknown_column" }, "Unprocessable");
}

defineMockOp("create_saved_view", ({ body }) => {
  const b = body!;
  if (!b.name.trim()) throw mockError(422, "Name the view", undefined, "Validation failed");
  checkTeamReportView(b.page, b.scope ?? "user", b.sort, b.columns);
  const now = new Date().toISOString();
  return mockResponse(
    strip(
      savedViewsStore.create({
        page: b.page,
        name: b.name.trim(),
        scope: b.scope ?? "user",
        filters: b.filters ?? {},
        layout: b.layout ?? "list",
        group_by: b.group_by ?? null,
        sort: b.sort ?? null,
        columns: b.columns ?? null,
        display: b.display ?? {},
        show_empty: b.show_empty ?? false,
        owner_user_id: (b.scope ?? "user") === "user" ? demoPerson().id : null,
        created_at: now,
        updated_at: now,
      }),
    ),
  );
});
defineMockOp("update_saved_view", ({ path, body, ifMatch }) => {
  // An explicit null clears sort, columns, group_by and display; for any other field it means "unchanged".
  const clearable = new Set(["sort", "columns", "group_by", "display"]);
  const patch = Object.fromEntries(Object.entries(body ?? {}).filter(([k, v]) => v !== undefined && (v !== null || clearable.has(k)))) as Partial<SavedView>;
  const existing = savedViewsStore.get(path!.saved_view_id);
  checkTeamReportView(existing.page, existing.scope, "sort" in patch ? patch.sort : existing.sort, "columns" in patch ? patch.columns : existing.columns);
  return mockResponse(strip(savedViewsStore.update(path!.saved_view_id, patch, ifMatch)));
});
defineMockOp("delete_saved_view", ({ path }) => {
  savedViewsStore.remove(path!.saved_view_id);
  return mockResponse(undefined);
});
defineMockOp("get_view_preference", ({ path }) => mockResponse(prefs.get(path!.page) ?? teamDefaults.get(path!.page) ?? defaultPref(path!.page)));
defineMockOp("put_view_preference", ({ path, body }) => {
  const p: ViewPreference = { ...defaultPref(path!.page), ...prefs.get(path!.page), ...(body ?? {}), source: "user", updated_at: new Date().toISOString() } as ViewPreference;
  prefs.set(path!.page, p);
  return mockResponse(p);
});
defineMockOp("reset_view_preference", ({ path }) => {
  prefs.delete(path!.page);
  return mockResponse(teamDefaults.get(path!.page) ?? defaultPref(path!.page));
});

function strip(v: SavedView & { archived_at?: string | null }): SavedView {
  const { archived_at: _a, ...rest } = v;
  void _a;
  return rest;
}

/** Test helper: back to the seed. */
export function resetSavedViewsMock() {
  savedViewsStore.reset();
  prefs.clear();
  teamDefaults.clear();
}

// ---------- hooks ----------

const asPage = (page: string) => page as ViewPage;

/** Whether saved views work on this page (reports pass their own `report:<key>`; the dev catalogue page `patterns-demo` has them in mock mode only). */
export function savedViewsSupported(page: string): boolean {
  if (page === "patterns-demo") return getApiMode() === "mock";
  return page.startsWith("report:") || (VIEW_PAGES as readonly string[]).includes(page);
}

export function useSavedViews(page: string) {
  return useOp("list_saved_views", { query: { page: asPage(page) } }, { staleTime: 60_000, enabled: savedViewsSupported(page) });
}

export function useCreateSavedView() {
  return useOpMutation("create_saved_view", { invalidate: ["saved-views"] });
}

export function useUpdateSavedView() {
  return useOpMutation("update_saved_view", { invalidate: ["saved-views"] });
}

export function useDeleteSavedView() {
  return useOpMutation("delete_saved_view", { invalidate: ["saved-views"] });
}

export function useViewPreference(page: string, enabled = true) {
  return useOp("get_view_preference", { path: { page: asPage(page) } }, { staleTime: 5 * 60_000, enabled });
}

export function usePutViewPreference() {
  return useOpMutation("put_view_preference", { invalidate: [["me", "get_view_preference"]] });
}

export function useResetViewPreference() {
  return useOpMutation("reset_view_preference", { invalidate: [["me", "get_view_preference"]] });
}

/**
 * Make a layout the team's default for a page (owners/admins).
 * MOCK: PUT /view-preferences/{page}/team not in openapi.json (listed in API_PLAN §1).
 */
export function useSetTeamDefault(page: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schema<"ViewPreferenceWrite">) => {
      if (getApiMode() === "http") return request<ViewPreference>(`/view-preferences/${encodeURIComponent(page)}/team`, { method: "PUT", body });
      const p = { ...defaultPref(page), ...body, source: "team", updated_at: new Date().toISOString() } as ViewPreference;
      teamDefaults.set(page, p);
      return mockResponse(p);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["me", "get_view_preference"] }),
  });
}

export { etagOf };
