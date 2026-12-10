/**
 * The shipments http adapter: the typed client (`api`, paths and types from openapi.json) for everything the
 * backend publishes; `request()` with hand-written types for the P1 endpoints marked `// MOCK:`.
 */
import { request } from "@/lib/api/core/http";
import { api } from "@/lib/api/core/typed";
import type { ShipmentsApi } from "./api";
import type { FreightQuoteCreate, FreightQuoteInput, InlandTrip, ShareLink, ShipmentMergeResult, ShipmentSplitResult, Shipment } from "./types";

const enc = encodeURIComponent;

/** The API's defaults filled in (one container, per-container charges). */
function quoteBody(body: FreightQuoteInput): FreightQuoteCreate {
  return { ...body, container_count: body.container_count ?? 1, charges: body.charges.map((c) => ({ ...c, basis: c.basis ?? "per_container" })) };
}
const S = (shipment_id: string) => ({ shipment_id });

export const httpShipmentsApi: ShipmentsApi = {
  list: (query, opts = {}) => api.get("/shipments", { query: { ...query, cursor: opts.cursor ?? query.cursor ?? undefined, limit: opts.limit ?? query.limit ?? undefined }, signal: opts.signal }),
  get: (id, opts = {}) => api.get("/shipments/{shipment_id}", { path: S(id), signal: opts.signal }),
  resolveRef: async (ref, opts = {}) => {
    const r = await api.get("/lookup", { query: { ref }, signal: opts.signal });
    return r.matches.find((m) => m.subject_type === "shipment")?.subject_id ?? null;
  },
  summary: (id, opts = {}) => api.get("/shipments/{shipment_id}/summary", { path: S(id), signal: opts.signal }),
  create: (body, opts = {}) => api.post("/shipments", { body: { mode: "sea", is_fcl: true, trade_direction: "export", ...body }, idempotencyKey: opts.idempotencyKey }),
  createFromOrder: (salesOrderId, body, opts = {}) =>
    api.post("/orders/sales-orders/{sales_order_id}/shipments", { path: { sales_order_id: salesOrderId }, body, idempotencyKey: opts.idempotencyKey }) as Promise<Shipment>,
  update: (id, body, opts) => api.patch("/shipments/{shipment_id}", { path: S(id), body, ifMatch: opts.ifMatch }),
  transition: (id, body, opts) => api.post("/shipments/{shipment_id}/transitions", { path: S(id), body, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  trackChanges: (id, query = {}, opts = {}) => api.get("/shipments/{shipment_id}/track-changes", { path: S(id), query: { track: query.track, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal }),
  timeline: (id, opts = {}) => api.get("/shipments/{shipment_id}/timeline", { path: S(id), signal: opts.signal }),

  gantt: (from, to, opts = {}) => api.get("/shipments/timeline", { query: { from, to }, signal: opts.signal }),
  calendar: (week, opts = {}) => api.get("/shipments/calendar", { query: { week: week ?? undefined }, signal: opts.signal }),
  map: (opts = {}) => api.get("/shipments/map", { signal: opts.signal }),
  viewPreference: (opts = {}) => api.get("/me/view-preferences/{page}", { path: { page: "shipments" }, signal: opts.signal }),
  saveViewPreference: (body) => api.put("/me/view-preferences/{page}", { path: { page: "shipments" }, body: { layout: "list", show_empty: false, ...body } }),
  resetViewPreference: async () => {
    await api.delete("/me/view-preferences/{page}", { path: { page: "shipments" } });
  },

  listLines: (id, opts = {}) => api.get("/shipments/{shipment_id}/lines", { path: S(id), signal: opts.signal }),
  getLine: (id, lineId, opts = {}) => api.get("/shipments/{shipment_id}/lines/{line_id}", { path: { shipment_id: id, line_id: lineId }, signal: opts.signal }),
  addLine: (id, body, opts) => api.post("/shipments/{shipment_id}/lines", { path: S(id), body, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  updateLine: (id, lineId, body, opts) => api.patch("/shipments/{shipment_id}/lines/{line_id}", { path: { shipment_id: id, line_id: lineId }, body, ifMatch: opts.ifMatch }),
  removeLine: async (id, lineId, opts) => {
    await api.delete("/shipments/{shipment_id}/lines/{line_id}", { path: { shipment_id: id, line_id: lineId }, ifMatch: opts.ifMatch });
  },

  listMilestones: (id, opts = {}) => api.get("/shipments/{shipment_id}/milestones", { path: S(id), signal: opts.signal }),
  recordMilestone: (id, body, opts) => api.post("/shipments/{shipment_id}/milestones", { path: S(id), body: { source: "manual", ...body }, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  updateMilestone: (id, milestoneId, body, opts) => api.patch("/shipments/{shipment_id}/milestones/{milestone_id}", { path: { shipment_id: id, milestone_id: milestoneId }, body: { source: "manual", ...body }, ifMatch: opts.ifMatch }),
  removeMilestone: async (id, milestoneId, opts) => {
    await api.delete("/shipments/{shipment_id}/milestones/{milestone_id}", { path: { shipment_id: id, milestone_id: milestoneId }, ifMatch: opts.ifMatch });
  },
  tracking: (id, opts = {}) => api.get("/shipments/{shipment_id}/tracking", { path: S(id), signal: opts.signal }),
  listSubscriptions: (id, opts = {}) => api.get("/shipments/{shipment_id}/tracking/subscriptions", { path: S(id), signal: opts.signal }),
  subscribe: (id, body, opts = {}) => api.post("/shipments/{shipment_id}/tracking/subscriptions", { path: S(id), body, idempotencyKey: opts.idempotencyKey }),
  unsubscribe: (id, subscriptionId) => api.delete("/shipments/{shipment_id}/tracking/subscriptions/{subscription_id}", { path: { shipment_id: id, subscription_id: subscriptionId } }),

  listExceptions: (id, opts = {}) => api.get("/shipments/{shipment_id}/exceptions", { path: S(id), signal: opts.signal }),
  getException: (id, exceptionId, opts = {}) => api.get("/shipments/{shipment_id}/exceptions/{exception_id}", { path: { shipment_id: id, exception_id: exceptionId }, signal: opts.signal }),
  planException: (id, body, opts = {}) => api.post("/shipments/{shipment_id}/exceptions/plan", { path: S(id), body, idempotencyKey: opts.idempotencyKey }),
  chooseOption: (id, exceptionId, option, opts) =>
    api.post("/shipments/{shipment_id}/exceptions/{exception_id}/choose", { path: { shipment_id: id, exception_id: exceptionId }, body: { option }, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),

  requirements: (id, opts = {}) => api.get("/shipments/{shipment_id}/requirements", { path: S(id), signal: opts.signal }),
  runCheck: (id, opts = {}) => api.post("/shipments/{shipment_id}/check-runs", { path: S(id), idempotencyKey: opts.idempotencyKey }),
  refreshRequirements: (id, opts) => api.post("/shipments/{shipment_id}/requirements/refresh", { path: S(id), ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  waiveRequirement: (id, code, reason, opts) =>
    api.post("/shipments/{shipment_id}/requirements/{document_type_code}/waive", { path: { shipment_id: id, document_type_code: code }, body: { reason }, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  unwaiveRequirement: (id, code, opts) => api.delete("/shipments/{shipment_id}/requirements/{document_type_code}/waive", { path: { shipment_id: id, document_type_code: code }, ifMatch: opts.ifMatch }),

  listTasks: (id, query = {}, opts = {}) =>
    api.get("/tasks", { query: { subject_type: "shipment", subject_id: id, open: query.open, include_archived: query.include_archived, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal }),
  createTask: (id, body, opts = {}) => api.post("/tasks", { body: { priority: "normal", checklist: [], ...body, subject_type: "shipment", subject_id: id }, idempotencyKey: opts.idempotencyKey }),
  updateTask: (taskId, body, opts) => api.patch("/tasks/{task_id}", { path: { task_id: taskId }, body, ifMatch: opts.ifMatch }),

  messages: (id, opts = {}) => api.get("/messages", { query: { subject_type: "shipment", subject_id: id, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal }),

  listQuotes: (id, query = {}, opts = {}) => api.get("/freight-quotes", { query: { shipment_id: id, status: query.status, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal }),
  getQuote: (quoteId, opts = {}) => api.get("/freight-quotes/{freight_quote_id}", { path: { freight_quote_id: quoteId }, signal: opts.signal }),
  createQuote: (body, opts = {}) => api.post("/freight-quotes", { body: quoteBody(body), idempotencyKey: opts.idempotencyKey }),
  replaceQuote: (quoteId, body, opts) => api.put("/freight-quotes/{freight_quote_id}", { path: { freight_quote_id: quoteId }, body: quoteBody(body), ifMatch: opts.ifMatch }),
  confirmQuote: (quoteId, opts) => api.post("/freight-quotes/{freight_quote_id}/confirm", { path: { freight_quote_id: quoteId }, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  selectQuote: (quoteId, opts) => api.post("/freight-quotes/{freight_quote_id}/select", { path: { freight_quote_id: quoteId }, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  requestBooking: (quoteId, opts) => api.post("/freight-quotes/{freight_quote_id}/request-booking", { path: { freight_quote_id: quoteId }, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  requestQuotes: (body, opts = {}) => api.post("/freight-quotes/requests", { body: { container_count: 1, ...body }, idempotencyKey: opts.idempotencyKey }),
  compareQuotes: (body) => api.post("/freight-quotes/compare", { body }),
  parseReply: (quoteId, messageId) => api.post("/freight-quotes/{freight_quote_id}/parse-reply", { path: { freight_quote_id: quoteId }, body: { message_id: messageId } }),

  // MOCK: POST /shipments/{shipment_id}/split not in openapi.json
  split: (id, body, opts) => request<ShipmentSplitResult>(`/shipments/${enc(id)}/split`, { method: "POST", body, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  // MOCK: POST /shipments/merge not in openapi.json
  merge: (body, opts = {}) => request<ShipmentMergeResult>("/shipments/merge", { method: "POST", body, idempotencyKey: opts.idempotencyKey }),
  // MOCK: POST /shipments/{shipment_id}/duplicate not in openapi.json
  duplicate: (id, body, opts = {}) => request<Shipment>(`/shipments/${enc(id)}/duplicate`, { method: "POST", body, idempotencyKey: opts.idempotencyKey }),
  // MOCK: GET /shipments/{shipment_id}/trips not in openapi.json
  listTrips: (id, opts = {}) => request<InlandTrip[]>(`/shipments/${enc(id)}/trips`, { signal: opts.signal }),
  // MOCK: POST /shipments/{shipment_id}/trips not in openapi.json
  createTrip: (id, body, opts = {}) => request<InlandTrip>(`/shipments/${enc(id)}/trips`, { method: "POST", body, idempotencyKey: opts.idempotencyKey }),
  // MOCK: PATCH /shipments/{shipment_id}/trips/{trip_id} not in openapi.json
  updateTrip: (id, tripId, body, opts) => request<InlandTrip>(`/shipments/${enc(id)}/trips/${enc(tripId)}`, { method: "PATCH", body, ifMatch: opts.ifMatch }),
  // MOCK: GET /share-links?subject_type=shipment&subject_id= not in openapi.json
  listShareLinks: (id, opts = {}) => request<ShareLink[]>("/share-links", { query: { subject_type: "shipment", subject_id: id }, signal: opts.signal }),
  // MOCK: POST /share-links not in openapi.json
  createShareLink: (body, opts = {}) => request<ShareLink>("/share-links", { method: "POST", body, idempotencyKey: opts.idempotencyKey }),
  // MOCK: DELETE /share-links/{id} not in openapi.json
  revokeShareLink: async (linkId) => {
    await request<void>(`/share-links/${enc(linkId)}`, { method: "DELETE" });
  },
  costs: (id, opts = {}) => api.get("/shipments/{shipment_id}/costs", { path: S(id), signal: opts.signal }),

  customsDeclarations: (id, opts = {}) => api.get("/customs-declarations", { query: { shipment_id: id }, signal: opts.signal }),
  customsJob: (id, opts = {}) => api.get("/shipments/{shipment_id}/customs-job", { path: S(id), signal: opts.signal }),
  invoices: async (id, opts = {}) => {
    const page = await api.get("/invoices", { query: { shipment_id: id }, signal: opts.signal });
    // Without group_by the API answers a page; a board only comes back when grouping is asked for.
    return "items" in page ? page : { items: page.groups.flatMap((g) => g.items), next_cursor: null };
  },
  realisations: (id, opts = {}) => api.get("/realisations", { query: { shipment_id: id }, signal: opts.signal }),
  incentives: (id, opts = {}) => api.get("/incentives", { query: { shipment_id: id }, signal: opts.signal }),
  documents: (id, opts = {}) => api.get("/documents", { query: { shipment_id: id }, signal: opts.signal }),
};
