import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { proceedsMock } from "@/lib/api/proceeds/mock";
import { invoiceRequestProblem } from "@/lib/api/proceeds/logic";
import { setCurrentDemo } from "@/lib/auth/demo";
import { NewRequestDialog } from "../request-dialogs";

// #353 the prefill block of #98's dialog: invoice-only drafts work, and without a prefill nothing changes.

vi.mock("next/navigation", () => ({ usePathname: () => "/x", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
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

describe("NewRequestDialog without a prefill", () => {
  it("still refuses a request that names no shipping bill (request_needs_declarations)", async () => {
    const create = vi.spyOn(proceedsMock, "createRequest");
    renderWithProviders(<NewRequestDialog open onClose={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Request extension or write-off" });
    expect(await within(dialog).findByRole("combobox", { name: /^Shipping bill/ })).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Draft the letter" }));
    expect(await within(dialog).findByText("Choose at least one shipping bill.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });
});

describe("NewRequestDialog with an invoice-only prefill", () => {
  const body = { kind: "write_off" as const, invoice_ids: ["i-1"], realisation_ids: [] as string[], reason: "Cannot be realised.", amount: "100.0000" };

  it("validates the draft on its own fields and posts its invoices", async () => {
    const create = vi.spyOn(proceedsMock, "createRequest").mockRejectedValue(new Error("stop"));
    renderWithProviders(<NewRequestDialog open onClose={() => {}} prefill={body} prefillCurrency="USD" />);
    const dialog = await screen.findByRole("dialog", { name: "Request extension or write-off" });
    expect(within(dialog).queryByRole("combobox", { name: /^Shipping bill/ })).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "Draft the letter" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({ kind: "write_off", invoice_ids: ["i-1"], realisation_ids: [], amount: "100.0000", reason: "Cannot be realised." });
  });

  it("the invoice-only check needs a reason, a valid date or a positive amount", () => {
    expect(invoiceRequestProblem({ kind: "write_off", reason: " ", amount: "1.00" }, "USD")?.field).toBe("reason");
    expect(invoiceRequestProblem({ kind: "extension", reason: "x", requested_date: null }, "USD")?.field).toBe("requested_date");
    expect(invoiceRequestProblem({ kind: "write_off", reason: "x", amount: "0" }, "USD")?.field).toBe("amount");
    expect(invoiceRequestProblem({ kind: "extension", reason: "x", requested_date: "2027-01-31" }, "USD")).toBeNull();
  });
});
