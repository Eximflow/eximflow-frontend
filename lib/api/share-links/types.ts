/**
 * Share links (SHP-21 dialog, POR-01 public page `/s/[token]`): a read-only, expiring link to a shipment or a set of
 * its documents for someone outside the workspace, with no account.
 *
 * API_PLAN §7: `POST /share-links` · `DELETE /share-links/{id}` · `GET /public/shares/{token}`. Not in openapi.json
 * yet; written by hand. The list of a shipment's links and the short-lived download link are inferred (http.ts).
 */
import type { Schema } from "@/lib/api/core/typed";

export type Money = Schema<"MoneyRead">;
export type TransportMode = Schema<"app__core__shipment_constants__TransportMode">;
export type MilestoneCode = Schema<"MilestoneCode">;
export type DocumentCategory = Schema<"DocumentCategory">;
export type { ListOpts, Page, WriteOpts } from "@/lib/api/risk/types";

export type ShareSubjectType = "shipment" | "document_set";
export type ShareLinkStatus = "active" | "expired" | "revoked";

/** MOCK: a share link as the workspace sees it. The token is never returned again after creation. */
export interface ShareLink {
  id: string;
  subject_type: ShareSubjectType;
  shipment_id: string;
  shipment_ref: string;
  /** For a document set: the documents it shows. Empty for a whole shipment (its final documents at view time). */
  document_ids: string[];
  recipient_name: string;
  recipient_email: string | null;
  /** Show commercial documents and values (invoice, insurance certificate). Off by default. */
  show_commercial: boolean;
  allow_download: boolean;
  note: string | null;
  expires_at: string;
  status: ShareLinkStatus;
  /** Last four characters of the token, to tell links apart. */
  token_hint: string;
  created_by_name: string;
  created_at: string;
  revoked_at: string | null;
  revoked_by_name: string | null;
  last_viewed_at: string | null;
  view_count: number;
}

/** MOCK: response of POST /share-links — the only time the token and URL are returned. */
export interface ShareLinkCreated extends ShareLink {
  token: string;
  url: string;
}

/** MOCK: body of POST /share-links. */
export interface ShareLinkCreate {
  subject_type: ShareSubjectType;
  shipment_id: string;
  document_ids?: string[];
  recipient_name: string;
  recipient_email?: string | null;
  show_commercial?: boolean;
  allow_download?: boolean;
  note?: string | null;
  expires_at: string;
}

export interface ShareLinkFilters {
  shipment_id?: string;
  status?: ShareLinkStatus;
}

/* ---------------- public view (no account) ---------------- */

export interface PublicPlace {
  code: string;
  name: string;
  country: string;
}

export interface PublicMilestone {
  code: MilestoneCode;
  planned_at: string | null;
  actual_at: string | null;
  location: string | null;
}

export interface PublicDocument {
  id: string;
  type_label: string;
  number: string | null;
  category: DocumentCategory;
  issued_on: string | null;
  pages: number;
  size_bytes: number;
}

/** MOCK: GET /public/shares/{token}. Errors: 404 unknown token; 410 `share_expired` / `share_revoked`. */
export interface PublicShare {
  workspace: { name: string; country: string; logo_url: string | null };
  link: { subject_type: ShareSubjectType; recipient_name: string; expires_at: string; allow_download: boolean; note: string | null };
  shipment: {
    ref: string;
    buyer_po_ref: string | null;
    mode: TransportMode;
    origin: PublicPlace;
    destination: PublicPlace;
    etd: string | null;
    eta: string | null;
    atd: string | null;
    ata: string | null;
    carrier: string | null;
    vessel: string | null;
    voyage: string | null;
    goods: string;
    containers: { no: string; type: string; seal: string | null }[];
    /** Only when the link shows commercial values. */
    invoice_value: Money | null;
    milestones: PublicMilestone[];
  };
  documents: PublicDocument[];
}

/** MOCK: GET /public/shares/{token}/documents/{document_id}/download — a short-lived URL. */
export interface DownloadLink {
  url: string;
  expires_at: string;
}
