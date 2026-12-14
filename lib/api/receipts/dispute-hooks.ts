"use client";

/** Hooks for the bank's answer to a charge dispute (RCP-01, #364). Writes refresh money at risk too. */
import { useQuery } from "@tanstack/react-query";
import { etagOf } from "@/lib/api/core/etag";
import { opKey } from "@/lib/api/core/ops";
import { moneyAtRiskKeys } from "@/lib/api/money-at-risk/keys";
import { invalidateKeys, useMoneyMutation } from "@/lib/api/payments/query";
import { disputesApi, type BankChargeDispute, type BankChargeDisputeCreate } from "./disputes";

export const disputeKeys = {
  list: (payment_id: string) => opKey("list_charge_disputes", { path: { payment_id } }),
};

/** The receipt's live answer (at most one); loads only when `enabled` (the receipt has bank charges). */
export function useChargeDisputes(paymentId: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: disputeKeys.list(paymentId ?? ""),
    queryFn: () => disputesApi.list(paymentId as string),
    enabled: !!paymentId && options.enabled !== false,
  });
}

export function useCreateChargeDispute(paymentId: string) {
  return useMoneyMutation<BankChargeDisputeCreate, BankChargeDispute>({
    mutationFn: (body) => disputesApi.create(paymentId, body),
    affects: [],
    onSuccess: (qc) => void invalidateKeys(qc, [disputeKeys.list(paymentId), moneyAtRiskKeys.all]),
  });
}

export function useArchiveChargeDispute(paymentId: string) {
  return useMoneyMutation<BankChargeDispute, void>({
    mutationFn: (dispute) => disputesApi.archive(paymentId, dispute.id, etagOf(dispute)),
    affects: [],
    onSuccess: (qc) => void invalidateKeys(qc, [disputeKeys.list(paymentId), moneyAtRiskKeys.all]),
  });
}
