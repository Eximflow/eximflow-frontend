import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me";
import { resetAiAdminMock, usageMock } from "@/lib/api/ai-admin";
import { setCurrentDemo } from "@/lib/auth/demo";
import { UsageScreen } from "../ai-settings/usage-screen";

beforeEach(() => {
  setApiMode("mock");
  resetAiAdminMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("usage screen states (AIA-06)", () => {
  it("loading then the nine meters, with the CSV link", async () => {
    render(
      <Providers>
        <UsageScreen />
      </Providers>,
    );
    expect(document.querySelectorAll("[aria-hidden='true'] li").length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getAllByRole("meter").length).toBeGreaterThan(5));
    expect(screen.getByRole("link", { name: /Download usage/ }).getAttribute("href")).toMatch(/^data:text\/csv/);
  });

  it("an owner changes one meter's behaviour from its tile", async () => {
    render(
      <Providers>
        <UsageScreen />
      </Providers>,
    );
    await waitFor(() => expect(screen.getAllByRole("meter").length).toBeGreaterThan(5));
    const voice = () => screen.getByRole("combobox", { name: /Voice minutes: At 100% of a meter/ });
    fireEvent.click(voice());
    fireEvent.click(screen.getByRole("option", { name: "Keeps going at 100%" }));
    await waitFor(() => expect(voice().textContent).toMatch(/Keeps going at 100%/));
    expect(screen.getByRole("combobox", { name: /Drafts: At 100% of a meter/ }).textContent).toMatch(/Pauses at 100%/);
  });

  it("shows the paused notice when a meter is used up", async () => {
    usageMock.setQuantity("assistant_questions", "600");
    render(
      <Providers>
        <UsageScreen />
      </Providers>,
    );
    await waitFor(() => expect(screen.getByText(/AI is paused/)).toBeTruthy());
  });

  it("a role without settings access is refused in demo mode, like the real API", async () => {
    setCurrentDemo("demo_sales");
    render(
      <Providers>
        <UsageScreen />
      </Providers>,
    );
    await waitFor(() => expect(screen.getByText("You don't have access to this")).toBeTruthy());
  });

  it("no access when the API answers 403", async () => {
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ title: "Forbidden", status: 403 }), { status: 403, headers: { "content-type": "application/problem+json" } })));
    render(
      <Providers>
        <UsageScreen />
      </Providers>,
    );
    await waitFor(() => expect(screen.getByText("You don't have access to this")).toBeTruthy());
    expect(screen.queryAllByRole("meter")).toHaveLength(0);
  });

  it("an error shows with a retry", async () => {
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ title: "Server error", status: 500 }), { status: 500, headers: { "content-type": "application/problem+json" } })));
    render(
      <Providers>
        <UsageScreen />
      </Providers>,
    );
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
  });
});
