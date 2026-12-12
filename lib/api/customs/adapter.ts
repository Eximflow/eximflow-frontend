/**
 * The customs adapter the hooks use: the mock in mock mode (the default), the typed http client otherwise.
 * Registering the mock operations also makes `callOp("get_customs_job")` work for the shipment page in mock mode.
 */
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import type { CustomsApi } from "./api";
import { registerChecklistCheckMockOps } from "./checklist-check-mock";
import { registerCorrectionNoteMockOps } from "./correction-note";
import { registerDeclarationProposalMockOps } from "./declaration-proposal-mock";
import { customsHttp } from "./http";
import { customsMock, registerCustomsMockOps } from "./mock";
import { switchable } from "./mock-support";

registerCustomsMockOps();
// --- #252 correction note to the broker
registerCorrectionNoteMockOps();
// --- #228 checklist check
registerChecklistCheckMockOps();
// --- #253 import the filed shipping bill
registerDeclarationProposalMockOps();

// DOMAIN_OF maps the `customs_declaration` subject to ["customs"], but the operations' query keys live under
// ["customs-declarations"]; a declaration also moves its shipment's regulatory track and the broker job panel.
registerStreamInvalidation("customs_declaration.", () => [["customs-declarations"], ["shipments"]]);
registerStreamInvalidation("customs_job.", () => [["shipments"]]);
registerStreamInvalidation("customs_checklist.", () => [["shipments"]]);

export const customsApi: CustomsApi = switchable({ mock: customsMock, http: customsHttp });
