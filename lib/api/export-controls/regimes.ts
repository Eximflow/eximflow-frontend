"use client";

import { useQuery } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { callOp, opKey } from "@/lib/api/core/ops";
import { mockRegimesFor } from "./mock";
import type { ExportRegime } from "./logic";

/** Regimes of the packs the workspace trades with (`GET /country-packs/{code}` → `export_control_regimes`, enabled packs only). */
export function useExportRegimes(product?: { origin?: string | null }) {
  return useQuery({
    queryKey: [...opKey("list_country_packs"), "export-regimes", product ?? null],
    staleTime: 30 * 60_000,
    queryFn: async (): Promise<ExportRegime[]> => {
      const packs = await callOp("list_country_packs");
      // Product classifications also apply the home and product origin packs.
      const codes = product
        ? [...new Set([packs.home, ...packs.enabled, product.origin].filter((c): c is string => !!c && packs.items.some((pack) => pack.code === c)))]
        : packs.enabled;
      const details = await Promise.all(codes.map((code) => callOp("get_country_pack", { path: { code } })));
      const seen = new Set<string>();
      let regimes = details.flatMap((d) => d.export_control_regimes).filter((r) => (seen.has(r.code) ? false : (seen.add(r.code), true)));
      // MOCK: the demo packs carry no regimes yet, so mock mode fills in a few.
      if (regimes.length === 0 && getApiMode() === "mock") regimes = mockRegimesFor(packs.enabled);
      return regimes;
    },
  });
}
