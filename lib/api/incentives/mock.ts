/** Incentives mock adapter over the shared money mock database, plus typed-operation handlers for mock mode. */
import { defineMockOp } from "@/lib/api/core/ops";
import { mocked, switchable } from "@/lib/api/payments/adapter";
import * as m from "@/lib/api/payments/mock";
import type { Schema } from "@/lib/api/core/typed";
import { notFound } from "@/lib/api/payments/adapter";
import type { IncentivesApi, Scrip } from "./api";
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

/** The generated read model carries the fields the screens' older fixtures leave out. */
const full = (x: Scrip): Schema<"ScripRead"> => ({ credited_total: null, transfer_discount: "0", notes: null, ...x });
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
  defineMockOp("list_scrips", ({ query }) => mocked(() => {
      const page = m.listScrips(query);
      return { ...page, items: page.items.map(full) };
    }));
  defineMockOp("create_scrip", ({ body }) => mocked(() => full(m.createScrip(body!))));
  defineMockOp("get_scrip", ({ path }) => mocked(() => full(m.listScrips().items.find((x) => x.id === path!.scrip_id) ?? raiseScripNotFound())));
  defineMockOp("update_scrip", ({ path, body, ifMatch }) => mocked(() => full(m.updateScrip(path!.scrip_id, body!, ifMatch))));
  defineMockOp("utilise_scrip", ({ path, body, ifMatch }) => mocked(() => full(m.utiliseScrip(path!.scrip_id, body!, ifMatch))));
  defineMockOp("transfer_scrip", ({ path, body, ifMatch }) => mocked(() => full(m.transferScrip(path!.scrip_id, body!, ifMatch))));
  defineMockOp("reverse_scrip_movement", ({ path, query, ifMatch }) => mocked(() => full(m.reverseScripMovement(path!.scrip_id, path!.movement_id, query!.reason, ifMatch))));
  defineMockOp("update_incentive", ({ path, body, ifMatch }) => mocked(() => m.updateIncentive(path!.incentive_id, body!, ifMatch)));
}
