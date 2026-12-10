/** Home and work over the real API: typed client and real paths; untyped `request()` only for MOCK endpoints. */
import { api, request } from "@/lib/api/core";
import type { NotificationsApi, OperationsApi, TasksApi } from "./api";
import type { Playbook, PlaybookApplyResult, ShipmentPlan } from "./types";

export const operationsHttp: OperationsApi = {
  summary: (q, signal) => api.get("/operations/summary", { query: q, signal }),
  activity: (q, signal) => api.get("/activity", { query: q, signal }),
  calendar: (q, signal) => api.get("/calendar", { query: { from: q.from, to: q.to, kind: q.kinds }, signal }),
  // MOCK: GET /playbooks not in openapi.json (TSK-03, P1).
  listPlaybooks: (q, signal) => request<{ items: Playbook[] }>("/playbooks", { query: { include_archived: q?.include_archived }, signal }),
  // MOCK: POST /playbooks not in openapi.json.
  createPlaybook: (body, opts) => request<Playbook>("/playbooks", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: PATCH /playbooks/{id} not in openapi.json.
  updatePlaybook: (id, body, ifMatch) => request<Playbook>(`/playbooks/${encodeURIComponent(id)}`, { method: "PATCH", body, ifMatch }),
  // MOCK: DELETE /playbooks/{id} not in openapi.json.
  archivePlaybook: async (id, ifMatch) => {
    await request(`/playbooks/${encodeURIComponent(id)}`, { method: "DELETE", ifMatch });
  },
  shipmentPlan: async (shipmentId, signal): Promise<ShipmentPlan> => {
    const s = await api.get("/shipments/{shipment_id}", { path: { shipment_id: shipmentId }, signal });
    const b = s.current_booking;
    return {
      id: s.id,
      ref: s.ref,
      owner_user_id: s.owner_user_id ?? null,
      dates: { booking_confirmed: b?.confirmed_at ?? null, si_cutoff: b?.si_cutoff ?? null, vgm_cutoff: b?.vgm_cutoff ?? null, cy_cutoff: b?.cy_cutoff ?? null, etd: b?.etd ?? s.etd ?? null, eta: b?.eta ?? s.eta ?? null, delivered: null },
    };
  },
  // MOCK: POST /shipments/{id}/playbooks/{pid}/apply not in openapi.json (TSK-04).
  applyPlaybook: (shipmentId, playbookId, opts) =>
    request<PlaybookApplyResult>(`/shipments/${encodeURIComponent(shipmentId)}/playbooks/${encodeURIComponent(playbookId)}/apply`, { method: "POST", idempotencyKey: opts?.idempotencyKey }),
};

export const tasksHttp: TasksApi = {
  list: (q, signal) => api.get("/tasks", { query: q, signal }),
  get: (id, signal) => api.get("/tasks/{task_id}", { path: { task_id: id }, signal }),
  create: (body, opts) => api.post("/tasks", { body, idempotencyKey: opts?.idempotencyKey }),
  update: (id, body, ifMatch) => api.patch("/tasks/{task_id}", { path: { task_id: id }, body, ifMatch }),
  archive: async (id, ifMatch) => {
    await api.delete("/tasks/{task_id}", { path: { task_id: id }, ifMatch });
  },
  restore: (id) => api.post("/tasks/{task_id}/restore", { path: { task_id: id } }),
  addItem: (id, body, ifMatch) => api.post("/tasks/{task_id}/checklist-items", { path: { task_id: id }, body, ifMatch }),
  updateItem: (id, itemId, body, ifMatch) => api.patch("/tasks/{task_id}/checklist-items/{checklist_item_id}", { path: { task_id: id, checklist_item_id: itemId }, body, ifMatch }),
  removeItem: (id, itemId, ifMatch) => api.delete("/tasks/{task_id}/checklist-items/{checklist_item_id}", { path: { task_id: id, checklist_item_id: itemId }, ifMatch }),
};

export const notificationsHttp: NotificationsApi = {
  list: (q, signal) => api.get("/notifications", { query: q, signal }),
  markRead: (id) => api.post("/notifications/{notification_id}/read", { path: { notification_id: id }, idempotencyKey: false }),
  markAllRead: () => api.post("/notifications/read-all", { idempotencyKey: false }),
};
