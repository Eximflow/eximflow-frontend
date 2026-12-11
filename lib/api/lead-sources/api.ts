import type { CursorPage } from "@/lib/api/core/pagination";
import type { LeadSecret, LeadSource, LeadSourceCreate, LeadSourceSecret, LeadSourceUpdate } from "./logic";

export interface LeadSourceListQuery {
  include_archived?: boolean;
  cursor?: string | null;
  limit?: number | null;
}

/**
 * Lead sources (LEAD-01, backend #316). Everything needs `settings:manage`, reads included. `create` and
 * `rotateSecret` answer with the signing secret once; callers hand it to the one-time dialog and never cache it.
 */
export interface LeadSourcesApi {
  list(query?: LeadSourceListQuery): Promise<CursorPage<LeadSource>>;
  get(id: string): Promise<LeadSource>;
  /** No Idempotency-Key: a stored replay would have to keep the secret. */
  create(body: LeadSourceCreate): Promise<LeadSourceSecret>;
  /** `ifMatch` = `etagOf(source)`. */
  update(id: string, body: LeadSourceUpdate, ifMatch: string): Promise<LeadSource>;
  /** Archive (DELETE); returns the archived row. Its intake URL stops answering. */
  archive(id: string): Promise<LeadSource>;
  rotateSecret(id: string): Promise<LeadSecret>;
}
