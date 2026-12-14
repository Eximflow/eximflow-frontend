"use client";

/**
 * The cut-off clocks of a shipment's current booking with the facts that tick them off: SI sent, every VGM sent,
 * DG declaration final, gated in at the CY. Used by the Booking tab (SHP-03d), the Containers tab (SHP-03e,
 * VGM clock) and the focus screens' headers (SI, DG).
 */
import { useMemo } from "react";
import { useNow } from "@/lib/use-now";
import { currentBooking, cutoffsOf, nextCutoff, useBookings, type CutoffFacts, type CutoffView } from "@/lib/api/bookings";
import { useContainers } from "@/lib/api/containers";
import { vgmProgress } from "@/lib/api/vgm";
import { useShippingInstructions } from "@/lib/api/shipping-instructions";
import { hasDangerousGoods, useDgDeclaration } from "@/lib/api/dg";
import { hasSailed } from "@/lib/api/bookings";
import type { ShipmentFacts } from "@/lib/api/shipment-ops/facts";

const GATED = new Set(["gated_in", "sailed", "arrived", "delivered"]);

export function shipmentHasDg(facts: ShipmentFacts): boolean {
  return hasDangerousGoods(facts) || facts.lines.some((l) => /\bUN\s?\d{4}\b/i.test(l.marks_and_numbers ?? ""));
}

export function useCutoffs(facts: ShipmentFacts | undefined) {
  const id = facts?.id ?? "";
  const bookings = useBookings(id, { enabled: !!facts });
  const containers = useContainers(id, { enabled: !!facts });
  // The SI snapshot requires cargo. Booking and containers can be opened before any lines exist.
  const si = useShippingInstructions(id, { enabled: !!facts?.lines.length });
  const dgOn = !!facts && shipmentHasDg(facts);
  const dg = useDgDeclaration(id, { enabled: dgOn });
  const now = useNow(30_000);

  const booking = bookings.data ? currentBooking(bookings.data) : null;
  const cutoffFacts: CutoffFacts = useMemo(
    () => ({
      siSent: si.data?.status === "sent",
      vgmSubmitted: !!containers.data && vgmProgress(containers.data).complete,
      dgFinal: dg.data?.status === "final",
      gatedIn: !!facts && (!!facts.gated_in_at || GATED.has(facts.ops_state)),
      docsDone: !!facts && hasSailed(facts.ops_state),
    }),
    [si.data, containers.data, dg.data, facts],
  );
  const views: CutoffView[] = useMemo(() => {
    if (!booking) return [];
    const vgmApplies = !!facts && facts.mode === "sea" && facts.is_fcl;
    return cutoffsOf(booking, cutoffFacts, now).filter((v) => (v.kind !== "dg" || dgOn || v.at !== null) && (v.kind !== "vgm" || vgmApplies || v.at !== null));
  }, [booking, cutoffFacts, now, dgOn, facts]);

  return { bookings, booking, views, next: nextCutoff(views), facts: cutoffFacts, dgOn };
}
