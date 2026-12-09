// Query keys sit under the "shipments" domain, so a shipment-wide refresh (live events included) refetches them.
export const originCertificateKeys = {
  all: ["shipments", "origin-certificates"] as const,
  list: (shipmentId: string) => ["shipments", "origin-certificates", shipmentId] as const,
  forms: (shipmentId: string, exporting?: string | null, importing?: string | null) => ["shipments", "origin-forms", shipmentId, exporting ?? null, importing ?? null] as const,
};
