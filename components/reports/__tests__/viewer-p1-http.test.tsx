import "@/components/ui/__tests__/helpers";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import backend from "@/lib/api/reports/__tests__/fixtures/p1-backend-catalogue.json";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/reports/margin",
  useSearchParams: () => new URLSearchParams(),
}));

const { ReportViewer } = await import("../report-viewer");

const SERVER = backend as { key: string; title: string; columns: { key: string; type: string }[]; default_sort: string }[];
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });

/** Catalogue without `licences` (a workspace whose pack has no duty-relief programmes), and a real-shaped margin run. */
function stub(listed: string[]) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request) => {
      const url = new URL(typeof input === "string" ? input : input.url, "http://x");
      calls.push(url.pathname);
      if (url.pathname.endsWith("/reports")) return json({ base_currency: "INR", time_zone: "Asia/Kolkata", items: SERVER.filter((d) => listed.includes(d.key)) });
      if (url.pathname.endsWith("/reports/margin")) {
        const margin = SERVER.find((d) => d.key === "margin")!;
        const values: Record<string, unknown> = {
          shipment: "SHP-2026-0042",
          buyer: "Demo Hamburg Spice GmbH",
          revenue_base: "120000.00",
          costed_cost_base: "90000.00",
          costed_margin: "25.00",
          actual_cost_base: "96000.00",
          actual_margin: "20.00",
          variance_base: "-6000.00",
          variance_driver: "freight",
          etd: "2026-12-01",
        };
        return json({
          key: "margin",
          title: margin.title,
          as_of: "2026-12-08",
          generated_at: "2026-12-08T09:30:00+05:30",
          time_zone: "Asia/Kolkata",
          base_currency: "INR",
          amounts_visible: true,
          costs_visible: true,
          columns: margin.columns,
          filters: {},
          group_by: null,
          sort: margin.default_sort,
          rows: [{ id: "m1", group: null, links: { shipment: "s1" }, values }],
          next_cursor: null,
          groups: [],
          totals: { count: 1, values: {} },
          rates: [],
          missing_rates: [],
          notes: [],
        });
      }
      return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("P1 routes over the report engine (#159)", () => {
  it("ac4_licences_route_not_available: the server doesn't list it, so the route says so without a table", async () => {
    stub(["lc", "sales", "margin", "freight"]);
    render(
      <Providers>
        <ReportViewer reportKey="licences" />
      </Providers>,
    );
    expect(await screen.findByText("Not used in this workspace")).toBeInTheDocument();
    // No pack list to name: the line is pack-agnostic (never "applies to  only").
    expect(screen.getByText("This report isn't available for your workspace's country.")).toBeInTheDocument();
    expect(screen.queryByText(/applies to/)).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("ac2_margin_route_renders_rows_from_get_report", async () => {
    const calls = stub(["lc", "sales", "margin", "freight", "licences"]);
    render(
      <Providers>
        <ReportViewer reportKey="margin" />
      </Providers>,
    );
    expect((await screen.findAllByText("SHP-2026-0042")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Demo Hamburg Spice GmbH").length).toBeGreaterThan(0);
    expect(calls.some((p) => p.endsWith("/reports/margin"))).toBe(true);
    expect(screen.queryByText(/columns? hidden for your role/)).not.toBeInTheDocument();
  });
});
