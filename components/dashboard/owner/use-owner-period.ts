"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PERIODS, type DashboardPeriod } from "@/lib/api/owner-dashboard/types";

/** The dashboard period, kept in the URL (`?period=month|quarter|year`, month by default). Anything else reads as month. */
export function useOwnerPeriod(): [DashboardPeriod, (next: DashboardPeriod) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = params.get("period") as DashboardPeriod | null;
  const period: DashboardPeriod = raw && PERIODS.includes(raw) ? raw : "month";
  const setPeriod = useCallback(
    (next: DashboardPeriod) => {
      const sp = new URLSearchParams(params.toString());
      if (next === "month") sp.delete("period");
      else sp.set("period", next);
      const qs = sp.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );
  return [period, setPeriod];
}
