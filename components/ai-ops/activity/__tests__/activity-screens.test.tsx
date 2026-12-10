import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AiActivityFeed } from "../activity-feed";
import { RunScreen } from "../run-screen";
import { RunsScreen } from "../runs-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/ai/activity" }));
vi.mock("@/lib/api/me", async (orig) => ({ ...(await orig<typeof import("@/lib/api/me")>()), useAiEnabled: () => ({ loading: false, enabled: true, reason: null }) }));

const RUN_ID = "e3000000-0000-4000-8000-000000000001";
const SHIPMENT_ID = "5b000000-0000-4000-8000-000000000418";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

const summary = (over: Record<string, unknown> = {}) => ({
  id: RUN_ID, created_at: "2026-12-09T10:00:00Z", finished_at: "2026-12-09T10:00:04Z", job: "smart_inbox", job_label: "Smart inbox", desk: null, summary: "Sorted an email", task: "smart_inbox_main",
  tier: "decide", status: "succeeded", outcome: "wrote_data", mode: "on", model: "claude-haiku-5-5", provider: "anthropic", prompt_id: "smart_inbox", prompt_version: "v3", attempts: 1,
  subject: null, approval_id: null, desk_case_id: null, input_tokens: 100, cached_input_tokens: 0, output_tokens: 20, cost_usd: null, latency_ms: 2000, reason: null, error: null, ...over,
});
const detail = (over: Record<string, unknown> = {}) => ({
  ...summary(over),
  calls: [{ id: "c1", created_at: "2026-12-09T10:00:02Z", attempt: 1, purpose: "primary", status: "succeeded", model: "claude-haiku-5-5", provider: "anthropic", input_tokens: 100, output_tokens: 20, cost_usd: null, latency_ms: 2000 }],
  links: { approval_id: null, desk_case_id: null, documents: [], audit_count: 0 },
});

function stub(route: (url: string) => Response | null) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | Request) => {
    const u = typeof input === "string" ? input : input.url;
    urls.push(u);
    return route(u) ?? json({ items: [], next_cursor: null });
  }));
  return urls;
}

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_viewer");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("AI activity screens on the real API (#48)", () => {
  it("run detail shows 'Hidden for your role' when cost_usd is null", async () => {
    stub((u) => (u.includes(`/ai/runs/${RUN_ID}`) ? json(detail()) : null));
    render(<Providers><RunScreen id={RUN_ID} /></Providers>);
    await waitFor(() => expect(screen.getAllByText(/Hidden for your role/).length).toBeGreaterThan(1)); // the KPI and the call
  });

  it("run detail shows the not-found state on a 404", async () => {
    stub((u) => (u.includes("/ai/runs/") ? json({ title: "Not found", status: 404, detail: "AI run not found", code: "not_found" }, 404) : null));
    render(<Providers><RunScreen id={RUN_ID} /></Providers>);
    await waitFor(() => expect(screen.getByText("This run wasn't found.")).toBeTruthy());
  });

  it("run detail treats an id that is not a UUID as not found, without calling the API", async () => {
    const urls = stub(() => null);
    render(<Providers><RunScreen id="nope" /></Providers>);
    await waitFor(() => expect(screen.getByText("This run wasn't found.")).toBeTruthy());
    expect(urls.some((u) => u.includes("/ai/runs/"))).toBe(false);
  });

  it("run list hides the cost column when every cost is null, and shows it otherwise", async () => {
    stub((u) => (u.includes("/ai/runs") ? json({ items: [summary()], next_cursor: null }) : null));
    const { unmount } = render(<Providers><RunsScreen /></Providers>);
    await waitFor(() => expect(screen.getAllByText("Sorted an email").length).toBeGreaterThan(0));
    expect(screen.queryByRole("columnheader", { name: "Cost" })).toBeNull();
    expect(screen.getByText("Hidden for your role")).toBeTruthy();
    unmount();
    stub((u) => (u.includes("/ai/runs") ? json({ items: [summary({ cost_usd: "0.012000" })], next_cursor: null }) : null));
    render(<Providers><RunsScreen /></Providers>);
    await waitFor(() => expect(screen.getByRole("columnheader", { name: "Cost" })).toBeTruthy());
  });

  it("run list with no runs shows a dash, not $0.00", async () => {
    stub(() => null);
    render(<Providers><RunsScreen /></Providers>);
    await waitFor(() => expect(screen.getByText("No AI runs yet.")).toBeTruthy());
    expect(screen.queryByText(/\$0\.00/)).toBeNull();
  });

  it("a shipment feed resolves the reference to its UUID before list_ai_activity", async () => {
    const urls = stub((u) => {
      if (u.includes("/lookup")) return json({ matches: [{ subject_type: "shipment", subject_id: SHIPMENT_ID, ref: "EXP-0418" }] });
      if (u.includes("/ai/activity")) return json({ items: [summary({ subject: { type: "shipment", id: SHIPMENT_ID, ref: "EXP-0418" } })], next_cursor: null });
      return null;
    });
    render(<Providers><AiActivityFeed subject={{ type: "shipment", id: "EXP-0418" }} /></Providers>);
    await waitFor(() => expect(screen.getByText("Sorted an email")).toBeTruthy());
    const call = urls.find((u) => u.includes("/ai/activity"))!;
    expect(call).toContain(`subject_id=${SHIPMENT_ID}`);
    expect(call).not.toContain("EXP-0418");
    expect(screen.getByRole("link", { name: /All AI activity/ }).getAttribute("href")).toContain(`subject_id=${SHIPMENT_ID}`);
  });

  it("another record without a UUID skips the query and shows the empty state", async () => {
    const urls = stub(() => null);
    render(<Providers><AiActivityFeed subject={{ type: "requirement", id: "ENQ-26-0144" }} /></Providers>);
    await waitFor(() => expect(screen.getByText("No AI activity on this record yet.")).toBeTruthy());
    expect(urls.some((u) => u.includes("/ai/activity"))).toBe(false);
  });
});
