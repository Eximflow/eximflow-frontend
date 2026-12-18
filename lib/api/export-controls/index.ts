"use client";

/**
 * Export controls (PRD-14 product "Export control" tab, ECL-01/02 licence register): classifications per regime,
 * export licences with balances, drawdowns and end-user statements. Typed operations; mock mode registers handlers.
 */
import { useQuery } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { callOp, opKey } from "@/lib/api/core/ops";
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import type { QueryOf } from "@/lib/api/core/typed";
import { mockRegimesFor, registerExportControlMocks } from "./mock";
import type { ExportRegime } from "./logic";
import { registerDecisionMocks } from "./decisions-mock";

registerExportControlMocks();
registerDecisionMocks();

export * from "./logic";
export * from "./decisions";
export { resetExportControlsMock } from "./mock";

const PRODUCTS = ["products"] as const;

export function useProductExportControls(productId: string) {
  return useOp("list_product_export_controls", { path: { product_id: productId } });
}
export const useCreateExportClassification = () => useOpMutation("create_product_export_control", { invalidate: [PRODUCTS] });
export const useUpdateExportClassification = () => useOpMutation("update_product_export_control", { invalidate: [PRODUCTS] });
export const useDeleteExportClassification = () => useOpMutation("delete_product_export_control", { invalidate: [PRODUCTS] });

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

export function useExportLicences(query: QueryOf<"/export-licences"> = {}) {
  return useInfiniteOp("list_export_licences", { query }, { limit: 100 });
}
export const useExportLicence = (id: string) => useOp("get_export_licence", { path: { licence_id: id } });
export const useEndUserStatements = (id: string) => useOp("list_export_licence_end_user_statements", { path: { licence_id: id } });
export const useCreateEndUserStatement = () => useOpMutation("create_export_licence_end_user_statement", { invalidate: [["export-licences"]] });
export const useDeleteEndUserStatement = () => useOpMutation("delete_export_licence_end_user_statement", { invalidate: [["export-licences"]] });
