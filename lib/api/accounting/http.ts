/** Accounting books over the typed operations (real paths and schema types from openapi.json). */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { isApiError } from "@/lib/api/core/errors";
import type { AccountingApi } from "./api";
import { notConnected } from "./logic";

export const accountingHttp: AccountingApi = {
  status: async (provider) => {
    try {
      return await callOp("get_accounting_status", { path: { provider } });
    } catch (err) {
      // 404 `provider_not_connected`: the books were never connected.
      if (isApiError(err) && err.status === 404 && err.code === "provider_not_connected") return notConnected(provider);
      throw err;
    }
  },
  connect: (provider) => callOp("connect_accounting", { path: { provider } }),
  disconnect: async (provider) => {
    await callOp("disconnect_accounting", { path: { provider } });
  },
  options: (provider) => callOp("list_accounting_options", { path: { provider } }),
  mappings: (provider) => callOp("get_accounting_mappings", { path: { provider } }),
  saveMappings: (provider, body, version) => callOp("set_accounting_mappings", { path: { provider }, body, ifMatch: etagFor(version) }),
  syncLog: (provider, query = {}) => callOp("list_accounting_sync_log", { path: { provider }, query }),
  retry: (provider, id) => callOp("retry_accounting_sync_item", { path: { provider, accounting_sync_item_id: id } }),
};
