import type { CursorPage } from "@/lib/api/core/pagination";
import type { ApiKey, ApiKeyCreate, ApiKeyRequest, ApiKeySecret, ApiKeyUpdate, ApiScopeInfo } from "./logic";

export interface ApiKeyListQuery {
  include_revoked?: boolean;
  member_id?: string | null;
  cursor?: string | null;
  limit?: number | null;
}

/**
 * Workspace API keys (SET-19). Reads need `tenant:read`; every write `integrations:manage`. `create` and `rotate`
 * answer with the secret (`ApiKeySecret.token`) once; callers hand it to the one-time dialog and never cache it.
 */
export interface ApiKeysApi {
  list(query?: ApiKeyListQuery): Promise<CursorPage<ApiKey>>;
  get(id: string): Promise<ApiKey>;
  create(body: ApiKeyCreate, idempotencyKey?: string): Promise<ApiKeySecret>;
  /** `ifMatch` = `etagOf(key)`. */
  update(id: string, body: ApiKeyUpdate, ifMatch: string): Promise<ApiKey>;
  rotate(id: string, overlapHours: number, idempotencyKey?: string): Promise<ApiKeySecret>;
  revoke(id: string, idempotencyKey?: string): Promise<ApiKey>;
  requests(id: string, query?: { cursor?: string | null; limit?: number | null }): Promise<CursorPage<ApiKeyRequest>>;
  scopes(): Promise<ApiScopeInfo[]>;
}
