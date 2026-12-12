/** Money at risk (HOM-04): every shape comes from openapi.json. */
import type { Schema } from "@/lib/api/core/typed";

export type MoneyAtRisk = Schema<"MoneyAtRisk">;
export type MoneyAtRiskLine = Schema<"MoneyAtRiskLine">;
export type MoneyAtRiskKind = Schema<"MoneyAtRiskKind">;
export type MoneyAtRiskKindTotal = Schema<"MoneyAtRiskKindTotal">;
export type MoneyAtRiskBlock = Schema<"MoneyAtRiskBlock">;
export type SuggestedActionCode = Schema<"SuggestedActionCode">;
export type MoneyAtRiskOrder = Schema<"MoneyAtRiskOrder">;

/** What the list is asked for: the kinds (none = all) and, for #248, the order (`ai`; the default order when absent). */
export interface MoneyAtRiskParams {
  kinds?: readonly MoneyAtRiskKind[];
  order?: MoneyAtRiskOrder;
}

// --- #248 AI order and "Draft next step" (marked block) ---
export type MoneyAtRiskAI = Schema<"MoneyAtRiskAI">;
export type MoneyAtRiskDraftBody = Schema<"MoneyAtRiskDraftRequest">;
export type MoneyAtRiskDraftResult = Schema<"MoneyAtRiskDraftResult">;
export type MoneyAtRiskDraftChannel = NonNullable<MoneyAtRiskDraftBody["channel"]>;
