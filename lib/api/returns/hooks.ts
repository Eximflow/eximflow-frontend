"use client";

/** Returns hooks over the typed operations. Writes refresh the returns domain; the re-import shipment also the shipments. */
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import { opKey } from "@/lib/api/core/ops";
import type { ReturnQuery } from "./types";

export const returnKeys = {
  all: ["returns"] as const,
  detail: (id: string) => opKey("get_return", { path: { return_id: id } }),
  forShipment: (shipmentId: string) => opKey("list_returns", { query: { shipment_id: shipmentId } }),
};

/** RET-01: newest first; filters go to the server. */
export function useReturns(query: ReturnQuery = {}, opts: { enabled?: boolean; limit?: number } = {}) {
  return useInfiniteOp("list_returns", { query }, { enabled: opts.enabled, limit: opts.limit ?? 100 });
}

/** Every return of one shipment (the create drawer subtracts what earlier returns took). */
export function useShipmentReturns(shipmentId: string | null | undefined, opts: { enabled?: boolean } = {}) {
  return useOp("list_returns", { query: { shipment_id: shipmentId ?? undefined, limit: 200 } }, { enabled: !!shipmentId && opts.enabled !== false });
}

/** RET-02. */
export function useReturn(id: string | null | undefined) {
  return useOp("get_return", { path: { return_id: id ?? "" } }, { enabled: !!id });
}

export const useCreateReturn = () => useOpMutation("create_return");
export const useUpdateReturn = () => useOpMutation("update_return");
export const useAgreeReturn = () => useOpMutation("agree_return");
export const useTransitionReturn = () => useOpMutation("transition_return");
export const useCreateReimportShipment = () => useOpMutation("create_reimport_shipment", { invalidate: [["returns"], ["shipments"]] });
