"use client";

import { useQuery } from "@tanstack/react-query";
import { etagOf } from "@/lib/api/core/etag";
import { opKey } from "@/lib/api/core/ops";
import { moneyAtRiskKeys } from "@/lib/api/money-at-risk/keys";
import { removeFrom, useSetupMutation } from "@/lib/api/setup/query";
import { tariffsApi, type BankChargeTariff, type BankChargeTariffCreate } from "./tariffs";

export const tariffKeys = {
  list: (bank_account_id: string) => opKey("list_charge_tariffs", { path: { bank_account_id } }),
};

/** Live tariffs of one account; loads only when `enabled` (the sheet is open). */
export function useChargeTariffs(accountId: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: tariffKeys.list(accountId ?? ""),
    queryFn: () => tariffsApi().list(accountId as string),
    enabled: !!accountId && options.enabled !== false,
  });
}

export function useCreateChargeTariff(accountId: string) {
  return useSetupMutation({
    mutationFn: (body: BankChargeTariffCreate) => tariffsApi().create(accountId, body),
    invalidate: () => [tariffKeys.list(accountId), moneyAtRiskKeys.all],
  });
}

export function useArchiveChargeTariff(accountId: string) {
  return useSetupMutation({
    mutationFn: (tariff: BankChargeTariff) => tariffsApi().archive(accountId, tariff.id, etagOf(tariff)),
    optimistic: [{ key: tariffKeys.list(accountId), update: (old, tariff) => removeFrom<BankChargeTariff>(old, tariff.id) }],
    invalidate: () => [tariffKeys.list(accountId), moneyAtRiskKeys.all],
  });
}
