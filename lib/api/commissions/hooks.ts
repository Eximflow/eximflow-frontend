"use client";

import { useQuery } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { ALL } from "@/lib/api/setup/adapter";
import { useSetupMutation } from "@/lib/api/setup/query";
import { commissionKeys } from "./keys";
import { commissionsApi } from "./index";
import type { CommissionAgreement, CommissionAgreementCreate, CommissionAgreementUpdate, SalesOrderAgentSet } from "./types";

/** One agent's agreements (the Commission tab). */
export function useAgentAgreements(agentId: string | null | undefined, options: { enabled?: boolean } = {}) {
  const query = { agent_id: agentId, limit: ALL };
  return useQuery({
    queryKey: commissionKeys.list(query),
    queryFn: () => commissionsApi().list(query),
    select: (page) => page.items,
    enabled: !!agentId && (options.enabled ?? true),
  });
}

/** One agreement (the order shows which one applies). */
export function useAgreement(id: string | null | undefined) {
  return useQuery({ queryKey: commissionKeys.detail(id ?? ""), queryFn: () => commissionsApi().get(id as string), enabled: !!id, retry: false });
}

export function useCreateAgreement() {
  return useSetupMutation({
    mutationFn: (body: CommissionAgreementCreate, { idempotencyKey }) => commissionsApi().create(body, { idempotencyKey }),
    invalidate: () => [commissionKeys.all],
  });
}

export function useUpdateAgreement() {
  return useSetupMutation({
    mutationFn: ({ agreement, patch }: { agreement: CommissionAgreement; patch: CommissionAgreementUpdate }) => commissionsApi().update(agreement.id, patch, etagFor(agreement.version)),
    invalidate: () => [commissionKeys.all],
  });
}

export function useArchiveAgreement() {
  return useSetupMutation({
    mutationFn: (agreement: CommissionAgreement) => commissionsApi().archive(agreement.id, etagFor(agreement.version)),
    invalidate: () => [commissionKeys.all],
  });
}

/**
 * Set (or remove) the agent on a sales order. `agreementId` is the explicit choice from the chooser after a 409
 * `agreement_ambiguous`. The order's own queries (`orders` domain) refresh once it settles.
 */
export function useSetOrderAgent(salesOrderId: string) {
  return useSetupMutation({
    mutationFn: ({ agentId, agreementId, version }: { agentId: string | null; agreementId?: string | null; version: number }) => {
      const body: SalesOrderAgentSet = { agent_id: agentId, ...(agreementId ? { commission_agreement_id: agreementId } : {}) };
      return commissionsApi().setOrderAgent(salesOrderId, body, etagFor(version));
    },
    invalidate: () => [["orders"], ["commission-agreements"]],
  });
}
