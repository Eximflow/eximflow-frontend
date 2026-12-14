import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { mockStockApi, resetStockMock } from "@/lib/api/stock";
import { lotId } from "@/lib/api/stock/fixtures";
import { schemaDetail } from "@/lib/api/stock/__tests__/schema-fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setTokenSource } from "@/lib/auth/token";
import { CoaScreen } from "../coa-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/stock/lots/x/coa", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(["trade:read", "trade:write"]), ready: true }) }));
vi.mock("@/components/patterns", async (orig) => ({ ...(await orig<typeof import("@/components/patterns")>()), useMediaQuery: () => false }));

let release: (() => void) | null = null;
beforeEach(() => {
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

describe("QC-02 transitional CoA", () => {
  it("ac7_mock_results_round_trip", async () => {
    setApiMode("mock");
    renderWithProviders(<CoaScreen id={lotId(1)} />);
    expect((await screen.findAllByText("Within spec")).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Results are recorded on inspections/)).toBeNull();
    const inputs = await screen.findAllByRole("textbox", { name: /Result for/ });
    // The seeded purity result (99.94) is read from the side map; change it and save.
    const purity = inputs.find((i) => (i as HTMLInputElement).value === "99.94")!;
    fireEvent.change(purity, { target: { value: "99.5" } });
    fireEvent.click(await screen.findByRole("button", { name: "Save results" }));
    await waitFor(async () => expect((await mockStockApi.lotCoa(lotId(1))).results.some((r) => r.value === "99.5")).toBe(true));
    // Saving replaced the purity result, it did not add one.
    expect((await mockStockApi.lotCoa(lotId(1))).results).toHaveLength(5);
  });

  it("ac7_http_read_only_note", async () => {
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    const calls: { url: string; method: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string, init: RequestInit) => {
        calls.push({ url: String(u), method: init?.method ?? "GET" });
        const url = String(u);
        const body = /\/lots\/[^/?]+(\?|$)/.test(url)
          ? schemaDetail
          : /\/me(\?|$)/.test(url)
            ? { user_id: "u1", full_name: "Demo Owner", permissions: ["trade:read", "trade:write"], tenant: { timezone: "UTC", name: "Meridian", legal_name: "Meridian" } }
            : { items: [], next_cursor: null };
        return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    renderWithProviders(<CoaScreen id={schemaDetail.id} />);
    expect((await screen.findByRole("link", { name: "Inspections" })).getAttribute("href")).toBe("/stock/lots/" + schemaDetail.id + "?tab=qc");
    expect(screen.queryByText("The lot does not yet meet the specification.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save results" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Generate certificate" })).toBeNull();
    expect(calls.some((c) => c.method !== "GET")).toBe(false);
    expect(calls.some((c) => /\/lots\/[^/?]+/.test(c.url) && c.method === "PATCH")).toBe(false);
  });
});


it.each([["pass", "80", "Within spec"], ["fail", "91", "Out of spec"]])("uses the saved inspection's specification and %s verdict", async (outcome, result, verdict) => {
  setApiMode("http");
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    const check = {
      id: "qc", ref: "QC-001", status: "completed", outcome, product_id: schemaDetail.product_id, lot_id: schemaDetail.id,
      results: [{ spec_parameter_id: "original", parameter: "Width", specification: "80 to 90 mm", result, outcome, result_unit: "mm" }],
    };
    const body = u.includes("/inspections?") ? { items: [check] } : u.endsWith("/inspections/qc") ? check
      : u.includes("/lots/") ? schemaDetail : u.includes("/me") ? { tenant: { timezone: "UTC" } } : { items: [] };
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  renderWithProviders(<CoaScreen id={schemaDetail.id} />);
  expect(await screen.findByRole("link", { name: /QC-001/ })).toBeTruthy();
  expect(screen.getAllByText("80 to 90 mm")).toHaveLength(2);
  expect(screen.getAllByText(result + " mm")).toHaveLength(2);
  expect(screen.getAllByText(verdict).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: "Generate certificate" })).toBeNull();
});
