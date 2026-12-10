import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { poId } from "@/lib/api/purchasing/fixtures";
import { resetSupplierBillMock, supplierBillsApi, type SupplierBill } from "@/lib/api/supplier-bills";
import { setCurrentDemo } from "@/lib/auth/demo";
import { PoBillsTab } from "../po-bills-tab";

afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("PO-02 Bills tab (AC4)", () => {
  it("ac4_lists_the_pos_bills_through_the_purchase_order_filter_and_opens_cst_02", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    resetSupplierBillMock();
    const po = { id: poId(3), ref: "PO-26-0003" };
    const mine: SupplierBill[] = (await supplierBillsApi.list({ purchase_order_id: po.id })).items;
    expect(mine.length).toBeGreaterThan(0);
    renderWithProviders(<PoBillsTab po={po} hidden={false} canAdd />);
    const link = await screen.findByRole("link", { name: `Open bill ${mine[0].ref}` });
    expect(link.getAttribute("href")).toBe(`/payments/costs?segment=supplier&id=${mine[0].id}`);
    const row = link.closest("tr")!;
    expect(within(row).getByText(mine[0].supplier_bill_number)).toBeTruthy();
    expect(within(row).getByText("Mismatch")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add bill" }).getAttribute("href")).toBe(`/payments/costs?segment=supplier&new=1&po=${po.id}`);
  });

  it("ac4_calls_list_vendor_bills_with_purchase_order_id", async () => {
    setApiMode("http");
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) => {
        urls.push(String(u));
        return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    renderWithProviders(<PoBillsTab po={{ id: "po-9", ref: "PO-9" }} hidden={false} canAdd={false} />);
    expect(await screen.findByText("No bills for this order yet")).toBeTruthy();
    await waitFor(() => expect(urls.length).toBeGreaterThan(0));
    const q = new URL(urls[0], "http://x").searchParams;
    expect(q.get("purchase_order_id")).toBe("po-9");
    expect(screen.queryByRole("link", { name: "Add bill" })).toBeNull();
  });

  it("ac6_a_role_without_cost_visibility_reads_hidden_for_your_role", () => {
    setApiMode("mock");
    renderWithProviders(<PoBillsTab po={{ id: poId(3), ref: "PO-26-0003" }} hidden canAdd />);
    expect(screen.getByText("Hidden for your role")).toBeTruthy();
  });
});
