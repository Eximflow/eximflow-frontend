import type { Schema } from "@/lib/api/core/typed";

export type PackingList = Schema<"PackingListRead"> & { shipmentEtag?: string | null };
export type PackingListWrite = Schema<"PackingListWrite">;
export type PackingListFinalized = Schema<"PackingListFinalized">;
export type PackageRow = Schema<"PackageRowRead">;
export type PackageRowWrite = Schema<"PackageRowWrite">;
export type PackingCheckCode = Schema<"PackingCheck">;
export type PackingCheck = Schema<"PackingCheckRead">;
export type PackingTotals = Schema<"PackingTotalsRead">;
export type PackingSuggestion = Schema<"PackingSuggestionRead">;
export type PackingListStatus = Schema<"PackingListStatus">;
