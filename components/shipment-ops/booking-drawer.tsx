// SHP-06 Booking
"use client";

import { useMemo, useState } from "react";
import { getApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { mockPartyDirectory, partyFromFacts, type ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import {
  bookingPatch,
  confirmDefaults,
  imoCheck,
  useCancelBooking,
  useConfirmBooking,
  useCreateBooking,
  useUpdateBooking,
  validateBookingForm,
  type Booking,
  type BookingCreate,
  type BookingFormErrors,
} from "@/lib/api/bookings";
import { FormDraftButton } from "@/components/ai";
import type { DraftField } from "@/lib/api/ai-drafts";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { useUiT } from "@/components/ui/i18n";
import { Button, Callout, Combobox, DateTimeInput, Dialog, Drawer, Flag, NumberInput, PartyPicker, RadioGroup, TextInput, Textarea, useToast } from "@/components/ui";
import { applyBookingDraft, bookingDraftCurrent, bookingOutcomeNormaliser, stillSuggestedBooking } from "./draft-adapters";
import { cutoffLabel, errorCode, useOpsErrorText, useOpsT, useOpsWrite, type OpsT } from "./shared";

export type BookingDrawerMode = "create" | "confirm" | "edit";

type Values = Partial<BookingCreate>;

const CUTOFF_COLS = [
  ["si_cutoff", "si"],
  ["vgm_cutoff", "vgm"],
  ["cy_cutoff", "cy"],
  ["doc_cutoff", "doc"],
  ["dg_cutoff", "dg"],
] as const;

/** A carrier or forwarder picker: master data in http mode, the stand-in directory in mock mode. */
export function OpsPartyField({ role, label, value, onChange, facts, error, disabled }: { role: "carrier" | "forwarder"; label: string; value: string; onChange: (id: string) => void; facts: ShipmentFacts; error?: string; disabled?: boolean }) {
  const options = useMemo(() => {
    const own = role === "carrier" ? facts.carrier : facts.forwarder;
    const list = mockPartyDirectory(role);
    const all = own && !list.some((p) => p.id === own.id) ? [own, ...list] : list;
    return all.map((p) => ({ value: p.id, label: p.name, hint: p.country, keywords: p.country, leading: <Flag country={p.country} size={16} /> }));
  }, [role, facts.carrier, facts.forwarder]);
  if (getApiMode() === "http") return <PartyPicker label={label} value={value} onChange={onChange} role={role === "carrier" ? "shipping_line" : "freight_forwarder"} error={error} allowCreate={false} />;
  return <Combobox label={label} value={value} onChange={(v) => onChange(v)} options={options} error={error} disabled={disabled} clearable />;
}

function errorFor(t: OpsT, code: string | undefined): string | undefined {
  if (!code) return undefined;
  switch (code) {
    case "required":
      return t("bookingForm.error.numberRequired");
    case "too_long":
      return t("bookingForm.error.tooLong");
    case "imo_format":
      return t("bookingForm.error.imoFormat");
    case "free_days_range":
      return t("bookingForm.error.freeDays");
    case "eta_before_etd":
      return t("bookingForm.error.etaBeforeEtd");
    case "carrier_or_forwarder":
      return t("bookingForm.error.party");
    default:
      return code;
  }
}

export function BookingDrawer({ facts, booking, mode, onClose }: { facts: ShipmentFacts; booking: Booking | null; mode: BookingDrawerMode; onClose: () => void }) {
  const t = useOpsT();
  const ui = useUiT();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const write = useOpsWrite(facts);
  const outcome = useDraftOutcome(bookingOutcomeNormaliser);
  const [drafted, setDrafted] = useState<DraftField[]>([]);
  const create = useCreateBooking(facts.id);
  const confirm = useConfirmBooking(facts.id);
  const update = useUpdateBooking(facts.id);
  const air = facts.mode === "air";
  const initial: Values = useMemo(() => {
    if (mode === "create" || !booking) return { status: "requested", carrier_id: facts.carrier?.id ?? null, forwarder_id: facts.forwarder?.id ?? null };
    if (mode === "confirm") return { ...confirmDefaults(booking) } as Values;
    const OMIT = new Set(["id", "shipment_id", "created_at", "confirmed_at", "is_current", "rollovers", "cancel_reason", "cancelled_at"]);
    return Object.fromEntries(Object.entries(booking).filter(([k]) => !OMIT.has(k))) as Values;
  }, [mode, booking, facts.carrier, facts.forwarder]);
  const [v, setV] = useState<Values>(initial);
  const [touched, setTouched] = useState(false);
  const [server, setServer] = useState<{ fields: Record<string, string>; message: string | null; dead: boolean }>({ fields: {}, message: null, dead: false });
  const set = <K extends keyof Values>(k: K, x: Values[K]) => setV((p) => ({ ...p, [k]: x }));

  const errors: BookingFormErrors = validateBookingForm(v, { requireNumber: mode === "confirm", requireParty: true });
  const show = (k: keyof BookingFormErrors) => (touched ? errorFor(t, errors[k]) : undefined) ?? server.fields[k];
  const imo = v.vessel_imo ? imoCheck(v.vessel_imo) : null;
  const busy = create.isPending || confirm.isPending || update.isPending;
  const title = mode === "create" ? t("bookingForm.titleCreate") : mode === "confirm" ? t("bookingForm.titleConfirm") : t("bookingForm.titleEdit");
  const submitLabel = mode === "create" ? t("bookingForm.saveCreate") : mode === "confirm" ? t("bookingForm.saveConfirm", { number: v.booking_number || "" }) : t("bookingForm.saveEdit");

  const submit = async () => {
    setTouched(true);
    if (Object.keys(errors).length) return;
    setServer({ fields: {}, message: null, dead: false });
    try {
      const done = await write.run(async (ifMatch) => {
        if (mode === "create") return create.mutateAsync({ body: { ...(v as BookingCreate) }, opts: { ifMatch } });
        if (mode === "confirm") return confirm.mutateAsync({ bookingId: booking!.id, body: { ...v, booking_number: v.booking_number ?? "" } as never, opts: { ifMatch } });
        return update.mutateAsync({ bookingId: booking!.id, body: bookingPatch(booking!, v as never), opts: { ifMatch } });
      });
      if (done) {
        outcome.saved(v);
        toast(mode === "create" ? t("bookingForm.created") : mode === "confirm" ? t("bookingForm.confirmed", { number: v.booking_number ?? "" }) : t("bookingForm.saved"), { tone: "ok" });
        onClose();
      }
    } catch (e) {
      const code = errorCode(e);
      const fields = e instanceof ApiError ? e.fieldErrors : {};
      const msg = e instanceof ApiError && e.status === 400 ? e.message : null;
      const mapped: Record<string, string> = { ...fields };
      if (msg && /ETA/i.test(msg)) mapped.eta = t("bookingForm.error.etaBeforeEtd");
      if (msg && /carrier|forwarder/i.test(msg)) mapped._ = t("bookingForm.error.party");
      setServer({ fields: mapped, message: Object.keys(mapped).length ? null : errorText(e), dead: code === "booking_cancelled" });
    }
  };

  const zonePol = facts.pol.timezone;
  return (
    <Drawer
      open
      onClose={() => !busy && onClose()}
      size="md"
      title={title}
      description={facts.ref}
      actions={
        mode !== "edit" ? (
          <FormDraftButton
            kind="shipment_booking"
            subject={{ type: "shipment", id: facts.id }}
            outcome={outcome}
            size="sm"
            className="max-md:min-h-11"
            current={() => bookingDraftCurrent(v)}
            apply={(picked) => {
              const r = applyBookingDraft(picked);
              setV((p) => ({ ...p, ...r.patch }));
              setDrafted((prev) => [...prev.filter((x) => !r.applied.some((a) => a.path === x.path)), ...r.applied]);
              return r.applied;
            }}
          />
        ) : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("actions.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} aria-keyshortcuts="Meta+Enter">
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-6 px-5 py-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
      >
        {stillSuggestedBooking(drafted, v).length > 0 && (
          <p data-testid="booking-draft-suggested" className="m-0 text-[12.5px] text-ink-3">
            {ui("ai.suggestedValue", { value: stillSuggestedBooking(drafted, v).map((f) => f.label).join(", ") })}
          </p>
        )}
        {server.dead && (
          <Callout tone="block" title={t("errors.booking_cancelled")}>
            {t("bookingForm.recordNew")}
          </Callout>
        )}
        {server.message && !server.dead && <Callout tone="block">{server.message}</Callout>}

        <Section title={t("bookingForm.parties")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <OpsPartyField role="carrier" label={air ? t("bookingForm.airline") : t("bookingForm.carrier")} value={v.carrier_id ?? ""} onChange={(id) => set("carrier_id", id || null)} facts={facts} />
            <OpsPartyField role="forwarder" label={t("bookingForm.forwarder")} value={v.forwarder_id ?? ""} onChange={(id) => set("forwarder_id", id || null)} facts={facts} />
          </div>
          {(touched ? errorFor(t, errors._) : undefined) ?? server.fields._ ? (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {(touched ? errorFor(t, errors._) : undefined) ?? server.fields._}
            </p>
          ) : null}
        </Section>

        <Section title={t("bookingForm.references")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextInput label={t("booking.number")} value={v.booking_number ?? ""} onChange={(x) => set("booking_number", x || null)} required={mode === "confirm"} mono error={show("booking_number")} maxLength={64} autoComplete="off" />
            <TextInput label={t("booking.requestRef")} value={v.booking_request_ref ?? ""} onChange={(x) => set("booking_request_ref", x || null)} mono optional />
            <TextInput label={t("booking.contract")} value={v.service_contract_ref ?? ""} onChange={(x) => set("service_contract_ref", x || null)} mono optional />
            <TextInput label={t("booking.service")} value={v.service_code ?? ""} onChange={(x) => set("service_code", x || null)} mono optional />
          </div>
        </Section>

        <Section title={air ? t("bookingForm.flight") : t("bookingForm.sailing")}>
          <div className="grid gap-4 sm:grid-cols-2">
            {!air && <TextInput label={t("bookingForm.vessel")} value={v.vessel_name ?? ""} onChange={(x) => set("vessel_name", x || null)} error={show("vessel_name")} />}
            {!air && (
              <TextInput
                label={t("bookingForm.imo")}
                value={v.vessel_imo ?? ""}
                onChange={(x) => set("vessel_imo", x.replace(/^IMO\s*/i, "").replace(/\s+/g, "") || null)}
                mono
                inputMode="numeric"
                error={show("vessel_imo")}
                hint={imo && imo.code === "check_digit" ? <span className="text-warn-ink">{t("booking.imoWarn")}</span> : t("bookingForm.imoHint")}
                optional
              />
            )}
            <TextInput label={air ? t("bookingForm.flightNo") : t("bookingForm.voyage")} value={v.voyage_no ?? ""} onChange={(x) => set("voyage_no", x || null)} mono error={show("voyage_no")} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <DateTimeInput label={t("booking.etdAt", { port: facts.pol.name || facts.pol.code })} value={v.etd ?? null} onChange={(x) => set("etd", x)} timeZone={zonePol} />
            <DateTimeInput label={t("booking.etaAt", { port: facts.pod.name || facts.pod.code })} value={v.eta ?? null} onChange={(x) => set("eta", x)} timeZone={facts.pod.timezone} error={show("eta")} />
          </div>
        </Section>

        <details className="group rounded-card border border-hairline" open={mode === "confirm" || CUTOFF_COLS.some(([c]) => !!v[c])}>
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[14px] font-semibold marker:hidden touch:min-h-11">
            {t("cutoffs.title")}
            <span className="text-[12.5px] font-normal text-ink-4">{t("bookingForm.cutoffsHint", { zone: zonePol.replace(/_/g, " ") })}</span>
          </summary>
          <div className="grid gap-4 border-t border-hairline px-4 py-4 sm:grid-cols-2">
            {CUTOFF_COLS.map(([col, kind]) => (
              <DateTimeInput key={col} label={cutoffLabel(t, kind, air)} value={v[col] ?? null} onChange={(x) => set(col, x)} timeZone={zonePol} />
            ))}
          </div>
        </details>

        {!air && (
          <Section title={t("bookingForm.equipment")}>
            <TextInput label={t("booking.depot")} value={v.empty_pickup_depot ?? ""} onChange={(x) => set("empty_pickup_depot", x || null)} optional />
            <div className="grid gap-4 sm:grid-cols-2">
              <NumberInput label={t("booking.freeOrigin")} value={v.free_days_origin === null || v.free_days_origin === undefined ? "" : String(v.free_days_origin)} onChange={(x) => set("free_days_origin", x === "" ? null : Number(x))} scale={0} min="0" max="365" error={show("free_days_origin")} steppers suffix={t("bookingForm.daysUnit")} />
              <NumberInput label={t("booking.freeDestination")} value={v.free_days_destination === null || v.free_days_destination === undefined ? "" : String(v.free_days_destination)} onChange={(x) => set("free_days_destination", x === "" ? null : Number(x))} scale={0} min="0" max="365" error={show("free_days_destination")} steppers suffix={t("bookingForm.daysUnit")} />
            </div>
          </Section>
        )}

        {mode === "create" && (
          <RadioGroup
            label={t("bookingForm.status")}
            value={(v.status ?? "requested") as "requested" | "received" | "confirmed"}
            onChange={(x) => set("status", x)}
            orientation="horizontal"
            variant="cards"
            options={(["requested", "received", "confirmed"] as const).map((s) => ({ value: s, label: t(`bookingStatus.${s}`), description: t(`bookingForm.statusHelp.${s}`) }))}
          />
        )}
        <button type="submit" hidden />
      </form>
      {write.dialog}
    </Drawer>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
      <legend className="mb-3 p-0 text-[14px] font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

/** Cancel a booking: a reason is required (kept with the booking's history). */
export function CancelBookingDialog({ facts, booking, onClose }: { facts: ShipmentFacts; booking: Booking; onClose: () => void }) {
  const t = useOpsT();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const write = useOpsWrite(facts);
  const cancel = useCancelBooking(facts.id);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const carrier = partyFromFacts(facts, booking.carrier_id);
  const go = async () => {
    setTried(true);
    if (!reason.trim()) return;
    try {
      const r = await write.run((ifMatch) => cancel.mutateAsync({ bookingId: booking.id, body: { reason: reason.trim() }, opts: { ifMatch } }));
      if (r) {
        toast(t("booking.cancelled"), { tone: "ok" });
        onClose();
      }
    } catch (e) {
      toast(errorText(e), { tone: "block" });
    }
  };
  return (
    <Dialog
      open
      onClose={() => !cancel.isPending && onClose()}
      size="sm"
      title={t("booking.cancelTitle", { number: booking.booking_number ?? booking.booking_request_ref ?? "" })}
      description={carrier ? t("booking.cancelBody", { carrier: carrier.name }) : t("booking.cancelBodyNoCarrier")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={cancel.isPending}>
            {t("booking.keep")}
          </Button>
          <Button variant="dangerSolid" onClick={go} loading={cancel.isPending}>
            {t("booking.cancel")}
          </Button>
        </>
      }
    >
      <div className="px-5 pb-4">
        <Textarea label={t("booking.cancelReasonLabel")} value={reason} onChange={setReason} required maxLength={500} error={tried && !reason.trim() ? t("booking.reasonRequired") : undefined} rows={3} />
      </div>
      {write.dialog}
    </Dialog>
  );
}
