import "@/components/ui/__tests__/helpers";
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { BANK_CHASE_INVOICE_ID } from "@/lib/api/approvals/mock/fixtures";
import { setApiMode } from "@/lib/api/core/config";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { proceedsMock } from "@/lib/api/proceeds/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { CountdownDrawer } from "../countdown-drawer";

// #367 AC6: a bill waiting for the bank's advice offers "Map the IRM" and "See the bank chase" (the invoice's Next steps).

vi.mock("next/navigation", () => ({ usePathname: () => "/x", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetAllMoneyMocks();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
});

async function drawerFor(pick: (action: string) => boolean) {
  const page = await proceedsMock.exportProceeds({ limit: 100 } as never);
  const row = page.items.find((r) => pick(r.next_action))!;
  expect(row).toBeTruthy();
  renderWithProviders(
    <CountdownDrawer declarationId={row.declaration_id} row={row} stepLabels={{}} declarationTerm="Shipping bill" adviceTerm="IRM" hasRemittance canWrite onClose={() => {}} onDraft={() => {}} onRecord={() => {}} />,
  );
  return { row, detail: await proceedsMock.exportProceedsDetail(row.declaration_id) };
}

describe("countdown bank chase link (#367)", () => {
  it("ac6_get_bank_advice_shows_both_links_and_the_second_opens_the_invoice_next_steps", async () => {
    const { detail } = await drawerFor((a) => a === "get_bank_advice");
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("link", { name: /^Map the IRM/ })).toBeTruthy();
    const chase = await within(dialog).findByRole("link", { name: "See the bank chase" });
    // S2: the invoice whose payment is at the stage before the bank advice, and in the demo it is the one that has a chase.
    const received = detail.realisations.find((x) => x.current_stage === "payment_received")!;
    expect(chase.getAttribute("href")).toBe(`/payments/invoices/${received.invoice_id}#next-steps`);
    expect(received.invoice_id).toBe(BANK_CHASE_INVOICE_ID);
    expect(within(dialog).queryByRole("button", { name: /send/i })).toBeNull(); // no send action here: sending goes through Approvals
  });

  it("ac6_other_rows_show_neither_link", async () => {
    await drawerFor((a) => a !== "get_bank_advice");
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText(/Customer/);
    expect(within(dialog).queryByRole("link", { name: "See the bank chase" })).toBeNull();
    expect(within(dialog).queryByRole("link", { name: /^Map the IRM/ })).toBeNull();
  });
});
