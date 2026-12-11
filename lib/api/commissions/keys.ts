import { domainKey, opKey } from "@/lib/api/core/ops";
import type { AgreementListQuery } from "./types";

/** Every agreement query sits under the `commission-agreements` domain prefix, so one key refreshes them all. */
export const commissionKeys = {
  all: domainKey("commission-agreements"),
  list: (query: AgreementListQuery = {}) => opKey("list_commission_agreements", { query }),
  detail: (id: string) => opKey("get_commission_agreement", { path: { agreement_id: id } }),
};
