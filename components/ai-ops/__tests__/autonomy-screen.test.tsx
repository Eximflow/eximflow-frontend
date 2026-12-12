import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import "@/components/ui/__tests__/helpers";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core";
import { autonomyApi, resetAutonomyMock } from "@/lib/api/autonomy";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AutonomyScreen } from "../autonomy/autonomy-screen";
import { ReadinessDrawer } from "../automations/readiness";

beforeEach(() => {
  resetAutonomyMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
});

describe("ac2_refusal: raising without evidence", () => {
  it("lists what is missing under the level picker", async () => {
    renderWithProviders(<ReadinessDrawer automation="follow_ups" onClose={() => {}} focus={{ action: "send_reminder", rc: "supplier" }} />);
    const card = (await screen.findAllByText("Always ask")).length ? document.querySelector('[data-readiness="send_reminder:supplier"]') : null;
    expect(card).toBeTruthy();
    const radios = Array.from(card!.querySelectorAll<HTMLElement>('[role="radio"], button')).filter((b) => /Act, then tell/i.test(b.textContent ?? ""));
    expect(radios.length).toBeGreaterThan(0);
    fireEvent.click(radios[0]);
    const alert = await waitFor(() => {
      const el = card!.querySelector("[data-missing]");
      expect(el).toBeTruthy();
      return el!;
    });
    expect(alert.textContent).toMatch(/more samples?|lower bound/i);
  });
});

describe("ac2_lowering: lowering a level always works", () => {
  it("applies Always ask with no refusal", async () => {
    renderWithProviders(<ReadinessDrawer automation="follow_ups" onClose={() => {}} focus={{ action: "send_reminder", rc: "regular_forwarder" }} />);
    const card = await waitFor(() => {
      const el = document.querySelector('[data-readiness="send_reminder:regular_forwarder"]');
      expect(el).toBeTruthy();
      return el!;
    });
    const radios = Array.from(card.querySelectorAll<HTMLElement>('[role="radio"]'));
    const current = radios.find((r) => r.getAttribute("aria-checked") === "true")!;
    expect(current.textContent).not.toMatch(/Always ask/);
    fireEvent.click(radios.find((r) => /Always ask/.test(r.textContent ?? ""))!);
    expect(card.querySelector("[data-missing]")).toBeNull();
    await waitFor(() => expect(card.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toMatch(/Always ask/));
  });
});

describe("ac3_limits: workspace AI limits", () => {
  it("shows the field error for an out-of-range cap and saves a valid change", async () => {
    renderWithProviders(<AutonomyScreen />);
    const cap = (await screen.findByLabelText("Automatic actions per day")) as HTMLInputElement;
    fireEvent.change(cap, { target: { value: "5000" } });
    expect(await screen.findByText("A whole number from 1 to 1,000.")).toBeInTheDocument();
    fireEvent.change(cap, { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));
    await waitFor(async () => expect((await autonomyApi.settings()).daily_auto_cap).toBe(80));
  });

  it("asks for a reload when someone saved first (412)", async () => {
    renderWithProviders(<AutonomyScreen />);
    const cap = (await screen.findByLabelText("Automatic actions per day")) as HTMLInputElement;
    const loaded = await autonomyApi.settings();
    await autonomyApi.saveSettings({ daily_auto_cap: 60, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.50" }, { ifMatch: `W/"${loaded.version}"` });
    fireEvent.change(cap, { target: { value: "70" } });
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));
    expect(await screen.findByRole("button", { name: "Reload" })).toBeInTheDocument();
    fireEvent.blur(cap); // clicking Reload takes focus away from the field
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect((screen.getByLabelText("Automatic actions per day") as HTMLInputElement).value).toBe("60"));
  });
});
