"use client";

import { useMemo } from "react";
import { Pill } from "@/components/ui";
import { licenceTone, useExportRegimes, type ExportLicenceStatus } from "@/lib/api/export-controls";
import { formatMoney, formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";

export function useRisk() {
  return useT("risk");
}

/** Regime code to its display name (falls back to the code while the packs load). */
export function useRegimeName(): (code: string) => string {
  const regimes = useExportRegimes();
  const names = useMemo(() => new Map((regimes.data ?? []).map((r) => [r.code, r.name])), [regimes.data]);
  return (code) => names.get(code) ?? code.toUpperCase();
}

export function StatusPill({ status }: { status: ExportLicenceStatus }) {
  const t = useRisk();
  return <Pill tone={licenceTone(status)}>{t(`exportLicences.status.${status}`)}</Pill>;
}

/** "12,000.00 USD" or the plain number with its unit; "No cap" when the licence has no such cap. */
export function capText(amount: string | null, currency: string | null, unit?: string | null): string | null {
  if (amount == null) return null;
  return currency ? formatMoney({ amount, currency }) : `${formatNumber(amount)}${unit ? ` ${unit}` : ""}`;
}
