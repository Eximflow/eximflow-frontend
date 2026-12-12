/** The typed calls for DOC-14 (the generated operations; mock mode answers them from `./mock`). */
import { callOp } from "@/lib/api/core/ops";
import { etagOf } from "@/lib/api/core/etag";
import type { OriginCertificate, OriginCertificateCreate, OriginCertificateUpdate, OriginFormSpec, OriginTransitionBody } from "./types";

export const originCertificatesApi = {
  list: (shipmentId: string, signal?: AbortSignal): Promise<OriginCertificate[]> => callOp("list_origin_certificates", { path: { shipment_id: shipmentId }, signal }),

  /** The pack's certificate forms for the exporting → importing pair (the shipment's own countries when omitted). May be empty. */
  forms: (shipmentId: string, pair: { exporting_country?: string | null; importing_country?: string | null } = {}, signal?: AbortSignal): Promise<OriginFormSpec[]> =>
    callOp("list_origin_forms", { path: { shipment_id: shipmentId }, query: { exporting_country: pair.exporting_country ?? undefined, importing_country: pair.importing_country ?? undefined }, signal }),

  create: (shipmentId: string, body: OriginCertificateCreate, idempotencyKey?: string): Promise<OriginCertificate> =>
    callOp("create_origin_certificate", { path: { shipment_id: shipmentId }, body, idempotencyKey }),

  /** Lines and form change only while the certificate is a draft. */
  update: (cert: OriginCertificate, body: OriginCertificateUpdate): Promise<OriginCertificate> =>
    callOp("update_origin_certificate", { path: { shipment_id: cert.shipment_id, certificate_id: cert.id }, body, ifMatch: etagOf(cert) }),

  transition: (cert: OriginCertificate, body: OriginTransitionBody): Promise<OriginCertificate> =>
    callOp("transition_origin_certificate", { path: { shipment_id: cert.shipment_id, certificate_id: cert.id }, body, ifMatch: etagOf(cert) }),
};
