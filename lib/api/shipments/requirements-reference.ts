/**
 * Destination requirements beyond documents (BM-117, SHP-03): references to record (EUDR statement no., ACID,
 * ISF), registrations a party must hold (GACC, FDA facility, CBAM declarant) and statements that print
 * (ISPM 15). They arrive in the same `GET /shipments/{id}/requirements` list as the documents, told apart by
 * `requirement_kind`. This file holds the grouping logic, the "record a reference" mutation, the mock behind it
 * and the 409 `destination_requirement_open` helpers.
 */
import { useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { callOp } from "@/lib/api/core/ops";
import { apiErrorFrom, isApiError } from "@/lib/api/core/errors";
import { mockError } from "@/lib/api/core/mock";
import { etagFor } from "@/lib/api/core/etag";
import { shipmentsKeys } from "./keys";
import { mutateShipment, recordOf } from "./mock/state";
import type { RequiredDocument, ShipmentDetail, ShipmentRequirements } from "./types";

export type RequirementKind = NonNullable<RequiredDocument["requirement_kind"]>;
export const DESTINATION_KINDS = ["reference", "registration", "statement"] as const satisfies readonly RequirementKind[];
export type DestinationKind = (typeof DESTINATION_KINDS)[number];

export interface DestinationGroups {
  reference: RequiredDocument[];
  registration: RequiredDocument[];
  statement: RequiredDocument[];
}

/** The non-document requirements of a shipment, grouped by kind; documents stay with the documents tab. */
export function destinationGroups(documents: readonly RequiredDocument[]): DestinationGroups {
  const out: DestinationGroups = { reference: [], registration: [], statement: [] };
  for (const d of documents) {
    const k = d.requirement_kind ?? "document";
    if (k === "reference" || k === "registration" || k === "statement") out[k].push(d);
  }
  return out;
}

export const destinationCount = (g: DestinationGroups): number => g.reference.length + g.registration.length + g.statement.length;

/** A reference row is recorded once the server has a value for it. */
export const isRecorded = (d: RequiredDocument): boolean => !!d.reference_value;

/** The stage this requirement holds the shipment at, while it is still open (null once met or waived). */
export function blockingStage(d: RequiredDocument): NonNullable<RequiredDocument["blocks_stage"]> | null {
  if (!d.blocks_stage) return null;
  if (d.status === "received" || d.status === "approved" || d.status === "waived") return null;
  return d.blocks_stage;
}

/** Registrations: held once received or approved; the rest are missing. */
export const registrationHeld = (d: RequiredDocument): boolean => d.status === "received" || d.status === "approved";

/* ---------------- 409 destination_requirement_open ---------------- */

/** A stage move the server refused because a blocking destination requirement is still open. */
export function isDestinationRequirementOpen(err: unknown): boolean {
  return isApiError(err) && err.status === 409 && err.code === "destination_requirement_open";
}

/**
 * While a shipment record is open, a refused stage move (from any dialog or tab) shows `onOpen` so the person
 * can jump to the compliance tab. Listens to the mutation cache, so no caller has to know about it.
 */
export function useDestinationRequirementOpen(onOpen: (err: unknown) => void): void {
  const qc = useQueryClient();
  useEffect(
    () =>
      qc.getMutationCache().subscribe((e) => {
        if (e.type === "updated" && e.action.type === "error" && isDestinationRequirementOpen(e.action.error)) onOpen(e.action.error);
      }),
    [qc, onOpen],
  );
}

/** The stage each ops state reaches, for the mock's "moving past a blocking stage" check. */
const OPS_STAGE: Record<string, NonNullable<RequiredDocument["blocks_stage"]>> = { booked: "booking", cargo_ready: "docs", gated_in: "customs", sailed: "at_sea", arrived: "arrived", delivered: "payment" };
const STAGE_ORDER = ["planning", "booking", "docs", "customs", "at_sea", "arrived", "payment"];

/** Mock of the 409 rule: rows still holding the shipment at a stage this forward ops move would pass. */
export function openDestinationRequirements(reqs: readonly RequiredDocument[], move: { track: string; from_state: string; to_state: string }): RequiredDocument[] {
  if (move.track !== "ops") return [];
  const to = OPS_STAGE[move.to_state];
  const from = OPS_STAGE[move.from_state];
  if (!to || (from && STAGE_ORDER.indexOf(from) >= STAGE_ORDER.indexOf(to))) return [];
  return reqs.filter((d) => d.holds_shipment && blockingStage(d) && STAGE_ORDER.indexOf(blockingStage(d)!) <= STAGE_ORDER.indexOf(to));
}

/* ---------------- record a reference ---------------- */

function etagOf(qc: ReturnType<typeof useQueryClient>, id: string): string | undefined {
  const v = qc.getQueryData<ShipmentDetail>(shipmentsKeys.detail(id))?.version;
  return v === undefined ? undefined : etagFor(v);
}

/** `PUT`-style "enter reference": the server validates the value against the rule's pattern (422 `reference_invalid`). */
export function useRecordReference(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code, value, ifMatch }: { code: string; value: string; ifMatch?: string }) =>
      callOp("record_shipment_reference", { path: { shipment_id: id, document_type_code: code }, body: { value: value.trim() }, ifMatch: ifMatch ?? etagOf(qc, id) }),
    onSuccess: (r) => qc.setQueryData<ShipmentRequirements>(shipmentsKeys.part(id, "requirements"), r),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: shipmentsKeys.detail(id) }), qc.invalidateQueries({ queryKey: shipmentsKeys.lists() }), qc.invalidateQueries({ queryKey: shipmentsKeys.part(id, "requirements") })]),
  });
}

/* ---------------- mock ---------------- */

/** Mock of `record_shipment_reference`: same rules as the API (pattern, kind, received afterwards). */
export async function mockRecordReference(id: string, code: string, value: string, opts: { ifMatch?: string } = {}): Promise<ShipmentRequirements> {
  const trimmed = value.trim();
  const row = recordOf(id).requirements.find((d) => d.document_type_code === code);
  if (!row) throw mockError(404, "Required document not found.", { code: "not_found" }, "Not found");
  if (row.requirement_kind !== "reference") throw mockError(409, "This requirement is not a reference.", { code: "requirement_not_reference" }, "Conflict");
  const label = row.reference_label ?? row.name;
  if (!trimmed) throw apiErrorFrom({ title: "Validation failed", status: 422, detail: `Enter the ${label}.`, details: { code: "reference_invalid" } });
  if (row.reference_pattern && !new RegExp(row.reference_pattern).test(trimmed)) {
    throw apiErrorFrom({ title: "Validation failed", status: 422, detail: `${label} doesn't look right. Check the number and try again.`, details: { code: "reference_invalid" } });
  }
  mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.reference_recorded", label: "Destination reference recorded", payload: { document_type_code: code } }, (rec) => {
    const d = rec.requirements.find((x) => x.document_type_code === code)!;
    Object.assign(d, { status: "received", status_label: "Received", reference_value: trimmed, reference_recorded_at: new Date().toISOString(), holds_shipment: false, overdue: false });
  });
  const { mockShipmentsApi } = await import("./mock/adapter");
  return mockShipmentsApi.requirements(id);
}
