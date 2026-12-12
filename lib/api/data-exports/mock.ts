/**
 * Mock mode: export jobs belong to F0 patterns' store (`lib/api/exports`, the "Export" button on every list),
 * so IMX-01's history shows the same jobs. Importing it registers its mock operations; this adapter calls them.
 */
import "@/lib/api/exports";
import { callOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { requirePermission } from "@/lib/api/setup/mock-kit";
import type { Permission } from "@/lib/api/roles/logic";
import type { ExportsApi } from "./api";
import type { ExportResource } from "./logic";

/** List exports (a report export is checked against its report, which this adapter doesn't create). */
const PERMISSION: Record<Exclude<ExportResource, "report">, Permission> = { parties: "master:read", products: "master:read", shipments: "trade:read", quotations: "trade:read", sales_orders: "trade:read", invoices: "finance:read", price_lists: "master:read" };

export const exportsMock: ExportsApi = {
  list: (query) => callOp("list_exports", { query }),
  get: (id) => {
    return callOp("get_export", { path: { export_id: id } });
  },
  resources: () => {
    return callOp("list_export_resources");
  },
  create: async (body) => {
    // The resource's read permission, as the server checks it (`export_service`).
    if (body.resource && body.resource !== "report") requirePermission(PERMISSION[body.resource]);
    return callOp("create_export", { body: body as Schema<"ExportCreate"> });
  },
};
