import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { problem } from "@/lib/api/setup/mock-kit";
import { countryPacksMock } from "@/lib/api/country-packs/mock";
import { rulePacksMock } from "@/lib/api/rule-packs/mock";
import type { Onboarding } from "@/lib/api/onboarding";
import { onboarding } from "./fixtures";

const h = vi.hoisted(() => ({
  step: "company",
  perms: ["settings:manage", "tenant:read"] as string[],
  push: vi.fn(),
  api: { get: vi.fn(), complete: vi.fn(), skip: vi.fn(), dismiss: vi.fn(), restore: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(`step=${h.step}`),
  useRouter: () => ({ push: h.push, replace: vi.fn() }),
  usePathname: () => "/onboarding",
}));
vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermissions: () => ({ permissions: h.perms, role: "owner", ready: true }) };
});
vi.mock("@/lib/api/me", async (orig) => ({ ...(await orig<typeof import("@/lib/api/me")>()), useAiEnabled: () => ({ enabled: true, loading: false, reason: null }) }));
vi.mock("@/lib/api/onboarding/index", async (orig) => ({ ...(await orig<typeof import("@/lib/api/onboarding/index")>()), onboardingApi: () => h.api }));

const { OnboardingScreen } = await import("../onboarding-screen");

vi.setConfig({ testTimeout: 30_000 });

let current: Onboarding;
beforeEach(() => {
  h.step = "company";
  h.perms = ["settings:manage", "tenant:read"];
  h.push.mockReset();
  current = onboarding();
  h.api.get.mockImplementation(async () => current);
  for (const k of ["complete", "skip", "dismiss", "restore"] as const) h.api[k].mockReset().mockImplementation(async () => current);
  h.api.get.mockClear();
});
afterEach(cleanup);

describe("OnboardingScreen (ONB-01…07)", () => {
  it("AC2 renders steps, hints and progress from get_onboarding", async () => {
    current = onboarding({
      company: { state: "done", mark: "completed", data_ready: true },
      registrations: { missing: [{ code: "registrations", message: "backend words for registrations" }, { code: "company.future", message: "A brand new backend hint" }] },
      bank: { state: "skipped", mark: "skipped" },
    });
    renderWithProviders(<OnboardingScreen />);
    expect(await screen.findByText("Needed for documents")).toBeInTheDocument();
    expect(screen.getByText("Add at least one registration (tax id, export licence…).")).toBeInTheDocument();
    expect(screen.getByText("A brand new backend hint")).toBeInTheDocument();
    expect(screen.queryByText("backend words for registrations")).toBeNull();
    expect(screen.getByText("29% done")).toBeInTheDocument();
    const rail = screen.getByRole("navigation", { name: "Setup steps" });
    const row = (name: string) => within(rail).getByRole("button", { name: new RegExp(name) });
    expect(within(rail).getAllByRole("button")).toHaveLength(7);
    expect(row("Company details")).toHaveTextContent("Done");
    expect(row("Bank account")).toHaveTextContent("Skipped");
    expect(row("Team")).toHaveTextContent("To do");
  });

  it("AC2 header says optional for pages whose step is not required", async () => {
    h.step = "team";
    renderWithProviders(<OnboardingScreen />);
    expect(await screen.findByText("Optional")).toBeInTheDocument();
    expect(screen.queryByText("Needed for documents")).toBeNull();
  });

  it("AC2 loading and error states", async () => {
    h.api.get.mockImplementation(() => new Promise(() => {}));
    const first = renderWithProviders(<OnboardingScreen />);
    expect(screen.queryByRole("navigation", { name: "Setup steps" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    first.unmount();
    h.api.get.mockImplementation(async () => {
      throw problem(500, "Server fell over");
    });
    renderWithProviders(<OnboardingScreen />);
    const alert = await screen.findByRole("alert");
    fireEvent.click(within(alert).getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(h.api.get.mock.calls.length).toBeGreaterThan(1));
  });

  it("AC3 continue completes ready steps and skip skips optional ones", async () => {
    h.step = "bank";
    current = onboarding({ company: { state: "done", mark: "completed", data_ready: true }, bank: { data_ready: true } });
    renderWithProviders(<OnboardingScreen />);
    fireEvent.click(await screen.findByRole("button", { name: /Continue/ }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/onboarding?step=team", { scroll: false }));
    expect(h.api.complete.mock.calls.map((c) => c[0])).toEqual(["bank"]);
    cleanup();

    // the company page completes both ready steps, but never one already marked completed
    h.step = "company";
    h.push.mockReset();
    h.api.complete.mockClear();
    current = onboarding({ company: { state: "done", mark: "completed", data_ready: true }, registrations: { state: "done", data_ready: true } });
    renderWithProviders(<OnboardingScreen />);
    fireEvent.click(await screen.findByRole("button", { name: /Continue/ }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/onboarding?step=bank", { scroll: false }));
    expect(h.api.complete.mock.calls.map((c) => c[0])).toEqual(["registrations"]);
    cleanup();

    // skip an optional pending page
    h.step = "team";
    h.push.mockReset();
    current = onboarding({ company: { state: "done", mark: "completed", data_ready: true } });
    renderWithProviders(<OnboardingScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Skip for now" }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/onboarding?step=import", { scroll: false }));
    expect(h.api.skip).toHaveBeenCalledWith("team");
    cleanup();

    // the company page has no Skip, and Continue waits for the company
    h.step = "company";
    current = onboarding();
    renderWithProviders(<OnboardingScreen />);
    expect(await screen.findByRole("button", { name: /Continue/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
  });

  it("AC3 a 409 keeps the person on the step", async () => {
    h.step = "bank";
    current = onboarding({ company: { state: "done", mark: "completed", data_ready: true }, bank: { data_ready: true } });
    h.api.complete.mockImplementation(async () => {
      throw problem(409, "Bank account isn't finished yet: add the bank account buyers pay into", { code: "onboarding_step_incomplete", details: { step: "bank", missing: ["bank"] } });
    });
    renderWithProviders(<OnboardingScreen />);
    const calls = h.api.get.mock.calls.length;
    fireEvent.click(await screen.findByRole("button", { name: /Continue/ }));
    expect(await screen.findByText(/isn't finished yet/)).toBeInTheDocument();
    expect(h.push).not.toHaveBeenCalled();
    await waitFor(() => expect(h.api.get.mock.calls.length).toBeGreaterThan(calls));
  });

  it("AC4 without settings:manage the wizard only navigates", async () => {
    h.perms = ["tenant:read"];
    h.step = "bank";
    current = onboarding({ company: { state: "done", mark: "completed", data_ready: true }, bank: { data_ready: true } });
    renderWithProviders(<OnboardingScreen />);
    const next = await screen.findByRole("button", { name: /Continue/ });
    expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
    fireEvent.click(next);
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/onboarding?step=team", { scroll: false }));
    expect(h.api.complete).not.toHaveBeenCalled();
    cleanup();

    h.step = "lanes";
    renderWithProviders(<OnboardingScreen />);
    await screen.findByText("Documents this lane needs");
    expect(screen.queryByRole("button", { name: /^(Switch on the rules|Install the rules)/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove lane 1" })).toBeDisabled();
  });

  it("AC5 lanes install the starter rules and the step turns done", async () => {
    h.step = "lanes";
    current = onboarding({ company: { state: "done", mark: "completed", data_ready: true } });
    const install = vi.spyOn(rulePacksMock, "installStarter");
    await countryPacksMock.setEnabled([]);
    const setEnabled = vi.spyOn(countryPacksMock, "setEnabled");
    renderWithProviders(<OnboardingScreen />);
    await screen.findByText(/Country packs these lanes need/);
    const calls = h.api.get.mock.calls.length;
    current = onboarding({ company: { state: "done", mark: "completed", data_ready: true }, trade_lanes: { state: "done", data_ready: true } });
    expect(screen.getByText(/aren't kept yet/)).toBeInTheDocument();
    expect(screen.getByText("Suggested by AI")).toBeInTheDocument();
    expect(screen.queryByText(/lanes saved/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^(Switch on the rules|Install the rules)/ }));
    await waitFor(() => expect(install).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(setEnabled).toHaveBeenCalled());
    expect(await screen.findByText(/^Rules installed/)).toBeInTheDocument();
    await waitFor(() => expect(h.api.get.mock.calls.length).toBeGreaterThan(calls));
    expect((await screen.findAllByText("Done")).length).toBeGreaterThan(0);
    for (const k of ["complete", "skip", "dismiss", "restore"] as const) expect(h.api[k]).not.toHaveBeenCalled();
    expect(screen.queryByText("Suggested by AI")).toBeNull();
    install.mockRestore();
    setEnabled.mockRestore();
  });

  it("AC6 ready lists the seven steps and restores the checklist", async () => {
    h.step = "ready";
    current = onboarding({ company: { state: "done", mark: "completed", data_ready: true }, bank: { state: "skipped", mark: "skipped" } }, { dismissed: true });
    renderWithProviders(<OnboardingScreen />);
    const registrations = (await screen.findAllByText("Registrations"))[0];
    const list = registrations.closest("ul") as HTMLElement;
    expect(within(list).getAllByRole("listitem")).toHaveLength(7);
    const row = registrations.closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Finish this" }));
    expect(h.push).toHaveBeenCalledWith("/onboarding?step=company", { scroll: false });

    const open = screen.getByRole("button", { name: "Open my workspace" });
    expect(open).toBeEnabled();
    fireEvent.click(open);
    expect(h.push).toHaveBeenLastCalledWith("/");
    for (const k of ["complete", "skip"] as const) expect(h.api[k]).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Show the getting-started checklist on Home" }));
    await waitFor(() => expect(h.api.restore).toHaveBeenCalledTimes(1));
  });

  it("AC6 Open my workspace waits for the company", async () => {
    h.step = "ready";
    renderWithProviders(<OnboardingScreen />);
    expect(await screen.findByRole("button", { name: "Open my workspace" })).toBeDisabled();
    expect(screen.getByText("Your company details are needed before you can issue documents.")).toBeInTheDocument();
  });
});
