/**
 * The guarantees adapter the hooks use: the mock in mock mode (the default), the typed http client otherwise.
 * Registering the mock operations also makes `callOp("list_bank_guarantees")` work in mock mode.
 */
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import { switchable } from "@/lib/api/customs/mock-support";
import type { GuaranteesApi } from "./api";
import { guaranteesHttp } from "./http";
import { guaranteesMock, registerGuaranteeMockOps } from "./mock";

registerGuaranteeMockOps();

// Moves, claims and expiry alerts change the register and the record.
registerStreamInvalidation("bank_guarantee.", () => [["bank-guarantees"]]);

export const guaranteesApi: GuaranteesApi = switchable({ mock: guaranteesMock, http: guaranteesHttp });
