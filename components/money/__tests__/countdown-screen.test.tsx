import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { proceedsMock } from "@/lib/api/proceeds/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { CountdownScreen } from "../proceeds/countdown-screen";

// #353 Countdown (RLS-01): open shipping bills with chain, days left and risk band, on the mock adapter.

let search = new URLSearchParams();
const push = vi.fn();
const replace = vi.fn((url: string) => window.history.replaceState(null, "", url));
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/realisation/countdown",
  useRouter: () => ({ push, replace, prefetch: vi.fn() }),
  useSearchParams: () => search,
}));
// jsdom has no layout width: show every column.
vi.mock("../shared", async (orig) => ({ ...(await orig<typeof import("../shared")>()), useFittedColumns: <T,>(columns: T[]) => columns }));

beforeEach(() => {
  search = new URLSearchParams();
  window.history.replaceState(null, "", "/payments/realisation/countdown");
  push.mockClear();
  replace.mockClear();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetAllMoneyMocks();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

const billNumbers = () => screen.getAllByText(/^44\d{5}$/).map((e) => e.textContent);

async function openBill(number: string) {
  const cell = (await screen.findAllByText(number))[0];
  await userEvent.click(cell);
  return screen.findByRole("dialog");
}

describe("ac1 list", () => {
  it("renders rows and band totals", async () => {
    renderWithProviders(<CountdownScreen />);
    await screen.findAllByText("4410275");
    // The server's order (days left, soonest first, no due date last).
    expect([...new Set(billNumbers())]).toEqual(["4408800", "4410275", "4410390", "4410560", "4410981", "4411002"]);
    expect(screen.getAllByText("276 days overdue").length).toBeGreaterThan(0);
    expect(screen.getAllByText("9 days left").length).toBeGreaterThan(0);
    // The band chips show the server's counts and outstanding per currency.
    const group = screen.getByRole("group", { name: "Filter by risk band" });
    const overdue = within(group).getByRole("button", { name: /^Overdue/ });
    expect(overdue.textContent).toMatch(/Overdue\s*2/);
    expect(within(group).getByRole("button", { name: /^Caution-list risk/ }).textContent).toMatch(/1/);
    expect(within(group).getByRole("button", { name: /^No due date yet/ }).textContent).toMatch(/0|1/);
    expect(screen.getAllByText("No due date yet").length).toBeGreaterThan(0);
    // The bank-code header uses the pack's own label.
    expect(screen.getAllByText("AD code").length).toBeGreaterThan(0);
  });

  it("band chips filter through the URL", async () => {
    const spy = vi.spyOn(proceedsMock, "exportProceeds");
    renderWithProviders(<CountdownScreen />);
    const group = await screen.findByRole("group", { name: "Filter by risk band" });
    await userEvent.click(within(group).getByRole("button", { name: /^Overdue/ }));
    expect(replace).toHaveBeenLastCalledWith("/payments/realisation/countdown?band=overdue", { scroll: false });
    await userEvent.click(within(group).getByRole("button", { name: /^Caution-list risk/ }));
    expect(replace).toHaveBeenLastCalledWith("/payments/realisation/countdown?band=overdue&band=caution", { scroll: false });
    cleanup();
    // The URL drives the query: both bands are sent, and only those rows show.
    search = new URLSearchParams("band=overdue&band=caution");
    renderWithProviders(<CountdownScreen />);
    await waitFor(() => expect(spy.mock.calls.some(([q]) => JSON.stringify(q?.band) === JSON.stringify(["overdue", "caution"]))).toBe(true));
    await waitFor(() => expect([...new Set(billNumbers())]).toEqual(["4408800", "4410275", "4410390"]));
    expect(within(screen.getByRole("group", { name: "Filter by risk band" })).getByRole("button", { name: /^Overdue/ }).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("ac2 chain and detail", () => {
  it("drawer shows the chain with linked records", async () => {
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410981");
    expect(within(drawer).getByText("Due date from the invoice date")).toBeTruthy();
    const steps = within(drawer).getByRole("region", { name: "Chain" });
    expect(within(steps).getByText("Payment received")).toBeTruthy();
    // The missing step is highlighted.
    const missing = steps.querySelector("[data-missing]")!;
    expect(missing.getAttribute("data-step")).toBe("bank_advice");
    expect(within(steps).getAllByText("Done").length).toBeGreaterThan(0);
    const invoice = within(drawer).getByRole("link", { name: /^INV-/ });
    expect(invoice.getAttribute("href")).toMatch(/^\/payments\/invoices\//);
    expect(within(drawer).getByRole("link", { name: "IRM0026118871" }).getAttribute("href")).toMatch(/^\/payments\/realisation\/irm\?id=/);
    expect(within(drawer).getByRole("link", { name: "Realisation record" }).getAttribute("href")).toMatch(/^\/payments\/realisation\?invoice_id=/);
    expect(within(drawer).getByRole("link", { name: /^Open Shipping bill/ }).getAttribute("href")).toMatch(/^\/customs\?id=/);
    // A "get the bank's advice" row only hints; it has no send action.
    expect(within(drawer).getByRole("link", { name: /^Map the .* to this Shipping bill/ }).getAttribute("href")).toBe("/payments/realisation/irm?new=1");
  });
});

describe("ac3 drafts", () => {
  it("draft extension prefills and creates", async () => {
    const create = vi.spyOn(proceedsMock, "createRequest");
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410275");
    await userEvent.click(within(drawer).getByRole("button", { name: "Draft extension" }));
    const dialog = await screen.findByRole("dialog", { name: "Request extension or write-off" });
    const reason = within(dialog).getByLabelText(/^Reason/) as HTMLTextAreaElement;
    await waitFor(() => expect(reason.value).toMatch(/shipping bill 4410275/));
    await userEvent.click(within(dialog).getByRole("button", { name: "Draft the letter" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({ kind: "extension", reason: expect.stringMatching(/4410275/) });
    expect(create.mock.calls[0][0].requested_date).toBeTruthy();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(push.mock.calls[0][0]).toMatch(/^\/payments\/realisation\/requests\?id=.+/);
  });

  it("live request replaces the draft button", async () => {
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410390");
    const link = within(drawer).getByRole("link", { name: "Open request RRQ-2026-000" });
    expect(link.getAttribute("href")).toMatch(/^\/payments\/realisation\/requests\?id=/);
    expect(within(drawer).queryByRole("button", { name: "Draft extension" })).toBeNull();
    // Another kind has no live request: still offered.
    expect(within(drawer).getByRole("button", { name: "Draft write-off" })).toBeTruthy();
  });

  it("read-only member sees no draft actions", async () => {
    setCurrentDemo("demo_admin");
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410275");
    expect(within(drawer).queryByRole("button", { name: /^Draft/ })).toBeNull();
  });
});

describe("ac4 states", () => {
  it("empty, error, untracked and no-access states", async () => {
    const real = proceedsMock.exportProceeds;
    const page = async (over: object) => ({ ...(await real({})), ...over });
    // Empty: every bill is realised.
    vi.spyOn(proceedsMock, "exportProceeds").mockImplementation(async () => page({ items: [], totals: [] }));
    const first = renderWithProviders(<CountdownScreen />);
    expect(await screen.findByText("No open shipping bills")).toBeTruthy();
    expect(screen.getByText("Every bill is realised.")).toBeTruthy();
    first.unmount();
    // Error with retry.
    vi.spyOn(proceedsMock, "exportProceeds").mockRejectedValue(mockError(500, "boom"));
    const second = renderWithProviders(<CountdownScreen />);
    expect(await screen.findByRole("button", { name: /retry|try again/i })).toBeTruthy();
    second.unmount();
    // Not tracked: the register's own empty state.
    vi.spyOn(proceedsMock, "exportProceeds").mockImplementation(async () => page({ tracked: false, items: [] }));
    const third = renderWithProviders(<CountdownScreen />);
    expect(await screen.findByText("Not tracked for your country")).toBeTruthy();
    third.unmount();
    // No finance:read.
    setCurrentDemo("demo_sales");
    renderWithProviders(<CountdownScreen />);
    expect(await screen.findByText(/don't have access|no access|can't view|permission/i)).toBeTruthy();
  });

  it("shows the truncated and the caution-rule callouts", async () => {
    const real = proceedsMock.exportProceeds;
    vi.spyOn(proceedsMock, "exportProceeds").mockImplementation(async (q) => {
      const p = await real(q);
      return { ...p, truncated: true, caution_rule: { ...p.caution_rule!, after_days_overdue: null, verified: false } };
    });
    renderWithProviders(<CountdownScreen />);
    expect(await screen.findByText("Showing the 2,000 oldest open shipping bills")).toBeTruthy();
    expect(screen.getByText(/has no confirmed caution-list threshold yet, so overdue bills show as overdue/)).toBeTruthy();
    expect(screen.getByText(/Not yet confirmed by an expert/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Rule source/ }).getAttribute("href")).toMatch(/^https:/);
  });

  it("never says agent", async () => {
    const { container } = renderWithProviders(<CountdownScreen />);
    await screen.findAllByText("4410275");
    expect(container.textContent).not.toMatch(/\bagent/i);
  });
});
