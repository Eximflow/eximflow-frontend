/** Exception planner data access: every operation from the contract (`callOp`), including the cross-shipment list. */
import { callOp } from "@/lib/api/core/ops";
import { byMode } from "@/lib/api/ai-admin/adapter";
import { SHIPMENTS, partyById } from "@/lib/api/ai-admin/world";
import { registerExceptionPlannerMocks } from "./mock";
import type { ExceptionPage, ExceptionPlanRequest, RecoveryOptionKey, ShipmentException } from "./types";

registerExceptionPlannerMocks();

export interface ExceptionListQuery {
  status?: ShipmentException["status"] | null;
  shipmentId?: string | null;
  cursor?: string | null;
  limit?: number;
}

export interface ExceptionPlannerApi {
  all(query?: ExceptionListQuery): Promise<ExceptionPage>;
  forShipment(shipmentId: string): Promise<ShipmentException[]>;
  get(shipmentId: string, exceptionId: string): Promise<ShipmentException>;
  plan(shipmentId: string, body: ExceptionPlanRequest, idempotencyKey?: string): Promise<ShipmentException>;
  /** Shipments a person can plan a recovery for (open, not closed): id, reference and buyer. */
  plannable(): Promise<{ id: string; ref: string; buyer: string }[]>;
  /** Choose a recovery option. Send the version you saw (`ifMatch`); messages become approvals, never sends. */
  choose(shipmentId: string, exceptionId: string, option: RecoveryOptionKey, ifMatch?: string, idempotencyKey?: string): Promise<ShipmentException>;
}

const contract = {
  all: (q: ExceptionListQuery = {}): Promise<ExceptionPage> =>
    callOp("list_all_exceptions", { query: { status: q.status ?? undefined, shipment_id: q.shipmentId ?? undefined, cursor: q.cursor ?? undefined, limit: q.limit } }),
  forShipment: (shipment_id: string) => callOp("list_exceptions", { path: { shipment_id } }),
  get: (shipment_id: string, exception_id: string) => callOp("get_exception", { path: { shipment_id, exception_id } }),
  plan: (shipment_id: string, body: ExceptionPlanRequest, idempotencyKey?: string) => callOp("plan_exception", { path: { shipment_id }, body, idempotencyKey }),
  choose: (shipment_id: string, exception_id: string, option: RecoveryOptionKey, ifMatch?: string, idempotencyKey?: string) =>
    callOp("choose_option", { path: { shipment_id, exception_id }, body: { option }, ifMatch, idempotencyKey }),
};

export const httpExceptionPlanner: ExceptionPlannerApi = {
  ...contract,
  plannable: async () => {
    const rows = new Map<string, { id: string; ref: string; buyer: string }>();
    let cursor: string | undefined;
    do {
      const page = await callOp("list_shipments", { query: { limit: 100, cursor } });
      for (const r of page.items) {
        if (r.phase !== "closed") rows.set(r.id, { id: r.id, ref: r.ref, buyer: r.customer_name ?? "" });
      }
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    return Array.from(rows.values());
  },
};

export const mockExceptionPlanner: ExceptionPlannerApi = {
  ...contract,
  plannable: async () => SHIPMENTS.filter((s) => s.status !== "closed").map((s) => ({ id: s.id, ref: s.ref, buyer: partyById(s.buyerId)?.name ?? "" })),
};

export const exceptionPlannerApi: ExceptionPlannerApi = byMode({ http: httpExceptionPlanner, mock: mockExceptionPlanner });
