import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { resetStockMock } from "@/lib/api/stock";
import { schemaDetail, schemaLocation } from "@/lib/api/stock/__tests__/schema-fixtures";
import { resetLocationNames } from "@/lib/api/stock/http";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setTokenSource } from "@/lib/auth/token";
import { LotScreen } from "../lot-record";

let search = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/stock/lots/x", useSearchParams: () => new URLSearchParams(search) }));
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(["trade:read", "trade:write"]), ready: true }) }));

let release: (() => void) | null = null;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** The real API for the lot; locations and anything else (files, history, specs) answer empty. */
function stubHttp(detail: typeof schemaDetail) {
  setApiMode("http");
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string) => {
      const url = String(u);
      if (/\/lots\/[^/?]+(\?|$)/.test(url)) return json(detail);
      if (url.includes("/locations")) return json({ items: [schemaLocation], next_cursor: null });
      if (/\/me(\?|$)/.test(url)) return json({ user_id: "u1", full_name: "Demo Owner", permissions: ["trade:read", "trade:write"], tenant: { timezone: "UTC", name: "Meridian", legal_name: "Meridian" } });
      return json({ items: [], next_cursor: null });
    }),
  );
}

// Distinct references, so a released allocation can't be mistaken for the active one with the same order.
const detail: typeof schemaDetail = {
  ...schemaDetail,
  allocations: schemaDetail.allocations.map((a) => (a.status === "active" ? a : { ...a, target_ref: `OLD-${a.id}` })),
};

beforeEach(() => {
  search = "";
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

describe("STK-02 lot record", () => {
  it("scopes files to each lot of the same product", async () => {
    search = "tab=files";
    stubHttp(detail);
    for (const id of [detail.id, "0b6f2f0a-0000-4000-8000-000000000077"]) {
      vi.mocked(fetch).mockClear();
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        return url.includes("/lots/") ? json({ ...detail, id }) : json({ items: [], next_cursor: null });
      });
      const view = renderWithProviders(<LotScreen id={id} />);
      await waitFor(() => {
        const requests = vi.mocked(fetch).mock.calls.map(([u]) => new URL(String(u), "http://localhost")).filter((u) => u.pathname.endsWith("/files"));
        expect(requests.length).toBeGreaterThan(0);
        for (const request of requests) {
          expect(request.searchParams.get("subject_type")).toBe("lot");
          expect(request.searchParams.get("subject_id")).toBe(id);
        }
      });
      view.unmount();
    }
  });

  it("ac3_lot_record_fields", async () => {
    stubHttp({ ...detail, status: "on_hold", status_label: "On hold", hold_reason: "Failed QC", available_qty: "0.0000" });
    renderWithProviders(<LotScreen id={detail.id} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Basmati rice 1121" })).toBeTruthy();
    expect(screen.getAllByText("LOT-2026-0001").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "BAS-1121" }).getAttribute("href")).toBe(`/products/${detail.product_id}`);
    expect(screen.getByText("Batch BATCH-SEED-1")).toBeTruthy();
    expect(screen.getAllByText("On hold").length).toBeGreaterThan(0);
    expect(screen.getByText("Failed QC")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Plant 1 · Bay 3")).toBeTruthy());
    expect(screen.getByText(/Expires/)).toBeTruthy();
    // Quantities: received, on hand, allocated, available (0 while on hold).
    const facts = screen.getByText("Received").closest("div")!.parentElement!;
    expect(within(facts).getByText("Available").closest("div")!.textContent).toMatch(/0/);
    // Movements: the ledger's own labels, signed quantities and references.
    expect(screen.getByText("Receipt")).toBeTruthy();
    expect(screen.getAllByText("GRN-2026-0001").length).toBeGreaterThan(0);
    expect(screen.getByText("EXP-1 · Dispatched")).toBeTruthy();
    expect(screen.getByText(/−1 MT/)).toBeTruthy();
  });

  it("ac3_active_allocations_only", async () => {
    search = "tab=allocations";
    stubHttp(detail);
    renderWithProviders(<LotScreen id={detail.id} />);
    await screen.findByRole("heading", { level: 1, name: "Basmati rice 1121" });
    const so = await screen.findByText("SO-2026-0001");
    expect(so.closest("a")?.getAttribute("href")).toBe("/sales/orders/so1");
    expect(screen.getByText("SHP-1").closest("a")?.getAttribute("href")).toBe("/shipments/s1");
    // Remaining, not the quantity first reserved (6 less 2 issued = 4).
    expect(so.closest("li")!.textContent).toContain("4");
    expect(screen.getByText("SHP-1").closest("li")!.textContent).toContain("1.5");
    expect(screen.queryByText("OLD-a2")).toBeNull();
    expect(screen.queryByText("OLD-a3")).toBeNull();
  });

  it("ac3_cost_hidden_for_role", async () => {
    stubHttp({ ...detail, costs_visible: false, unit_cost: null });
    renderWithProviders(<LotScreen id={detail.id} />);
    await screen.findByRole("heading", { level: 1, name: "Basmati rice 1121" });
    expect(screen.getByText("Hidden for your role")).toBeTruthy();
    cleanup();
    stubHttp({ ...detail, costs_visible: true, unit_cost: "92.5000", cost_currency: "INR" });
    renderWithProviders(<LotScreen id={detail.id} />);
    await screen.findByRole("heading", { level: 1, name: "Basmati rice 1121" });
    expect(screen.getByText("92.50")).toBeTruthy();
    expect(screen.queryByText("Hidden for your role")).toBeNull();
  });

  it("scopes history to each lot of the same product", async () => {
    search = "tab=history";
    stubHttp(detail);
    for (const id of [detail.id, "0b6f2f0a-0000-4000-8000-000000000077"]) {
      vi.mocked(fetch).mockClear();
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/members")) return json([]);
        return url.includes("/lots/") ? json({ ...detail, id }) : json({ items: [], next_cursor: null });
      });
      const view = renderWithProviders(<LotScreen id={id} />);
      await waitFor(() => {
        const requests = vi.mocked(fetch).mock.calls.map(([u]) => new URL(String(u), "http://localhost")).filter((u) => u.pathname.endsWith("/audit"));
        expect(requests.length).toBeGreaterThan(0);
        for (const request of requests) {
          expect(request.searchParams.get("subject_type")).toBe("lot");
          expect(request.searchParams.get("subject_id")).toBe(id);
        }
      });
      view.unmount();
    }
  });

});
