import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import "@/components/ui/__tests__/helpers";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core";
import { setTokenSource } from "@/lib/auth/token";
import { mockError } from "@/lib/api/core/mock";
import { resetAutonomyMock } from "@/lib/api/autonomy";
import { accuracyFixtures } from "@/lib/api/autonomy/mock/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AccuracyScreen } from "../accuracy/accuracy-screen";

const nav = vi.hoisted(() => ({ job: null as string | null, replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.job ? { job: nav.job } : {}),
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/ai/accuracy",
}));

// The hooks are wrapped so a test can swap one for a fixed state (loading, empty, error, no access); by default they run for real.
const hooks = vi.hoisted(() => ({ useAccuracy: null as null | ((enabled?: boolean) => unknown), useShadowSamples: null as null | ((...a: unknown[]) => unknown) }));
vi.mock("@/lib/api/autonomy", async (orig) => {
  const real = await orig<typeof import("@/lib/api/autonomy")>();
  return {
    ...real,
    useAccuracy: (enabled?: boolean) => (hooks.useAccuracy ? hooks.useAccuracy(enabled) : real.useAccuracy(enabled)),
    useShadowSamples: (...a: Parameters<typeof real.useShadowSamples>) => (hooks.useShadowSamples ? hooks.useShadowSamples(...a) : real.useShadowSamples(...a)),
  };
});

beforeEach(() => {
  resetAutonomyMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  nav.job = null;
  nav.replace.mockClear();
  hooks.useAccuracy = null;
  hooks.useShadowSamples = null;
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
});

const query = (over: object) => ({ data: undefined, error: null, isLoading: false, refetch: vi.fn(), ...over });

describe("ac5_mock_mode: AI-12 from the registered mocks", () => {
  it("renders every backend job with its rate, interval and n", async () => {
    renderWithProviders(<AccuracyScreen />);
    const row = await waitFor(() => {
      const r = document.querySelector('[data-job="follow_ups"]');
      expect(r).toBeTruthy();
      return r as HTMLElement;
    });
    expect(document.querySelectorAll("[data-job]")).toHaveLength(7);
    expect(within(row).getByText("Follow-ups")).toBeInTheDocument();
    expect(row.textContent).toMatch(/9\d%/);
    expect(row.textContent).toMatch(/9\d–9\d% · 196 items/);
    expect(document.querySelector('[data-job="buyer_updates"]')?.textContent).toContain("No data yet");
    expect(screen.queryByText(/Disagreements/)).not.toBeInTheDocument();
  });
});

describe("ac2: the samples drawer", () => {
  it("lists samples with what AI would have done, and filters by verdict and critical errors", async () => {
    nav.job = "document_reading";
    renderWithProviders(<AccuracyScreen />);
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("Document reading · samples");
    await waitFor(() => expect(dialog.querySelectorAll("[data-sample]").length).toBe(3));
    expect(dialog.querySelector('[data-sample][data-status="compared"]')?.textContent).toContain("AI would have");
    expect(dialog.textContent).toContain("Invoice number");
    fireEvent.click(within(dialog).getByRole("tab", { name: "Missed" }));
    await waitFor(() => expect(dialog.querySelectorAll("[data-sample]").length).toBe(1));
    expect(dialog.textContent).toContain("Critical");
    fireEvent.click(within(dialog).getByRole("tab", { name: "All" }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Critical errors only" }));
    await waitFor(() => expect(dialog.querySelectorAll("[data-sample]").length).toBe(1));
    expect(dialog.textContent).toContain("Critical");
  });

  it("filters to the samples still waiting to be compared, which cannot be reviewed", async () => {
    nav.job = "follow_ups";
    renderWithProviders(<AccuracyScreen />);
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog.querySelectorAll("[data-sample]").length).toBe(5));
    fireEvent.click(within(dialog).getByRole("tab", { name: "Waiting to be compared" }));
    await waitFor(() => expect(dialog.querySelectorAll("[data-sample]").length).toBe(1));
    const card = dialog.querySelector("[data-sample]") as HTMLElement;
    expect(card.dataset.status).toBe("pending");
    expect(within(card).queryByRole("button")).toBeNull();
    expect(card.textContent).toContain("Not compared yet");
  });

  it("lets a manager review a sample with a note, and filters to reviewed ones", async () => {
    nav.job = "document_reading";
    renderWithProviders(<AccuracyScreen />);
    const dialog = await screen.findByRole("dialog");
    const btn = await within(dialog).findAllByRole("button", { name: "Mark reviewed" });
    const card = btn[0].closest("[data-sample]") as HTMLElement;
    fireEvent.click(btn[0]);
    fireEvent.click(within(card).getByRole("button", { name: "Save review" }));
    expect(await within(card).findByText("Write a short note.")).toBeInTheDocument();
    fireEvent.change(within(card).getByLabelText("Review note"), { target: { value: "The person was right." } });
    fireEvent.click(within(card).getByRole("button", { name: "Save review" }));
    await waitFor(() => expect(card.dataset.reviewed).toBe("true"));
    expect(within(card).getByText("Reviewed")).toBeInTheDocument();
    expect(await within(card).findByText("The person was right.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByLabelText("Reviewed only"));
    await waitFor(() => expect(dialog.querySelectorAll("[data-sample]").length).toBe(1));
    expect(dialog.querySelector("[data-sample]")?.getAttribute("data-reviewed")).toBe("true");
  });
});

describe("review permission (settings:manage or approvals:decide)", () => {
  it("shows Mark reviewed to an operations member but not to a viewer", async () => {
    nav.job = "document_reading";
    setCurrentDemo("demo_viewer");
    const { unmount } = renderWithProviders(<AccuracyScreen />);
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findAllByText("Same");
    expect(within(dialog).queryByRole("button", { name: "Mark reviewed" })).toBeNull();
    unmount();
    cleanup();
    setCurrentDemo("demo_ops");
    renderWithProviders(<AccuracyScreen />);
    expect((await within(await screen.findByRole("dialog")).findAllByRole("button", { name: "Mark reviewed" })).length).toBeGreaterThan(0);
  });
});

describe("ac4_states", () => {
  it("shows a skeleton while loading", () => {
    hooks.useAccuracy = () => query({ isLoading: true });
    renderWithProviders(<AccuracyScreen />);
    expect(document.querySelectorAll("[data-job]")).toHaveLength(0);
    expect(document.querySelector(".skeleton")).toBeTruthy();
  });

  it("says nothing is measured yet when no job has run, with the way to turn it on", async () => {
    const empty = accuracyFixtures();
    empty.jobs = empty.jobs.map((j) => ({ ...j, runs: 0, compared: 0, pending: 0, last_run_at: null }));
    hooks.useAccuracy = () => query({ data: empty });
    renderWithProviders(<AccuracyScreen />);
    expect(await screen.findByText("Nothing measured yet")).toBeInTheDocument();
    expect(screen.getByText("Turn a job to 'Measure in the background' in AI settings.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "AI settings" })).toHaveAttribute("href", "/settings/ai");
    expect(document.querySelectorAll("[data-job]")).toHaveLength(0);
  });

  it("shows the error with a retry", async () => {
    const refetch = vi.fn();
    hooks.useAccuracy = () => query({ error: mockError(500, "The server had a problem."), refetch });
    renderWithProviders(<AccuracyScreen />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This didn't load");
    fireEvent.click(within(alert).getByRole("button", { name: /try again/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it("shows the no-access state on a 403", async () => {
    hooks.useAccuracy = () => query({ error: mockError(403, "Your role can't do that.", { permission: "automations:read" }) });
    renderWithProviders(<AccuracyScreen />);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("You don't have access to this")).toBeInTheDocument();
    expect(within(alert).queryByRole("button")).toBeNull();
    expect(document.querySelectorAll("[data-job]")).toHaveLength(0);
  });

  // The real 390 px check (no horizontal scroll) is the Playwright `noHorizontalScroll` in tests/e2e/ai-ops.spec.ts ("accuracy shows intervals...").
  it("renders one stacked row per job with no fixed pixel widths", async () => {
    renderWithProviders(<AccuracyScreen />);
    await waitFor(() => expect(document.querySelectorAll("[data-job]")).toHaveLength(7));
    for (const row of Array.from(document.querySelectorAll<HTMLElement>("[data-job]"))) {
      expect(row.closest("ul")).toBeTruthy();
      expect(row.querySelectorAll("[style*='px']")).toHaveLength(0);
    }
  });
});

describe("ac1_http_screen: AI-12 over the real API", () => {
  it("calls GET /ai/accuracy and renders each job's rate, interval and n", async () => {
    setApiMode("http");
    const release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(String(url));
        const u = String(url);
        const body = u.endsWith("/ai/accuracy") ? accuracyFixtures() : u.includes("/members") ? [] : u.endsWith("/ai/features") ? { enabled: true, reason_label: null, features: [] } : u.endsWith("/me") ? { user_id: "demo_owner", full_name: "Demo Owner", role: "owner", permissions: ["automations:read", "automations:manage"] } : {};
        return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    try {
      renderWithProviders(<AccuracyScreen />);
      const row = await waitFor(() => {
        const r = document.querySelector('[data-job="follow_ups"]');
        expect(r).toBeTruthy();
        return r as HTMLElement;
      });
      expect(urls.some((u) => u.endsWith("/api/v1/ai/accuracy"))).toBe(true);
      expect(document.querySelectorAll("[data-job]")).toHaveLength(7);
      expect(row.textContent).toMatch(/9\d%/);
      expect(row.textContent).toMatch(/9\d–9\d% · 196 items/);
    } finally {
      release();
      vi.unstubAllGlobals();
    }
  });
});
