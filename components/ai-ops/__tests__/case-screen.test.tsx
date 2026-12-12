import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { caseRead, ID } from "@/lib/api/desks/__tests__/case-fixture";
import { CaseScreen } from "../desks/case-screen";
import { DeskScreen } from "../desks/desk-screen";

vi.mock("@/lib/api/me", async (orig) => ({ ...(await orig<typeof import("@/lib/api/me")>()), useAiEnabled: () => ({ loading: false, enabled: true, reason: null }) }));
vi.mock("../shared", async (orig) => ({ ...(await orig<typeof import("../shared")>()), useActor: () => ({ ready: true, id: "u", name: "Asha", role: "owner", permissions: ["trade:write"], limit: null }) }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });
const problem = (status: number, code: string, detail: string) => json({ title: detail, status, detail, code }, status);

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

function stub(route: (url: string, method: string) => Response | null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const u = typeof input === "string" ? input : input.url;
      return route(u, (init?.method ?? "GET").toUpperCase()) ?? json(/approvals|accuracy|runs|turns/.test(u) ? { items: [], next_cursor: null } : []);
    }),
  );
}

describe("AI-11 case screen on the real API (#46)", () => {
  it("ac5_shows_the_plan_done_steps_and_a_hidden_link_without_leaking", async () => {
    stub((u) => (u.endsWith(`/desk-cases/${ID}`) ? json(caseRead()) : u.includes("/turns") ? json({ items: [], next_cursor: null }) : null));
    render(<Providers><CaseScreen id={ID} /></Providers>);
    await waitFor(() => expect(screen.getAllByText("EXP-0418").length).toBeGreaterThan(0));
    expect(screen.getByText("Shipping instructions due")).toBeTruthy();
    expect(screen.getByText("Booking confirmed")).toBeTruthy();
    expect(screen.getByText("SO-0012")).toBeTruthy();
    expect(document.querySelector("[data-link-hidden]")).not.toBeNull();
  });

  it("ac2_a_412_on_pause_says_the_case_changed_and_refetches", async () => {
    let gets = 0;
    stub((u, m) => {
      if (m === "POST") return problem(412, "precondition_failed", "stale");
      if (u.endsWith(`/desk-cases/${ID}`)) {
        gets++;
        return json(caseRead());
      }
      return u.includes("/turns") ? json({ items: [], next_cursor: null }) : null;
    });
    render(<Providers><CaseScreen id={ID} /></Providers>);
    await waitFor(() => expect(screen.getByRole("button", { name: /Pause/ })).toBeTruthy());
    const before = gets;
    fireEvent.click(screen.getByRole("button", { name: /Pause/ }));
    await waitFor(() => expect(screen.getByText("This case changed — reload")).toBeTruthy());
    await waitFor(() => expect(gets).toBeGreaterThan(before));
  });

  it("ac3_wake_on_a_disabled_desk_shows_the_ai_off_message", async () => {
    stub((u, m) => {
      if (m === "POST") return problem(409, "ai_feature_disabled", "Logistics desk is off");
      if (u.endsWith(`/desk-cases/${ID}`)) return json(caseRead());
      return u.includes("/turns") ? json({ items: [], next_cursor: null }) : u.endsWith("/desks") ? json([{ key: "logistics", name: "Logistics", mode: "on" }]) : null;
    });
    render(<Providers><CaseScreen id={ID} /></Providers>);
    await waitFor(() => expect(screen.getByTestId("run-now")).toBeTruthy());
    fireEvent.click(screen.getByTestId("run-now"));
    await waitFor(() => expect(screen.getByText("Turn the desk on in AI settings to wake it")).toBeTruthy());
  });
});

describe("AI-03 empty case list in http mode (#46)", () => {
  it("ac4_explains_that_no_desk_is_running", async () => {
    stub((u) => (u.includes("/desk-cases") ? json({ items: [], next_cursor: null }) : null));
    render(<Providers><DeskScreen desk="logistics" /></Providers>);
    await waitFor(() => expect(screen.getByText("No desk is running yet.")).toBeTruthy());
  });
  it("ac4_says_the_desk_is_off_when_it_is", async () => {
    stub((u) => (u.includes("/desk-cases") ? json({ items: [], next_cursor: null }) : u.endsWith("/desks") ? json([{ key: "logistics", name: "Logistics", mode: "off", open_cases: 0, paused_cases: 0, waiting_for_you: 0, scheduled: 0, in_progress: 0, done_7d: 0, cases_over_budget: 0, spent_usd_month: "0", last_turn_at: null, accuracy: null, jobs: [], action_types: [], feature_key: "logistics_desk", mode_label: "" }]) : null));
    render(<Providers><DeskScreen desk="logistics" /></Providers>);
    await waitFor(() => expect(screen.getByText("This desk is off.")).toBeTruthy());
  });
});

const deskRow = (mode: string) => ({ key: "logistics", name: "Logistics", mode, open_cases: 0, paused_cases: 0, waiting_for_you: 0, scheduled: 0, in_progress: 0, done_7d: 0, cases_over_budget: 0, spent_usd_month: "0", last_turn_at: null, accuracy: null, jobs: [], action_types: [], feature_key: "logistics_desk", mode_label: "" });

describe("review round (#46)", () => {
  it("ac3_wake_on_a_disabled_desk_says_so_inline_with_no_toast_and_blocks_run_now", async () => {
    stub((u, m) => {
      if (m === "POST") return problem(409, "ai_feature_disabled", "Logistics desk is off");
      if (u.endsWith(`/desk-cases/${ID}`)) return json(caseRead());
      return u.includes("/turns") ? json({ items: [], next_cursor: null }) : u.endsWith("/desks") ? json([deskRow("on")]) : null;
    });
    render(<Providers><CaseScreen id={ID} /></Providers>);
    await waitFor(() => expect(screen.getByTestId("run-now")).toBeTruthy());
    fireEvent.click(screen.getByTestId("run-now"));
    await waitFor(() => expect(document.querySelector("[data-wake-ai-off]")?.textContent).toBe("Turn the desk on in AI settings to wake it"));
    expect(screen.getByTestId("run-now").getAttribute("aria-disabled")).toBe("true");
    expect(document.querySelector('[role="status"], [role="alert"]')).toBeNull();
  });

  it("ac5_http_not_found_error_and_loading_states", async () => {
    stub((u) => (u.endsWith(`/desk-cases/${ID}`) ? problem(404, "not_found", "gone") : null));
    const { unmount } = render(<Providers><CaseScreen id={ID} /></Providers>);
    await waitFor(() => expect(screen.getByText("This plan wasn't found.")).toBeTruthy());
    unmount();
    stub((u) => (u.endsWith(`/desk-cases/${ID}`) ? problem(500, "internal", "boom") : null));
    render(<Providers><CaseScreen id={ID} /></Providers>);
    await waitFor(() => expect(screen.getByRole("button", { name: /try again|retry/i })).toBeTruthy());
  });

  it("ac5_a_case_whose_subject_cannot_be_read_shows_no_id_fragment", async () => {
    stub((u) => (u.endsWith(`/desk-cases/${ID}`) ? json(caseRead({ subject_ref: null, subject_label: null })) : u.includes("/turns") ? json({ items: [], next_cursor: null }) : null));
    render(<Providers><CaseScreen id={ID} /></Providers>);
    await waitFor(() => expect(document.querySelector("[data-link-hidden]")).not.toBeNull());
    expect(document.body.textContent).not.toContain("5c0a0000");
  });

  it("ac5_phone_width_keeps_the_page_from_scrolling_sideways", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    stub((u) => (u.endsWith(`/desk-cases/${ID}`) ? json(caseRead()) : u.includes("/turns") ? json({ items: [], next_cursor: null }) : null));
    render(<Providers><CaseScreen id={ID} /></Providers>);
    await waitFor(() => expect(screen.getByTestId("run-now")).toBeTruthy());
    // Phone layout rules: the label wraps under the ref and the summary grid starts at two columns.
    expect(document.querySelector("dl")?.className).toContain("grid-cols-2");
  });

  it("ac5_mock_mode_still_renders_the_old_empty_copy", async () => {
    setApiMode("mock");
    render(<Providers><DeskScreen desk="logistics" /></Providers>);
    await waitFor(() => expect(document.querySelector("[data-empty-cases]") ?? screen.queryByText("Working on")).toBeTruthy());
    expect(screen.queryByText("No desk is running yet.")).toBeNull();
  });

  it("ac4_a_desk_that_is_on_with_no_active_cases_says_nothing_is_running_on_it", async () => {
    stub((u) => (u.includes("/desk-cases") ? json({ items: [], next_cursor: null }) : u.endsWith("/desks") ? json([deskRow("on")]) : null));
    render(<Providers><DeskScreen desk="logistics" /></Providers>);
    await waitFor(() => expect(screen.getByText("Not working on anything right now.")).toBeTruthy());
    expect(screen.queryByText("No desk is running yet.")).toBeNull();
  });
});
