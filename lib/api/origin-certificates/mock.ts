/** Mock adapter for DOC-14: certificates per shipment, the pack's forms (EU/US pair lists one, others none), the lifecycle rules. */
import { defineMockOp } from "@/lib/api/core/ops";
import { mockError, mockNotFound, mockResponse, dayFromNow, fromNow, DAY, mockId } from "@/lib/api/core/mock";
import { versionOf } from "@/lib/api/core/etag";
import { shipmentsApi } from "@/lib/api/shipments/client";
import { shipmentId as demoShipment } from "@/lib/api/shipments/mock/ids";
import type { OriginCertificate, OriginCertificateLine, OriginFormSpec } from "./types";
import { NEXT_STEPS } from "./logic";
import { DEMO_ISSUING_BODIES, demoIssuingBodyName } from "./fixtures";

const store = new Map<string, OriginCertificate[]>();
const seeded = new Set<string>();

/** Demo forms by exporting country (a pack with none returns []). */
const FORMS: Record<string, OriginFormSpec[]> = {
  IN: [
    { code: "COO-NP", name: "Certificate of Origin (chamber of commerce)", kind: "non_preferential", agreement_code: null, issuing_body_kind: "chamber_of_commerce", criteria: [], self_certified: false, verified: true },
    { code: "FTA-EFTA", name: "EUR.1 movement certificate", kind: "preferential", agreement_code: "TEPA", issuing_body_kind: "export_inspection_council", criteria: ["WO", "PE", "RVC"], self_certified: false, verified: false },
  ],
};

async function linesOf(id: string): Promise<OriginCertificateLine[]> {
  const lines = await shipmentsApi.listLines(id).catch(() => []);
  return lines.map((l) => ({ shipment_line_id: l.id, line_no: l.line_no, description: l.description, hs_code: l.hs_code ?? null, origin_country: l.origin_country ?? "IN", origin_criterion: null }));
}

function mk(id: string, over: Partial<OriginCertificate> & Pick<OriginCertificate, "kind" | "form_code" | "form_name" | "status" | "lines">): OriginCertificate {
  return {
    id: mockId("coo"),
    shipment_id: id,
    agreement_code: null,
    issuing_body_party_id: null,
    issuing_body_name: null,
    exporting_country: "IN",
    importing_country: "DE",
    applied_on: null,
    application_ref: null,
    certificate_no: null,
    issued_on: null,
    issued_document_id: null,
    reason: null,
    worksheet_ref: null,
    version: 1,
    created_at: fromNow(-6 * DAY),
    updated_at: fromNow(-2 * DAY),
    archived_at: null,
    ...over,
  };
}

async function rows(id: string): Promise<OriginCertificate[]> {
  if (!seeded.has(id)) {
    seeded.add(id);
    const list: OriginCertificate[] = [];
    if (id === demoShipment(1)) {
      const lines = await linesOf(id);
      list.push(
        mk(id, { kind: "non_preferential", form_code: "COO-NP", form_name: "Certificate of Origin (chamber of commerce)", issuing_body_party_id: DEMO_ISSUING_BODIES[0].id, issuing_body_name: DEMO_ISSUING_BODIES[0].name, status: "issued", certificate_no: "COC-2026-1182", issued_on: dayFromNow(-3), applied_on: dayFromNow(-5), lines }),
        mk(id, { kind: "preferential", form_code: "FTA-EFTA", form_name: "EUR.1 movement certificate", agreement_code: "TEPA", status: "applied", applied_on: dayFromNow(-1), application_ref: "APP-771", lines: lines.map((l) => ({ ...l, origin_criterion: "WO" })) }),
      );
    }
    store.set(id, list);
  }
  return store.get(id)!;
}

export function resetOriginCertificatesMock() {
  store.clear();
  seeded.clear();
}

function find(list: OriginCertificate[], certId: string) {
  return list.find((c) => c.id === certId) ?? mockNotFound("Certificate");
}
function guardVersion(c: OriginCertificate, ifMatch?: string | null) {
  if (ifMatch && versionOf(ifMatch) !== c.version) throw mockError(412, "Someone else changed this certificate.", { current_version: c.version }, "Precondition failed");
}
const refuse = (code: string, detail: string) => mockError(409, detail, { code }, "Conflict");

export function registerOriginCertificateMocks() {
  defineMockOp("list_origin_certificates", async ({ path }) => mockResponse(await rows(path!.shipment_id)));
  defineMockOp("list_origin_forms", ({ query }) => mockResponse(FORMS[query?.exporting_country ?? "IN"] ?? []));

  defineMockOp("create_origin_certificate", async ({ path: p, body: b }) => {
    const path = p!;
    const body = b!;
    const list = await rows(path.shipment_id);
    const forms = FORMS[body.exporting_country ?? "IN"] ?? [];
    if (forms.length > 0 && !forms.some((f) => f.code === body.form_code)) throw mockError(422, "That form is not in the country pack.", { code: "form_unknown" });
    if (body.kind === "preferential" && !body.agreement_code) throw mockError(422, "A preferential certificate needs its agreement.", { code: "agreement_required" });
    const own = await linesOf(path.shipment_id);
    const lines = body.lines.map((l, i) => {
      const line = own.find((x) => x.shipment_line_id === l.shipment_line_id);
      if (!line) throw mockError(422, "That line is not on this shipment.", { code: "certificate_line_foreign" });
      if (body.kind !== "preferential" && l.origin_criterion) throw mockError(422, "Criterion applies to preferential certificates only.", { code: "criterion_on_non_preferential" });
      return { ...line, line_no: i + 1, origin_country: l.origin_country ?? line.origin_country, origin_criterion: l.origin_criterion ?? null };
    });
    const row = mk(path.shipment_id, { kind: body.kind, form_code: body.form_code, form_name: body.form_name, agreement_code: body.agreement_code ?? null, issuing_body_party_id: body.issuing_body_party_id ?? null, issuing_body_name: demoIssuingBodyName(body.issuing_body_party_id), exporting_country: body.exporting_country ?? "IN", importing_country: body.importing_country ?? "DE", worksheet_ref: body.worksheet_ref ?? null, status: "draft", lines, created_at: fromNow(0), updated_at: fromNow(0) });
    list.push(row);
    return mockResponse(row);
  });

  defineMockOp("update_origin_certificate", async ({ path: p, body: b, ifMatch }) => {
    const path = p!;
    const body = b!;
    const c = find(await rows(path.shipment_id), path.certificate_id);
    guardVersion(c, ifMatch);
    if (c.status === "issued") throw refuse("certificate_issued_locked", "An issued certificate can't be changed.");
    if (c.status === "cancelled") throw refuse("certificate_cancelled", "A cancelled certificate can't be changed.");
    if (c.status !== "draft" && (body.lines || body.form_code || body.form_name || body.agreement_code !== undefined || body.issuing_body_party_id !== undefined)) throw refuse("certificate_not_draft", "Form, agreement, issuing body and lines change only in draft.");
    const kind = body.kind ?? c.kind;
    if (kind === "preferential" && !(body.agreement_code ?? c.agreement_code)) throw mockError(422, "A preferential certificate needs its agreement.", { code: "agreement_required" });
    if (body.lines) {
      c.lines = body.lines.map((l, i) => {
        const prev = c.lines.find((x) => x.shipment_line_id === l.shipment_line_id);
        if (!prev) throw mockError(422, "That line is not on this shipment.", { code: "certificate_line_foreign" });
        if (kind !== "preferential" && l.origin_criterion) throw mockError(422, "Criterion applies to preferential certificates only.", { code: "criterion_on_non_preferential" });
        return { ...prev, line_no: i + 1, origin_country: l.origin_country ?? prev.origin_country, origin_criterion: l.origin_criterion ?? null };
      });
    }
    Object.assign(c, { kind, form_code: body.form_code ?? c.form_code, form_name: body.form_name ?? c.form_name, agreement_code: body.agreement_code === undefined ? c.agreement_code : body.agreement_code, issuing_body_party_id: body.issuing_body_party_id === undefined ? c.issuing_body_party_id : body.issuing_body_party_id, issuing_body_name: body.issuing_body_party_id === undefined ? c.issuing_body_name : demoIssuingBodyName(body.issuing_body_party_id), version: c.version + 1, updated_at: fromNow(0) });
    return mockResponse(c);
  });

  defineMockOp("transition_origin_certificate", async ({ path: p, body: b, ifMatch }) => {
    const path = p!;
    const body = b!;
    const c = find(await rows(path.shipment_id), path.certificate_id);
    guardVersion(c, ifMatch);
    if (c.status === "issued") throw refuse("certificate_issued_locked", "An issued certificate can't be changed.");
    if (c.status === "cancelled") throw refuse("certificate_cancelled", "A cancelled certificate can't be changed.");
    if (body.to === "issued" && c.applied_on && body.issued_on < c.applied_on) throw refuse("issued_before_applied", "The issue date can't be before the application date.");
    if (!NEXT_STEPS[c.status].includes(body.to)) throw refuse("certificate_transition_invalid", `A ${c.status} certificate can't move to ${body.to}.`);
    c.status = body.to;
    if (body.to === "applied") Object.assign(c, { applied_on: body.applied_on, application_ref: body.application_ref ?? null });
    if (body.to === "issued") Object.assign(c, { certificate_no: body.certificate_no, issued_on: body.issued_on, issued_document_id: body.issued_document_id ?? null });
    if (body.to === "rejected" || body.to === "cancelled") c.reason = body.reason;
    c.version += 1;
    c.updated_at = fromNow(0);
    return mockResponse(c);
  });
}
