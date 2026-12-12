import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import type { MoneyAtRisk, MoneyAtRiskKind } from "@/lib/api/money-at-risk";
import { moneyAtRiskFixture } from "@/lib/api/money-at-risk/fixtures";
import { moneyAtRiskKeys } from "@/lib/api/money-at-risk/keys";
import { registerMoneyAtRiskMockOps, resetMoneyAtRiskMock } from "@/lib/api/money-at-risk/mock";
import { problem } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { MoneyAtRiskScreen } from "../money-at-risk-screen";
import { RiskRow } from "../risk-row";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/money-at-risk",
}));

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 6_000 });

const listed: (readonly MoneyAtRiskKind[])[] = [];
const refreshed: (readonly MoneyAtRiskKind[])[] = [];
let listAnswer: (kinds: readonly MoneyAtRiskKind[]) => MoneyAtRisk | Promise<MoneyAtRisk> = (k) => moneyAtRiskFixture(k);

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  nav.params = new URLSearchParams();
  nav.replace.mockReset();
  listed.length = 0;
  refreshed.length = 0;
  listAnswer = (k) => fixture(k);
  defineMockOp("money_at_risk", ({ query }) => {
    listed.push(query?.kind ?? []);
    return listAnswer(query?.kind ?? []);
  });
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  resetMoneyAtRiskMock();
  registerMoneyAtRiskMockOps();
});

const ago = () => new Date(Date.now() - 3 * 3_600_000).toISOString();
const fixture = (k: readonly MoneyAtRiskKind[]) => moneyAtRiskFixture(k, ago());
const rows = () => [...document.querySelectorAll("[data-risk-row]")] as HTMLElement[];

describe("MoneyAtRiskScreen", () => {
  it("ac1_totals_kinds_and_items", async () => {
    renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    // The list op was called with no kinds.
    expect(listed[0]).toEqual([]);
    const d = moneyAtRiskFixture();
    // Totals: per currency, never added; the base is missing because AED has no rate.
    const totals = document.querySelector('[data-block="totals"]') as HTMLElement;
    expect(within(totals).getByText("INR 4,69,500.00")).toBeInTheDocument();
    expect(within(totals).getByText("USD 52,400.00")).toBeInTheDocument();
    expect(within(totals).getByText("AED 3,400.00")).toBeInTheDocument();
    expect(within(totals).getByText("Not converted: no rate for AED")).toBeInTheDocument();
    // Recovered since the fiscal year start.
    expect(within(totals).getByText(/^Recovered since 1 Apr \d{4}$/)).toBeInTheDocument();
    expect(totals.querySelector("[data-recovered]")!.textContent).toBe("INR 50,000.00");
    expect(document.querySelector("[data-as-of]")!.textContent).toMatch(/^As of \d{1,2} \w{3} \d{4}$/);
    expect(totals.querySelector("[data-count]")!.textContent).toBe("9 items");
    // Rates used footer and the missing rate.
    expect(screen.getByText(/USD 84\.100000 \(as of/)).toBeInTheDocument();
    expect(screen.getByRole("note").textContent).toBe("No listed rate for AED, EUR: those amounts are not converted.");
    // Eleven kind chips plus "All", each with its count and total from the server.
    const tabs = document.querySelector("[data-kind-tabs]") as HTMLElement;
    expect(within(tabs).getAllByRole("button")).toHaveLength(12);
    for (const k of d.kinds) {
      const chip = tabs.querySelector(`[data-kind-tab="${k.kind}"]`) as HTMLElement;
      expect(chip.textContent).toContain(k.label);
    }
    expect((tabs.querySelector('[data-kind-tab="proceeds_deadline"]') as HTMLElement).textContent).toContain("USD 40,000.00");
    // Items in the server's order.
    expect(rows().map((r) => r.getAttribute("data-risk-row"))).toEqual(d.items.map((i) => i.key));
    expect(screen.getByRole("heading", { name: "Money at risk", level: 1 })).toBeInTheDocument();
  });

  it("ac2_caution_kind: its chip says already counted above, its lines link to the countdown, the totals leave it out", async () => {
    renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    const chip = document.querySelector('[data-kind-tab="proceeds_caution_risk"]') as HTMLElement;
    expect(chip.textContent).toContain("Proceeds near the regulator's limit");
    expect(chip.querySelector("[data-counted-above]")!.textContent).toBe("Already counted above");
    expect(chip.textContent).not.toContain("USD");
    // Other chips still show their total.
    expect((document.querySelector('[data-kind-tab="proceeds_deadline"]') as HTMLElement).querySelector("[data-counted-above]")).toBeNull();
    // One line per currency, keys ending in the currency; the action opens the countdown for the declaration.
    const lines = moneyAtRiskFixture().items.filter((i) => i.kind === "proceeds_caution_risk");
    expect(lines.map((l) => l.key.split(":").at(-1)).sort()).toEqual(["EUR", "USD"]);
    for (const l of lines) {
      const r = document.querySelector(`[data-risk-row="${l.key}"]`) as HTMLElement;
      expect(within(r).getByRole("link", { name: "Open the countdown" })).toHaveAttribute("href", `/payments/realisation/countdown?declaration_id=${l.subject.id}`);
    }
    // The grand total and the count do not include the caution amounts.
    const totals = document.querySelector('[data-block="totals"]') as HTMLElement;
    expect(within(totals).getByText("USD 52,400.00")).toBeInTheDocument();
    expect(within(totals).queryByText(/EUR/)).toBeNull();
  });

  it("ac2_caution_only: with only the caution kind picked the total says already counted above, never nothing at risk or 0 items", async () => {
    nav.params = new URLSearchParams("kind=proceeds_caution_risk");
    renderWithProviders(<MoneyAtRiskScreen />);
    await waitFor(() => expect(rows()).toHaveLength(2));
    const totals = document.querySelector('[data-block="totals"]') as HTMLElement;
    expect(totals.querySelector("[data-counted-above]")!.textContent).toBe("Already counted above");
    expect(within(totals).queryByText("Nothing at risk right now")).toBeNull();
    expect(totals.querySelector("[data-count]")!.textContent).toBe("2 items");
  });

  it("ac2_kind_filter", async () => {
    const view = renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    const tab = (k: string) => document.querySelector(`[data-kind-tab="${k}"]`) as HTMLElement;
    fireEvent.click(tab("scrip_expiring"));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?kind=scrip_expiring", { scroll: false });

    // The URL now says so: the query carries it and only those items show.
    nav.params = new URLSearchParams("kind=scrip_expiring&kind=refund_held");
    view.rerender(<MoneyAtRiskScreen />);
    await waitFor(() => expect(listed.at(-1)).toEqual(["scrip_expiring", "refund_held"]));
    await waitFor(() => expect(rows().map((r) => r.getAttribute("data-kind")).sort()).toEqual(["refund_held", "scrip_expiring"]));
    expect(tab("scrip_expiring")).toHaveAttribute("aria-pressed", "true");
    expect(tab("proceeds_deadline")).toHaveAttribute("aria-pressed", "false");
    // Selecting a third adds it; unselecting one removes it.
    fireEvent.click(tab("ebrc_missing"));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?kind=scrip_expiring&kind=ebrc_missing&kind=refund_held", { scroll: false });
    fireEvent.click(tab("refund_held"));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?kind=scrip_expiring", { scroll: false });
    // "All" clears the filter.
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk", { scroll: false });
    nav.params = new URLSearchParams();
    view.rerender(<MoneyAtRiskScreen />);
    await waitFor(() => expect(rows()).toHaveLength(11));
  });

  it("ac3_row_content", async () => {
    const d = moneyAtRiskFixture();
    const byKind = (k: string) => d.items.find((i) => i.kind === k)!;
    renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    const row = (k: string) => document.querySelector(`[data-risk-row][data-kind="${k}"]`) as HTMLElement;

    // Overdue USD item: kind label, record link, own-currency amount, "≈ base", days, sentence, next step, first flagged.
    const p = row("proceeds_deadline");
    const line = byKind("proceeds_deadline");
    expect(within(p).getByText("Proceeds deadline")).toBeInTheDocument();
    expect(within(p).getByRole("link", { name: "INV-26-0141" })).toHaveAttribute("href", line.subject.href);
    expect(within(p).getByText("USD 40,000.00")).toBeInTheDocument();
    expect(p.querySelector("[data-base]")!.textContent).toBe("≈ INR 33,64,000.00");
    expect(within(p).getByText("9 days overdue")).toBeInTheDocument();
    expect(within(p).getByText(line.explanation)).toBeInTheDocument();
    expect(within(p).getByText("Next step: Ask the bank for an extension")).toBeInTheDocument();
    expect(within(p).getByText(/^First flagged \d{1,2} \w{3} \d{4}$/)).toBeInTheDocument();

    // An INR item in an INR workspace shows no "≈"; no due date shows no days; due today and in N days read plainly.
    const inr = row("incentive_not_credited");
    expect(inr.querySelector("[data-base]")).toBeNull();
    expect(inr.querySelector("[data-not-converted]")).toBeNull();
    expect(inr.querySelector("[data-due]")).toBeNull();
    expect(within(row("ebrc_missing")).getByText("Due today")).toBeInTheDocument();
    expect(within(row("incentive_unclaimed")).getByText("In 12 days")).toBeInTheDocument();
    // No listed rate: "Not converted", no "≈".
    const aed = row("bank_overcharge");
    expect(within(aed).getByText("Not converted")).toBeInTheDocument();
    expect(aed.querySelector("[data-base]")).toBeNull();
    // The two newer kinds show the server's labels and next steps as sent.
    expect(within(row("refund_held")).getByText("Next step: Follow up the refund")).toBeInTheDocument();
    expect(within(aed).getByText("Next step: Ask the bank to refund the excess")).toBeInTheDocument();
    // Never "agent", never a claim that EximFlow recovered anything on its own.
    expect(document.body.textContent).not.toMatch(/agent/i);
    expect(screen.queryByText("200 largest", { exact: false })).toBeNull();
  });

  it("truncated says how many are shown of how many exist, not a fixed 200; the count is the server's, not the list's", async () => {
    listAnswer = (k) => {
      const d = fixture(k);
      // A rule hit its cap: 11 lines listed, the totals count 140.
      return { ...d, truncated: true, kinds: d.kinds.map((x, i) => (i === 0 ? { ...x, count: 132 } : x)) };
    };
    renderWithProviders(<MoneyAtRiskScreen />);
    expect(await screen.findByText("Showing the 11 largest of 142 items")).toBeInTheDocument();
    expect(document.querySelector("[data-count]")!.textContent).toBe("140 items");
  });

  it("a filtered view relabels the total and recovered, and the chips keep every kind's own count from the unfiltered list", async () => {
    nav.params = new URLSearchParams("kind=scrip_expiring");
    renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    const totals = document.querySelector('[data-block="totals"]') as HTMLElement;
    expect(within(totals).getByText("Total for the selected kinds")).toBeInTheDocument();
    expect(within(totals).getByText(/^Recovered since 1 Apr \d{4} \(selected kinds\)$/)).toBeInTheDocument();
    expect(within(totals).queryByText("Total at risk")).toBeNull();
    // The filtered answer has zero counts for the other kinds (as the server sends), yet every chip still shows its own count.
    expect(rows()).toHaveLength(1);
    const chip = (k: string) => document.querySelector(`[data-kind-tab="${k}"]`) as HTMLElement;
    expect(chip("proceeds_deadline").textContent).toContain("1");
    expect(chip("proceeds_deadline").textContent).toContain("USD 40,000.00");
    expect(chip("scrip_expiring").textContent).toContain("INR 60,000.00");
    expect(listed.some((k) => k.length === 0)).toBe(true);
    expect(listed.some((k) => k.length === 1)).toBe(true);
  });

  it("changing the filter keeps the screen and the pressed chip (focus) while the new list loads", async () => {
    const view = renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    const chip = () => document.querySelector('[data-kind-tab="scrip_expiring"]') as HTMLElement;
    chip().focus();
    let release: (v: MoneyAtRisk) => void = () => {};
    listAnswer = (k) => (k.length ? new Promise<MoneyAtRisk>((r) => (release = r)) : fixture(k));
    fireEvent.click(chip());
    nav.params = new URLSearchParams("kind=scrip_expiring");
    view.rerender(<MoneyAtRiskScreen />);
    await waitFor(() => expect(listed.at(-1)).toEqual(["scrip_expiring"]));
    // Still the old list, the same chip element with focus, no skeleton.
    expect(screen.queryByRole("status", { name: "Loading money at risk" })).toBeNull();
    expect(document.activeElement).toBe(chip());
    expect(rows()).toHaveLength(11);
    expect(document.querySelector("ul[aria-busy='true']")).not.toBeNull();
    release(fixture(["scrip_expiring"]));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(document.activeElement).toBe(chip());
  });

  it("RiskRow has a slot for a sentence after the explanation and one for actions", () => {
    const line = moneyAtRiskFixture().items[0];
    renderWithProviders(<ul><RiskRow line={line} baseCurrency="INR" aside={<p data-testid="aside">AI sentence</p>} actions={<button type="button">Draft</button>} /></ul>);
    const p = screen.getByText(line.explanation);
    expect(p.nextElementSibling).toBe(screen.getByTestId("aside"));
    // The record link is 44 px only for touch layouts, not on every desktop row.
    const link = screen.getByRole("link", { name: line.subject.ref! });
    expect(link.className).toContain("touch:min-h-11");
    expect(link.className).not.toMatch(/(^|\s)min-h-11/);
  });

  it("RiskRow keeps an actions slot for the AI draft button", () => {
    const line = moneyAtRiskFixture().items[0];
    renderWithProviders(<ul><RiskRow line={line} baseCurrency="INR" actions={<button type="button">Draft</button>} /></ul>);
    expect(screen.getByRole("button", { name: "Draft" })).toBeInTheDocument();
  });

  it("ac4_check_again", async () => {
    let release: (v: MoneyAtRisk) => void = () => {};
    defineMockOp("refresh_money_at_risk", ({ query }) => {
      refreshed.push(query?.kind ?? []);
      return new Promise<MoneyAtRisk>((res) => (release = res));
    });
    renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    expect(document.querySelector("[data-last-checked]")!.textContent).toBe("Last checked 3 hr ago");

    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    // Progress while pending; no toast yet.
    const pending = await screen.findByRole("button", { name: "Checking…" });
    expect(pending).toBeDisabled();
    expect(screen.queryByText("Checked again")).toBeNull();
    expect(refreshed).toEqual([[]]);

    // The 200 replaces the list.
    const next = { ...moneyAtRiskFixture(), generated_at: new Date().toISOString(), items: moneyAtRiskFixture().items.slice(0, 2) };
    release(next);
    expect(await screen.findByText("Checked again")).toBeInTheDocument();
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(document.querySelector("[data-last-checked]")!.textContent).toBe("Last checked now");
    expect(screen.getByRole("button", { name: "Check again" })).toBeEnabled();
  });

  it("a refresh lands under the kinds it was sent with, even if the filter changes while it runs", async () => {
    let release: (v: MoneyAtRisk) => void = () => {};
    defineMockOp("refresh_money_at_risk", () => new Promise<MoneyAtRisk>((res) => (release = res)));
    nav.params = new URLSearchParams("kind=scrip_expiring");
    const view = renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    const write = vi.spyOn(view.client, "setQueryData");
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByRole("button", { name: "Checking…" });
    // The person moves to another filter before the answer comes.
    nav.params = new URLSearchParams("kind=refund_held");
    view.rerender(<MoneyAtRiskScreen />);
    await waitFor(() => expect(listed.at(-1)).toEqual(["refund_held"]));
    const answer = { ...fixture(["scrip_expiring"]), generated_at: "2030-01-01T00:00:00.000Z" };
    release(answer);
    await screen.findByText("Checked again");
    // Written under the filter it was sent with (the test client drops unobserved entries at once, so watch the write).
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0][0]).toEqual(moneyAtRiskKeys.list({ kinds: ["scrip_expiring"] }));
    expect(write.mock.calls[0][1]).toBe(answer);
  });

  it("ac4_check_again: absent without finance:write; a 403 shows the permission text and no toast", async () => {
    setCurrentDemo("demo_admin");
    renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    cleanup();

    setCurrentDemo("demo_owner");
    defineMockOp("refresh_money_at_risk", () => {
      throw problem(403, "Your role can't do that.", { code: "permission_denied", details: { permission: "finance:write" } });
    });
    renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("You don't have access to this")).toBeInTheDocument();
    expect(screen.getByText(/finance/i, { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByText("Checked again")).toBeNull();
  });

  it("ac6_states", async () => {
    // Loading skeleton.
    listAnswer = () => new Promise<MoneyAtRisk>(() => {});
    const loading = renderWithProviders(<MoneyAtRiskScreen />);
    expect(await screen.findByRole("status", { name: "Loading money at risk" })).toHaveAttribute("aria-busy", "true");
    loading.unmount();
    cleanup();

    // Nothing at risk, with "Last checked".
    listAnswer = (k) => ({ ...fixture(k), items: [], total: { amounts: [], base: "0", missing_rates: [] } });
    const empty = renderWithProviders(<MoneyAtRiskScreen />);
    expect(await screen.findByText("Nothing at risk right now", { selector: "div" })).toBeInTheDocument();
    expect(screen.getByText(/^Last checked 3 hr ago\.$/)).toBeInTheDocument();
    empty.unmount();
    cleanup();

    // Filtered empty: "Nothing of this kind" with a way back.
    nav.params = new URLSearchParams("kind=scrip_expiring");
    const none = renderWithProviders(<MoneyAtRiskScreen />);
    expect(await screen.findByText("Nothing of this kind")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all kinds" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk", { scroll: false });
    none.unmount();
    cleanup();

    // Error: panel and a working Retry.
    nav.params = new URLSearchParams();
    let fail = true;
    listAnswer = (k) => {
      if (fail) throw problem(500, "The server had a problem.");
      return fixture(k);
    };
    renderWithProviders(<MoneyAtRiskScreen />);
    expect(await screen.findByText("This didn't load")).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByRole("heading", { name: "Rates used" });
    cleanup();

    // No finance:read: NoAccess, and the list is never asked for.
    setCurrentDemo("demo_sales");
    const before = listed.length;
    renderWithProviders(<MoneyAtRiskScreen />);
    expect(await screen.findByText("You don't have access to this")).toBeInTheDocument();
    expect(screen.getByRole("alert").textContent).toMatch(/finance|money/i);
    expect(listed.length).toBe(before);
  });
});
