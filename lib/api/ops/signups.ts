"use client";

/**
 * OPS-05 Sign-ups data (backend #713): the approval switch (`/ops/v1/settings/signup-approval`), the list
 * (`/ops/v1/signups?status`) and the decisions (`/ops/v1/signups/{tenant_id}/approve|decline`). An http adapter on
 * `opsRequest()` (paths from the generated contract), the mock adapter, and the TanStack Query hooks the screen uses.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { byMode } from "@/lib/api/setup/adapter";
import { opsPath } from "./insights";
import { opsRequest } from "./http";
import { signupsMock } from "./mock";
import type { OpsSignup, SignupApprovalSetting, SignupStatus } from "./types";

export interface SignupsApi {
  getApproval(): Promise<SignupApprovalSetting>;
  putApproval(required: boolean): Promise<SignupApprovalSetting>;
  list(status: SignupStatus): Promise<OpsSignup[]>;
  approve(tenantId: string, note?: string | null): Promise<OpsSignup>;
  decline(tenantId: string, reason: string): Promise<OpsSignup>;
}

export const signupsHttp: SignupsApi = {
  getApproval: () => opsRequest<SignupApprovalSetting>(opsPath("get_signup_approval")),
  putApproval: (required) => opsRequest<SignupApprovalSetting>(opsPath("put_signup_approval"), { method: "PUT", body: { required } }),
  list: (status) => opsRequest<OpsSignup[]>(opsPath("list_signups"), { query: { status, limit: 500 } }),
  approve: (tenantId, note) => opsRequest<OpsSignup>(opsPath("approve_signup", { tenant_id: tenantId }), { method: "POST", body: note ? { note } : {} }),
  decline: (tenantId, reason) => opsRequest<OpsSignup>(opsPath("decline_signup", { tenant_id: tenantId }), { method: "POST", body: { reason } }),
};

export const signupsApi = byMode<SignupsApi>({ mock: signupsMock, http: signupsHttp });

export const signupKeys = {
  all: ["ops", "signups"] as const,
  setting: ["ops", "signups", "setting"] as const,
  list: (status: SignupStatus) => ["ops", "signups", "list", status] as const,
};

export function useSignupApproval() {
  return useQuery({ queryKey: signupKeys.setting, queryFn: () => signupsApi().getApproval() });
}

export function useSetSignupApproval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (required: boolean) => signupsApi().putApproval(required),
    onSuccess: (data) => qc.setQueryData(signupKeys.setting, data),
  });
}

export function useSignups(status: SignupStatus, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: signupKeys.list(status), queryFn: () => signupsApi().list(status), enabled: options.enabled ?? true });
}

/** Pending sign-ups (the nav badge and the Pending tab share this query). Lists ask for the API's maximum (500), so the badge counts up to 500. */
export function usePendingSignups() {
  return useSignups("pending");
}

export function useApproveSignup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { tenantId: string; note?: string | null }) => signupsApi().approve(v.tenantId, v.note),
    onSettled: () => qc.invalidateQueries({ queryKey: signupKeys.all }),
  });
}

export function useDeclineSignup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { tenantId: string; reason: string }) => signupsApi().decline(v.tenantId, v.reason),
    onSettled: () => qc.invalidateQueries({ queryKey: signupKeys.all }),
  });
}
