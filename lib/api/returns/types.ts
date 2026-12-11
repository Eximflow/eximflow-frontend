import type { Schema } from "@/lib/api/core/typed";

export type TradeReturn = Schema<"ReturnRead">;
export type ReturnLine = Schema<"ReturnLineRead">;
export type ReturnLineIn = Schema<"ReturnLineIn">;
export type ReturnCreate = Schema<"ReturnCreate">;
export type ReturnUpdate = Schema<"ReturnUpdate">;
export type ReturnTransition = Schema<"ReturnTransition">;
export type ReturnStatus = Schema<"ReturnStatus">;
export type ReturnReason = Schema<"ReturnReason">;
export type ReturnResolution = Schema<"ReturnResolution">;
export type ReimportShipment = Schema<"ReimportShipmentRead">;

/** The list filters the server takes (`list_returns`). */
export interface ReturnQuery {
  status?: ReturnStatus;
  buyer_id?: string;
  shipment_id?: string;
}
