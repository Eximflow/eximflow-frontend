/** Incentives mock adapter over the shared money mock database, plus typed-operation handlers for mock mode. */
import { defineMockOp } from "@/lib/api/core/ops";
import { mocked, switchable } from "@/lib/api/payments/adapter";
import * as m from "@/lib/api/payments/mock";
import type { IncentivesApi } from "./api";
import { incentivesHttp } from "./http";

export const incentivesMock: IncentivesApi = {
  list: (q) => mocked(() => m.listIncentives(q)),
  get: (id) => mocked(() => m.getIncentive(id)),
  create: (body) => mocked(() => m.createIncentive(body)),
  update: (id, body, version) => mocked(() => m.updateIncentive(id, body, version)),
  scrips: () => mocked(() => m.listScrips()),
  createScrip: (body) => mocked(() => m.createScrip(body)),
  utiliseScrip: (id, body, version) => mocked(() => m.utiliseScrip(id, body, version)),
  transferScrip: (id, body, version) => mocked(() => m.transferScrip(id, body, version)),
  licences: () => mocked(() => m.listLicences()),
  licence: (id) => mocked(() => m.getLicence(id)),
  createLicence: (body) => mocked(() => m.createLicence(body)),
  linkLicence: (id, body, version) => mocked(() => m.linkLicence(id, body, version)),
  calendar: (q) => mocked(() => m.complianceCalendar(q)),
};

export const incentivesApi: IncentivesApi = switchable({ mock: incentivesMock, http: incentivesHttp });

let registered = false;

export function registerIncentiveMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_incentives", ({ query }) => mocked(() => m.listIncentives(query)));
  defineMockOp("get_incentive", ({ path }) => mocked(() => m.getIncentive(path!.incentive_id)));
  defineMockOp("create_incentive", ({ body }) => mocked(() => m.createIncentive(body!)));
  defineMockOp("update_incentive", ({ path, body, ifMatch }) => mocked(() => m.updateIncentive(path!.incentive_id, body!, ifMatch)));
  defineMockOp("list_compliance_calendar", ({ query }) => mocked(() => m.complianceCalendar(query)));
}
