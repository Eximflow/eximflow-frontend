/** Incentives mock adapter over the shared money mock database, plus typed-operation handlers for mock mode. */
import { defineMockOp } from "@/lib/api/core/ops";
import { mocked, switchable } from "@/lib/api/payments/adapter";
import * as m from "@/lib/api/payments/mock";
import { notFound } from "@/lib/api/payments/adapter";
import type { IncentivesApi } from "./api";
import { incentivesHttp } from "./http";

export const incentivesMock: IncentivesApi = {
  list: (q) => mocked(() => m.listIncentives(q)),
  get: (id) => mocked(() => m.getIncentive(id)),
  create: (body) => mocked(() => m.createIncentive(body)),
  update: (id, body, version) => mocked(() => m.updateIncentive(id, body, version)),
  scrips: (q) => mocked(() => m.listScrips(q)),
  createScrip: (body) => mocked(() => m.createScrip(body)),
  updateScrip: (id, body, version) => mocked(() => m.updateScrip(id, body, version)),
  reverseScripMovement: (id, movementId, reason, version) => mocked(() => m.reverseScripMovement(id, movementId, reason, version)),
  utiliseScrip: (id, body, version) => mocked(() => m.utiliseScrip(id, body, version)),
  transferScrip: (id, body, version) => mocked(() => m.transferScrip(id, body, version)),
  licences: () => mocked(() => m.listLicences()),
  licence: (id) => mocked(() => m.getLicence(id)),
  createLicence: (body) => mocked(() => m.createLicence(body)),
  linkLicence: (id, body, version) => mocked(() => m.linkLicence(id, body, version)),
  calendar: (q) => mocked(() => m.complianceCalendar(q)),
};

export const incentivesApi: IncentivesApi = switchable({ mock: incentivesMock, http: incentivesHttp });

const raiseScripNotFound = (): never => {
  throw notFound("scrip_not_found");
};

let registered = false;

export function registerIncentiveMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_incentives", ({ query }) => mocked(() => m.listIncentives(query)));
  defineMockOp("get_incentive", ({ path }) => mocked(() => m.getIncentive(path!.incentive_id)));
  defineMockOp("create_incentive", ({ body }) => mocked(() => m.createIncentive(body!)));
  defineMockOp("list_scrips", ({ query }) => mocked(() => m.listScrips(query)));
  defineMockOp("create_scrip", ({ body }) => mocked(() => m.createScrip(body!)));
  defineMockOp("get_scrip", ({ path }) => mocked(() => m.listScrips({ limit: 200 }).items.find((x) => x.id === path!.scrip_id) ?? raiseScripNotFound()));
  defineMockOp("update_scrip", ({ path, body, ifMatch }) => mocked(() => m.updateScrip(path!.scrip_id, body!, ifMatch)));
  defineMockOp("utilise_scrip", ({ path, body, ifMatch }) => mocked(() => m.utiliseScrip(path!.scrip_id, body!, ifMatch)));
  defineMockOp("transfer_scrip", ({ path, body, ifMatch }) => mocked(() => m.transferScrip(path!.scrip_id, body!, ifMatch)));
  defineMockOp("reverse_scrip_movement", ({ path, query, ifMatch }) => mocked(() => m.reverseScripMovement(path!.scrip_id, path!.movement_id, query!.reason, ifMatch)));
  defineMockOp("update_incentive", ({ path, body, ifMatch }) => mocked(() => m.updateIncentive(path!.incentive_id, body!, ifMatch)));
  defineMockOp("list_compliance_calendar", ({ query }) => mocked(() => m.complianceCalendar(query)));
}
