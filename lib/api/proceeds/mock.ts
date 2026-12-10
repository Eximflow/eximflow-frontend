/** Proceeds mock adapter over the shared money mock database, plus typed-operation handlers for mock mode. */
import { defineMockOp } from "@/lib/api/core/ops";
import { fileText, mocked, switchable } from "@/lib/api/payments/adapter";
import * as m from "@/lib/api/payments/mock";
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
  requests: () => mocked(() => m.listRequests()),
  createRequest: (body) => mocked(() => m.createRequest(body)),
  updateRequest: (id, body, version) => mocked(() => m.updateRequest(id, body, version)),
};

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
  defineMockOp("import_ebrcs", async ({ form }) => {
    const file = form?.get("file");
    const text = file instanceof Blob ? await fileText(file) : String(file ?? "");
    return mocked(() => m.importCertificates(text));
  });
}
