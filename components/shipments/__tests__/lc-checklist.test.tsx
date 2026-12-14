import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { DocumentsTab as CreditDocuments } from "@/components/lc/documents-tab";
import { setApiMode } from "@/lib/api/core/config";
import { lcMock, lettersOfCreditApi, resetTradeFinanceDb } from "@/lib/api/lc";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { mockShipmentsApi, resetShipmentsMock } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DocumentsTab } from "../tabs/documents-tab";
import { ShipmentRecordContext, type ShipmentRecordCtx } from "../record/context";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/shipments/EXP-0402/documents", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetTradeFinanceDb();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetShipmentsMock();
  setCurrentDemo(null);
  setApiMode(null);
});

it.each([[LC_IDS.alNoor, "Accepted"], [LC_IDS.busan, "Under review"]])("shows the linked credit %s and verbatim requirements after reopening the checklist", async (id, status) => {
  const lc = await lettersOfCreditApi.get(id);
  const link = lc.links!.find((row) => row.subject_type === "shipment")!;
  const source = renderWithProviders(<CreditDocuments lc={lc} />);
  expect(screen.getByRole("link", { name: new RegExp(link.ref!) }).getAttribute("href")).toBe(`/shipments/${link.ref}/documents#lc-46a`);
  source.unmount();

  const ci = lc.documents!.find((row) => row.document_type_code === "CI")!;
  const wording = "SIGNED COMMERCIAL INVOICE\nIN THREE ORIGINALS";
  vi.spyOn(lcMock, "get").mockResolvedValue({ ...lc, documents: [
    { ...ci, position: 1, raw_clause: wording },
    { ...ci, position: 2, raw_clause: wording },
    { ...ci, position: 3, raw_clause: "INVOICE MUST IDENTIFY THE LC" },
  ] });
  const detail = { ...await mockShipmentsApi.get(shipmentId(3)), lc_id: id };
  const ctx: ShipmentRecordCtx = { routeKey: detail.ref, id: detail.id, detail, summary: undefined, canWrite: true, canFinance: true, readOnly: false, railVisible: false, href: (tab) => `/shipments/${detail.ref}/${tab}`, open: vi.fn() };
  for (let attempt = 0; attempt < 2; attempt++) {
    const view = renderWithProviders(<ShipmentRecordContext.Provider value={ctx}><DocumentsTab /></ShipmentRecordContext.Provider>);
    const section = await screen.findByRole("region", { name: /46A/ });
    const origin = await within(section).findByRole("link", { name: new RegExp(lc.lc_number!) });
    expect(origin.getAttribute("href")).toBe(`/letters-of-credit/${id}?tab=documents`);
    expect(section.textContent).toContain(status);
    expect(within(section).getAllByRole("listitem")).toHaveLength(2);
    expect(within(section).getByText("46A.1, 46A.2")).toBeTruthy();
    expect(within(section).getByText("SIGNED COMMERCIAL INVOICE IN THREE ORIGINALS").textContent).toBe(wording);
    expect(within(section).getByText("INVOICE MUST IDENTIFY THE LC")).toBeTruthy();
    await waitFor(() => expect(section.querySelectorAll('a[href="#doc-CI"]')).toHaveLength(2));
    expect(view.container.querySelectorAll("#doc-CI")).toHaveLength(1);
    view.unmount();
  }
});
