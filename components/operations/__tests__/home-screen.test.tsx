import { cleanup, configure, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { mockSession, resetOperationsMock } from "@/lib/api/operations";
import { I18nProvider } from "@/lib/i18n/provider";
import { enMessages } from "@/lib/i18n/messages";
import frShipments from "@/messages/fr/shipments.json";
import { HomeScreen } from "../home-screen";

const perms = vi.hoisted(() => ({ granted: new Set<string>() }));
vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermission: (p: string | readonly string[]) => (Array.isArray(p) ? p.every((x) => perms.granted.has(x)) : perms.granted.has(p as string)) };
});
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
}));

afterEach(() => {
  cleanup();
  mockSession.reset();
});
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 8_000 });

beforeEach(() => resetOperationsMock());

describe("HomeScreen (HOM-01)", () => {
  it("someone who can create shipments gets New shipment, Import and the tasks tile's New task", async () => {
    perms.granted = new Set(["trade:read", "trade:write", "finance:read"]);
    renderWithProviders(<HomeScreen />);
    expect(await screen.findByRole("link", { name: "New shipment" })).toHaveAttribute("href", "/shipments?new=1");
    expect(screen.getByRole("link", { name: "Import from Excel" })).toHaveAttribute("href", "/settings/data/import?kind=open_shipments&return=/");
    const tile = (await screen.findByRole("heading", { name: "My tasks due" })).closest("section") as HTMLElement;
    expect(await within(tile).findByRole("link", { name: "New task" })).toHaveAttribute("href", "/tasks?new=1");
  });

  it("a read-only role sees the day but no create actions and no complete boxes", async () => {
    perms.granted = new Set(["trade:read"]);
    renderWithProviders(<HomeScreen />);
    await screen.findByRole("heading", { name: "At risk" });
    expect(screen.queryByRole("link", { name: "New shipment" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Import from Excel" })).toBeNull();
    const tile = (await screen.findByRole("heading", { name: "My tasks due" })).closest("section") as HTMLElement;
    expect(within(tile).queryByRole("link", { name: "New task" })).toBeNull();
    for (const box of within(tile).queryAllByRole("checkbox")) expect(box).toBeDisabled();
  });
});

// #425: the loading skeletons and the loaded tiles share one minimum height, so the dashboard does not shift when data arrives.
describe("HomeScreen layout stability (#425)", () => {
  const minH = (el: Element | null) => /min-h-tile-\w+/.exec(el?.className ?? "")?.[0];

  it("each loading skeleton has the same min height as the tile that replaces it", async () => {
    perms.granted = new Set(["trade:read", "trade:write", "finance:read"]);
    const { container } = renderWithProviders(<HomeScreen />);
    const skeletons = Array.from(container.querySelectorAll('[aria-hidden="true"].rounded-card')).filter((el) => minH(el));
    const loading = skeletons.map(minH);
    // Getting-started slot + three hero + at-risk + phases (+ AI tile when on): every one reserves its final height.
    expect(loading).toContain("min-h-tile-panel");
    expect(loading.filter((m) => m === "min-h-tile-hero")).toHaveLength(3);
    expect(loading).toContain("min-h-tile-risk");
    expect(loading).toContain("min-h-tile-lower");
    await screen.findByRole("heading", { name: "At risk" });
    const tile = (name: string) => minH(screen.getByRole("heading", { name }).closest("section"));
    expect(tile("Next hard cut-off")).toBe("min-h-tile-hero");
    expect(tile("Documents ready to ship")).toBe("min-h-tile-hero");
    expect(tile("Money in motion")).toBe("min-h-tile-hero");
    expect(tile("At risk")).toBe("min-h-tile-risk");
    expect(tile("My tasks due")).toBe("min-h-tile-risk");
    expect(tile("Recent activity")).toBe("min-h-tile-lower");
    expect(minH(document.querySelector('[data-screen="ONB-08"]'))).toBe("min-h-tile-panel");
  });

  it("the phone skeletons use the loaded tiles' order classes", () => {
    perms.granted = new Set(["trade:read"]);
    const { container } = renderWithProviders(<HomeScreen />);
    const orders = Array.from(container.querySelectorAll('[aria-hidden="true"].rounded-card')).map((el) => /max-md:order-\d/.exec(el.className)?.[0]);
    expect(orders).toEqual(expect.arrayContaining(["max-md:order-2", "max-md:order-4", "max-md:order-5"]));
  });
});

it("DASH-002 links to active shipment filters understood by the list", async () => {
  perms.granted = new Set(["trade:read", "finance:read"]);
  const { container } = renderWithProviders(<HomeScreen />);
  await screen.findByRole("heading", { name: "At risk" });
  const links = Array.from(container.querySelectorAll("a"), a => a.getAttribute("href"));
  expect(links).toContain("/shipments?f=risk:in:blocking,watch&f=status:in:open,on_hold");
  expect(links).toContain("/shipments?f=phase:in:in_transit&f=status:in:open,on_hold");
});

it("localises shipment phases and cut-offs even when the summary supplies English labels", async () => {
  perms.granted = new Set(["trade:read"]);
  renderWithProviders(
    <I18nProvider locale="fr" messages={{ ...enMessages, shipments: frShipments }}>
      <HomeScreen />
    </I18nProvider>,
  );
  const phase = await screen.findByText(frShipments.phase.planning);
  expect(phase.closest("a")).toHaveAttribute("href", "/shipments?f=phase:in:planning&f=status:in:open,on_hold");
  expect(await screen.findByText(frShipments.cutoff.si)).toBeVisible();
});
