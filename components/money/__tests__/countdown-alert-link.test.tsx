// #488 The alert link: /payments/realisation/countdown?declaration_id=<id> opens that bill's drawer, fetched by id. Mock adapter.
import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { cautionRiskAlerts, proceedsMock, resetBankConfirmations } from "@/lib/api/proceeds/mock";
import { dayKey } from "@/lib/dates";
import { setCurrentDemo } from "@/lib/auth/demo";
import { CountdownScreen } from "../proceeds/countdown-screen";

// The URL is real state here: router.replace changes what useSearchParams returns and re-renders.
let search = new URLSearchParams();
const listeners = new Set<() => void>();
const setSearch = (next: URLSearchParams) => {
  search = next;
  listeners.forEach((l) => l());
};
const push = vi.fn();
const replace = vi.fn((url: string) => {
  window.history.replaceState(null, "", url);
  setSearch(new URLSearchParams(url.split("?")[1] ?? ""));
});
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePathname: () => "/payments/realisation/countdown",
    useRouter: () => ({ push, replace, prefetch: vi.fn() }),
    useSearchParams: () => useSyncExternalStore((cb) => (listeners.add(cb), () => void listeners.delete(cb)), () => search, () => search),
  };
});
// jsdom has no layout width: show every column.
vi.mock("../shared", async (orig) => ({ ...(await orig<typeof import("../shared")>()), useFittedColumns: <T,>(columns: T[]) => columns }));

beforeEach(() => {
  setSearch(new URLSearchParams());
  window.history.replaceState(null, "", "/payments/realisation/countdown");
  push.mockClear();
  replace.mockClear();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetAllMoneyMocks();
  resetBankConfirmations();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

const OPEN_BILL = "00000000-0000-4000-8061-000000000001"; // 4410275, open in our books
const CLOSED_BILL = "00000000-0000-4000-8061-000000000006"; // 4409800, closed in our books

const BILL_4410981 = "00000000-0000-4000-8061-000000000004";

describe("deep link", () => {
  it("ac5_deep_link_opens_drawer", async () => {
    // The row is not on the loaded page at all: the drawer reads the bill by its id.
    const real = proceedsMock.exportProceeds;
    vi.spyOn(proceedsMock, "exportProceeds").mockImplementation(async (q) => ({ ...(await real(q)), items: [], totals: [] }));
    const detail = vi.spyOn(proceedsMock, "exportProceedsDetail");
    setSearch(new URLSearchParams(`declaration_id=${BILL_4410981}`));
    renderWithProviders(<CountdownScreen />);
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("Due date from the invoice date")).toBeTruthy();
    expect(detail).toHaveBeenCalledWith(BILL_4410981);
    // Closing removes the parameter.
    await userEvent.click(within(drawer).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace).toHaveBeenLastCalledWith("/payments/realisation/countdown", { scroll: false });
  });

  it("ac5_unknown_id", async () => {
    setSearch(new URLSearchParams("declaration_id=00000000-0000-4000-8061-000000000099"));
    renderWithProviders(<CountdownScreen />);
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("This record is no longer available.")).toBeTruthy();
    // The list behind it still works.
    expect((await screen.findAllByText("4410275")).length).toBeGreaterThan(0);
  });
});

describe("caution-risk alert", () => {
  it("ac6_alert_fixture_link_opens_countdown_drawer: the caution-risk alert's link opens the countdown on that bill (the feed render follows FE #244)", async () => {
    const alerts = cautionRiskAlerts();
    expect(alerts.map((a) => a.severity)).toEqual(["critical", "warning"]);
    for (const a of alerts) {
      expect(a.kind).toBe("proceeds_caution_risk");
      expect(a.title).toMatch(/^Proceeds of shipping bill \d+: /);
      expect(a.message).toMatch(/not yet realised$/);
      expect(a.actions[0].href).toBe(a.subject.href);
      expect(new URL(a.subject.href, "http://x").pathname).toBe("/payments/realisation/countdown");
    }
    // Following the first alert's link opens that bill's drawer.
    const link = new URL(alerts[0].subject.href, "http://x");
    setSearch(link.searchParams);
    renderWithProviders(<CountdownScreen />);
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("Shipping bill 4410275 details")).toBeTruthy();
  });
});
