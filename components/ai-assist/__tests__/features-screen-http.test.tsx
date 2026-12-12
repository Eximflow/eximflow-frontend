import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me";
import { mockAiFeatures } from "@/lib/api/me/mock";
import { resetAiAdminMock } from "@/lib/api/ai-admin";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AiFeaturesScreen } from "../ai-settings/ai-features-screen";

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

describe("AI switches with the real API (AC4, #45)", () => {
  it("ac4_unknown_extended_keys_are_hidden_when_list_ai_features_leaves_them_out", async () => {
    const body = mockAiFeatures(); // 12 contract features; no voice_notes / external_agents / translation
    setApiMode("http");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) =>
        u.includes("/ai/usage") ? new Response("{}", { status: 403, headers: { "content-type": "application/problem+json" } }) : new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }),
      ),
    );
    render(
      <Providers>
        <AiFeaturesScreen />
      </Providers>,
    );
    await waitFor(() => expect(screen.getByRole("switch", { name: "Smart inbox" })).toBeTruthy());
    expect(screen.queryByRole("switch", { name: "Voice notes" })).toBeNull();
    expect(document.querySelector("#switch-group-new")).toBeNull();
  });

  it("ac4_in_demo_mode_the_extended_switches_still_show", async () => {
    render(
      <Providers>
        <AiFeaturesScreen />
      </Providers>,
    );
    await waitFor(() => expect(screen.getByRole("switch", { name: "Voice notes" })).toBeTruthy());
  });
});
