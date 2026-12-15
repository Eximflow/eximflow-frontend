// SHP-07 Cut-offs
"use client";

import { useState } from "react";
import type { ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import { CUTOFF_KINDS, cutoffColumn, useSetCutoff, type Booking, type CutoffKind } from "@/lib/api/bookings";
import { Button, Callout, Countdown, DateTimeInput, Dialog, useToast } from "@/components/ui";
import { cutoffLabel, useOpsErrorText, useOpsT, useOpsWrite } from "./shared";

/** Set or clear the five cut-offs in the port's time. One PUT per changed row; unchanged rows aren't sent. */
export function CutoffsDialog({ facts, booking, dgOn, onClose }: { facts: ShipmentFacts; booking: Booking; dgOn: boolean; onClose: () => void }) {
  const t = useOpsT();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const write = useOpsWrite(facts);
  const setCutoff = useSetCutoff(facts.id);
  const air = facts.mode === "air";
  const kinds = CUTOFF_KINDS.filter((k) => k !== "dg" || dgOn || booking.dg_cutoff);
  const [values, setValues] = useState<Record<CutoffKind, string | null>>(() => Object.fromEntries(CUTOFF_KINDS.map((k) => [k, booking[cutoffColumn(k)] ?? null])) as Record<CutoffKind, string | null>);
  const [saving, setSaving] = useState(false);
  const changed = kinds.filter((k) => (values[k] ?? null) !== (booking[cutoffColumn(k)] ?? null));
  const etd = booking.etd ? new Date(booking.etd).getTime() : null;

  const save = async () => {
    if (!changed.length) return onClose();
    setSaving(true);
    // Each PUT advances the shipment revision. Chain only our own responses so
    // a concurrent writer still triggers the normal conflict resolution dialog.
    let previousEtag: string | null = null;
    let done = 0;
    try {
      for (const kind of changed) {
        const r: { etag: string | null } | undefined = await write.run((ifMatch) => setCutoff.mutateAsync({ bookingId: booking.id, kind, at: values[kind], opts: { ifMatch } }), previousEtag);
        if (!r) return;
        previousEtag = r.etag;
        done += 1;
      }
      toast(t("cutoffs.savedMany", { count: done }), { tone: "ok" });
      onClose();
    } catch (e) {
      toast(errorText(e), { tone: "block", description: done ? t("cutoffs.partly", { count: done }) : undefined });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => !saving && onClose()}
      size="md"
      dismissible={!saving}
      title={t("cutoffs.dialogTitle")}
      description={t("cutoffs.dialogBody", { port: facts.pol.name || facts.pol.code, zone: facts.pol.timezone.replace(/_/g, " ") })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t("actions.cancel")}
          </Button>
          <Button variant="primary" onClick={save} loading={saving} disabled={!changed.length}>
            {changed.length ? t("cutoffs.saveMany", { count: changed.length }) : t("cutoffs.noChanges")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col divide-y divide-hairline px-5">
        {kinds.map((k) => {
          const at = values[k];
          const after = at && etd !== null && new Date(at).getTime() > etd;
          const dirty = changed.includes(k);
          return (
            <div key={k} className="flex flex-col gap-2 py-4" data-testid={`cutoff-edit-${k}`}>
              <div className="flex min-h-5 items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-[13px] font-medium text-ink" aria-hidden="true">
                  {cutoffLabel(t, k, air)}
                  {dirty && <span className="size-1.5 rounded-full bg-action" title={t("cutoffs.changed")} />}
                </span>
                {at ? <Countdown to={at} placeTimeZone={facts.pol.timezone} placeLabel={facts.pol.name} /> : <span className="text-[12.5px] text-ink-4">{t("cutoff.notSet")}</span>}
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <DateTimeInput label={cutoffLabel(t, k, air)} labelHidden value={at} onChange={(x) => setValues((p) => ({ ...p, [k]: x }))} timeZone={facts.pol.timezone} />
                <Button variant="ghost" className="touch:h-11" disabled={!at} onClick={() => setValues((p) => ({ ...p, [k]: null }))} aria-label={`${t("cutoffs.clear")} · ${cutoffLabel(t, k, air)}`}>
                  {t("cutoffs.clear")}
                </Button>
              </div>
              {after && <span className="text-[12.5px] text-warn-ink">{t("cutoff.afterEtd")}</span>}
            </div>
          );
        })}
        {booking.etd && changed.some((k) => values[k] && new Date(values[k]!).getTime() > new Date(booking.etd!).getTime()) && (
          <div className="py-4">
            <Callout tone="warn">{t("cutoffs.afterEtdNote")}</Callout>
          </div>
        )}
      </div>
      {write.dialog}
    </Dialog>
  );
}
