import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import type { Schema } from "@/lib/api/core/typed";
import { paymentsApi } from "@/lib/api/payments";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import * as D from "@/lib/api/payments/decimal";
import { combineMargins } from "@/lib/api/payments/mock/p1";
import { SALES_ORDERS, SHIPMENTS } from "@/lib/api/payments/mock/directory";
import { MarginScreen, MarginSummary, ShipmentMarginPanel } from "../margin-screen";

const perms = vi.hoisted(() => ({ value: ["finance:read"] as string[] }));
vi.mock("@/lib/permissions", async (orig) => ({ ...(await orig<typeof import("@/lib/permissions")>()), usePermission: (p: string | string[]) => [p].flat().some((x) => perms.value.includes(x)) }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/margin",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

type Margin = Schema<"MarginRead">;
type Req = { method: string; path: string };
let requests: Req[] = [];
let reply: Margin | null = null;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

const margin = (over: Partial<Margin> = {}): Margin => ({
  subject_type: "shipment",
  subject_id: "11111111-1111-4111-8111-111111111111",
  shipment_id: "11111111-1111-4111-8111-111111111111",
  currency: "USD",
  lines: [
    { key: "revenue", label: "Revenue", kind: "income", costed: "45540.00", actual: "45540.00" },
    { key: "product_cost", label: "Product cost", kind: "cost", costed: "32000.00", actual: "31000.00" },
    { key: "fx", label: "FX", kind: "cost", costed: "0.00", actual: "120.00" },
    { key: "incentives", label: "Incentives", kind: "income", costed: "800.00", actual: null },
  ],
  costed_margin: "14340.00",
  actual_margin: "5755.00",
  costed_margin_pct: "31.49",
  actual_margin_pct: "12.64",
  amounts_visible: true,
  provisional: false,
  provisional_reasons: [],
  unconverted: false,
  ...over,
});

function renderIt(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  perms.value = ["finance:read"];
  requests = [];
  reply = margin();
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init: RequestInit = {}) => {
      const url = new URL(String(u), "http://localhost");
      const path = url.pathname.replace(/^.*\/api\/v1/, "");
      requests.push({ method: init.method ?? "GET", path });
      return /\/margin$/.test(path) && reply ? json(reply) : json({ title: "Server error", status: 500 }, 500);
    }),
  );
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("ac1 http mode: the margin screen reads get_shipment_margin", () => {
  it("renders lines costed vs actual, margins and the API's percentages with two decimals", async () => {
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    await waitFor(() => expect(screen.getByText("12.64%")).toBeTruthy());
    expect(requests.map((r) => `${r.method} ${r.path}`)).toContain("GET /shipments/s1/margin");
    expect(screen.getByText("31.49%")).toBeTruthy();
    expect(screen.getAllByText("Revenue").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/5,755\.00/).length).toBeGreaterThan(0);
  });

  it("labels the exchange line by its kind", async () => {
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    await waitFor(() => expect(screen.getAllByText("Exchange loss").length).toBeGreaterThan(0));
    reply = margin({ lines: [{ key: "fx", label: "FX", kind: "income", costed: "0.00", actual: "90.00" }] });
    renderIt(<ShipmentMarginPanel shipmentId="s2" />);
    await waitFor(() => expect(screen.getAllByText("Exchange gain").length).toBeGreaterThan(0));
  });
});

describe("fx label and negative margin", () => {
  it("uses the neutral exchange label until the line has an amount", async () => {
    reply = margin({ lines: [{ key: "fx", label: "FX", kind: "cost", costed: "0.00", actual: null }] });
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    await waitFor(() => expect(screen.getAllByText("Exchange gain or loss").length).toBeGreaterThan(0));
    expect(screen.queryByText("Exchange loss")).toBeNull();
  });

  it("shows a negative margin in the block colour", async () => {
    reply = margin({ actual_margin_pct: "-3.50", actual_margin: "-1500.00" });
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    const pct = await screen.findByText(/3\.50%/);
    expect(pct.className).toContain("text-block-ink");
  });

  it("without finance access the full screen asks for nothing and reads Hidden for your role", async () => {
    perms.value = [];
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    expect(await screen.findByText(/Hidden for your role/)).toBeTruthy();
    expect(requests).toHaveLength(0);
  });
});

describe("ac2 provisional results list the reasons in plain words", () => {
  it("shows a warn banner with a label per backend reason code, and the fallback once for unknown codes", async () => {
    reply = margin({ provisional: true, provisional_reasons: ["money_track_open", "invoice_unpaid", "incentive_not_credited", "actual_missing", "foo", "bar"] });
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    const banner = await screen.findByTestId("margin-provisional");
    for (const label of ["Payment or realisation still pending", "Invoices still unpaid", "Incentives claimed, not yet credited", "Costs not billed yet"]) expect(banner.textContent).toContain(label);
    expect(banner.textContent).not.toContain("actual_missing");
    expect(banner.textContent?.split("Other items still open").length).toBe(2);
  });

  it("does not imply an unpaid invoice when a paid export still needs realisation", async () => {
    reply = margin({ provisional: true, provisional_reasons: ["money_track_open"] });
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    const banner = await screen.findByTestId("margin-provisional");
    expect(banner.textContent).toContain("Payment or realisation still pending");
    expect(banner.textContent).not.toContain("Invoices still unpaid");
  });

  it("shows no banner when the result is final", async () => {
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    await waitFor(() => expect(screen.getByText("12.64%")).toBeTruthy());
    expect(screen.queryByTestId("margin-provisional")).toBeNull();
  });
});

describe("ac3 a sales order shows the order margin from get_sales_order_margin", () => {
  it("reads the order operation and shows both margins", async () => {
    reply = margin({ subject_type: "sales_order", shipment_id: null, actual_margin_pct: "9.10", costed_margin_pct: "20.00" });
    renderIt(<MarginSummary subject="sales_order" id="o1" />);
    await waitFor(() => expect(screen.getByText("9.10%")).toBeTruthy());
    expect(requests.map((r) => r.path)).toContain("/orders/sales-orders/o1/margin");
    expect(screen.getByText("20.00%")).toBeTruthy();
  });

  it("the shipment summary reads the shipment operation and links to the full screen", async () => {
    renderIt(<MarginSummary subject="shipment" id="s1" />);
    await waitFor(() => expect(screen.getByText("12.64%")).toBeTruthy());
    expect(requests.map((r) => r.path)).toContain("/shipments/s1/margin");
    expect(screen.getByRole("link").getAttribute("href")).toBe("/payments/margin?shipment=s1");
  });

  it("says so when there is nothing to work out yet", async () => {
    const keys = ["revenue", "product_cost", "freight", "customs_broker", "inland", "insurance", "inspection", "bank_charges", "fx", "incentives", "other"] as const;
    reply = margin({ subject_type: "sales_order", lines: keys.map((key) => ({ key, label: key, kind: "cost" as const, costed: null, actual: null })), costed_margin: null, actual_margin: null, costed_margin_pct: null, actual_margin_pct: null, provisional: true, provisional_reasons: ["money_track_open"] });
    renderIt(<MarginSummary subject="sales_order" id="o1" />);
    expect(await screen.findByText("The margin appears once a shipment is invoiced.")).toBeTruthy();
  });
});

describe("ac4 hidden amounts and unconverted amounts", () => {
  it("amounts_visible false reads Hidden for your role, with no figures", async () => {
    reply = margin({ amounts_visible: false, lines: [], costed_margin: null, actual_margin: null, costed_margin_pct: null, actual_margin_pct: null });
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    expect(await screen.findByText(/Hidden for your role/)).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it("the summary is hidden too, and asks the API for nothing, without finance access", async () => {
    perms.value = [];
    renderIt(<MarginSummary subject="sales_order" id="o1" />);
    expect(await screen.findByText(/Hidden for your role/)).toBeTruthy();
    expect(requests).toHaveLength(0);
  });

  it("unconverted adds a note", async () => {
    reply = margin({ unconverted: true });
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    expect(await screen.findByText(/no exchange rate yet/)).toBeTruthy();
  });
});

describe("ac5 mock mode returns the generated shape", () => {
  beforeEach(() => {
    setApiMode("mock");
    resetAllMoneyMocks();
  });

  it("a shipment's margin carries the contract fields", async () => {
    const m = await paymentsApi.shipmentMargin(SHIPMENTS[0].id);
    expect(m.subject_type).toBe("shipment");
    expect(m.subject_id).toBe(SHIPMENTS[0].id);
    expect(Array.isArray(m.provisional_reasons)).toBe(true);
    expect(typeof m.unconverted).toBe("boolean");
    expect(m.actual_margin_pct).toMatch(/^-?\d+\.\d{2}$/);
  });

  it("an order's margin adds up its shipments", async () => {
    const order = SALES_ORDERS.find((o) => SHIPMENTS.some((s) => s.sales_order_id === o.id))!;
    const m = await paymentsApi.salesOrderMargin(order.id);
    expect(m.subject_type).toBe("sales_order");
    expect(m.subject_id).toBe(order.id);
    expect(m.lines.map((l) => l.key)).toHaveLength(11);
    const parts = await Promise.all(SHIPMENTS.filter((x) => x.sales_order_id === order.id).map((x) => paymentsApi.shipmentMargin(x.id)));
    const sum = (key: string) => D.sum(parts.map((p) => p.lines.find((l) => l.key === key)!.actual!));
    expect(m.lines.find((l) => l.key === "revenue")!.actual).toBe(D.roundMoney(sum("revenue"), m.currency));
  });

  it("an order without shipments answers every line with no amounts", async () => {
    const order = SALES_ORDERS.find((o) => !SHIPMENTS.some((s) => s.sales_order_id === o.id))!;
    const m = await paymentsApi.salesOrderMargin(order.id);
    expect(m.lines).toHaveLength(11);
    expect(m.lines.every((l) => l.costed === null && l.actual === null)).toBe(true);
    expect(m.actual_margin).toBeNull();
  });

  it("adds the exchange line signed: a gain on one shipment against a loss on another", () => {
    const part = (kind: "income" | "cost", actual: string): Margin => margin({ lines: [{ key: "fx", label: "FX", kind, costed: "0.00", actual }] });
    const net = (a: Margin[]) => combineMargins("o1", a).lines.find((l) => l.key === "fx")!;
    expect(net([part("income", "90.00"), part("cost", "120.00")])).toMatchObject({ kind: "cost", actual: "30.00" });
    expect(net([part("income", "100.00"), part("cost", "40.00")])).toMatchObject({ kind: "income", actual: "60.00" });
  });

  it("the screen shows the first shipment's margin", async () => {
    renderIt(<MarginScreen />);
    await waitFor(() => expect(screen.getAllByText(/%/).length).toBeGreaterThan(0));
  });
});

describe("ac6 states", () => {
  it("shows an error panel with retry when the API fails", async () => {
    reply = null;
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    await waitFor(() => expect(screen.getByRole("button", { name: /try again|retry/i })).toBeTruthy());
  });

  it("shows a skeleton while loading", () => {
    renderIt(<ShipmentMarginPanel shipmentId="s1" />);
    expect(document.querySelector('[class*="animate-pulse"], [aria-busy="true"]')).toBeTruthy();
  });
});
