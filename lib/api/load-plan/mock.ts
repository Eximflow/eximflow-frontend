/**
 * Mock for `get_load_plan`: the same typed shape the backend answers. Fixtures: one container near its payload
 * (with a mixed-class warning) and packages not yet in a container.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { mockResponse } from "@/lib/api/core/mock";
import type { LoadPlan } from "./types";

const line = (n: number, description: string, packages: number, kg: string, cbm: string | null, imdg: string | null = null) => ({
  line_id: `1c0a0000-0000-4000-a000-0000000000${10 + n}`,
  line_no: n,
  description,
  packages,
  gross_weight_kg: kg,
  volume_cbm: cbm,
  imdg_class: imdg,
});

export function loadPlanFixture(shipmentId: string): LoadPlan {
  return {
    shipment_id: shipmentId,
    packing_list_id: "9a000000-0000-4000-a000-000000000001",
    containers: [
      {
        container_id: "c0000000-0000-4000-a000-000000000001",
        container_number: "SYNU1234567",
        size_type: "22G1",
        capacity_source: "typical",
        max_payload_kg: "28200.000",
        internal_volume_cbm: "33.100",
        packages: 20,
        gross_weight_kg: "27000.000",
        volume_cbm: "24.000",
        payload_utilisation_pct: "95.74",
        volume_utilisation_pct: "72.51",
        lines: [line(1, "Industrial adhesive, 200 L drums", 12, "16200.000", "14.400", "3"), line(2, "Resin pellets, 25 kg bags", 8, "10800.000", "9.600")],
        warnings: ["near_payload", "dg_mixed_classes"],
      },
      {
        container_id: "c0000000-0000-4000-a000-000000000002",
        container_number: "SYNU7654321",
        size_type: "42G1",
        capacity_source: "container",
        max_payload_kg: "26500.000",
        internal_volume_cbm: "67.700",
        packages: 10,
        gross_weight_kg: "9800.000",
        volume_cbm: "21.000",
        payload_utilisation_pct: "36.98",
        volume_utilisation_pct: "31.02",
        lines: [line(3, "Cotton fabric rolls", 10, "9800.000", "21.000")],
        warnings: [],
      },
    ],
    unassigned_packages: 6,
    warnings: [
      { code: "near_payload", container_id: "c0000000-0000-4000-a000-000000000001", detail: "Above 95 % of payload" },
      { code: "dg_mixed_classes", container_id: "c0000000-0000-4000-a000-000000000001", detail: "Classes 3 and 9 in one container" },
      { code: "unassigned_packages", container_id: null, detail: "6 packages not in a container" },
    ],
    generated_at: "2026-12-10T08:00:00Z",
  };
}

let registered = false;
export function registerLoadPlanMocks() {
  if (registered) return;
  registered = true;
  defineMockOp("get_load_plan", ({ path }) => mockResponse(loadPlanFixture(path!.shipment_id)));
}
