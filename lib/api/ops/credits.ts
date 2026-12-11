"use client";

/**
 * OPS-03 / OPS-04 credits data (backend #711): the top-up request queue (`/ops/v1/credits/requests?status`), grant and
 * decline (`/ops/v1/workspaces/{tenant_id}/credit-requests/{id}/grant|decline`, `If-Match: "<version>"`), a workspace's
 * credits (`GET|POST /ops/v1/workspaces/{tenant_id}/credits`, the POST with an `Idempotency-Key`) and the rate card
 * (`/ops/v1/credits/rates`). An http adapter on `opsRequest()`, the mock adapter and the TanStack Query hooks.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { byMode } from "@/lib/api/setup/adapter";
import { opsRequest } from "./http";
import { opsPath } from "./insights";
import { creditsMock } from "./mock";
import type { CreditRequestStatus, OpsCreditAccount, OpsCreditChange, OpsCreditEntry, OpsCreditRates, OpsCreditRequest } from "./types";

export interface CreditsApi {
  listRequests(status: CreditRequestStatus): Promise<OpsCreditRequest[]>;
  grant(tenantId: string, requestId: string, version: number, body: { amount: string; note: string | null }): Promise<OpsCreditRequest>;
  decline(tenantId: string, requestId: string, version: number, note: string): Promise<OpsCreditRequest>;
  getAccount(tenantId: string): Promise<OpsCreditAccount>;
  change(tenantId: string, body: OpsCreditChange, idempotencyKey: string): Promise<OpsCreditEntry>;
  rates(): Promise<OpsCreditRates>;
}

/** What the list calls ask for (the API's maxima): when a list is this long it may be cut. */
export const REQUESTS_LIMIT = 200;
export const LEDGER_LIMIT = 50;

const etag = (version: number) => `"${version}"`;

export const creditsHttp: CreditsApi = {
  listRequests: (status) => opsRequest<OpsCreditRequest[]>(opsPath("list_credit_requests"), { query: { status, limit: REQUESTS_LIMIT } }),
  grant: (tenantId, requestId, version, body) =>
    opsRequest<OpsCreditRequest>(opsPath("grant_credit_request", { tenant_id: tenantId, request_id: requestId }), { method: "POST", body, ifMatch: etag(version) }),
  decline: (tenantId, requestId, version, note) =>
    opsRequest<OpsCreditRequest>(opsPath("decline_credit_request", { tenant_id: tenantId, request_id: requestId }), { method: "POST", body: { note }, ifMatch: etag(version) }),
  getAccount: (tenantId) => opsRequest<OpsCreditAccount>(opsPath("get_workspace_credits", { tenant_id: tenantId }), { query: { limit: LEDGER_LIMIT } }),
  change: (tenantId, body, idempotencyKey) => opsRequest<OpsCreditEntry>(opsPath("change_credits", { tenant_id: tenantId }), { method: "POST", body, idempotencyKey }),
  rates: () => opsRequest<OpsCreditRates>(opsPath("get_credit_rates")),
};

export const creditsApi = byMode<CreditsApi>({ mock: creditsMock, http: creditsHttp });

export const creditKeys = {
  all: ["ops", "credits"] as const,
  requests: (status: CreditRequestStatus) => ["ops", "credits", "requests", status] as const,
  account: (tenantId: string) => ["ops", "credits", "account", tenantId] as const,
  rates: ["ops", "credits", "rates"] as const,
};

export function useCreditRequests(status: CreditRequestStatus) {
  return useQuery({ queryKey: creditKeys.requests(status), queryFn: () => creditsApi().listRequests(status) });
}

export function useWorkspaceCredits(tenantId: string, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: creditKeys.account(tenantId), queryFn: () => creditsApi().getAccount(tenantId), enabled: options.enabled ?? true });
}

export function useCreditRates() {
  return useQuery({ queryKey: creditKeys.rates, queryFn: () => creditsApi().rates() });
}

/** Grant or decline refetch every credits query afterwards (success or not: a 409 means the queue changed). */
export function useGrantCreditRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { tenantId: string; requestId: string; version: number; amount: string; note: string | null }) =>
      creditsApi().grant(v.tenantId, v.requestId, v.version, { amount: v.amount, note: v.note }),
    onSettled: () => qc.invalidateQueries({ queryKey: creditKeys.all }),
  });
}

export function useDeclineCreditRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { tenantId: string; requestId: string; version: number; note: string }) => creditsApi().decline(v.tenantId, v.requestId, v.version, v.note),
    onSettled: () => qc.invalidateQueries({ queryKey: creditKeys.all }),
  });
}

export function useChangeCredits() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { tenantId: string; body: OpsCreditChange; idempotencyKey: string }) => creditsApi().change(v.tenantId, v.body, v.idempotencyKey),
    onSettled: () => qc.invalidateQueries({ queryKey: creditKeys.all }),
  });
}
