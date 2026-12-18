// SHP-08 Roll-over
"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import type { ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import { CUTOFF_KINDS, rolloverPreview, useRollOverBooking, validateRollover, type Booking, type BookingRolloverRequest, type RolloverIssue } from "@/lib/api/bookings";
import { Button, Callout, DateTimeInput, Dialog, IconArrowRight, Switch, TextInput, Textarea, useToast } from "@/components/ui";
import { cutoffLabel, errorCode, useOpsErrorText, useOpsT, useOpsWrite, ZonedTime } from "./shared";

const GUARDS: readonly RolloverIssue[] = ["booking_not_current", "booking_dead", "already_sailed"];

/** The carrier rolled the cargo: new vessel, voyage and ETD with a reason; cut-offs move with the ETD. */
export function RolloverDialog({ facts, booking: b, onClose }: { facts: ShipmentFacts; booking: Booking; onClose: () => void }) {
  const t = useOpsT();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const write = useOpsWrite(facts);
  const roll = useRollOverBooking(facts.id);
  const air = facts.mode === "air";
  const [v, setV] = useState<Partial<BookingRolloverRequest>>({ vessel_name: b.vessel_name ?? "", voyage_no: "", etd: b.etd ?? undefined, shift_cutoffs: true, reason: "" });
  const [tried, setTried] = useState(false);
  const [serverIssue, setServerIssue] = useState<string | null>(null);
  const issues = validateRollover(b, v, facts.ops_state);
  const guard = issues.find((i) => GUARDS.includes(i));
  const preview = useMemo(() => (v.etd && v.vessel_name && v.voyage_no ? rolloverPreview(b, v as BookingRolloverRequest) : v.etd ? rolloverPreview(b, { ...(v as BookingRolloverRequest), vessel_name: v.vessel_name || "-", voyage_no: v.voyage_no || "-" }) : null), [b, v]);
  const err = (code: RolloverIssue) => (tried && issues.includes(code) ? t(`rollover.issue.${code}`) : undefined);
  const shiftDays = preview?.deltaMs !== null && preview?.deltaMs !== undefined ? Math.round(preview.deltaMs / 86_400_000) : null;

  const submit = async () => {
    setTried(true);
    setServerIssue(null);
    if (issues.length) return;
    try {
      const r = await write.run((ifMatch) =>
        roll.mutateAsync({
          bookingId: b.id,
          body: { vessel_name: v.vessel_name!.trim(), voyage_no: v.voyage_no!.trim(), etd: v.etd!, eta: v.eta ?? null, vessel_imo: v.vessel_imo || null, shift_cutoffs: v.shift_cutoffs ?? true, reason: v.reason!.trim() },
          opts: { ifMatch },
        }),
      );
      if (r) {
        toast(t("rollover.done", { vessel: `${v.vessel_name} ${v.voyage_no}` }), { tone: "ok" });
        onClose();
      }
    } catch (e) {
      const code = errorCode(e);
      setServerIssue(code === "rollover_unchanged" ? t("rollover.issue.rollover_unchanged") : errorText(e));
    }
  };

  return (
    <Dialog
      open
      onClose={() => !roll.isPending && onClose()}
      size="lg"
      title={t("rollover.title")}
      description={t("rollover.body")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={roll.isPending}>
            {t("actions.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={roll.isPending} disabled={!!guard}>
            {v.vessel_name && v.voyage_no ? t("rollover.confirm", { vessel: `${v.vessel_name} ${v.voyage_no}` }) : t("booking.rollOver")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5 px-5 py-4">
        {guard && <Callout tone="block">{t(`rollover.issue.${guard}`)}</Callout>}
        {serverIssue && <Callout tone="block">{serverIssue}</Callout>}

        <div className="grid items-stretch gap-2 sm:grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)]" data-testid="rollover-sailings">
          <SailingBox label={t("rollover.from")} name={[b.vessel_name, b.voyage_no].filter(Boolean).join(" ") || t("booking.noVessel")} etd={b.etd} zone={facts.pol.timezone} etdLabel={t("booking.etd")} muted />
          <span className="flex items-center justify-center text-ink-4 max-sm:h-5 max-sm:rotate-90" aria-hidden="true">
            <IconArrowRight size={16} className="rtl:-scale-x-100" />
          </span>
          <SailingBox label={t("rollover.to")} name={[v.vessel_name, v.voyage_no].filter(Boolean).join(" ") || "—"} etd={v.etd ?? null} zone={facts.pol.timezone} etdLabel={t("booking.etd")} />
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <TextInput label={air ? t("bookingForm.airline") : t("bookingForm.vessel")} value={v.vessel_name ?? ""} onChange={(x) => setV((p) => ({ ...p, vessel_name: x }))} error={err("vessel_required")} required />
          <TextInput label={air ? t("bookingForm.flightNo") : t("bookingForm.voyage")} value={v.voyage_no ?? ""} onChange={(x) => setV((p) => ({ ...p, voyage_no: x }))} mono error={err("voyage_required")} required />
          {!air && <TextInput label={t("bookingForm.imo")} value={v.vessel_imo ?? ""} onChange={(x) => setV((p) => ({ ...p, vessel_imo: x.replace(/\s+/g, "") || null }))} mono inputMode="numeric" optional error={err("imo_format")} />}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <DateTimeInput preserveSecondsOnDateEdit label={t("rollover.newEtd")} value={v.etd ?? null} onChange={(x) => setV((p) => ({ ...p, etd: x ?? undefined }))} timeZone={facts.pol.timezone} error={err("etd_required")} required />
          <DateTimeInput label={t("rollover.newEta")} value={v.eta ?? null} onChange={(x) => setV((p) => ({ ...p, eta: x }))} timeZone={facts.pod.timezone} error={err("eta_before_etd")} hint={t("rollover.etaHint")} optional />
        </div>

        <Switch checked={v.shift_cutoffs ?? true} onChange={(x) => setV((p) => ({ ...p, shift_cutoffs: x }))} label={t("rollover.shiftCutoffs")} description={t("rollover.shiftHelp")} />

        {preview && (
          <section aria-label={t("rollover.preview")} className="overflow-hidden rounded-card border border-hairline" data-testid="rollover-preview">
            <header className="flex items-center justify-between gap-3 border-b border-hairline bg-subtle px-4 py-2.5">
              <span className="text-[13px] font-semibold">{t("rollover.preview")}</span>
              {shiftDays !== null && <span className={cn("text-[12.5px] font-medium tabular-nums", shiftDays === 0 ? "text-ink-3" : "text-warn-ink")}>{t("rollover.shift", { days: shiftDays })}</span>}
            </header>
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">{t("rollover.preview")}</caption>
              <thead>
                <tr className="text-start text-[12px] text-ink-4">
                  <th scope="col" className="px-4 py-2 text-start font-medium">{t("rollover.cutoff")}</th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{t("rollover.before")}</th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{t("rollover.after")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {CUTOFF_KINDS.filter((k) => preview.before[k] || preview.after[k]).map((k) => (
                  <tr key={k}>
                    <th scope="row" className="whitespace-nowrap px-4 py-2 text-start font-medium">{cutoffLabel(t, k, air)}</th>
                    <td className="px-4 py-2 text-ink-4">{preview.before[k] ? <ZonedTime at={preview.before[k]!} zone={facts.pol.timezone} inline /> : "—"}</td>
                    <td className={cn("px-4 py-2", preview.after[k] !== preview.before[k] ? "font-medium text-ink" : "text-ink-3")}>{preview.after[k] ? <ZonedTime at={preview.after[k]!} zone={facts.pol.timezone} inline /> : "—"}</td>
                  </tr>
                ))}
                {preview.eta && (
                  <tr>
                    <th scope="row" className="px-4 py-2 text-start font-medium">{t("booking.eta")}</th>
                    <td className="px-4 py-2 text-ink-4">{b.eta ? <ZonedTime at={b.eta} zone={facts.pod.timezone} inline /> : "—"}</td>
                    <td className="px-4 py-2">
                      <ZonedTime at={preview.eta} zone={facts.pod.timezone} inline />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        )}

        <Textarea label={t("rollover.reason")} value={v.reason ?? ""} onChange={(x) => setV((p) => ({ ...p, reason: x }))} required maxLength={500} rows={2} placeholder={t("rollover.reasonPlaceholder")} error={err("reason_required") ?? (tried && issues.includes("rollover_unchanged") ? t("rollover.issue.rollover_unchanged") : undefined)} />
      </div>
      {write.dialog}
    </Dialog>
  );
}

function SailingBox({ label, name, etd, zone, etdLabel, muted }: { label: string; name: string; etd: string | null | undefined; zone: string; etdLabel: string; muted?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1 rounded-control border p-3", muted ? "border-hairline bg-subtle" : "border-action/30 bg-action-tint/40")}>
      <span className="eyebrow text-ink-4">{label}</span>
      <span className={cn("truncate text-[14px] font-medium", muted && "text-ink-2")}>{name}</span>
      <span className="text-[12.5px] text-ink-3">
        {etdLabel} {etd ? <ZonedTime at={etd} zone={zone} inline /> : "—"}
      </span>
    </div>
  );
}
