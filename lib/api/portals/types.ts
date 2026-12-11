/**
 * Portals (Group S, P2): outside people with record-level access — customs brokers (CHA) and forwarders see the
 * shipments shared with them, upload documents (land as "received, pending review") and record milestones; buyers
 * see their orders, shipment status, documents and invoices; suppliers acknowledge purchase orders, report cargo
 * ready and upload the CoA. The workspace manages these accounts and reviews what they upload.
 *
 * API_PLAN §15: `/workspace/external-users` CRUD and `GET /portal/shipments` · `POST /portal/shipments/{id}/documents`
 * · `POST /portal/shipments/{id}/milestones` · `GET /portal/orders` · `POST /portal/purchase-orders/{id}/acknowledge`.
 * None is in openapi.json yet; the rest of what the portal pages need is inferred (http.ts). Written by hand.
 */
import type { Schema } from "@/lib/api/core/typed";

export type Money = Schema<"MoneyRead">;
export type TransportMode = Schema<"app__core__shipment_constants__TransportMode">;
export type MilestoneCode = Schema<"MilestoneCode">;
export type DocumentCategory = Schema<"DocumentCategory">;
export type { ListOpts, Page, WriteOpts } from "@/lib/api/risk/types";

export type ExternalUserKind = "cha" | "forwarder" | "buyer" | "supplier";
export type ExternalUserStatus = "invited" | "active" | "suspended";

/** Which records an outside person sees: everything for their company, or the records picked here. */
export interface ExternalAccess {
  mode: "all_for_party" | "selected";
  shipment_ids: string[];
  purchase_order_ids: string[];
}

/** MOCK: an outside account (`/workspace/external-users`). */
export interface ExternalUser {
  id: string;
  email: string;
  name: string;
  kind: ExternalUserKind;
  party_id: string;
  party_name: string;
  party_country: string;
  access: ExternalAccess;
  /** Portal language (BCP 47). */
  language: string;
  status: ExternalUserStatus;
  invited_at: string;
  invited_by_name: string;
  invite_expires_at: string | null;
  last_seen_at: string | null;
  /** Uploads of theirs waiting for review. */
  pending_uploads: number;
  version: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExternalUserFilters {
  q?: string;
  kind?: ExternalUserKind;
  status?: ExternalUserStatus;
  party_id?: string;
  include_archived?: boolean;
}

/** MOCK: body of POST /workspace/external-users (sends the invitation: the person's click is the approval). */
export interface ExternalUserCreate {
  email: string;
  name: string;
  kind: ExternalUserKind;
  party_id: string;
  access: ExternalAccess;
  language?: string;
}

export interface ExternalUserUpdate {
  name?: string;
  access?: ExternalAccess;
  language?: string;
  /** Suspend or reactivate; "invited" is the server's. */
  status?: Exclude<ExternalUserStatus, "invited">;
}

/* ---------------- what the outside person sees ---------------- */

export type UploadKind = "checklist" | "shipping_bill" | "bl_draft" | "booking_confirmation" | "coa" | "packing_list" | "other";
export type UploadStatus = "received_pending_review" | "accepted" | "rejected";

/** What the person's kind may do in the portal (`GET /portal/me` → `capabilities`). */
export type PortalCapabilities = Schema<"PortalCapabilitiesRead">;

/** `GET /portal/me` (`get_portal_me`): the outside person, their company, the sending workspace and what they can do. */
export type PortalSession = Schema<"PortalMeRead">;

export interface PortalPlace {
  code: string;
  name: string;
  country: string;
}

export interface PortalMilestone {
  code: MilestoneCode;
  planned_at: string | null;
  actual_at: string | null;
  location: string | null;
  /** "Meridian Exports" or the outside company that recorded it. */
  recorded_by: string | null;
  note: string | null;
}

/** MOCK: GET /portal/shipments row. */
export interface PortalShipment {
  id: string;
  ref: string;
  buyer_po_ref: string | null;
  mode: TransportMode;
  origin: PortalPlace;
  destination: PortalPlace;
  etd: string | null;
  eta: string | null;
  atd: string | null;
  ata: string | null;
  phase: "planning" | "pre_shipment" | "in_transit" | "post_shipment" | "closed";
  carrier: string | null;
  vessel: string | null;
  voyage: string | null;
  latest_milestone: { code: MilestoneCode; actual_at: string } | null;
  /** Things the workspace asks this person to upload that aren't in yet. */
  open_requests: number;
  pending_uploads: number;
}

export interface PortalDocument {
  id: string;
  type_label: string;
  number: string | null;
  category: DocumentCategory;
  issued_on: string | null;
  size_bytes: number;
}

export interface PortalUpload {
  id: string;
  shipment_id: string | null;
  purchase_order_id: string | null;
  record_ref: string;
  kind: UploadKind;
  file_name: string;
  size_bytes: number;
  content_type: string;
  note: string | null;
  status: UploadStatus;
  review_note: string | null;
  uploaded_by_name: string;
  uploaded_by_company: string;
  uploaded_at: string;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
}

/** What the workspace asks this partner for on a shipment. */
export interface UploadRequest {
  kind: UploadKind;
  due: string | null;
  /** Fulfilled by an accepted upload; pending while one waits for review. */
  state: "open" | "pending_review" | "done";
}

/** MOCK: GET /portal/shipments/{shipment_id} (inferred). */
export interface PortalShipmentDetail extends PortalShipment {
  goods: string;
  containers: { no: string; type: string; seal: string | null }[];
  milestones: PortalMilestone[];
  documents: PortalDocument[];
  uploads: PortalUpload[];
  requests: UploadRequest[];
}

export interface PortalShipmentFilters {
  q?: string;
  phase?: PortalShipment["phase"];
}

/** MOCK: multipart fields of POST /portal/shipments/{id}/documents and /portal/purchase-orders/{id}/documents. */
export interface PortalUploadInput {
  kind: UploadKind;
  file: File | { name: string; size: number; type: string };
  note?: string | null;
}

/** MOCK: body of POST /portal/shipments/{id}/milestones. */
export interface MilestoneInput {
  code: MilestoneCode;
  actual_at: string;
  location?: string | null;
  /** Needed when correcting a milestone already recorded. */
  note?: string | null;
}

/* buyer */

export type PortalOrderStatus = "confirmed" | "in_production" | "partly_shipped" | "shipped" | "completed";

/** MOCK: GET /portal/orders row (buyer). */
export interface PortalOrder {
  id: string;
  ref: string;
  buyer_po_ref: string;
  order_date: string;
  status: PortalOrderStatus;
  total: Money;
  /** 0..100 of the ordered quantity shipped. */
  shipped_pct: number;
  shipment_refs: string[];
  next_eta: string | null;
  incoterm: string;
}

export type PortalInvoiceStatus = "open" | "partly_paid" | "paid" | "overdue";

/** MOCK: GET /portal/invoices row (buyer, inferred). */
export interface PortalInvoice {
  id: string;
  number: string;
  order_ref: string;
  shipment_ref: string | null;
  issued_on: string;
  due_on: string;
  amount: Money;
  paid: Money;
  balance: Money;
  status: PortalInvoiceStatus;
  document_id: string | null;
}

/* supplier */

export type PurchaseOrderStatus = "sent" | "acknowledged" | "declined" | "cargo_ready" | "shipped" | "closed";

export interface PortalPoLine {
  product: string;
  quantity: { value: string; unit: string };
  unit_price: Money;
  amount: Money;
}

/** MOCK: GET /portal/purchase-orders row (supplier, inferred). */
export interface PortalPurchaseOrder {
  id: string;
  ref: string;
  order_date: string;
  required_by: string;
  delivery_place: string;
  incoterm: string;
  status: PurchaseOrderStatus;
  lines: PortalPoLine[];
  total: Money;
  promised_date: string | null;
  promised_late: boolean;
  acknowledged_at: string | null;
  decline_reason: string | null;
  cargo_ready_on: string | null;
  packages: number | null;
  gross_weight_kg: string | null;
  coa_required: boolean;
  coa_uploaded: boolean;
  uploads: PortalUpload[];
  version: number;
}

/** MOCK: body of POST /portal/purchase-orders/{id}/acknowledge. */
export type AcknowledgeInput = { decision: "accept"; promised_date: string; note?: string | null } | { decision: "decline"; reason: string };

/** MOCK: body of POST /portal/purchase-orders/{id}/cargo-ready (inferred). */
export interface CargoReadyInput {
  ready_on: string;
  packages?: number | null;
  gross_weight_kg?: string | null;
  note?: string | null;
}

/* ---------------- the workspace's review of uploads ---------------- */

export interface UploadReviewFilters {
  status?: UploadStatus;
  shipment_id?: string;
  external_user_id?: string;
}

/** MOCK: body of POST /portal-uploads/{upload_id}/review (inferred). */
export interface UploadReviewInput {
  decision: "accept" | "reject";
  note?: string | null;
}
