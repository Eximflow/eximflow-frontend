"use client";

/**
 * OPS-01/OPS-02 data: the operator (`GET /ops/v1/me`, the console's gate) and insights (`/ops/v1/insights/…`).
 * One interface, an http adapter on `opsRequest()` (paths from the generated contract) and the mock adapter,
 * picked per call like every domain (`byMode`), plus the TanStack Query hooks the screens use.
 */
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { opMeta, type OperationId } from "@/lib/api/core/ops";
import { fillPath } from "@/lib/api/core/typed";
import { byMode } from "@/lib/api/setup/adapter";
import { OPS_PREFIX } from "./config";
import { opsRequest } from "./http";
import { opsMock } from "./mock";
import type { InsightsQuery, OpsInsightsDetail, OpsInsightsList, OpsInsightsRefreshed, OpsOperator, WorkspaceInsightsQuery } from "./types";

export interface OpsApi {
  me(opts?: { quiet401?: boolean }): Promise<OpsOperator>;
  listInsights(query?: InsightsQuery): Promise<OpsInsightsList>;
  getInsights(workspaceId: string, query?: WorkspaceInsightsQuery): Promise<OpsInsightsDetail>;
  refreshInsights(): Promise<OpsInsightsRefreshed>;
}

/** An ops operation's path without the `/ops/v1` prefix, with its path parameters filled in. */
export function opsPath(id: OperationId, params?: Record<string, unknown>): string {
  const { path } = opMeta(id);
  if (!path.startsWith(`${OPS_PREFIX}/`)) throw new Error(`${String(id)} is not an /ops/v1 operation`);
  return fillPath(path.slice(OPS_PREFIX.length), params);
}

export const opsHttp: OpsApi = {
  me: (opts) => opsRequest<OpsOperator>(opsPath("get_ops_me"), { quiet401: opts?.quiet401 }),
  listInsights: (query) => opsRequest<OpsInsightsList>(opsPath("list_insights"), { query }),
  getInsights: (workspaceId, query) => opsRequest<OpsInsightsDetail>(opsPath("get_insights", { workspace_id: workspaceId }), { query }),
  refreshInsights: () => opsRequest<OpsInsightsRefreshed>(opsPath("refresh_insights"), { method: "POST" }),
};

export const opsApi = byMode<OpsApi>({ mock: opsMock, http: opsHttp });

export const opsKeys = {
  all: ["ops"] as const,
  me: ["ops", "me"] as const,
  insights: (query: InsightsQuery) => ["ops", "insights", "list", query] as const,
  workspace: (workspaceId: string, query: WorkspaceInsightsQuery) => ["ops", "insights", "workspace", workspaceId, query] as const,
};

/** The signed-in operator; the gate's call (a 401 here never ends the session: see `opsRequest`). */
export function useOpsMe(options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: opsKeys.me, queryFn: () => opsApi().me({ quiet401: true }), enabled: options.enabled ?? true, staleTime: 60_000 });
}

export function useInsights(query: InsightsQuery) {
  return useQuery({ queryKey: opsKeys.insights(query), queryFn: () => opsApi().listInsights(query), placeholderData: keepPreviousData });
}

export function useWorkspaceInsights(workspaceId: string, query: WorkspaceInsightsQuery, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: opsKeys.workspace(workspaceId, query), queryFn: () => opsApi().getInsights(workspaceId, query), placeholderData: keepPreviousData, enabled: options.enabled ?? true });
}

/** `POST /ops/v1/insights/refresh` (operators only): queues today's snapshots; figures update in a few minutes. */
export function useRefreshInsights() {
  return useMutation({ mutationFn: () => opsApi().refreshInsights() });
}
