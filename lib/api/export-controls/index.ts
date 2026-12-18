"use client";

/**
 * Export controls (PRD-14 product "Export control" tab, ECL-01/02 licence register): classifications per regime,
 * export licences with balances, drawdowns and end-user statements. Typed operations; mock mode registers handlers.
 */
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import type { QueryOf } from "@/lib/api/core/typed";
import { registerExportControlMocks } from "./mock";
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

export { useExportRegimes } from "./regimes";

export function useExportLicences(query: QueryOf<"/export-licences"> = {}) {
  return useInfiniteOp("list_export_licences", { query }, { limit: 100 });
}
export const useExportLicence = (id: string) => useOp("get_export_licence", { path: { licence_id: id } });
export const useEndUserStatements = (id: string) => useOp("list_export_licence_end_user_statements", { path: { licence_id: id } });
export const useCreateEndUserStatement = () => useOpMutation("create_export_licence_end_user_statement", { invalidate: [["export-licences"]] });
export const useDeleteEndUserStatement = () => useOpMutation("delete_export_licence_end_user_statement", { invalidate: [["export-licences"]] });
