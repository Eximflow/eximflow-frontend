/** Owner dashboard (HOM-04): every shape comes from openapi.json. */
import type { Schema } from "@/lib/api/core/typed";

export type OwnerDashboard = Schema<"OwnerDashboard">;
export type DashboardPeriod = Schema<"DashboardPeriod">;
export type MoneyFigure = Schema<"MoneyFigure">;
export type TurnoverBlock = Schema<"TurnoverBlock">;
export type TopBuyer = Schema<"TopBuyer">;
export type IncentivesPendingBlock = Schema<"IncentivesPendingBlock">;
export type IncentiveProgrammeRow = Schema<"IncentiveProgrammeRow">;
export type PipelineStage = Schema<"DashboardPipelineStage">;
export type AttentionBlock = Schema<"AttentionBlock">;
export type OrderBook = Schema<"OrderBook">;
export type CashBlock = Schema<"CashBlock">;
export type OverdueBlock = Schema<"OverdueBlock">;
export type OverdueBucket = Schema<"OverdueBucket">;
export type ProceedsBlock = Schema<"ProceedsBlock">;
export type ProceedsItem = Schema<"ProceedsItem">;
export type ShipmentsAtRisk = Schema<"ShipmentsAtRisk">;
export type AtRiskShipment = Schema<"AtRiskShipment">;
export type ApprovalsBlock = Schema<"ApprovalsBlock">;
export type DashboardAlert = Schema<"Alert">;
export type FxRateUsed = Schema<"FxRateUsed">;

export const PERIODS: readonly DashboardPeriod[] = ["month", "quarter", "year"];

/** Shipment profit card (#246): its own read, `GET /dashboards/owner/profit`. */
export type OwnerProfit = Schema<"OwnerProfit">;
export type ShipmentProfitRow = Schema<"ShipmentProfitRow">;
