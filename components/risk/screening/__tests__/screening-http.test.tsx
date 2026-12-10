import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockMe } from "@/lib/api/me/mock";
import { mockRiskApi, resetRiskMock, setRiskMockActor } from "@/lib/api/risk";
import { PARTIES } from "@/lib/api/risk/mock/world";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { ScreeningDrawer } from "../screening-drawer";

/** The real API: /me's permissions decide the buttons (no demo-role fallback in http mode). */
async function serve(permissions: string[]) {
  setApiMode("mock");
  const run = (await mockRiskApi.listScreenings({ party_id: PARTIES.baltic.id })).items[0];
  const detail = await mockRiskApi.getScreening(run.id);
  setApiMode("http");
  const me = { ...mockMe(), permissions };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string) => {
      const path = new URL(u, "http://x").pathname;
      const body = path.endsWith("/me") ? me : path.includes("/screenings/") ? detail : path.endsWith("/members") ? [] : { items: [], next_cursor: null };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return run.id;
}

beforeEach(() => {
  resetRiskMock();
  setRiskMockActor(null);
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("SCR-01 drawer on the real API", () => {
  it("AC3: without screening:decide in /me the decide buttons are absent", async () => {
    const id = await serve(["tenant:read", "master:read", "master:write"]);
    renderWithProviders(<ScreeningDrawer id={id} onClose={() => undefined} onOpen={() => undefined} />);
    const card = await screen.findByRole("article");
    expect(await within(card).findByText("Only an owner or a finance person can decide matches.")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Clear match" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Confirm match" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Authorise trade" })).toBeNull();
  });

  it("AC3: with screening:decide (no authorise) /me shows clear and confirm only", async () => {
    const id = await serve(["tenant:read", "master:read", "screening:decide"]);
    renderWithProviders(<ScreeningDrawer id={id} onClose={() => undefined} onOpen={() => undefined} />);
    const card = await screen.findByRole("article");
    expect(await within(card).findByRole("button", { name: "Clear match" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Authorise trade" })).toBeNull();
  });
});
