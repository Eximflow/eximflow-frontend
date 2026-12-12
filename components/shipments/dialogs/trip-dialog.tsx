"use client";

// SHP-18 Inland trip (P1): pre-carriage to the port or on-carriage from it. Transporter (party or name), vehicle,
// driver, the consignment note (its local name: LR in India, CMR in Europe), the transport permit where the country
// requires one before dispatch, containers, places and departure; status planned → dispatched → in transit →
// delivered. list_trips / create_trip / update_trip (If-Match). The status picker offers only the valid next
// statuses; cancelling asks for a reason, kept in the notes.
import { useEffect, useId, useState } from "react";
import { Button, Callout, Checkbox, DateTimeInput, Dialog, PartyPicker, PhoneInput, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { useQuery } from "@tanstack/react-query";
import { callOp, opKey } from "@/lib/api/core";
import { isApiError } from "@/lib/api/core/errors";
import { useCreateTrip, useShipmentTrips, useUpdateTrip, type InlandTrip, type InlandTripLeg, type InlandTripStatus } from "@/lib/api/shipments";
import { inlandPaperwork, portTimeZone, TRIP_FLOW, validateTrip } from "@/lib/api/shipments/logic";
import { looseT, useShipT } from "../i18n";
import type { ShipmentRecordCtx } from "../record/context";
import { DialogActions, DialogError, fieldErrorsOf, useResetOnOpen } from "./common";

interface Form {
  leg: InlandTripLeg;
  transporter_party_id: string;
  transporter_name: string;
  vehicle_number: string;
  driver_name: string;
  driver_phone: string;
  consignment_note_no: string;
  transport_permit_no: string;
  transport_permit_valid_until: string | null;
  container_ids: string[];
  from_place: string;
  to_place: string;
  to_postal_code: string;
  /** `null` until the person types: a new pre-carriage trip then shows the port's region. */
  to_region: string | null;
  distance_km: string;
  planned_departure_at: string | null;
  status: InlandTripStatus;
  notes: string;
}

function initForm(trip: InlandTrip): Form {
  return { leg: trip.leg, transporter_party_id: trip.transporter_party_id ?? "", transporter_name: trip.transporter_name ?? "", vehicle_number: trip.vehicle_number ?? "", driver_name: trip.driver_name ?? "", driver_phone: trip.driver_phone ?? "", consignment_note_no: trip.consignment_note_no ?? "", transport_permit_no: trip.transport_permit_no ?? "", transport_permit_valid_until: trip.transport_permit_valid_until, container_ids: trip.container_ids, from_place: trip.from_place, to_place: trip.to_place, to_postal_code: trip.to_postal_code ?? "", to_region: trip.to_region ?? "", distance_km: trip.distance_km == null ? "" : String(trip.distance_km), planned_departure_at: trip.planned_departure_at, status: trip.status, notes: trip.notes ?? "" };
}

/** The distance as typed: blank is none; anything that is not a plain number stays NaN so validation catches it. */
function distanceOf(v: string): number | null {
  const s = v.trim();
  if (!s) return null;
  return /^\d+$/.test(s) ? Number(s) : Number.NaN;
}

/** The request fields of a form (what create sends, and what an update is compared on). */
function toBody(f: Form) {
  return {
    leg: f.leg,
    transporter_party_id: f.transporter_party_id || null,
    transporter_name: f.transporter_name || null,
    vehicle_number: f.vehicle_number.trim().toUpperCase() || null,
    driver_name: f.driver_name || null,
    driver_phone: f.driver_phone || null,
    consignment_note_no: f.consignment_note_no || null,
    transport_permit_no: f.transport_permit_no || null,
    transport_permit_valid_until: f.transport_permit_valid_until,
    container_ids: f.container_ids,
    from_place: f.from_place,
    to_place: f.to_place,
    to_postal_code: f.to_postal_code.trim().toUpperCase() || null,
    to_region: (f.to_region ?? "").trim().toUpperCase() || null,
    distance_km: distanceOf(f.distance_km),
    planned_departure_at: f.planned_departure_at,
    notes: f.notes || null,
  };
}

/** The sample region code in the format hint (a code, not a word to translate). */
const REGION_EXAMPLE = "IN-GJ";

/** Fields the dialog shows an error under; a server error on any other field goes in the form-level message. */
const INLINE_FIELDS = new Set(["transporter_name", "vehicle_number", "transport_permit_no", "transport_permit_valid_until", "from_place", "to_place", "to_postal_code", "to_region", "distance_km", "notes"]);

export function TripDialog({ ctx, open, onClose, trip }: { ctx: ShipmentRecordCtx; open: boolean; onClose: () => void; trip?: InlandTrip }) {
  const t = useShipT();
  const l = looseT(t);
  const toast = useToast();
  const formId = useId();
  const d = ctx.detail;
  const exportSide = d.trade_direction === "export";
  const init = (): Form =>
    trip
      ? initForm(trip)
      : { leg: exportSide ? "pre_carriage" : "on_carriage", transporter_party_id: "", transporter_name: "", vehicle_number: "", driver_name: "", driver_phone: "", consignment_note_no: "", transport_permit_no: "", transport_permit_valid_until: null, container_ids: d.containers.map((c) => c.id), from_place: exportSide ? (d.place_of_receipt ?? "") : (d.pod ?? ""), to_place: exportSide ? (d.pol ?? "") : (d.place_of_delivery ?? ""), to_postal_code: "", to_region: null, distance_km: "", planned_departure_at: null, status: "planned", notes: "" };
  const [f, setF] = useState<Form>(init);
  const [tried, setTried] = useState(false);
  const trips = useShipmentTrips(ctx.id, { enabled: open });
  const fresh = trip ? trips.data?.find((x) => x.id === trip.id) : undefined;
  const create = useCreateTrip(ctx.id);
  const update = useUpdateTrip(ctx.id);
  const busy = create.isPending || update.isPending;

  useResetOnOpen(open ? (trip?.id ?? "new") : null, () => {
    setF(init());
    setTried(false);
  });
  useEffect(() => {
    if (open) {
      create.reset();
      update.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clear the last attempt's error when it opens
  }, [open]);

  // A new pre-carriage trip of an export shipment starts with the port of loading's region (editable, shown until the
  // person types); never the postal code or distance.
  // The port query reuses the reference cache key; the reference module loads lazily (it registers the mock get_port).
  const pol = open && !trip && exportSide ? d.pol : null;
  const port = useQuery({
    queryKey: opKey("get_port", { path: { unlocode: pol ?? "" } }),
    queryFn: async ({ signal }) => {
      await import("@/lib/api/reference");
      return callOp("get_port", { path: { unlocode: pol! }, signal });
    },
    enabled: !!pol,
    staleTime: Infinity,
  });
  const subdivision = port.data?.subdivision;
  const candidate = subdivision && port.data?.country_code ? `${port.data.country_code}-${subdivision}` : "";
  // Only a value the region rule accepts: a stale port subdivision must not block Save on text nobody typed.
  const prefill = !trip && exportSide && f.leg === "pre_carriage" && /^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(candidate) ? candidate : "";
  const region = f.to_region ?? prefill;
  const values: Form = { ...f, to_region: region };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const country = (f.leg === "pre_carriage" ? d.pol : d.pod)?.slice(0, 2) ?? null;
  const paper = inlandPaperwork(country);
  const permitLabel = paper.permitKey ? l(`trip.permitLabel.${paper.permitKey}`, t("trip.permit")) : t("trip.permit");
  const noteLabel = l(`trip.noteLabel.${paper.noteKey}`, t("trip.noteLabel.default"));
  const indian = paper.noteKey === "IN";
  const zone = portTimeZone(f.leg === "pre_carriage" ? d.pol : d.pod) ?? undefined;
  const issues = validateTrip({ ...f, to_region: region, distance_km: distanceOf(f.distance_km), transporter_party_id: f.transporter_party_id || null, transport_permit_valid_until: f.transport_permit_valid_until }, { permitRequired: paper.permitRequired, permitLabel });
  const cancelling = !!trip && f.status === "cancelled" && trip.status !== "cancelled";
  const reasonMissing = cancelling && !f.notes.trim();
  const apiError = create.error ?? update.error;
  const serverFields = fieldErrorsOf(apiError);
  const hiddenFields = Object.keys(serverFields).filter((k) => !INLINE_FIELDS.has(k));
  const err = (field: string) => {
    if (serverFields[field]) return serverFields[field];
    if (!tried) return undefined;
    const i = issues.find((x) => x.field === field);
    if (!i) return undefined;
    if (i.code === "to_region_format") return t("trip.issue.to_region", { example: REGION_EXAMPLE });
    return i.code === "permit_required" ? t("trip.permitNeeded", { permit: permitLabel }) : l(`trip.issue.${field}`, l(`planning.issue.${i.code}`, i.message));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (issues.length || reasonMissing) return;
    const body = toBody(values);
    const done = () => {
      toast(trip ? t("trip.saved") : t("trip.created"), { tone: "ok" });
      onClose();
    };
    if (trip) {
      // Only what changed (so a reload keeps someone else's edits to the other fields); the status only when it
      // moves: the backend treats any status on a delivered or cancelled trip as a move.
      const before = toBody(initForm(trip));
      const changed = Object.fromEntries(Object.entries(body).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k as keyof typeof before])));
      const sent = f.status !== trip.status ? { ...changed, status: f.status } : changed;
      update.mutate({ trip: fresh ?? trip, body: sent }, { onSuccess: done });
    }
    else create.mutate(body, { onSuccess: done });
  };

  // A new trip is always planned; an existing one can stay as it is or move to a later status.
  const statuses: InlandTripStatus[] = trip ? [trip.status, ...TRIP_FLOW[trip.status]] : ["planned"];
  // The list refetches when a save settles; Reload clears the notice and keeps the edits, and the next save uses the fresh version.
  const reload = () => {
    void trips.refetch();
    update.reset();
  };
  const conflict = isApiError(apiError, "precondition_failed");
  return (
    <Dialog open={open} onClose={onClose} dismissible={!busy} size="lg" title={trip ? t("trip.editTitle") : t("trip.addTitle")} description={t("trip.description", { ref: d.ref })} footer={<DialogActions form={formId} onCancel={onClose} busy={busy} primary={trip ? t("trip.save") : t("trip.add")} />}>
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4 px-5 py-4" data-screen="SHP-18">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label={t("trip.leg")} value={f.leg} onChange={(x) => set("leg", x as InlandTripLeg)} options={[{ value: "pre_carriage", label: t("trip.legs.pre_carriage") }, { value: "on_carriage", label: t("trip.legs.on_carriage") }]} />
          {trip && <Select label={t("trip.status")} value={f.status} onChange={(x) => set("status", x as InlandTripStatus)} options={statuses.map((s) => ({ value: s, label: t(`trip.statuses.${s}`) }))} />}
          <PartyPicker label={t("trip.transporter")} value={f.transporter_party_id} onChange={(x, o) => setF((p) => ({ ...p, transporter_party_id: x, transporter_name: o?.label ?? p.transporter_name }))} role="trucker" error={err("transporter_name")} />
          <TextInput label={t("trip.transporterName")} value={f.transporter_name} onChange={(x) => set("transporter_name", x)} hint={t("trip.transporterHint")} />
          <TextInput label={t("trip.vehicle")} value={f.vehicle_number} onChange={(x) => set("vehicle_number", x)} mono error={err("vehicle_number")} />
          <TextInput label={noteLabel} value={f.consignment_note_no} onChange={(x) => set("consignment_note_no", x)} mono />
          <TextInput label={t("trip.driver")} value={f.driver_name} onChange={(x) => set("driver_name", x)} autoComplete="off" />
          <PhoneInput label={t("trip.driverPhone")} value={f.driver_phone} onChange={(x) => set("driver_phone", x)} defaultCountry={country ?? undefined} />
          <TextInput label={t("trip.from")} required value={f.from_place} onChange={(x) => set("from_place", x)} error={err("from_place")} />
          <TextInput label={t("trip.to")} required value={f.to_place} onChange={(x) => set("to_place", x)} error={err("to_place")} />
          <DateTimeInput label={t("trip.departure")} value={f.planned_departure_at} onChange={(x) => set("planned_departure_at", x)} timeZone={zone} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput label={indian ? t("trip.toPostalCode.IN") : t("trip.toPostalCode.default")} value={f.to_postal_code} onChange={(x) => set("to_postal_code", x)} mono autoComplete="postal-code" optional hint={indian ? t("trip.ewayInputsHint", { permit: permitLabel }) : undefined} error={err("to_postal_code")} />
          <TextInput label={indian ? t("trip.toRegion.IN") : t("trip.toRegion.default")} value={region} onChange={(x) => set("to_region", x)} onBlur={() => set("to_region", region.toUpperCase())} mono optional hint={t("trip.toRegionHint", { example: REGION_EXAMPLE })} error={err("to_region")} />
          <TextInput label={t("trip.distanceKm")} value={f.distance_km} onChange={(x) => set("distance_km", x)} inputMode="numeric" mono optional error={err("distance_km")} />
        </div>
        {paper.permitKey && (
          <fieldset className="m-0 grid gap-3 rounded-card border border-line p-3 sm:grid-cols-2">
            <legend className="px-1 text-[12px] font-semibold text-ink-3">{permitLabel}</legend>
            <TextInput label={t("trip.permitNo", { permit: permitLabel })} value={f.transport_permit_no} onChange={(x) => set("transport_permit_no", x)} mono error={err("transport_permit_no")} hint={t("trip.permitHint")} />
            <DateTimeInput label={t("trip.permitValid")} value={f.transport_permit_valid_until} onChange={(x) => set("transport_permit_valid_until", x)} timeZone={zone} error={err("transport_permit_valid_until")} />
          </fieldset>
        )}
        {d.containers.length > 0 && (
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1 text-[12.5px] font-medium text-ink-3">{t("trip.containers")}</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {d.containers.map((c) => (
                <Checkbox key={c.id} label={c.container_number ?? c.size_type ?? c.id.slice(0, 6)} checked={f.container_ids.includes(c.id)} onChange={(on) => set("container_ids", on ? [...f.container_ids, c.id] : f.container_ids.filter((x) => x !== c.id))} />
              ))}
            </div>
          </fieldset>
        )}
        <Textarea
          label={cancelling ? t("trip.cancelReason") : t("trip.notes")}
          optional={!cancelling}
          required={cancelling}
          value={f.notes}
          onChange={(x) => set("notes", x)}
          rows={2}
          maxLength={500}
          error={tried && reasonMissing ? t("trip.cancelReasonNeeded") : err("notes")}
        />
        {conflict ? (
          <Callout tone="warn" title={t("trip.conflict")} action={<Button size="sm" variant="secondary" onClick={reload}>{t("dialogs.reload")}</Button>}>
            {t("trip.conflictBody")}
          </Callout>
        ) : (
          <DialogError error={hiddenFields.length || !Object.keys(serverFields).length ? apiError : null}>
            {hiddenFields.map((k) => (
              <div key={k}>{serverFields[k]}</div>
            ))}
          </DialogError>
        )}
      </form>
    </Dialog>
  );
}
