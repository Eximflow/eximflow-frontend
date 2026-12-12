/**
 * Saved report views on the real `/saved-views` endpoints (operationIds `list_saved_views`, `create_saved_view`,
 * `update_saved_view`, `delete_saved_view`) with `page = "report:<backend key>"`. `sort`, `columns`, `display`
 * (show + chart) and `group_by` are the view's own fields; `filters` holds the report filters (`rf`) and search (`q`). In mock mode the same operations run on F0's saved-views mock.
 */
import { callOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { reportDefinition } from "./catalogue";
import { fromBackendKey } from "./adapt";
import { reportViewPage, savedViewToReportView, viewStateToSavedView } from "./logic";
import type { ReportKey, ReportView, ReportViewState, SavedView } from "./types";
import type { CreateOpts } from "./api";

// `report:<backend key>` (ageing, realisation and incentives are named differently on the backend).
const page = (key: ReportKey) => reportViewPage(key) as Schema<"ViewPage">;

export function viewFromSaved(sv: SavedView, def = reportDefinition(fromBackendKey(String(sv.page).replace(/^report:/, "")) ?? "")): ReportView {
  if (!def) throw new Error(`Not a report view: ${sv.page}`);
  return savedViewToReportView(sv, def);
}

export async function listViewsVia(key: ReportKey, signal?: AbortSignal): Promise<ReportView[]> {
  const def = reportDefinition(key);
  if (!def) return [];
  const rows = await callOp("list_saved_views", { query: { page: page(key) }, signal });
  return rows.filter((v) => v.page === page(key)).map((v) => savedViewToReportView(v, def));
}

export async function createViewVia(key: ReportKey, body: { name: string; scope: Schema<"SavedViewScope">; state: ReportViewState }, opts?: CreateOpts): Promise<ReportView> {
  const def = reportDefinition(key);
  const sv = await callOp("create_saved_view", { body: { page: page(key), name: body.name.trim(), scope: body.scope, ...viewStateToSavedView(body.state, def) }, idempotencyKey: opts?.idempotencyKey });
  return viewFromSaved(sv, reportDefinition(key));
}

export async function updateViewVia(key: ReportKey, id: string, body: { name?: string; state?: ReportViewState }, ifMatch: string): Promise<ReportView> {
  const state = body.state ? viewStateToSavedView(body.state, reportDefinition(key)) : null;
  const sv = await callOp("update_saved_view", {
    path: { saved_view_id: id },
    body: { ...(body.name !== undefined ? { name: body.name.trim() } : {}), ...(state ? { filters: state.filters, group_by: state.group_by, sort: state.sort, columns: state.columns, display: state.display, layout: state.layout } : {}) },
    ifMatch,
  });
  return viewFromSaved(sv, reportDefinition(key));
}

export async function deleteViewVia(id: string): Promise<void> {
  await callOp("delete_saved_view", { path: { saved_view_id: id } });
}
