import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockMe } from "@/lib/api/me/mock";
import { poId } from "@/lib/api/purchasing/fixtures";
import { purchasingApi, type PurchaseOrderDetail } from "@/lib/api/purchasing";
import { resetSupplierBillMock, supplierBillsApi, type SupplierBillDetail } from "@/lib/api/supplier-bills";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SupplierBillDialog } from "../supplier-bill-dialog";

vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/costs",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

type Req = { method: string; path: string; body: Record<string, unknown> | undefined; headers: Headers };
let requests: Req[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

async function serve(created?: SupplierBillDetail) {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  const me = mockMe();
  const po = await purchasingApi().get(poId(6));
  const { lines: _l, ...summary } = po as PurchaseOrderDetail & { lines: unknown };
  void _l;
  const bill = created ?? (await supplierBillsApi.get((await supplierBillsApi.list()).items[0].id));
  requests = [];
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init: RequestInit = {}) => {
      const url = new URL(String(u), "http://localhost");
      const path = url.pathname.replace(/^.*\/api\/v1/, "");
      requests.push({ method: init.method ?? "GET", path, body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
      if (path === "/me") return json(me);
      if (path === "/orders/purchase-orders") return json({ items: [summary], next_cursor: null });
      if (path === `/orders/purchase-orders/${po.id}`) return json(po);
      if (path === "/vendor-bills" && init.method === "POST") return json({ ...bill, id: "vb-new" }, 201);
      if (path.startsWith("/vendor-bills/") && init.method === "PATCH") return json({ ...bill, version: bill.version + 1 });
      return json({ title: "Not found", status: 404 }, 404);
    }),
  );
  return { po, bill };
}

beforeEach(() => resetSupplierBillMock());
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("CST-02 create and edit (AC2)", () => {
  it("ac2_creates_from_a_chosen_po_with_the_lines_pre_filled_and_an_idempotency_key", async () => {
    const { po } = await serve();
    const onSaved = vi.fn();
    renderWithProviders(<SupplierBillDialog open onClose={() => {}} initialPoId={po.id} onSaved={onSaved} />);
    const dialog = await screen.findByRole("dialog", { name: "Add supplier bill" });
    // The order's line arrives as quantity and unit price to bill, with what was ordered shown.
    await within(dialog).findByText(po.lines[0].description);
    expect((within(dialog).getByLabelText("Quantity") as HTMLInputElement).value).toBe("1000");
    expect((within(dialog).getByLabelText("Unit price") as HTMLInputElement).value).toBe("6.85");
    expect(within(dialog).getByText("Ordered 1000 KGM")).toBeTruthy();
    expect(within(dialog).getAllByText(/6,850\.00/).length).toBeGreaterThan(0);

    fireEvent.change(within(dialog).getByLabelText(/Supplier bill no\./), { target: { value: "NB-9001" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add bill" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const post = requests.find((r) => r.method === "POST" && r.path === "/vendor-bills")!;
    expect(post.headers.get("idempotency-key")).toBeTruthy();
    expect(post.body).toMatchObject({ purchase_order_id: po.id, supplier_bill_number: "NB-9001", lines: [{ purchase_order_line_id: po.lines[0].id, quantity: "1000", unit_price: "6.85" }] });
  });

  it("ac2_asks_for_the_required_fields_before_sending", async () => {
    const { po } = await serve();
    renderWithProviders(<SupplierBillDialog open onClose={() => {}} initialPoId={po.id} />);
    const dialog = await screen.findByRole("dialog", { name: "Add supplier bill" });
    await within(dialog).findByText(po.lines[0].description);
    fireEvent.click(within(dialog).getByRole("button", { name: "Add bill" }));
    expect(await within(dialog).findByText("Required")).toBeTruthy();
    expect(requests.some((r) => r.method === "POST")).toBe(false);
  });

  it("ac2_a_line_without_a_price_is_flagged_inline_not_dropped", async () => {
    const { po } = await serve();
    renderWithProviders(<SupplierBillDialog open onClose={() => {}} initialPoId={po.id} />);
    const dialog = await screen.findByRole("dialog", { name: "Add supplier bill" });
    await within(dialog).findByText(po.lines[0].description);
    fireEvent.change(within(dialog).getByLabelText(/Supplier bill no\./), { target: { value: "X-1" } });
    fireEvent.change(within(dialog).getByLabelText("Unit price"), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add bill" }));
    expect(await within(dialog).findByText("Required")).toBeTruthy();
    expect(requests.some((r) => r.method === "POST")).toBe(false);
  });

  it("ac2_edit_sends_if_match_with_the_bills_version", async () => {
    const { bill } = await serve();
    const onSaved = vi.fn();
    renderWithProviders(<SupplierBillDialog open onClose={() => {}} bill={bill} onSaved={onSaved} />);
    const dialog = await screen.findByRole("dialog", { name: `Edit bill ${bill.ref}` });
    fireEvent.change(within(dialog).getByLabelText(/Notes/), { target: { value: "Checked with the mill" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save bill" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const patch = requests.find((r) => r.method === "PATCH")!;
    expect(patch.path).toBe(`/vendor-bills/${bill.id}`);
    expect(patch.headers.get("if-match")).toBe(`W/"${bill.version}"`);
    expect(patch.body).toMatchObject({ notes: "Checked with the mill" });
  });
});
