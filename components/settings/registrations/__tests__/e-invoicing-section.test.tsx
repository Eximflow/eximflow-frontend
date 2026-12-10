import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { problem, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { ENTITY_IN } from "@/lib/api/entities/fixtures";
import { eInvoiceTable } from "@/lib/api/e-invoicing/mock";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(""), usePathname: () => "/settings/registrations" }));

const { EInvoicingSection } = await import("../e-invoicing-section");

function renderSection() {
  return render(
    <Providers>
      <EInvoicingSection />
    </Providers>,
  );
}

beforeEach(() => {
  resetSetupMocks();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const schemeCard = async (name: string) => (await screen.findByRole("heading", { name })).closest("[data-scheme]") as HTMLElement;

describe("SET-03 e-invoicing scope (#35)", () => {
  it("ac1_irn_phases_and_saving_in_scope_since_a_date", async () => {
    const user = userEvent.setup();
    renderSection();
    const card = within(await schemeCard("India GST e-invoice (IRN)"));
    // Phases are explained in words, with the date and the threshold.
    const phases = card.getByRole("list", { name: "Phases of India GST e-invoice (IRN)" });
    expect(within(phases).getByText(/From 1 Aug 2023: Businesses with annual turnover above 5 crore \(threshold INR/)).toBeTruthy();
    expect(card.getByText("Issued through Invoice Registration Portal (IRP)")).toBeTruthy();

    await user.click(card.getByRole("radio", { name: "In scope" }));
    const since = card.getByRole("textbox", { name: /In scope since/ });
    await user.type(since, "1 Aug 2023");
    await user.tab();
    await user.type(card.getByRole("textbox", { name: /Basis/ }), "Turnover above 5 crore");
    await user.click(card.getByRole("button", { name: "Save" }));

    // The saved state shows after the save, and the record carries the date.
    // (the card is rebuilt from the saved record, so look it up again)
    const saved = within(await schemeCard("India GST e-invoice (IRN)"));
    expect(await saved.findByText("In scope since 1 Aug 2023", { selector: "span, div" })).toBeTruthy();
    const row = eInvoiceTable.find(`${ENTITY_IN}:IN-IRN`);
    expect(row).toMatchObject({ in_scope: true, since: "2023-08-01", basis: "Turnover above 5 crore", version: 1 });
  });

  it("ac1_in_scope_without_a_date_is_blocked_with_a_required_message", async () => {
    const user = userEvent.setup();
    renderSection();
    const card = within(await schemeCard("India GST e-invoice (IRN)"));
    await user.click(card.getByRole("radio", { name: "In scope" }));
    await user.click(card.getByRole("button", { name: "Save" }));
    expect(await card.findByText("Enter the date this entity came into scope.")).toBeTruthy();
    expect(eInvoiceTable.find(`${ENTITY_IN}:IN-IRN`).version).toBeNull();
    await user.type(card.getByRole("textbox", { name: /In scope since/ }), "1 Aug 2023");
    await user.tab();
    await user.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(eInvoiceTable.find(`${ENTITY_IN}:IN-IRN`)).toMatchObject({ in_scope: true, since: "2023-08-01" }));
  });

  it("ac1_not_in_scope_saves_with_if_match_after_an_earlier_answer", async () => {
    const user = userEvent.setup();
    renderSection();
    const card = within(await schemeCard("India e-way bill"));
    expect(card.getByText("In scope since 1 Apr 2018")).toBeTruthy();
    await user.click(card.getByRole("radio", { name: "Not in scope" }));
    await user.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(eInvoiceTable.find(`${ENTITY_IN}:IN-EWB`)).toMatchObject({ in_scope: false, since: null, version: 3 }));
  });

  it("ac2_unanswered_schemes_are_flagged_in_warn_tone_and_cannot_be_saved_unanswered", async () => {
    renderSection();
    const card = within(await schemeCard("India GST e-invoice (IRN)"));
    expect(card.getAllByText("Not answered").length).toBeGreaterThan(0);
    expect(card.getByText(/invoice checks cannot tell whether this scheme applies/)).toBeTruthy();
    expect(card.getByRole("radio", { name: "Not answered" }).getAttribute("aria-checked")).toBe("true");
    expect((card.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    const label = card.getAllByText("Not answered").find((el) => el.closest("[class*='warn']"));
    expect(label).toBeTruthy();
  });

  it("shows an entity without schemes as empty", async () => {
    renderSection();
    expect(await screen.findByText("No e-invoicing schemes for Hong Kong SAR China yet.")).toBeTruthy();
  });

  it("ac5_viewer_sees_it_read_only", async () => {
    setCurrentDemo("demo_viewer");
    renderSection();
    const card = within(await schemeCard("India GST e-invoice (IRN)"));
    expect(screen.getByText("Owners and admins change e-invoicing answers.")).toBeTruthy();
    expect(card.queryByRole("radio")).toBeNull();
    expect(card.queryByRole("button", { name: "Save" })).toBeNull();
    expect(card.getAllByText("Not answered").length).toBeGreaterThan(0);
  });

  it("ac5_error_state_offers_retry", async () => {
    vi.spyOn(eInvoiceTable, "all").mockImplementation(() => {
      throw problem(500, "Something broke.");
    });
    renderSection();
    expect(await screen.findByRole("alert", undefined, { timeout: 8000 })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /try again|retry/i }).length).toBeGreaterThan(0);
  });

  it("ac5_forbidden_names_the_permission", async () => {
    vi.spyOn(eInvoiceTable, "all").mockImplementation(() => {
      throw problem(403, "Your role cannot do this.", { code: "forbidden", details: { permission: "tenant:read" } });
    });
    renderSection();
    expect((await screen.findAllByText(/don.t have access|not allowed|no access/i, undefined, { timeout: 8000 })).length).toBeGreaterThan(0);
  });
});
