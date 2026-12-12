/** Certificates of origin on a shipment (DOC-14): types, http calls, mock, hooks, logic. */
import { registerOriginCertificateMocks } from "./mock";

registerOriginCertificateMocks();

export * from "./types";
export * from "./logic";
export * from "./hooks";
export { originCertificatesApi } from "./http";
export { originCertificateKeys } from "./keys";
export { resetOriginCertificatesMock } from "./mock";
export type { IssuingBody } from "./fixtures";
