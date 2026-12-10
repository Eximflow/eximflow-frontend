import type { Schema } from "@/lib/api/core/typed";

export type OriginCertificate = Schema<"OriginCertificateRead">;
export type OriginCertificateLine = Schema<"OriginCertificateLineRead">;
export type OriginCertificateLineIn = Schema<"OriginCertificateLineIn">;
export type OriginCertificateCreate = Schema<"OriginCertificateCreate">;
export type OriginCertificateUpdate = Schema<"OriginCertificateUpdate">;
export type OriginCertificateStatus = Schema<"OriginCertificateStatus">;
export type OriginKind = Schema<"OriginKind">;
export type OriginFormSpec = Schema<"OriginFormSpec">;
export type ToApplied = Schema<"ToApplied">;
export type ToIssued = Schema<"ToIssued">;
export type ToRejected = Schema<"ToRejected">;
export type ToCancelled = Schema<"OriginCertificateToCancelled">;
export type OriginTransitionBody = ToApplied | ToIssued | ToRejected | ToCancelled;
export type OriginTransitionTarget = OriginTransitionBody["to"];
