/** Proceeds mock adapter over the shared money mock database, plus typed-operation handlers for mock mode. */
import { defineMockOp } from "@/lib/api/core/ops";
import { fileText, mocked, switchable, unprocessable } from "@/lib/api/payments/adapter";
import * as m from "@/lib/api/payments/mock";
import { onApprovalChanged } from "@/lib/api/approvals/mock/state";
import type { ProceedsApi } from "./api";
import { proceedsHttp } from "./http";

export const proceedsMock: ProceedsApi = {
  realisations: (q) => mocked(() => m.listRealisations(q)),
  recordStage: (id, body, version) => mocked(() => m.recordStage(id, body, version)),
  remittances: (q) => mocked(() => m.listIrms(q)),
  remittance: (id) => mocked(() => m.getIrm(id)),
  createRemittance: (body) => mocked(() => m.createIrm(body)),
  allocateRemittance: (id, body, version) => mocked(() => m.allocateIrm(id, body, version)),
  undoRemittanceAllocation: (id, allocationId, version, reason) => mocked(() => m.undoIrmAllocation(id, allocationId, reason, version)),
  certificates: (q) => mocked(() => m.listCertificates(q)),
  importCertificates: async (file) => {
    const text = await fileText(file);
    return mocked(() => m.importCertificates(text));
  },
  requests: (q) => mocked(() => m.listRequests(q)),
  createRequest: (body) => mocked(() => m.createRequest(body)),
  updateRequest: (id, body, version) => mocked(() => m.updateRequest(id, body, version)),
  draftRequestLetter: (id) => mocked(() => m.draftRequestLetter(id)),
  sendRequest: async (id, body, version) => {
    await requireBank(body.bank_party_id);
    return mocked(() => m.sendRequest(id, body, version));
  },
};

/** 422 `bank_party_role`: the party chosen must have the bank role (read through the parties adapter, loaded on demand). */
async function requireBank(partyId: string): Promise<void> {
  const { partiesApi } = await import("@/lib/api/parties");
  const party = await partiesApi.get(partyId).catch(() => null);
  if (!party || !party.roles.includes("bank")) throw unprocessable("bank_party_role", undefined, "bank_party_id");
}

export const proceedsApi: ProceedsApi = switchable({ mock: proceedsMock, http: proceedsHttp });

let registered = false;

export function registerProceedsMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_realisations", ({ query }) => mocked(() => m.listRealisations(query)));
  defineMockOp("record_realisation_stage", ({ path, body, ifMatch }) => mocked(() => m.recordStage(path!.realisation_id, body!, ifMatch)));
  defineMockOp("list_irms", ({ query }) => mocked(() => m.listIrms(query)));
  defineMockOp("get_irm", ({ path }) => mocked(() => m.getIrm(path!.irm_id)));
  defineMockOp("create_irm", ({ body }) => mocked(() => m.createIrm(body!)));
  defineMockOp("allocate_irm", ({ path, body, ifMatch }) => mocked(() => m.allocateIrm(path!.irm_id, body!, ifMatch)));
  defineMockOp("undo_irm_allocation", ({ path, query, ifMatch }) => mocked(() => m.undoIrmAllocation(path!.irm_id, path!.allocation_id, query?.reason, ifMatch)));
  defineMockOp("list_ebrcs", ({ query }) => mocked(() => m.listCertificates(query)));
  defineMockOp("list_realisation_requests", ({ query }) => mocked(() => m.listRequests(query)));
  defineMockOp("create_realisation_request", ({ body }) => mocked(() => m.createRequest(body!)));
  defineMockOp("get_realisation_request", ({ path }) => mocked(() => m.getRequest(path!.realisation_request_id)));
  defineMockOp("update_realisation_request", ({ path, body, ifMatch }) => mocked(() => m.updateRequest(path!.realisation_request_id, body!, ifMatch)));
  defineMockOp("draft_realisation_request_letter", ({ path }) => mocked(() => m.draftRequestLetter(path!.realisation_request_id)));
  defineMockOp("send_realisation_request", async ({ path, body, ifMatch }) => {
    await requireBank(body!.bank_party_id);
    return mocked(() => m.sendRequest(path!.realisation_request_id, body!, ifMatch));
  });
  // Approvals decides the letter's approval: approved sends the email (the request becomes `sent`).
  onApprovalChanged((a, change) => {
    if (change === "approved" || change === "rejected") m.settleRequestApproval(a.id, change);
  });
  defineMockOp("import_ebrcs", async ({ form }) => {
    const file = form?.get("file");
    const text = file instanceof Blob ? await fileText(file) : String(file ?? "");
    return mocked(() => m.importCertificates(text));
  });
}
