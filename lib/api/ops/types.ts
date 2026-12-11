/** Platform console types, all from the committed contract (`/ops/v1` operations are in contracts/openapi.json). */
import type { Schema } from "@/lib/api/core/typed";
import type { operations } from "@/lib/api/schema";

export type OpsOperator = Schema<"OpsOperatorRead">;
export type OperatorRole = Schema<"OperatorRole">;
export type OpsInsightsList = Schema<"OpsInsightsList">;
export type OpsInsightsRow = Schema<"OpsInsightsRow">;
export type OpsInsightsTotals = Schema<"OpsInsightsTotals">;
export type OpsInsightsDetail = Schema<"OpsInsightsDetail">;
export type OpsInsightsRefreshed = Schema<"OpsInsightsRefreshed">;
export type CreditState = Schema<"CreditState">;
export type Meter = Schema<"Meter">;
export type DayPoint = Schema<"DayPoint">;
export type FunnelStep = Schema<"FunnelStep">;
export type MeterLine = Schema<"MeterLine">;
export type WeekCount = Schema<"WeekCount">;

export type InsightAlert = OpsInsightsRow["alerts"][number];
export type FunnelKey = FunnelStep["key"];

export type InsightsQuery = NonNullable<operations["list_insights"]["parameters"]["query"]>;
export type InsightsSort = NonNullable<InsightsQuery["sort"]>;
export type InsightsOrder = NonNullable<InsightsQuery["order"]>;
export type WorkspaceInsightsQuery = NonNullable<operations["get_insights"]["parameters"]["query"]>;

export const INSIGHT_ALERTS: readonly InsightAlert[] = ["near_zero", "exhausted", "inactive_7d", "stalled_onboarding"];
export const FUNNEL_KEYS: readonly FunnelKey[] = ["created", "first_party", "first_shipment", "first_document_issued", "first_ai_use", "first_approval"];

// --- sign-ups (OPS-05, #266) ---
export type OpsSignup = Schema<"OpsSignupRead">;
export type SignupApprovalSetting = Schema<"SignupApprovalSettingRead">;
export type SignupFilter = Schema<"SignupFilter">;
export type SignupStatus = OpsSignup["status"];
export const SIGNUP_STATUSES: readonly SignupStatus[] = ["pending", "active", "declined"];

// --- credits (OPS-03 / OPS-04, #265) ---
export type OpsCreditRequest = Schema<"OpsCreditRequestRead">;
export type CreditRequestStatus = Schema<"CreditRequestStatus">;
export type OpsCreditAccount = Schema<"OpsCreditAccountRead">;
export type OpsCreditEntry = Schema<"OpsCreditEntryRead">;
export type OpsCreditChange = Schema<"OpsCreditChange">;
export type OpsCreditRates = Schema<"OpsCreditRatesRead">;
export type OpsCreditRate = Schema<"OpsCreditRateRead">;
export type CreditEntryKind = Schema<"CreditEntryKind">;
export const CREDIT_REQUEST_STATUSES: readonly CreditRequestStatus[] = ["open", "granted", "declined"];
