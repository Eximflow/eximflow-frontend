/** Home and work over the real API: typed client and real paths. */
import { api } from "@/lib/api/core";
import type { NotificationsApi, OperationsApi, TasksApi } from "./api";
import type { Playbook, ShipmentPlan } from "./types";

const MAX_PAGES = 50;

export const operationsHttp: OperationsApi = {
  summary: (q, signal) => api.get("/operations/summary", { query: q, signal }),
  activity: (q, signal) => api.get("/activity", { query: q, signal }),
  calendar: (q, signal) => api.get("/calendar", { query: { from: q.from, to: q.to, kind: q.kinds }, signal }),
  listPlaybooks: async (q, signal) => {
    const items: Playbook[] = [];
    let cursor: string | null = null;
    const seen = new Set<string>();
    do {
      const page: { items: Playbook[]; next_cursor?: string | null } = await api.get("/playbooks", { query: { include_archived: q?.include_archived, cursor, limit: 100 }, signal });
      items.push(...page.items);
      cursor = page.next_cursor ?? null;
      // A cursor that repeats, or an endless list, must not loop forever.
      if (cursor && (seen.has(cursor) || seen.size >= MAX_PAGES)) break;
      if (cursor) seen.add(cursor);
    } while (cursor);
    return { items };
  },
  createPlaybook: (body, opts) => api.post("/playbooks", { body, idempotencyKey: opts?.idempotencyKey }),
  updatePlaybook: (id, body, ifMatch) => api.patch("/playbooks/{playbook_id}", { path: { playbook_id: id }, body, ifMatch }),
  archivePlaybook: async (id, ifMatch) => {
    await api.delete("/playbooks/{playbook_id}", { path: { playbook_id: id }, ifMatch });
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
  applyPlaybook: (shipmentId, playbookId, opts) =>
    api.post("/shipments/{shipment_id}/playbooks/{playbook_id}/apply", { path: { shipment_id: shipmentId, playbook_id: playbookId }, idempotencyKey: opts?.idempotencyKey }),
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
