import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { resetStockMock } from "@/lib/api/stock";
import { schemaLocation, schemaLot, schemaRow } from "@/lib/api/stock/__tests__/schema-fixtures";
import { resetLocationNames } from "@/lib/api/stock/http";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setTokenSource } from "@/lib/auth/token";
import { StockScreen } from "../stock-screen";

let by = "product";
let extra = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/stock", useSearchParams: () => new URLSearchParams(`${by === "lot" ? "by=lot" : ""}&${extra}`) }));
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(["trade:read", "trade:write"]), ready: true }) }));

const urls: string[] = [];
let release: (() => void) | null = null;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": status >= 400 ? "application/problem+json" : "application/json" } });

function stubHttp(handler: (url: string) => Response | null) {
  setApiMode("http");
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string) => {
      urls.push(String(u));
      // Anything else (saved views, ...) answers with an empty list.
      return handler(String(u)) ?? (/\/me(\?|$)/.test(String(u)) ? json({ user_id: "u1", full_name: "Demo Owner", permissions: ["trade:read", "trade:write"], tenant: { timezone: "UTC", name: "Meridian", legal_name: "Meridian" } }) : String(u).includes("/locations") ? json({ items: [schemaLocation], next_cursor: null }) : json([]));
    }),
  );
}

beforeEach(() => {
  by = "product";
  extra = "";
  urls.length = 0;
  resetLocationNames();
  resetProductsMock();
  resetStockMock();
  setMockPermissions(null);
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  release?.();
  release = null;
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("STK-01 by product", () => {
  it("ac1_product_rows_and_states: mock rows have the backend's columns", async () => {
    setApiMode("mock");
    renderWithProviders(<StockScreen />);
    const row = (await screen.findAllByText("CHM-IPA-99"))[0].closest<HTMLElement>('[role="row"]')!;
    expect(within(row).getByText("Isopropyl alcohol 99.9%")).toBeTruthy();
    expect(within(row).getByText("9,600")).toBeTruthy();
    const table = row.closest<HTMLElement>('[role="table"]')!;
    for (const h of ["On hand", "Allocated", "Available", "Blocked", "Earliest expiry"]) expect(within(table).getAllByText(h).length).toBeGreaterThan(0);
    expect(within(table).queryByText("Warehouses")).toBeNull();
    expect(within(table).queryByText("Not released")).toBeNull();
  });

  it("ac1_product_rows_and_states: http mode reads GET /stock and shows the row", async () => {
    stubHttp((u) => (u.includes("/stock?") ? json({ items: [schemaRow], next_cursor: null }) : null));
    renderWithProviders(<StockScreen />);
    const row = (await screen.findByText("BAS-1121")).closest<HTMLElement>('[role="row"]')!;
    expect(within(row).getByText("Basmati rice 1121")).toBeTruthy();
    expect(within(row).getByText("9,600")).toBeTruthy();
    expect(within(row).getByText("3,200")).toBeTruthy();
    expect(within(row).getByText("6,400")).toBeTruthy();
    const call = new URL(urls.find((u) => u.includes("/stock?"))!);
    expect(call.searchParams.get("group_by")).toBe("product");
    expect(urls.some((u) => u.includes("/lots?"))).toBe(false);
  });

  it("ac1_product_rows_and_states: loading shows the busy skeleton, not the empty state", async () => {
    stubHttp((u) => (u.includes("/stock?") ? ((new Promise(() => {}) as unknown) as Response) : null));
    renderWithProviders(<StockScreen />);
    expect(await screen.findByRole("status", { name: /loading/i })).toBeTruthy();
    expect(screen.queryByText("No stock yet")).toBeNull();
    expect(screen.queryByText("BAS-1121")).toBeNull();
  });

  it("ac1_product_rows_and_states: blocked stock shows in the warn tone, none shows a dash", async () => {
    const blockedRow = { ...schemaRow, product_id: "p2", product_sku: "BAS-2", product_name: "Rice 2", blocked: "500.0000" };
    stubHttp((u) => (u.includes("/stock?") ? json({ items: [schemaRow, blockedRow], next_cursor: null }) : null));
    renderWithProviders(<StockScreen />);
    const warm = (await screen.findByText("BAS-2")).closest<HTMLElement>('[role="row"]')!;
    expect(within(warm).getByText("500").closest(".text-warn-ink")).toBeTruthy();
    const none = screen.getByText("BAS-1121").closest<HTMLElement>('[role="row"]')!;
    expect(within(none).getByText("—").className).toContain("text-ink-5");
    expect(within(none).getByText("—").closest(".text-warn-ink")).toBeNull();
  });

  it("ac1_product_rows_and_states: only the filters /stock supports are offered by product", async () => {
    stubHttp((u) => (u.includes("/stock?") ? json({ items: [schemaRow], next_cursor: null }) : null));
    renderWithProviders(<StockScreen />);
    await screen.findByText("BAS-1121");
    expect(screen.getByRole("button", { name: "Expiring in 90 days" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "On hold" })).toBeNull();
  });

  it("ac1_product_rows_and_states: empty, error and no-access states render", async () => {
    stubHttp((u) => (u.includes("/stock?") ? json({ items: [], next_cursor: null }) : null));
    const a = renderWithProviders(<StockScreen />);
    expect(await screen.findByText("No stock yet")).toBeTruthy();
    a.unmount();
    release?.();
    vi.unstubAllGlobals();
    stubHttp((u) => (u.includes("/stock?") ? json({ type: "about:blank", title: "Forbidden", status: 403, code: "forbidden" }, 403) : null));
    renderWithProviders(<StockScreen />);
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
  });
});

describe("STK-01 by lot", () => {
  it("links a processed lot to its job receipt instead of labelling it as opening stock", async () => {
    by = "lot";
    const job = { ...schemaLot, source: "job_work", goods_receipt_ref: null, job_work_order_id: "jw1", job_work_receipt_id: "rc1" };
    stubHttp((u) => (u.includes("/lots?") ? json({ items: [job], next_cursor: null }) : null));
    renderWithProviders(<StockScreen />);
    const link = await screen.findByRole("link", { name: "Job work" });
    expect(link.getAttribute("href")).toBe("/purchasing/job-work/jw1#receipt-rc1");
  });

  it("ac2_lot_rows_show_status_and_place: the rows are the backend lots, with the warehouse and bin named", async () => {
    by = "lot";
    const held = { ...schemaLot, id: "l2", ref: "LOT-2026-0002", status: "on_hold" as const, status_label: "On hold", hold_reason: "Failed QC", available_qty: "0.0000" };
    stubHttp((u) => (u.includes("/lots?") ? json({ items: [schemaLot, held], next_cursor: null }) : null));
    renderWithProviders(<StockScreen />);
    const row = (await screen.findByText("LOT-2026-0001")).closest<HTMLElement>('[role="row"]')!;
    await waitFor(() => expect(within(row).getByText("Plant 1 · Bay 3")).toBeTruthy());
    expect(within(row).getByText("Available")).toBeTruthy();
    expect(within(row).getByText("BAS-1121")).toBeTruthy();
    expect(within(row).getByText("Basmati rice 1121")).toBeTruthy();
    expect(within(row).getByText("8")).toBeTruthy();
    const heldRow = screen.getByText("LOT-2026-0002").closest<HTMLElement>('[role="row"]')!;
    expect(within(heldRow).getByText("On hold")).toBeTruthy();
    const call = new URL(urls.find((u) => u.includes("/lots?"))!);
    expect(call.searchParams.get("with_stock")).toBe("true");
    expect(urls.some((u) => u.includes("/stock?"))).toBe(false);
  });

  it("ac2_lot_rows_show_status_and_place: the lot view offers the status chips", async () => {
    by = "lot";
    stubHttp((u) => (u.includes("/lots?") ? json({ items: [schemaLot], next_cursor: null }) : null));
    renderWithProviders(<StockScreen />);
    await screen.findByText("LOT-2026-0001");
    expect(screen.getByRole("button", { name: "On hold" })).toBeTruthy();
  });

  it("ac2_lot_rows_show_status_and_place: the on-hold filter goes to the server as status", async () => {
    by = "lot";
    extra = "qf=on_hold";
    stubHttp((u) => (u.includes("/lots?") ? json({ items: [schemaLot], next_cursor: null }) : null));
    renderWithProviders(<StockScreen />);
    await waitFor(() => expect(urls.some((u) => u.includes("/lots?"))).toBe(true));
    expect(new URL(urls.find((u) => u.includes("/lots?"))!).searchParams.get("status")).toBe("on_hold");
  });

  it("ac1_product_rows_and_states: the expiring filter and the warehouse go to /stock", async () => {
    extra = `qf=expiring&f=${encodeURIComponent("warehouse:in:w1")}`;
    stubHttp((u) => (u.includes("/stock?") ? json({ items: [schemaRow], next_cursor: null }) : null));
    renderWithProviders(<StockScreen />);
    await screen.findByText("BAS-1121");
    const q = new URL(urls.find((u) => u.includes("/stock?"))!).searchParams;
    expect(q.get("expiring_within_days")).toBe("90");
    expect(q.get("location_id")).toBe("w1");
  });
});

it.each(["LOT-2026-0001", "BATCH-SEED-1"])("finds product stock by %s without replacing the product balance with lot quantities", async (term) => {
  extra = "q=" + term;
  stubHttp((u) => {
    if (u.includes("/stock?")) return json({ items: [schemaRow, { ...schemaRow, product_id: "other", product_sku: "OTHER" }], next_cursor: null });
    if (u.includes("/lots?")) return json({ items: [schemaLot], next_cursor: null });
    return null;
  });
  renderWithProviders(<StockScreen />);
  const row = (await screen.findByText("BAS-1121")).closest<HTMLElement>('[role="row"]')!;
  expect(within(row).getByText("9,600")).toBeTruthy();
  expect(screen.queryByText("OTHER")).toBeNull();
  expect(new URL(urls.find((u) => u.includes("/lots?"))!).searchParams.get("q")).toBe(term);
});
