/**
 * Tax returns (INC-04): upload a GSTR-1 JSON for a month and match its export lines against the shipping bills with
 * IGST paid. Typed from openapi.json; the match is read live, there is no "run match" call.
 */
import type { QueryOf, Schema } from "@/lib/api/core/typed";

export type TaxReturnUpload = Schema<"TaxReturnUploadRead">;
export type TaxReturnUploadPage = Schema<"Page_TaxReturnUploadRead_">;
export type TaxReturnLine = Schema<"TaxReturnLineRead">;
export type TaxReturnLinePage = Schema<"Page_TaxReturnLineRead_">;
export type TaxReturnCheck = Schema<"TaxReturnCheckRead">;
export type TaxReturnCheckRow = Schema<"TaxReturnCheckRow">;
export type TaxReturnFieldDiff = Schema<"TaxReturnFieldDiff">;
export type TaxReturnField = Schema<"TaxReturnField">;
export type TaxReturnMatchStatus = Schema<"TaxReturnMatchStatus">;
export type TaxReturnUploadQuery = QueryOf<"/tax-returns/uploads">;
export type TaxReturnCheckQuery = QueryOf<"/tax-returns/checks">;

/** The one return kind of this screen (India GSTR-1). */
export const GSTR1_KIND = "IN_GSTR1";

/** What an upload answered: 201 is a new version, 200 is the file that is already the current one. */
export interface TaxReturnUploadResult {
  upload: TaxReturnUpload;
  alreadyCurrent: boolean;
}

export interface TaxReturnsApi {
  check(query: TaxReturnCheckQuery): Promise<TaxReturnCheck>;
  uploads(query?: TaxReturnUploadQuery): Promise<TaxReturnUploadPage>;
  lines(uploadId: string, query?: { cursor?: string | null; limit?: number | null }): Promise<TaxReturnLinePage>;
  upload(file: Blob & { name?: string }, kindCode?: string): Promise<TaxReturnUploadResult>;
}
