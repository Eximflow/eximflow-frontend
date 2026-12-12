import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import type { GovernmentOwed } from "@/lib/api/government-owed";
import { governmentOwedFixture } from "@/lib/api/government-owed/fixtures";
import { registerGovernmentOwedMockOps } from "@/lib/api/government-owed/mock";
import { problem } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { MoneyAtRiskViews, ViewSwitch } from "../view-switch";
import { GovernmentOwedScreen } from "../government-owed-screen";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/money-at-risk",
}));

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 6_000 });

const listed: (readonly string[])[] = [];
let answer: (groups: readonly string[]) => GovernmentOwed | Promise<GovernmentOwed> = (g) => fixture(g);
const ago = () => new Date(Date.now() - 3 * 3_600_000).toISOString();
const fixture = (g: readonly string[]) => governmentOwedFixture(g, ago());
const rows = () => [...document.querySelectorAll("[data-gov-row]")] as HTMLElement[];

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  nav.params = new URLSearchParams("view=government");
  nav.replace.mockReset();
  listed.length = 0;
  answer = (g) => fixture(g);
  defineMockOp("owed_by_government", ({ query }) => {
    listed.push(query?.group ?? []);
    return answer(query?.group ?? []);
  });
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  registerGovernmentOwedMockOps();
});

describe("GovernmentOwedScreen", () => {
  it("ac1_totals_groups_and_items", async () => {
    renderWithProviders(<GovernmentOwedScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    expect(listed[0]).toEqual([]);
    const d = governmentOwedFixture();
    expect(screen.getByRole("heading", { name: "Owed by the government", level: 1 })).toBeInTheDocument();
    expect(document.querySelector("[data-as-of]")!.textContent).toMatch(/^As of \d{1,2} \w+ \d{4}$/);
    // Totals per currency (never added), no base because AED has no rate, and the server's count.
    const totals = document.querySelector('[data-block="totals"]') as HTMLElement;
    expect(within(totals).getByText("Total owed")).toBeInTheDocument();
    expect(within(totals).getByText("INR 4,09,700.00")).toBeInTheDocument();
    expect(within(totals).getByText("USD 2,000.00")).toBeInTheDocument();
    expect(within(totals).getByText("AED 5,400.00")).toBeInTheDocument();
    expect(within(totals).getByText("Not converted: no rate for AED")).toBeInTheDocument();
    expect(totals.querySelector("[data-count]")!.textContent).toBe("7 items");
    // Rates used footer and the missing rate.
    expect(screen.getByText(/USD 84\.100000 \(as of/)).toBeInTheDocument();
    expect(screen.getByRole("note").textContent).toBe("No listed rate for AED: those amounts are not converted.");
    // One chip per group in the server's order, plus "All", each with count, total and oldest days.
    const tabs = document.querySelector("[data-group-tabs]") as HTMLElement;
    expect([...tabs.querySelectorAll("[data-group-tab]")].map((n) => n.getAttribute("data-group-tab"))).toEqual(d.groups.map((g) => g.group));
    expect(within(tabs).getAllByRole("button")).toHaveLength(d.groups.length + 1);
    for (const g of d.groups) {
      const chip = tabs.querySelector(`[data-group-tab="${g.group}"]`) as HTMLElement;
      expect(chip.textContent).toContain(g.label);
      expect(chip.querySelector("[data-oldest]")!.textContent).toBe(g.oldest_days === 0 ? "Oldest: since today" : `Oldest: ${g.oldest_days} days`);
    }
    expect((tabs.querySelector('[data-group-tab="DRAWBACK"]') as HTMLElement).textContent).toContain("INR 2,12,000.00");
    expect((tabs.querySelector('[data-group-tab="SCRIPS"]') as HTMLElement).textContent).toContain("Oldest: 719 days");
    // Items in the server's order.
    expect(rows().map((r) => r.getAttribute("data-gov-row"))).toEqual(d.items.map((i) => i.key));
    expect(document.body.textContent).not.toMatch(/agent/i);
  });

  it("ac2_group_filter_and_view_switch", async () => {
    const view = renderWithProviders(<GovernmentOwedScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    const tab = (g: string) => document.querySelector(`[data-group-tab="${g}"]`) as HTMLElement;
    fireEvent.click(tab("SCRIPS"));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?view=government&group=SCRIPS", { scroll: false });

    // The URL now says so: the query carries it and only those items show; the chips keep every group's own count.
    nav.params = new URLSearchParams("view=government&group=SCRIPS&group=DRAWBACK");
    view.rerender(<GovernmentOwedScreen />);
    await waitFor(() => expect(listed.at(-1)).toEqual(["SCRIPS", "DRAWBACK"]));
    await waitFor(() => expect(rows().map((r) => r.getAttribute("data-group")).sort()).toEqual(["DRAWBACK", "DRAWBACK", "SCRIPS"]));
    expect(tab("SCRIPS")).toHaveAttribute("aria-pressed", "true");
    expect(tab("RODTEP")).toHaveAttribute("aria-pressed", "false");
    expect(tab("ROSCTL").textContent).toContain("2");
    expect(within(document.querySelector('[data-block="totals"]') as HTMLElement).getByText("Total for the selected groups")).toBeInTheDocument();
    // Selecting another adds it; unselecting removes it; "All" clears the filter.
    fireEvent.click(tab("RODTEP"));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?view=government&group=SCRIPS&group=DRAWBACK&group=RODTEP", { scroll: false });
    fireEvent.click(tab("DRAWBACK"));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?view=government&group=SCRIPS", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?view=government", { scroll: false });
    nav.params = new URLSearchParams("view=government");
    view.rerender(<GovernmentOwedScreen />);
    await waitFor(() => expect(rows()).toHaveLength(7));

    // The switch sets and clears `view`, dropping the other view's filters.
    cleanup();
    nav.params = new URLSearchParams("kind=refund_held");
    renderWithProviders(<ViewSwitch />);
    expect(screen.getByRole("tab", { name: "All money at risk" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: "Owed by the government" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?view=government", { scroll: false });
    cleanup();
    nav.params = new URLSearchParams("view=government&group=SCRIPS");
    renderWithProviders(<ViewSwitch />);
    expect(screen.getByRole("tab", { name: "Owed by the government" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: "All money at risk" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk", { scroll: false });
  });

  it("ac2_group_filter_and_view_switch: the page renders #237's screen without ?view=government, and this one with it", async () => {
    nav.params = new URLSearchParams();
    renderWithProviders(<MoneyAtRiskViews />);
    expect(await screen.findByRole("heading", { name: "Money at risk", level: 1 })).toBeInTheDocument();
    expect(document.querySelector('[data-screen="HOM-04-risk"]')).not.toBeNull();
    expect(document.querySelector('[data-screen="HOM-04-government"]')).toBeNull();
    expect(listed).toHaveLength(0);
    cleanup();

    nav.params = new URLSearchParams("view=government");
    renderWithProviders(<MoneyAtRiskViews />);
    expect(await screen.findByRole("heading", { name: "Owed by the government", level: 1 })).toBeInTheDocument();
    expect(document.querySelector('[data-screen="HOM-04-government"]')).not.toBeNull();
    expect(document.querySelector('[data-screen="HOM-04-risk"]')).toBeNull();
  });

  it("ac3_row_content", async () => {
    const d = governmentOwedFixture();
    const byRef = (ref: string) => d.items.find((i) => i.subject.ref === ref)!;
    renderWithProviders(<GovernmentOwedScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    const row = (ref: string) => document.querySelector(`[data-gov-row="${byRef(ref).key}"]`) as HTMLElement;

    // USD item: group label, record link, own-currency amount, "≈ base", waiting days with the date, status, sentence, next step.
    const igst = byRef("IGST refund · SHP-26-0091");
    const p = row("IGST refund · SHP-26-0091");
    expect(within(p).getByText("IGST refund")).toBeInTheDocument();
    expect(within(p).getByRole("link", { name: igst.subject.ref! })).toHaveAttribute("href", igst.subject.href);
    expect(within(p).getByText("USD 2,000.00")).toBeInTheDocument();
    expect(p.querySelector("[data-base]")!.textContent).toBe("≈ INR 1,68,200.00");
    expect(within(p).getByText("Waiting 90 days")).toBeInTheDocument();
    expect(p.querySelector("[data-waiting]")).toHaveAttribute("title", expect.stringMatching(/^\d{1,2} \w+ \d{4}$/));
    expect(p.querySelector("[data-since]")!.textContent).toMatch(/^Since \d{1,2} \w+ \d{4}$/);
    expect(within(p).getByText("Status: Claimed")).toBeInTheDocument();
    expect(within(p).getByText(igst.explanation)).toBeInTheDocument();
    expect(within(p).getByText("Next step: Follow up the refund")).toBeInTheDocument();
    expect(p.querySelector("[data-due]")).toBeNull();

    // INR item in an INR workspace: no "≈", no "Not converted". No rate: "Not converted". Waiting 0: since today.
    const inr = row("RODTEP-0092");
    expect(inr.querySelector("[data-base]")).toBeNull();
    expect(inr.querySelector("[data-not-converted]")).toBeNull();
    expect(within(row("ROSCTL-0007")).getByText("Not converted")).toBeInTheDocument();
    expect(row("ROSCTL-0007").querySelector("[data-base]")).toBeNull();
    expect(within(row("ROSCTL-0009")).getByText("Waiting since today")).toBeInTheDocument();
    // days_left set: #237's due text; the scrip is the oldest item.
    expect(within(row("DBK-0044")).getByText("In 12 days")).toBeInTheDocument();
    expect(within(row("RODTEP-SCRIP-0042")).getByText("In 9 days")).toBeInTheDocument();
    expect(within(row("RODTEP-SCRIP-0042")).getByText("Unused duty-credit scrips")).toBeInTheDocument();
    expect(rows()[0]).toBe(row("RODTEP-SCRIP-0042"));
    expect(document.querySelector("[data-truncated]")).toBeNull();
    // Read-only: nothing to press in a row.
    expect(within(rows()[0]).queryAllByRole("button")).toHaveLength(0);
  });

  it("ac3_row_content: truncated says how many are shown; a ref-less record still has a link", async () => {
    answer = (g) => {
      const d = fixture(g);
      return { ...d, truncated: true, items: d.items.map((i, n) => (n === 0 ? { ...i, subject: { ...i.subject, ref: null } } : i)) };
    };
    renderWithProviders(<GovernmentOwedScreen />);
    expect(await screen.findByText("Showing the 7 oldest items")).toBeInTheDocument();
    expect(within(rows()[0]).getByRole("link", { name: "Open record" })).toBeInTheDocument();
  });

  it("ac5_states", async () => {
    // Loading skeleton.
    answer = () => new Promise<GovernmentOwed>(() => {});
    const loading = renderWithProviders(<GovernmentOwedScreen />);
    expect(await screen.findByRole("status", { name: "Loading what the government owes" })).toHaveAttribute("aria-busy", "true");
    loading.unmount();
    cleanup();

    // Nothing owed, no filter.
    answer = (g) => ({ ...fixture(g), items: [], groups: [], count: 0, oldest: null, total: { amounts: [], base: "0", missing_rates: [] } });
    const empty = renderWithProviders(<GovernmentOwedScreen />);
    expect(await screen.findByText("Nothing owed by the government right now", { selector: "div" })).toBeInTheDocument();
    expect(screen.getByText(/^Last checked 3 hr ago\.$/)).toBeInTheDocument();
    empty.unmount();
    cleanup();

    // Filtered empty (an unknown group in the URL): "Nothing in this group" with a way back.
    answer = (g) => fixture(g);
    nav.params = new URLSearchParams("view=government&group=NOPE");
    const none = renderWithProviders(<GovernmentOwedScreen />);
    expect(await screen.findByText("Nothing in this group")).toBeInTheDocument();
    // The totals box never claims the government owes nothing while other groups are still owed.
    const filteredTotals = document.querySelector('[data-block="totals"]') as HTMLElement;
    expect(within(filteredTotals).getByText("—")).toBeInTheDocument();
    expect(within(filteredTotals).queryByText("Nothing owed by the government right now")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all groups" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?view=government", { scroll: false });
    none.unmount();
    cleanup();

    // Error: panel and a working Retry.
    nav.params = new URLSearchParams("view=government");
    let fail = true;
    answer = (g) => {
      if (fail) throw problem(500, "The server had a problem.");
      return fixture(g);
    };
    renderWithProviders(<GovernmentOwedScreen />);
    expect(await screen.findByText("This didn't load")).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByRole("heading", { name: "Rates used" });
    cleanup();

    // A 403 from the server: NoAccess for finance:read.
    answer = () => {
      throw problem(403, "Your role can't do that.", { code: "permission_denied", details: { permission: "finance:read" } });
    };
    renderWithProviders(<GovernmentOwedScreen />);
    expect(await screen.findByText("You don't have access to this")).toBeInTheDocument();
    cleanup();

    // No finance:read: NoAccess, and the list is never asked for.
    setCurrentDemo("demo_sales");
    answer = (g) => fixture(g);
    const before = listed.length;
    renderWithProviders(<GovernmentOwedScreen />);
    expect(await screen.findByText("You don't have access to this")).toBeInTheDocument();
    expect(screen.getByRole("alert").textContent).toMatch(/finance|money/i);
    expect(listed.length).toBe(before);
  });
});
