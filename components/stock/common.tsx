"use client";

/** Stock display bits: lot status pill, expiry text, quantities. */
import { Pill, StatusLabel, unitLabel } from "@/components/ui";
import { formatDate, formatDecimal } from "@/lib/format";
import { useLooseT } from "@/components/products/shared";
import type { LotStatus } from "@/lib/api/stock";
import type { Tone } from "@/lib/api/core/types";

/** A lot's status is availability (ADR 0140), not a QC verdict: available is ok, on hold warns, reversed is neutral. */
export const LOT_STATUS_TONE: Record<LotStatus, Tone> = { available: "ok", on_hold: "warn", reversed: "neutral" };

export function LotStatusPill({ status, label }: { status: LotStatus; label?: string }) {
  const lt = useLooseT("purchasing");
  return <Pill tone={LOT_STATUS_TONE[status]}>{label ?? lt(`lotStatus.${status}`)}</Pill>;
}

/** A quantity with grouping, keeping up to 3 places of its own precision. */
export function qtyText(value: string): string {
  return formatDecimal(value, Math.min(3, (value.split(".")[1] ?? "").replace(/0+$/, "").length));
}

export function Qty({ value, unit, strong, muted }: { value: string; unit?: string; strong?: boolean; muted?: boolean }) {
  const places = Math.min(3, (value.split(".")[1] ?? "").replace(/0+$/, "").length);
  return (
    <span className={`mono tabular whitespace-nowrap ${muted ? "text-ink-4" : strong ? "font-medium text-ink" : "text-ink-2"}`}>
      {formatDecimal(value, places)}
      {unit && <span className="ms-1 text-[0.88em] text-ink-4">{unitLabel(unit)}</span>}
    </span>
  );
}

/** The expiry date and the server's state (`expiry_state`, its own alert window). */
export function ExpiryText({ date, state }: { date: string | null | undefined; state: "no_expiry" | "ok" | "expiring" | "expired" }) {
  const lt = useLooseT("purchasing");
  if (state === "no_expiry" || !date) return <span className="text-ink-4">{lt("expiry.none")}</span>;
  const d = formatDate(`${date}T00:00:00Z`, { day: "numeric", month: "short", year: "numeric" }, "UTC");
  const cls = state === "expired" ? "text-block-ink" : state === "expiring" ? "text-warn-ink" : "text-ink-2";
  return <span className={`whitespace-nowrap ${cls}`}>{lt(`expiry.${state}`, { date: d })}</span>;
}

export { StatusLabel };
