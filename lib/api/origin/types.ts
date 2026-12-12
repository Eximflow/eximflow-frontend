/** Origin worksheets (ORG-01): a product's bill of materials checked against a trade agreement. All generated contract types. */
import type { OpInit } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";

export type OriginWorksheet = Schema<"OriginWorksheetRead">;
export type OriginWorksheetCreate = Schema<"OriginWorksheetCreate">;
export type OriginWorksheetUpdate = Schema<"OriginWorksheetUpdate">;
export type OriginWorksheetPage = Schema<"Page_OriginWorksheetRead_">;
export type OriginInput = Schema<"OriginInput">;
export type OriginInputRead = Schema<"OriginInputRead">;
export type OriginResult = Schema<"OriginResult">;
export type OriginRule = Schema<"OriginRule">;
export type OriginStatus = Schema<"OriginStatus">;
export type OriginAgreement = Schema<"OriginAgreementRead">;
export type InputFinding = Schema<"InputFinding">;
export type PriceBasis = Schema<"PriceBasis">;

export type OriginWorksheetQuery = NonNullable<OpInit<"list_origin_worksheets">["query"]>;
export type HsEdition = Schema<"HsEdition">;

/** The two countries a trade is between (ISO alpha-2, "" while not chosen). */
export interface TradingPair {
  exporting: string;
  importing: string;
}
export type PairField = "exporting_country" | "importing_country";
