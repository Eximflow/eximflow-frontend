import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { resetOpsMock, setOpsMock } from "@/lib/api/ops/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { onUnauthenticated } from "@/lib/auth/token";
import { OpsConsole } from "../console-shell";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/ops/insights",
}));

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/problem+json" } });
const OPERATOR = { user_id: "0190f0d4-7c1a-7000-b000-000000000001", email: "ops@example.test", full_name: "Synthetic Operator", role: "operator", added_at: "2026-01-05T09:00:00Z", step_up_age_minutes: 3 };

function renderConsole() {
  return render(
    <Providers>
      <OpsConsole>
        <p>Console body</p>
      </OpsConsole>
    </Providers>,
  );
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  setApiMode("http");
});
afterEach(() => {
  vi.unstubAllGlobals();
  setApiMode(null);
  resetOpsMock();
  setCurrentDemo(null);
});

const paths = () => fetchMock.mock.calls.map(([url]) => new URL(url as string).pathname);

describe("operator gate (#263 AC1)", () => {
  it("non operator sees not found", async () => {
    fetchMock.mockResolvedValue(json(403, { title: "Forbidden", status: 403, details: { code: "operator_only" } }));
    renderConsole();
    expect(await screen.findByTestId("ops-not-found")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/^This page doesn.t exist$/);
    // nothing about the console, and no ops request beyond /ops/v1/me
    expect(screen.queryByText("Console body")).toBeNull();
    expect(screen.queryByText("EximFlow platform")).toBeNull();
    expect(paths()).toEqual(["/ops/v1/me"]);
  });

  it("non operator 401 sees not found without a sign-in prompt", async () => {
    const expired = vi.fn();
    const off = onUnauthenticated(expired);
    fetchMock.mockResolvedValue(json(401, { title: "Unauthorized", status: 401 }));
    renderConsole();
    expect(await screen.findByTestId("ops-not-found")).toBeTruthy();
    expect(expired).not.toHaveBeenCalled();
    expect(paths()).toEqual(["/ops/v1/me"]);
    off();
  });

  it("step up screen", async () => {
    const expired = vi.fn();
    const off = onUnauthenticated(expired);
    fetchMock.mockResolvedValue(json(401, { title: "Step up", status: 401, details: { code: "step_up_required" } }));
    renderConsole();
    expect(await screen.findByTestId("ops-step-up")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    // demo sign-in has no re-verification: the fallback says what to do and offers the way
    expect(screen.getByText("Sign out and sign in again with your second factor.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out and sign in again" })).toBeTruthy();
    expect(screen.queryByText("Console body")).toBeNull();
    expect(expired).not.toHaveBeenCalled();
    expect(paths()).toEqual(["/ops/v1/me"]);
    off();
  });

  it("operator sees console", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(OPERATOR), { status: 200, headers: { "Content-Type": "application/json" } }));
    renderConsole();
    expect(await screen.findByText("Console body")).toBeTruthy();
    expect(screen.getByText("EximFlow platform")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Platform console" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Insights" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByText("Synthetic Operator")).toBeTruthy();
    expect(screen.getByText("Operator")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the app" }).getAttribute("href")).toBe("/");
    // the customer shell is not here
    expect(document.querySelector("[data-console='ops']")).toBeTruthy();
  });

  it("server errors offer a retry", async () => {
    fetchMock.mockResolvedValueOnce(json(503, { title: "Unavailable", status: 503 }));
    fetchMock.mockResolvedValue(new Response(JSON.stringify(OPERATOR), { status: 200, headers: { "Content-Type": "application/json" } }));
    renderConsole();
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByText("Can't open the platform console")).toBeTruthy();
    retry.click();
    expect(await screen.findByText("Console body")).toBeTruthy();
  });

  it("mock mode lets demo_owner in and keeps everyone else out", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    const first = renderConsole();
    expect(await screen.findByText("Console body")).toBeTruthy();
    first.unmount();
    setCurrentDemo("demo_viewer");
    renderConsole();
    expect(await screen.findByTestId("ops-not-found")).toBeTruthy();
    // mock mode never calls the network
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("mock step up and forbidden states", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    setOpsMock({ me: "step_up" });
    const first = renderConsole();
    expect(await screen.findByTestId("ops-step-up")).toBeTruthy();
    first.unmount();
    setOpsMock({ me: "operator_only" });
    renderConsole();
    await waitFor(() => expect(screen.getByTestId("ops-not-found")).toBeTruthy());
  });
});
