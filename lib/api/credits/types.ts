/** Contract types for the credits operations. */
import type { Schema } from "@/lib/api/core/typed";

export type CreditStatus = Schema<"CreditStatusRead">;
export type CreditsOverview = Schema<"CreditsOverviewRead">;
export type CreditEntry = Schema<"CreditEntryRead">;
export type CreditRequest = Schema<"CreditRequestRead">;
export type CreditRequestSummary = Schema<"CreditRequestSummary">;
export type CreditState = Schema<"CreditState">;
export type CreditMeter = Schema<"Meter">;
