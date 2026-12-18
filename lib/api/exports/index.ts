"use client";

/**
 * List exports as jobs (plan §5.9): `POST /exports` → 202 job, `GET /exports/{id}` until ready, signed download.
 *   const start = useStartExport();  start({ resource: "parties", format: "xlsx", columns, filters })
 * The person gets a toast while it runs and a "Download" link when it is ready; nothing blocks the page.
 */
import { useCallback } from "react";
import { callOp, createMockStore, defineMockOp, errorMessage, mockError, mockResponse, type QueryValue } from "@/lib/api/core";
import { useOp } from "@/lib/api/core/hooks";
import type { Schema } from "@/lib/api/core/typed";
import { demoPerson } from "@/lib/auth/demo-person";

export type ExportJob = Schema<"ExportRead">;
export type ExportResource = Schema<"ExportResource">;
export type ExportFormat = Schema<"app__core__record_constants__ExportFormat">;
/**
 * A list's current filter as `POST /exports` accepts it. The contract types `ExportCreate.filters` as a free map
 * (lists and reports share it); these are the list filters the backend's `ExportFilters` model validates.
 * Mirrors `eximflow-backend/app/schemas/export.py::ExportFilters` (applied by `ExportCreate.list_filters()`); keep in step.
 */
export type ExportFilters = {
  destination_country?: string[];
  etd_from?: string;
  etd_to?: string;
  category?: string | null;
  hs_chapter?: string;
  hs_chapter_empty?: boolean;
  country?: string | null;
  created_from?: string | null;
  created_to?: string | null;
  customer_id?: string | null;
  include_archived?: boolean;
  include_inactive: boolean;
  is_dg?: boolean | null;
  q?: string | null;
  role?: string | null;
  party_ids?: string[];
  roles_any?: string[];
  registrations?: number;
  status?: string[];
  trade_direction?: string | null;
};
export type ExportResourceInfo = Schema<"ExportResourceRead">;

const FILTER_KEYS: (keyof ExportFilters)[] = ["registrations", "destination_country", "etd_from", "etd_to", "category", "hs_chapter", "hs_chapter_empty", "country", "created_from", "created_to", "customer_id", "include_inactive", "is_dg", "q", "role", "status", "trade_direction"];

/** The part of a list's API query the export endpoint understands (the rest is dropped, never guessed). */
export function exportFiltersFrom(query: Record<string, QueryValue>): ExportFilters {
  const out: Record<string, unknown> = {};
  for (const k of FILTER_KEYS) {
    const v = query[k];
    if (v === undefined || v === null || v === "") continue;
    if (k === "role" && Array.isArray(v) && v.length > 1) out.roles_any = v.map(String);
    else if (k === "registrations") out.registrations = Number(v);
    else if (k === "status" || k === "destination_country") out[k] = Array.isArray(v) ? v.map(String) : [String(v)];
    else if (k === "include_inactive" || k === "is_dg" || k === "hs_chapter_empty") out[k] = v === true || v === "true";
    else out[k] = Array.isArray(v) ? String(v[0]) : String(v);
  }
  out.include_inactive = query.include_archived === true || out.include_inactive === true;
  return out as ExportFilters;
}

// ---------- mock adapter ----------

const RESOURCES: ExportResourceInfo[] = [
  res("parties", "Parties", ["legal_name:Legal name", "display_name:Display name", "roles:Roles", "country:Country", "tax_id:Tax ID", "email:Email", "phone:Phone", "default_currency:Currency", "payment_terms_days:Payment terms (days)"], ["q", "role", "country", "include_inactive"]),
  res("products", "Products", ["sku:SKU", "name:Name", "hs_code:HS code", "unit:Unit", "category:Category", "is_dg:Dangerous goods"], ["q", "category", "hs_chapter", "hs_chapter_empty", "is_dg", "include_inactive"]),
  res("shipments", "Shipments", ["ref:Reference", "customer:Customer", "route:Route", "risk:Risk", "owner:Owner", "buyer:Buyer", "phase:Phase", "pol:Port of loading", "pod:Port of discharge", "etd:ETD", "eta:ETA", "value:Value", "currency:Currency"], ["q", "status", "trade_direction", "created_from", "created_to", "destination_country", "etd_from", "etd_to"]),
  res("quotations", "Quotations", ["number:Number", "customer:Customer", "status:Status", "valid_until:Valid until", "total:Total", "currency:Currency"], ["q", "status", "customer_id"]),
  res("sales_orders", "Sales orders", ["number:Number", "customer:Customer", "status:Status", "order_date:Order date", "total:Total", "currency:Currency"], ["q", "status", "customer_id"]),
  res("invoices", "Invoices", ["number:Number", "customer:Customer", "status:Status", "issue_date:Issue date", "due_date:Due date", "total:Total", "balance:Balance", "currency:Currency"], ["q", "status", "customer_id"]),
  res("price_lists", "Price lists", ["name:Name", "currency:Currency", "valid_from:Valid from", "valid_to:Valid to"], ["q"]),
];

function res(resource: ExportResource, label: string, cols: string[], filters: string[]): ExportResourceInfo {
  return { resource, label, filters, columns: cols.map((c, i) => ({ key: c.split(":")[0], label: c.split(":")[1], default: i < 6 })) };
}

const store = createMockStore<ExportJob & { version?: number }>([], { idPrefix: "exp", label: "Export" });
/** Mock jobs finish after this long (tests set 0). */
export const mockExportTiming = { runMs: 1400 };

defineMockOp("list_export_resources", () => mockResponse(RESOURCES));
defineMockOp("list_exports", ({ query }) => mockResponse(store.page({ cursor: query?.cursor, limit: query?.limit ?? 20 })));
defineMockOp("get_export", ({ path }) => mockResponse(store.get(path!.export_id)));
defineMockOp("create_export", ({ body }) => {
  const b = body!;
  const info = RESOURCES.find((r) => r.resource === b.resource);
  if (!info) throw mockError(422, "Unknown export", undefined, "Validation failed");
  const columns = b.columns?.length ? b.columns : info.columns.filter((c) => c.default).map((c) => c.key);
  const format = b.format ?? "xlsx";
  const now = new Date().toISOString();
  const job = store.create({
    resource: b.resource,
    resource_label: info.label,
    columns,
    filters: (b.filters ?? {}) as ExportJob["filters"],
    format,
    status: "queued",
    created_at: now,
    created_by: demoPerson().id,
    started_at: null,
    finished_at: null,
    file_name: null,
    row_count: null,
    size_bytes: null,
    error: null,
    expires_at: null,
  } as Omit<ExportJob, "id">);
  setTimeout(() => store.update(job.id, { status: "running", started_at: new Date().toISOString() }), Math.min(200, mockExportTiming.runMs / 2));
  setTimeout(() => {
    const header = columns.map((k) => info.columns.find((c) => c.key === k)?.label ?? k).join(",");
    const url = `data:text/csv;charset=utf-8,${encodeURIComponent(header + "\n")}`;
    store.update(job.id, {
      status: "ready",
      finished_at: new Date().toISOString(),
      file_name: `${b.resource}-${now.slice(0, 10)}.${format === "csv" ? "csv" : "xlsx"}`,
      row_count: 38,
      size_bytes: 18_420,
      download_url: url,
      download_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });
  }, mockExportTiming.runMs);
  return mockResponse(job);
});

export function resetExportsMock() {
  store.reset();
}

// ---------- hooks ----------

export function useExportResources() {
  return useOp("list_export_resources", undefined, { staleTime: 10 * 60_000 });
}

export interface ExportCallbacks {
  onQueued?: (job: ExportJob) => void;
  onReady?: (job: ExportJob) => void;
  onFailed?: (message: string) => void;
}

/** Poll a job until it is ready or failed (1 s, then 2 s, capped at ~2 minutes). */
export async function waitForExport(id: string, opts: { signal?: AbortSignal; intervalMs?: number } = {}): Promise<ExportJob> {
  const started = Date.now();
  let wait = opts.intervalMs ?? 1000;
  for (;;) {
    const job = await callOp("get_export", { path: { export_id: id }, signal: opts.signal });
    if (job.status === "ready" || job.status === "failed" || job.status === "expired") return job;
    if (Date.now() - started > 120_000) return job;
    await new Promise((r) => setTimeout(r, wait));
    wait = Math.min(wait * 1.5, 2500);
  }
}

/** Start an export job and follow it; callbacks drive the toasts. */
export function useStartExport() {
  return useCallback(async (body: Schema<"ExportCreate">, cb: ExportCallbacks = {}) => {
    try {
      const job = await callOp("create_export", { body });
      cb.onQueued?.(job);
      const done = await waitForExport(job.id);
      if (done.status === "ready") cb.onReady?.(done);
      else cb.onFailed?.(done.error ?? "");
      return done;
    } catch (err) {
      cb.onFailed?.(errorMessage(err));
      return null;
    }
  }, []);
}
