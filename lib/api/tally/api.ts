/**
 * Tally (TLY-01, ADRs 0115-0118): connection and bridges, the ledger and voucher-type mapping, the sync log and
 * bridge keys. Shapes come from openapi.json. The Windows Tally bridge calls its own operations
 * (`register_tally_bridge`, `lease_tally_jobs`, `report_tally_job`) with a bridge key; the web app never does.
 */
import type { Schema } from "@/lib/api/core/typed";

export type TallyStatus = Schema<"TallyStatusRead">;
export type TallyBridge = Schema<"BridgeRead">;
export type TallyConnection = TallyStatus["connection"];
export type SyncCounts = Schema<"SyncCounts">;
export type MappingsRead = Schema<"MappingsRead">;
export type MappingsUpdate = Schema<"MappingsUpdate">;
export type MasterName = Schema<"MasterName">;
export type SyncItem = Schema<"SyncItemRead">;
export type SyncKind = Schema<"SyncKind">;
export type SyncStatus = Schema<"TallySyncStatus">;
export type SyncLogPage = Schema<"SyncLogPage">;
export type BridgeKey = Schema<"BridgeKeyRead">;
export type BridgeKeyCreated = Schema<"BridgeKeyCreated">;
export type BridgeKeyPage = Schema<"BridgeKeyPage">;
export type BridgeKeyState = Schema<"BridgeKeyState">;
export type MastersRefresh = Schema<"MastersRefreshRead">;
export type RateSource = Schema<"RateSource">;
export type TallyReview = Schema<"TallyReviewRead">;
export type TallyReviewResolve = Schema<"TallyReviewResolve">;
export type TallyReviewStatus = Schema<"TallyReviewStatus">;
export type TallyReviewPage = Schema<"Page_TallyReviewRead_">;
export type TallyReviewKind = TallyReview["kind"];

/** Filters of `list_tally_sync_log`. */
export interface SyncLogQuery {
  status?: SyncStatus | null;
  kind?: SyncKind | null;
  source_type?: Schema<"SyncSource"> | null;
  source_id?: string | null;
  cursor?: string | null;
  limit?: number | null;
}

/** Filters of `list_tally_reviews`. The server's default status is `open`. */
export interface ReviewQuery {
  status?: TallyReviewStatus;
  kind?: TallyReviewKind | null;
  cursor?: string | null;
  limit?: number | null;
}

export interface TallyApi {
  status(): Promise<TallyStatus>;
  mappings(): Promise<MappingsRead>;
  /** PUT replaces the whole mapping; `version` is the one loaded (`If-Match: W/"<version>"`, first save `W/"0"`). */
  saveMappings(body: MappingsUpdate, version: number): Promise<MappingsRead>;
  /** Ask the bridge to read ledger, group and voucher-type names from Tally (202). */
  refreshMasters(): Promise<MastersRefresh>;
  syncLog(query?: SyncLogQuery): Promise<SyncLogPage>;
  syncItem(id: string): Promise<SyncItem>;
  /** Retry a failed item, or (`confirmInTally`) record that an item whose outcome is unknown is already in Tally. */
  retry(id: string, opts?: { confirmInTally?: boolean }): Promise<SyncItem>;
  /** Tally ledgers and stock items EximFlow couldn't match on its own, newest first. */
  reviews(query?: ReviewQuery): Promise<TallyReviewPage>;
  resolveReview(id: string, body: TallyReviewResolve): Promise<TallyReview>;
  bridgeKeys(query?: { cursor?: string | null; limit?: number | null }): Promise<BridgeKeyPage>;
  /** The returned `token` is shown once and never stored. */
  createBridgeKey(label: string): Promise<BridgeKeyCreated>;
  /** A new key; the old one keeps working for `overlap_hours` (default 24). */
  rotateBridgeKey(id: string, body?: { overlap_hours?: number; label?: string | null }): Promise<BridgeKeyCreated>;
  revokeBridgeKey(id: string): Promise<BridgeKey>;
}
