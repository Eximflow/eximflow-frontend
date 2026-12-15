import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core";
import { DOCUMENTS_MOCK_IDS, mockDocumentsApi, resetDocumentsMock, type GeneratedDocument } from "@/lib/api/documents";
import { mockShipmentsApi, resetShipmentsMock, type ShipmentDetail } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DocumentsTab } from "../tabs/documents-tab";
import { ShipmentRecordContext, type ShipmentRecordCtx } from "../record/context";

// #229 ac1: the shipment's documents tab asks for out_of_date=true with the shipment and badges only that row.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/shipments/EXP-0402/documents", useSearchParams: () => new URLSearchParams() }));

/** The documents demo's EXP-0409 (the shipments demo resolves its documents by this id). */
const SHIP = DOCUMENTS_MOCK_IDS.shipment("EXP-0409");
let detail: ShipmentDetail;
beforeAll(async () => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  detail = await mockShipmentsApi.get(shipmentId(3));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setCurrentDemo(null);
  resetShipmentsMock();
  resetDocumentsMock();
});

function show(canWrite = true) {
  const ctx: ShipmentRecordCtx = { routeKey: detail.ref, id: SHIP, detail, summary: undefined, canWrite, canFinance: true, readOnly: false, railVisible: false, href: (tab) => `/shipments/${detail.ref}/${tab}`, open: vi.fn() };
  return renderWithProviders(
    <ShipmentRecordContext.Provider value={ctx}>
      <DocumentsTab />
    </ShipmentRecordContext.Provider>,
  );
}

describe("shipment documents tab out-of-date badge (#229)", () => {
  it("ac1_badge_and_filter: asks with shipment_id and out_of_date=true, and only the flagged current row shows the badge", async () => {
    setCurrentDemo("demo_owner");
    const docs = await mockShipmentsApi.documents(SHIP);
    const rows = docs.items.filter((d) => d.is_current);
    expect(rows.length).toBeGreaterThan(1);
    const [flagged, fresh] = rows;
    const spy = vi.spyOn(mockDocumentsApi, "generatedList").mockResolvedValue({ items: [{ id: "g1", document_id: flagged.id, out_of_date: true } as GeneratedDocument], next_cursor: null });
    show();
    await waitFor(() => expect(screen.getAllByTestId("out-of-date-badge")).toHaveLength(1));
    expect(spy.mock.calls[0][0]).toMatchObject({ shipment_id: SHIP, out_of_date: true });
    const label = (d: typeof flagged) => d.doc_number ?? d.original_filename;
    const rowOf = (d: typeof flagged) => screen.getAllByText(label(d)).map((e) => e.closest("li")).find(Boolean) as HTMLElement;
    expect(within(rowOf(flagged)).getByTestId("out-of-date-badge")).toBeTruthy();
    expect(within(rowOf(fresh)).queryByTestId("out-of-date-badge")).toBeNull();
  });
});

it("links to the consistency matrix without needing to run or record a check", () => {
  show(false);
  expect(screen.getByRole("link", { name: "Open check" })).toHaveAttribute("href", `/shipments/${detail.ref}/consistency`);
  expect(screen.queryByRole("button", { name: "Run document check" })).toBeNull();
});
