import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ownerDashboardFixture } from "@/lib/api/owner-dashboard";
import type { MoneyFigure } from "@/lib/api/owner-dashboard/types";
import { RatesFooter } from "../existing-blocks";
import { MoneyFigureText } from "../money-figure";

afterEach(cleanup);

const USD_EUR: MoneyFigure = {
  amounts: [
    { currency: "EUR", amount: "8000.0000", count: 1 },
    { currency: "USD", amount: "24000.0000", count: 2 },
  ],
  base: "2784000.0000",
  missing_rates: [],
};

describe("MoneyFigureText", () => {
  it("ac2_per_currency_then_base_never_summed", () => {
    const { container } = render(<MoneyFigureText figure={USD_EUR} baseCurrency="INR" />);
    // One line per currency, in the server's order, each with its own amount: nothing is added on the client.
    const lines = [...container.querySelectorAll("[data-currency]")].map((n) => [n.getAttribute("data-currency"), n.textContent]);
    expect(lines).toEqual([
      ["EUR", "EUR 8,000.00"],
      ["USD", "USD 24,000.00"],
    ]);
    // Then the server's base figure, as given (27,84,000.00 is the lakh grouping of 2784000).
    const base = container.querySelector("[data-base]")!;
    expect(base.textContent).toBe("≈ INR 27,84,000.00 at listed rates");
    expect(screen.queryByText(/Not converted/)).toBeNull();
    // 8000 + 24000 must never be shown.
    expect(container.textContent).not.toContain("32,000");

    cleanup();
    // base null: warn tone, names the currencies without a rate, no base line.
    const missing: MoneyFigure = { ...USD_EUR, amounts: [{ currency: "EUR", amount: "8000.0000", count: 1 }], base: null, missing_rates: ["EUR"] };
    const again = render(<MoneyFigureText figure={missing} baseCurrency="INR" />);
    const note = screen.getByText("Not converted: no rate for EUR");
    expect(note.className).toContain("text-warn-ink");
    expect(again.container.querySelector("[data-base]")).toBeNull();

    cleanup();
    // The rates-used footer lists every rate (currency, rate, date, basis) and names the missing ones in a warn note.
    const d = ownerDashboardFixture("month");
    render(<RatesFooter d={d} />);
    const footer = screen.getByRole("heading", { name: "Rates used" }).closest("footer") as HTMLElement;
    const items = within(footer).getAllByRole("listitem");
    expect(items).toHaveLength(d.rates.length);
    d.rates.forEach((r, i) => {
      expect(items[i].textContent).toContain(`${r.currency} ${r.rate}`);
      expect(items[i].textContent).toContain(r.basis_label);
    });
    const warn = within(footer).getByRole("note");
    expect(warn.textContent).toBe("No listed rate for AED: those amounts are not converted.");
    expect(warn.className).toContain("text-warn-ink");
  });

  it("a figure in the base currency needs no conversion line; null amounts are hidden for the role; no amounts is the block's empty line", () => {
    const inr: MoneyFigure = { amounts: [{ currency: "INR", amount: "842000.0000", count: 6 }], base: "842000.0000", missing_rates: [] };
    const a = render(<MoneyFigureText figure={inr} baseCurrency="INR" />);
    expect(a.container.textContent).toBe("INR 8,42,000.00");
    cleanup();

    const hidden: MoneyFigure = { amounts: [{ currency: "USD", amount: null, count: 2 }], base: null, missing_rates: [] };
    render(<MoneyFigureText figure={hidden} baseCurrency="INR" />);
    expect(screen.getByText("Hidden for your role")).toBeInTheDocument();
    expect(screen.queryByText(/Not converted/)).toBeNull();
    cleanup();

    const none: MoneyFigure = { amounts: [], base: "0", missing_rates: [] };
    const c = render(<MoneyFigureText figure={none} baseCurrency="INR" empty="No export invoices this month" />);
    expect(c.container.textContent).toBe("No export invoices this month");
    expect(c.container.textContent).not.toMatch(/0\.00/);
  });
});
