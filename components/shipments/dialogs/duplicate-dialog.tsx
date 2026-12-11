"use client";

// SHP-22 Duplicate shipment (P1): copy the parties, route and lines into a new shipment with a new ETD. Dates, the
// letter of credit, the sales order, bookings and statuses are never copied. The backend answers the new shipment
// and `skipped`: archived parties or products that were left out of the copy.
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Checkbox, DateInput, Dialog, useToast } from "@/components/ui";
import { useDuplicateShipment } from "@/lib/api/shipments";
import { useShipT } from "../i18n";
import type { ShipmentRecordCtx } from "../record/context";
import { DialogActions, DialogError, useResetOnOpen } from "./common";

export function DuplicateDialog({ ctx, open, onClose }: { ctx: ShipmentRecordCtx; open: boolean; onClose: () => void }) {
  const t = useShipT();
  const toast = useToast();
  const router = useRouter();
  const formId = useId();
  const d = ctx.detail;
  const dup = useDuplicateShipment(ctx.id);
  const [parties, setParties] = useState(true);
  const [route, setRoute] = useState(true);
  const [lines, setLines] = useState(false);
  const [etd, setEtd] = useState<string | null>(null);

  useResetOnOpen(open ? "open" : null, () => {
    setParties(true);
    setRoute(true);
    setLines(false);
    setEtd(null);
  });
  useEffect(() => {
    if (open) {
      dup.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clear the last attempt's error when it opens
  }, [open]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    dup.mutate(
      { copy_parties: parties, copy_route: route, copy_lines: lines, etd: etd ? `${etd}T00:00:00Z` : null },
      {
        onSuccess: ({ shipment: s, skipped }) => {
          toast(t("duplicate.done", { ref: s.ref }), { tone: "ok" });
          if (skipped.length) {
            const parties = skipped.filter((x) => x.kind === "party").length;
            const products = skipped.length - parties;
            const items = [parties ? t("duplicate.skippedParties", { count: parties }) : "", products ? t("duplicate.skippedProducts", { count: products }) : ""].filter(Boolean).join(", ");
            toast(t("duplicate.skipped", { items }), { tone: "warn", description: t("duplicate.skippedHint"), duration: 15000 });
          }
          onClose();
          router.push(`/shipments/${s.ref}`);
        },
      },
    );
  };

  return (
    <Dialog open={open} onClose={onClose} dismissible={!dup.isPending} size="sm" title={t("duplicate.title", { ref: d.ref })} description={t("duplicate.description")} footer={<DialogActions form={formId} onCancel={onClose} busy={dup.isPending} primary={t("duplicate.action")} />}>
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-3 px-5 py-4" data-screen="SHP-22">
        <Checkbox label={t("duplicate.parties")} description={t("duplicate.partiesHint")} checked={parties} onChange={setParties} />
        <Checkbox label={t("duplicate.route")} description={t("duplicate.routeHint", { route: [d.pol, d.pod].filter(Boolean).join(" → ") || "—" })} checked={route} onChange={setRoute} />
        <Checkbox label={t("duplicate.lines")} description={t("duplicate.linesHint", { count: d.lines.length })} checked={lines} onChange={setLines} disabled={d.lines.length === 0} />
        <DateInput label={t("duplicate.etd")} optional value={etd} onChange={setEtd} min={new Date().toISOString().slice(0, 10)} />
        <p className="m-0 text-[12.5px] text-ink-4">{t("duplicate.never")}</p>
        <DialogError error={dup.error} />
      </form>
    </Dialog>
  );
}
