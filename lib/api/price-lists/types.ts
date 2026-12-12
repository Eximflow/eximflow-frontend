/** Price lists (PRL-01…PRL-04) and the price lookup quotations use (QUO-02). All generated contract types. */
import type { OpInit } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";

export type PriceListRead = Schema<"PriceListRead">;
export type PriceListDetail = Schema<"PriceListDetail">;
export type PriceListCreate = Schema<"PriceListCreate">;
export type PriceListUpdate = Schema<"PriceListUpdate">;
export type PriceListStatus = Schema<"PriceListStatus">;
export type PriceListLineRead = Schema<"PriceListLineRead">;
export type PriceListLineWrite = Schema<"PriceListLineWrite">;
export type PriceListLinesWrite = Schema<"PriceListLinesWrite">;
export type PriceBreakRead = Schema<"PriceBreakRead">;
export type PriceBreakWrite = Schema<"PriceBreakWrite">;
export type PriceListClone = Schema<"PriceListClone">;
export type BulkUpdate = Schema<"BulkUpdate">;
export type BulkUpdateMethod = Schema<"BulkUpdateMethod">;
export type BulkUpdateResult = Schema<"BulkUpdateResult">;
export type PriceChangeRead = Schema<"PriceChangeRead">;
export type Rounding = Schema<"Rounding">;
export type RoundingMode = Schema<"RoundingMode">;
export type PriceLookupRead = Schema<"PriceLookupRead">;
export type PriceMatchRead = Schema<"PriceMatchRead">;
export type PriceCandidateRead = Schema<"PriceCandidateRead">;
export type CandidateOutcome = Schema<"app__core__pricing_constants__CandidateOutcome">;
export type PriceScope = Schema<"PriceScope">;
export type BuyerRefRead = Schema<"BuyerRefRead">;
export type IncotermCode = Schema<"app__core__order_constants__IncotermCode">;
export type PriceListPage = Schema<"Page_PriceListRead_">;

export type PriceListQuery = NonNullable<OpInit<"list_price_lists">["query"]>;
export type PriceLookupQuery = NonNullable<OpInit<"lookup_price">["query"]>;
