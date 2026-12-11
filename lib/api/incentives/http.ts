/** Incentives, scrips, duty-relief licences and the compliance calendar over the typed operations. */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import type { IncentivesApi } from "./api";

export const incentivesHttp: IncentivesApi = {
  list: (query) => callOp("list_incentives", { query }),
  get: (iid) => callOp("get_incentive", { path: { incentive_id: iid } }),
  create: (body, opts) => callOp("create_incentive", { body, idempotencyKey: opts?.idempotencyKey }),
  update: (iid, body, version) => callOp("update_incentive", { path: { incentive_id: iid }, body, ifMatch: etagFor(version) }),
  scrips: (query) => callOp("list_scrips", { query }),
  createScrip: (body, opts) => callOp("create_scrip", { body, idempotencyKey: opts?.idempotencyKey }),
  updateScrip: (sid, body, version) => callOp("update_scrip", { path: { scrip_id: sid }, body, ifMatch: etagFor(version) }),
  utiliseScrip: (sid, body, version) => callOp("utilise_scrip", { path: { scrip_id: sid }, body, ifMatch: etagFor(version) }),
  transferScrip: (sid, body, version) => callOp("transfer_scrip", { path: { scrip_id: sid }, body, ifMatch: etagFor(version) }),
  reverseScripMovement: (sid, mid, reason, version) => callOp("reverse_scrip_movement", { path: { scrip_id: sid, movement_id: mid }, query: { reason }, ifMatch: etagFor(version) }),
  licences: (query) => callOp("list_licences", { query }),
  licence: (lid) => callOp("get_licence", { path: { licence_id: lid } }),
  createLicence: (body, opts) => callOp("create_licence", { body, idempotencyKey: opts?.idempotencyKey }),
  updateLicence: (lid, body, version) => callOp("update_licence", { path: { licence_id: lid }, body, ifMatch: etagFor(version) }),
  archiveLicence: async (lid, version) => {
    await callOp("archive_licence", { path: { licence_id: lid }, ifMatch: etagFor(version) });
  },
  licenceLinks: (lid, query) => callOp("list_licence_links", { path: { licence_id: lid }, query }),
  linkLicence: (lid, body, version) => callOp("create_licence_link", { path: { licence_id: lid }, body, ifMatch: etagFor(version) }),
  linkLicenceDeclaration: (lid, body, version) => callOp("link_licence_declaration", { path: { licence_id: lid }, body, ifMatch: etagFor(version) }),
  deleteLicenceLink: (lid, linkId, version) => callOp("delete_licence_link", { path: { licence_id: lid, link_id: linkId }, ifMatch: etagFor(version) }),
  transitionLicence: (lid, body, version) => callOp("transition_licence", { path: { licence_id: lid }, body, ifMatch: etagFor(version) }),
  calendar: (query) => callOp("list_compliance_calendar", { query }),
};
