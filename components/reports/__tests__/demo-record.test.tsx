import "@/components/ui/__tests__/helpers";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { reportsApi, resetReportsMock } from "@/lib/api/reports";
import { cellLabel } from "@/lib/api/reports/logic";
import { DemoRecord } from "../demo-record";

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetReportsMock();
});
afterEach(() => {
  setCurrentDemo(null);
  setApiMode("mock");
});

for (const report of ["order-book", "incentives", "export-register", "shipment-register", "lc", "licences"] as const) {
  it(`resolves ${report} records across a fresh mock session`, async () => {
    const first = await reportsApi.run(report, { limit: 100 });
    resetReportsMock();
    const second = await reportsApi.run(report, { limit: 100 });
    const key = first.columns.find((c) => c.type === "ref")!.key;
    expect(first.rows.length).toBeGreaterThan(0);
    expect(first.rows).toHaveLength(first.total_count);
    const records = new Map(second.rows.map((row) => [row.id, cellLabel(row.cells[key])]));
    for (const row of first.rows) expect(records.get(row.id)).toBe(cellLabel(row.cells[key]));
    const ids = new Map(first.rows.map((row) => [row.id.split(":")[0], cellLabel(row.cells[key])]));
    const expected = { "order-book": 13, "export-register": 35, incentives: 47, "shipment-register": 36, lc: 7, licences: 5 };
    expect(ids.size).toBe(expected[report]);
    for (const [id, ref] of ids) {
      const view = render(<Providers><DemoRecord report={report} id={id}>fallback</DemoRecord></Providers>);
      expect(await screen.findByRole("heading", { name: ref })).toBeVisible();
      view.unmount();
    }
  });
}

it("never replaces an HTTP record with a sample", () => {
  setApiMode("http");
  render(<DemoRecord report="order-book" id="736f7200-0000-4000-8000-000000000001">real record</DemoRecord>);
  expect(screen.getByText("real record")).toBeVisible();
});

it("resolves shipment document links after the library is reset", async () => {
  const { seedShipments } = await import("@/lib/api/shipments/mock/fixtures");
  const { getDocument, resetDocumentsMock } = await import("@/lib/api/documents/mock/state");
  const docs = seedShipments().related.documents.filter((d) => d.original_filename?.includes("EXP-0418"));
  expect(docs.length).toBeGreaterThan(0);
  resetDocumentsMock();
  for (const d of docs) expect(getDocument(d.id)).toMatchObject({ id: d.id, shipment_id: d.shipment_id, document_type_code: d.document_type_code });
});

it("opens the exact synthetic price history reference", async () => {
  const { DemoPrice } = await import("../demo-record");
  render(<Providers><DemoPrice kind="quotation" id="00000031-0000-7000-8000-000000000007">fallback</DemoPrice></Providers>);
  expect(screen.getByRole("heading", { name: /QT-26-0172/ })).toBeVisible();
});
