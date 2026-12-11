/** Incentives mock adapter over the shared money mock database, plus typed-operation handlers for mock mode. */
import { defineMockOp } from "@/lib/api/core/ops";
import { mocked, switchable } from "@/lib/api/payments/adapter";
import * as m from "@/lib/api/payments/mock";
import { notFound } from "@/lib/api/payments/adapter";
import { customsMock } from "@/lib/api/customs/mock";
import type { IncentivesApi } from "./api";
import { incentivesHttp } from "./http";

/** The declaration is read from the customs mock (the one the register shows); a missing one is the licence mock's 422. */
async function linkFromDeclaration(id: string, body: Parameters<IncentivesApi["linkLicenceDeclaration"]>[1], version: string | number | null | undefined) {
  const declaration = await customsMock.get(body.customs_declaration_id).catch(() => null);
  return mocked(() => m.linkLicenceDeclaration(id, body, declaration, version));
}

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
  licences: (q) => mocked(() => m.listLicences(q)),
  licence: (id) => mocked(() => m.getLicence(id)),
  createLicence: (body) => mocked(() => m.createLicence(body)),
  updateLicence: (id, body, version) => mocked(() => m.updateLicence(id, body, version)),
  archiveLicence: (id, version) => mocked(() => m.archiveLicence(id, version)),
  licenceLinks: (id) => mocked(() => m.listLicenceLinks(id)),
  linkLicence: (id, body, version) => mocked(() => m.linkLicence(id, body, version)),
  linkLicenceDeclaration: (id, body, version) => linkFromDeclaration(id, body, version),
  deleteLicenceLink: (id, linkId, version) => mocked(() => m.deleteLicenceLink(id, linkId, version)),
  transitionLicence: (id, body, version) => mocked(() => m.transitionLicence(id, body, version)),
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
  defineMockOp("list_licences", ({ query }) => mocked(() => m.listLicences(query)));
  defineMockOp("get_licence", ({ path }) => mocked(() => m.getLicence(path!.licence_id)));
  defineMockOp("create_licence", ({ body }) => mocked(() => m.createLicence(body!)));
  defineMockOp("update_licence", ({ path, body, ifMatch }) => mocked(() => m.updateLicence(path!.licence_id, body!, ifMatch)));
  defineMockOp("archive_licence", ({ path, ifMatch }) => mocked(() => (m.archiveLicence(path!.licence_id, ifMatch), undefined)));
  defineMockOp("list_licence_links", ({ path }) => mocked(() => m.listLicenceLinks(path!.licence_id)));
  defineMockOp("create_licence_link", ({ path, body, ifMatch }) => mocked(() => m.linkLicence(path!.licence_id, body!, ifMatch)));
  defineMockOp("link_licence_declaration", ({ path, body, ifMatch }) => linkFromDeclaration(path!.licence_id, body!, ifMatch));
  defineMockOp("delete_licence_link", ({ path, ifMatch }) => mocked(() => m.deleteLicenceLink(path!.licence_id, path!.link_id, ifMatch)));
  defineMockOp("transition_licence", ({ path, body, ifMatch }) => mocked(() => m.transitionLicence(path!.licence_id, body!, ifMatch)));
  defineMockOp("list_compliance_calendar", ({ query }) => mocked(() => m.complianceCalendar(query)));
}
