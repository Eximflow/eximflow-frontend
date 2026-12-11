"use client";

/**
 * OPS-06/OPS-07 Workspaces data (backend #715, #716, #717): the list and detail (`/ops/v1/workspaces`), suspend and resume,
 * the AI override and the usage limits of one workspace. An http adapter on `opsRequest()` (paths from the generated
 * contract), the mock adapter, and the TanStack Query hooks the screens use. No business records: the API sends none.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { byMode } from "@/lib/api/setup/adapter";
import { opsPath } from "./insights";
import { opsRequest } from "./http";
import { workspacesMock } from "./mock";
import type { OpsAIOverride, OpsAIOverrideWrite, OpsLimits, OpsLimitsWrite, OpsWorkspaceDetail, OpsWorkspaceRow, WorkspacesQuery } from "./types";

export interface WorkspacesApi {
  list(query?: WorkspacesQuery): Promise<OpsWorkspaceRow[]>;
  get(tenantId: string): Promise<OpsWorkspaceDetail>;
  suspend(tenantId: string, reason: string): Promise<OpsWorkspaceDetail>;
  resume(tenantId: string, note?: string | null): Promise<OpsWorkspaceDetail>;
  putAiOverride(tenantId: string, body: OpsAIOverrideWrite): Promise<OpsAIOverride>;
  getLimits(tenantId: string): Promise<OpsLimits>;
  putLimits(tenantId: string, body: OpsLimitsWrite): Promise<OpsLimits>;
}

export const workspacesHttp: WorkspacesApi = {
  list: (query) => opsRequest<OpsWorkspaceRow[]>(opsPath("ops_list_workspaces"), { query }),
  get: (tenantId) => opsRequest<OpsWorkspaceDetail>(opsPath("ops_get_workspace", { tenant_id: tenantId })),
  suspend: (tenantId, reason) => opsRequest<OpsWorkspaceDetail>(opsPath("ops_suspend_workspace", { tenant_id: tenantId }), { method: "POST", body: { reason } }),
  resume: (tenantId, note) => opsRequest<OpsWorkspaceDetail>(opsPath("ops_resume_workspace", { tenant_id: tenantId }), { method: "POST", body: note ? { note } : {} }),
  putAiOverride: (tenantId, body) => opsRequest<OpsAIOverride>(opsPath("ops_put_ai_override", { tenant_id: tenantId }), { method: "PUT", body }),
  getLimits: (tenantId) => opsRequest<OpsLimits>(opsPath("get_workspace_limits", { tenant_id: tenantId })),
  putLimits: (tenantId, body) => opsRequest<OpsLimits>(opsPath("put_workspace_limits", { tenant_id: tenantId }), { method: "PUT", body }),
};

export const workspacesApi = byMode<WorkspacesApi>({ mock: workspacesMock, http: workspacesHttp });

export const workspaceKeys = {
  all: ["ops", "workspaces"] as const,
  list: (query: WorkspacesQuery) => ["ops", "workspaces", "list", query] as const,
  detail: (tenantId: string) => ["ops", "workspaces", "detail", tenantId] as const,
  limits: (tenantId: string) => ["ops", "workspaces", "limits", tenantId] as const,
};

export function useOpsWorkspaces(query: WorkspacesQuery) {
  return useQuery({ queryKey: workspaceKeys.list(query), queryFn: () => workspacesApi().list(query), placeholderData: keepPreviousData });
}

export function useOpsWorkspace(tenantId: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: workspaceKeys.detail(tenantId), queryFn: () => workspacesApi().get(tenantId), enabled: options.enabled ?? true });
}

/** A hold change answers with the fresh detail: it replaces the cached one, and the lists refetch. */
function useHoldMutation<V>(fn: (tenantId: string, v: V) => Promise<OpsWorkspaceDetail>, tenantId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: V) => fn(tenantId, v),
    onSuccess: (data) => qc.setQueryData(workspaceKeys.detail(tenantId), data),
    onSettled: () => qc.invalidateQueries({ queryKey: workspaceKeys.all }),
  });
}

export function useSuspendWorkspace(tenantId: string) {
  return useHoldMutation<string>((id, reason) => workspacesApi().suspend(id, reason), tenantId);
}

export function useResumeWorkspace(tenantId: string) {
  return useHoldMutation<string | null>((id, note) => workspacesApi().resume(id, note), tenantId);
}

export function useSaveAiOverride(tenantId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OpsAIOverrideWrite) => workspacesApi().putAiOverride(tenantId, body),
    onSuccess: (data) => qc.setQueryData<OpsWorkspaceDetail>(workspaceKeys.detail(tenantId), (d) => (d ? { ...d, ai_override: data } : d)),
  });
}

export function useWorkspaceLimits(tenantId: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: workspaceKeys.limits(tenantId), queryFn: () => workspacesApi().getLimits(tenantId), enabled: options.enabled ?? true });
}

export function useSaveLimits(tenantId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OpsLimitsWrite) => workspacesApi().putLimits(tenantId, body),
    onSuccess: (data) => qc.setQueryData(workspaceKeys.limits(tenantId), data),
  });
}
