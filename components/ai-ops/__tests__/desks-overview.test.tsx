import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { caseRead, ID } from "@/lib/api/desks/__tests__/case-fixture";
import { summary } from "@/lib/api/desks/__tests__/desk-fixture";
import { DesksScreen } from "../desks/desks-screen";
import { DeskScreen } from "../desks/desk-screen";

const perms = vi.hoisted(() => ({ value: ["settings:manage"] as string[] }));
vi.mock("@/lib/api/me", async (orig) => ({ ...(await orig<typeof import("@/lib/api/me")>()), useAiEnabled: () => ({ loading: false, enabled: true, reason: null }) }));
vi.mock("../shared", async (orig) => ({ ...(await orig<typeof import("../shared")>()), useActor: () => ({ ready: true, id: "u", name: "Asha", role: "owner", permissions: perms.value, limit: null }) }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });
const problem = (status: number, code: string, detail: string) => json({ title: detail, status, detail, code }, status);
const four = (o: Record<string, Record<string, unknown>> = {}) => ["documentation", "logistics", "collections", "sales"].map((key) => summary({ key, feature_key: `${key}_desk`, name: `${key} desk`, ...o[key] }));

type Req = { url: string; method: string; body: unknown };
function stub(route: (r: Req) => Response | null) {
  const reqs: Req[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const r: Req = { url: typeof input === "string" ? input : input.url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body ? JSON.parse(String(init.body)) : undefined };
      reqs.push(r);
      return route(r) ?? json(/approvals|accuracy|runs|turns|desk-cases/.test(r.url) ? { items: [], next_cursor: null } : []);
    }),
  );
  return reqs;
}
const isDesks = (r: Req) => r.method === "GET" && r.url.endsWith("/desks");

beforeEach(() => {
  perms.value = ["settings:manage"];
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("desks overview on the real API (#47)", () => {
  it("ac1_renders_four_desks_counts_and_no_accuracy", async () => {
    stub((r) => (isDesks(r) ? json(four({ logistics: { open_cases: 7, waiting_for_you: 5, scheduled: 6, done_7d: 11, spent_usd_month: "2.25" } })) : null));
    render(<Providers><DesksScreen /></Providers>);
    await waitFor(() => expect(document.querySelectorAll("[data-desk]").length).toBe(4));
    const card = document.querySelector('[data-desk="logistics"]') as HTMLElement;
    for (const n of ["7", "5", "6", "11"]) expect(within(card).getByText(n)).toBeTruthy();
    expect(card.textContent).toContain("$2.25");
    expect(within(card).getByText("No data yet")).toBeTruthy();
  });

  it("ac1_error_state_retries", async () => {
    let n = 0;
    stub((r) => {
      if (!isDesks(r)) return null;
      return ++n === 1 ? problem(500, "internal", "boom") : json(four());
    });
    render(<Providers><DesksScreen /></Providers>);
    const retry = await screen.findByRole("button", { name: /try again|retry/i });
    fireEvent.click(retry);
    await waitFor(() => expect(document.querySelectorAll("[data-desk]").length).toBe(4));
  });

  it("ac2_unavailable_desk_cannot_be_switched", async () => {
    const reqs = stub((r) => (isDesks(r) ? json(four({ logistics: { available: false, mode: "off" } })) : null));
    render(<Providers><DesksScreen /></Providers>);
    await waitFor(() => expect(document.querySelectorAll("[data-desk]").length).toBe(4));
    const card = document.querySelector('[data-desk="logistics"]') as HTMLElement;
    expect(within(card).getByText("Not available yet.")).toBeTruthy();
    const tabs = within(card).getAllByRole("tab");
    expect(tabs).toHaveLength(3);
    for (const t of tabs) expect((t as HTMLButtonElement).disabled || t.getAttribute("aria-disabled") === "true").toBe(true);
    fireEvent.click(within(card).getByRole("tab", { name: "On" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(reqs.filter((r) => r.method === "PUT")).toHaveLength(0);
  });

  it("ac3_switch_on_refetches", async () => {
    let on = false;
    const reqs = stub((r) => {
      if (r.method === "PUT") {
        on = true;
        return json({ features: [] });
      }
      return isDesks(r) ? json(four({ logistics: { mode: on ? "on" : "off" } })) : null;
    });
    render(<Providers><DesksScreen /></Providers>);
    await waitFor(() => expect(document.querySelectorAll("[data-desk]").length).toBe(4));
    const card = document.querySelector('[data-desk="logistics"]') as HTMLElement;
    const before = reqs.filter(isDesks).length;
    fireEvent.click(within(card).getByRole("tab", { name: "On" }));
    await waitFor(() => expect(reqs.some((r) => r.method === "PUT")).toBe(true));
    const put = reqs.find((r) => r.method === "PUT")!;
    expect(put.url).toContain("/ai/features/logistics_desk");
    expect(put.body).toEqual({ mode: "on" });
    await waitFor(() => expect(reqs.filter(isDesks).length).toBeGreaterThan(before));
  });

  it("ac3_shadow_refusal_shows_reason_and_rolls_back", async () => {
    let refused = false;
    let release: () => void = () => {};
    const gate = new Promise<void>((res) => (release = res));
    stub((r) => {
      if (r.method === "PUT") {
        refused = true;
        return problem(409, "ai_shadow_unsupported", "Logistics desk can't measure in the background; turn it on or off instead.") as Response;
      }
      // After the refusal the refetch is held back, so only the optimistic rollback can put "Off" back.
      if (isDesks(r) && refused) return gate.then(() => json(four({ logistics: { mode: "off" } }))) as unknown as Response;
      return isDesks(r) ? json(four({ logistics: { mode: "off" } })) : null;
    });
    render(<Providers><DesksScreen /></Providers>);
    await waitFor(() => expect(document.querySelectorAll("[data-desk]").length).toBe(4));
    const card = document.querySelector('[data-desk="logistics"]') as HTMLElement;
    fireEvent.click(within(card).getByRole("tab", { name: "Shadow mode" }));
    await waitFor(() => expect(within(card).getByRole("tab", { name: "Off" }).getAttribute("aria-selected")).toBe("true"));
    expect(within(card).getByRole("tab", { name: "Shadow mode" }).getAttribute("aria-selected")).toBe("false");
    release();
    await waitFor(() => expect(screen.getByText(/can't measure in the background/)).toBeTruthy());
  });

  it("ac3_no_switch_without_settings_manage", async () => {
    perms.value = ["trade:read"];
    stub((r) => (isDesks(r) ? json(four({ logistics: { mode: "on" } })) : null));
    render(<Providers><DesksScreen /></Providers>);
    await waitFor(() => expect(document.querySelectorAll("[data-desk]").length).toBe(4));
    const card = document.querySelector('[data-desk="logistics"]') as HTMLElement;
    expect(within(card).queryAllByRole("tab")).toHaveLength(0);
  });
});

describe("desk page (#47)", () => {
  it("ac4_desk_page_turn_shows_case_ref", async () => {
    const turn = { id: "t1", case_id: ID, desk: "logistics", trigger: "timer", trigger_label: "Timer", status: "completed", started_at: "2026-12-08T09:00:00Z", finished_at: null, items_count: 1, selections: [], used_model: false, ai_run_id: null, cost_usd: "0" };
    stub((r) => {
      if (isDesks(r)) return json(four());
      if (r.url.includes("/desks/logistics/turns")) return json({ items: [turn], next_cursor: null });
      if (r.url.includes("/desk-cases")) return json({ items: [caseRead()], next_cursor: null });
      return null;
    });
    render(<Providers><DeskScreen desk="logistics" /></Providers>);
    await waitFor(() => expect(document.querySelector("[data-turn]")).not.toBeNull());
    expect(within(document.querySelector("[data-turn]") as HTMLElement).getByText("EXP-0418")).toBeTruthy();
  });
});
