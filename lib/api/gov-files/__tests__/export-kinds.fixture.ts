import type { GovFileKind } from "..";

/** Export kinds the backend's India pack doesn't declare yet (BE #340 left the e-invoice file out). Tests register them with `setMockGovFileKinds` so the download, bulk and incomplete-records paths stay covered. */
export const EXPORT_KINDS: GovFileKind[] = [
  { code: "IN_EINVOICE_JSON", name: "e-invoice file (IRP)", direction: "export_file", record_type: "invoice", format: "json", schema_version: "1.1", status: "verified", pack: "IN", member_state: null, required_fields: ["ref"] },
  { code: "IN_EWAYBILL_JSON", name: "e-way bill file", direction: "export_file", record_type: "shipment", format: "json", schema_version: "1.0", status: "to_verify", pack: "IN", member_state: null, required_fields: ["ref"] },
];
