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

// --- workspaces (OPS-06, OPS-07, #267) ---
export type OpsWorkspaceRow = Schema<"OpsWorkspaceRow">;
export type OpsWorkspaceDetail = Schema<"OpsWorkspaceDetail">;
export type OpsMember = Schema<"OpsMemberRead">;
export type OpsUsageLine = Schema<"OpsUsageLine">;
export type PlatformHold = Schema<"PlatformHold">;
export type AIFeature = Schema<"AIFeature">;
export type OpsAIOverride = Schema<"OpsAIOverrideRead">;
export type OpsAIOverrideWrite = Schema<"OpsAIOverrideWrite">;
export type AIOverrideMode = OpsAIOverride["mode"];
export type OpsLimits = Schema<"OpsLimitsRead">;
export type OpsLimit = Schema<"OpsLimitRead">;
export type OpsLimitWrite = Schema<"OpsLimitWrite">;
export type OpsLimitsWrite = Schema<"OpsLimitsWrite">;
export type LimitKey = OpsLimit["key"];
export type LimitMode = Schema<"LimitMode">;
export type WorkspacesQuery = NonNullable<operations["ops_list_workspaces"]["parameters"]["query"]>;
export type WorkspaceHoldFilter = NonNullable<WorkspacesQuery["hold"]>;

export const HOLD_FILTERS: readonly WorkspaceHoldFilter[] = ["any", "none", "pending_approval", "suspended", "declined"];
export const AI_OVERRIDE_MODES: readonly AIOverrideMode[] = ["none", "all_off", "features_off"];
/** Every AI feature a workspace can have switched off (the contract's `AIFeature`), in the order the checklist shows them. */
export const AI_FEATURES: readonly AIFeature[] = [
  "smart_inbox",
  "document_reading",
  "document_check",
  "document_drafting",
  "follow_ups",
  "freight_quotes",
  "live_tracking",
  "collections",
  "purser",
  "memory",
  "skills",
  "import_mapping",
  "documentation_desk",
  "logistics_desk",
  "collections_desk",
  "sales_desk",
  "form_drafts",
  "report_questions",
  "voice_notes",
  "translation",
  "external_agents",
  "onboarding_import",
  "compliance_assist",
];
/** The usage limits, in the order the form lists them (nine AI meters, then seats). */
export const LIMIT_KEYS: readonly LimitKey[] = [
  "document_pages_read",
  "messages_analysed",
  "ai_drafts",
  "autonomous_actions",
  "assistant_questions",
  "voice_minutes",
  "ai_managed_records",
  "external_agent_calls",
  "tracked_containers",
  "seats",
];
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
