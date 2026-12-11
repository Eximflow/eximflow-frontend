/**
 * The portals http adapter. API_PLAN §15 plans `/workspace/external-users` CRUD and five `/portal/*` endpoints;
 * none is in openapi.json yet. Everything else here is inferred from the portal screens (marked "inferred").
 * The outside person's session (`get_portal_me`, #95) signs in with Clerk at /portal/sign-in; the request layer adds
 * X-Portal-Workspace to `/portal/*` calls when they chose a workspace (./portal-workspace.ts).
 */
import type { Query } from "@/lib/api/core/config";
import { request } from "@/lib/api/core/http";
import { callOp } from "@/lib/api/core/ops";
import { isApiError } from "@/lib/api/core/errors";
import { readPortalWorkspace, setPortalWorkspace } from "./portal-workspace";
import type { PortalsApi } from "./api";
import type { PortalUploadInput } from "./types";

const enc = encodeURIComponent;

function uploadForm(body: PortalUploadInput): FormData {
  const form = new FormData();
  form.set("kind", body.kind);
  if (body.note) form.set("note", body.note);
  if (typeof File !== "undefined" && body.file instanceof File) form.set("file", body.file);
  return form;
}

const page = (opts: { cursor?: string | null; limit?: number } = {}): Query => ({ cursor: opts.cursor ?? undefined, limit: opts.limit });

export const httpPortalsApi: PortalsApi = {
  // MOCK: GET /workspace/external-users not in openapi.json
  listExternalUsers: (filters, opts = {}) => request(`/workspace/external-users`, { query: { ...(filters as Query), ...page(opts) }, signal: opts.signal }),
  // MOCK: GET /workspace/external-users/{external_user_id} not in openapi.json
  getExternalUser: (id, opts = {}) => request(`/workspace/external-users/${enc(id)}`, { signal: opts.signal }),
  // MOCK: POST /workspace/external-users not in openapi.json
  createExternalUser: (body, opts = {}) => request(`/workspace/external-users`, { method: "POST", body, idempotencyKey: opts.idempotencyKey }),
  // MOCK: PATCH /workspace/external-users/{external_user_id} not in openapi.json
  updateExternalUser: (id, body, opts) => request(`/workspace/external-users/${enc(id)}`, { method: "PATCH", body, ifMatch: opts.ifMatch }),
  // MOCK: DELETE /workspace/external-users/{external_user_id} not in openapi.json
  archiveExternalUser: async (id, opts) => {
    await request(`/workspace/external-users/${enc(id)}`, { method: "DELETE", ifMatch: opts.ifMatch });
  },
  // MOCK: POST /workspace/external-users/{external_user_id}/resend-invite not in openapi.json (inferred)
  resendInvite: (id) => request(`/workspace/external-users/${enc(id)}/resend-invite`, { method: "POST" }),

  // MOCK: GET /portal-uploads not in openapi.json (inferred)
  listUploads: (filters, opts = {}) => request(`/portal-uploads`, { query: { ...(filters as Query), ...page(opts) }, signal: opts.signal }),
  // MOCK: POST /portal-uploads/{upload_id}/review not in openapi.json (inferred)
  reviewUpload: (id, body) => request(`/portal-uploads/${enc(id)}/review`, { method: "POST", body }),

  // A workspace remembered in this browser that the call can't use is forgotten and the call repeated once without it
  // (never more: the cookie is gone, so the retry can't loop): the person gets the chooser, their only workspace, or
  // the real refusal. "Can't use": the server no longer accepts it for this person (`portal_not_invited`), or the
  // request never got an answer (status 0: e.g. an API on another origin whose CORS doesn't allow X-Portal-Workspace).
  me: async (opts = {}) => {
    const sent = readPortalWorkspace();
    try {
      return await callOp("get_portal_me", { signal: opts.signal });
    } catch (err) {
      if (!sent || !isApiError(err) || (err.code !== "portal_not_invited" && err.kind !== "network")) throw err;
      setPortalWorkspace(null);
      return callOp("get_portal_me", { signal: opts.signal });
    }
  },
  // MOCK: GET /portal/shipments not in openapi.json
  listShipments: (filters, opts = {}) => request(`/portal/shipments`, { query: { ...(filters as Query), ...page(opts) }, signal: opts.signal }),
  // MOCK: GET /portal/shipments/{shipment_id} not in openapi.json (inferred)
  getShipment: (id, opts = {}) => request(`/portal/shipments/${enc(id)}`, { signal: opts.signal }),
  // MOCK: POST /portal/shipments/{shipment_id}/documents not in openapi.json
  uploadShipmentDocument: (id, body, opts = {}) => request(`/portal/shipments/${enc(id)}/documents`, { method: "POST", form: uploadForm(body), idempotencyKey: opts.idempotencyKey }),
  // MOCK: POST /portal/shipments/{shipment_id}/milestones not in openapi.json
  recordMilestone: (id, body, opts = {}) => request(`/portal/shipments/${enc(id)}/milestones`, { method: "POST", body, idempotencyKey: opts.idempotencyKey }),
  // MOCK: GET /portal/orders not in openapi.json
  listOrders: (opts = {}) => request(`/portal/orders`, { query: page(opts), signal: opts.signal }),
  // MOCK: GET /portal/invoices not in openapi.json (inferred)
  listInvoices: (opts = {}) => request(`/portal/invoices`, { query: page(opts), signal: opts.signal }),
  // MOCK: GET /portal/purchase-orders not in openapi.json (inferred)
  listPurchaseOrders: (opts = {}) => request(`/portal/purchase-orders`, { query: page(opts), signal: opts.signal }),
  // MOCK: GET /portal/purchase-orders/{purchase_order_id} not in openapi.json (inferred)
  getPurchaseOrder: (id, opts = {}) => request(`/portal/purchase-orders/${enc(id)}`, { signal: opts.signal }),
  // MOCK: POST /portal/purchase-orders/{purchase_order_id}/acknowledge not in openapi.json
  acknowledgePurchaseOrder: (id, body, opts) => request(`/portal/purchase-orders/${enc(id)}/acknowledge`, { method: "POST", body, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  // MOCK: POST /portal/purchase-orders/{purchase_order_id}/cargo-ready not in openapi.json (inferred)
  reportCargoReady: (id, body, opts) => request(`/portal/purchase-orders/${enc(id)}/cargo-ready`, { method: "POST", body, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  // MOCK: POST /portal/purchase-orders/{purchase_order_id}/documents not in openapi.json (inferred)
  uploadPurchaseOrderDocument: (id, body, opts = {}) => request(`/portal/purchase-orders/${enc(id)}/documents`, { method: "POST", form: uploadForm(body), idempotencyKey: opts.idempotencyKey }),
};
