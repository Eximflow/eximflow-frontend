import { api, type Schema } from "@/lib/api/core/typed";
import type { BankAccountsApi } from "./api";

export const bankAccountsHttp: BankAccountsApi = {
  list: (query) => api.get("/bank-accounts", { query }),
  get: (id) => api.get("/bank-accounts/{bank_account_id}", { path: { bank_account_id: id } }),
  create: (body, opts) => api.post("/bank-accounts", { body: body as Schema<"CompanyBankAccountCreate">, idempotencyKey: opts?.idempotencyKey }),
  update: (id, body, ifMatch) => api.patch("/bank-accounts/{bank_account_id}", { path: { bank_account_id: id }, body, ifMatch }),
  archive: async (id, ifMatch) => {
    await api.delete("/bank-accounts/{bank_account_id}", { path: { bank_account_id: id }, ifMatch });
  },
  // --- #366 refund account status
  setRefundStatus: (id, body, ifMatch) => api.put("/bank-accounts/{bank_account_id}/refund-status", { path: { bank_account_id: id }, body, ifMatch }),
  refundRules: (entityId) => api.get("/refund-account-rules", { query: entityId ? { entity_id: entityId } : undefined }),
  // --- end #366
};
