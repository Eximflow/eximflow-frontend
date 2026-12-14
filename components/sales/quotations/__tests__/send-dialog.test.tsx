import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock } from "@/lib/api/sales";
import { quotationsApi, quotationsMock } from "@/lib/api/quotations";
import { mockError } from "@/lib/api/core/mock";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { SendQuotationDialog } from "../send-dialog";

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  vi.restoreAllMocks();
  setCurrentDemo(null);
  setApiMode(null);
});

describe("QUO-02 send dialog: first contact", () => {
  it("identifies missing address and payment terms before sending", async () => {
    const q = await quotationsApi.get(sid("q", 5));
    renderWithProviders(<SendQuotationDialog open onClose={() => {}} q={{ ...q, customer_id: "", payment_terms: "" }} />);
    expect(await screen.findByText("Still missing: Street address, Payment terms")).toBeVisible();
  });

  it("lists only the contacts the server says are new, then resends with the confirmation", async () => {
    const q = await quotationsApi.get(sid("q", 5));
    const send = vi
      .spyOn(quotationsMock, "send")
      .mockRejectedValueOnce(mockError(409, "First message", { code: "first_contact_unconfirmed", contacts: [{ id: "someone-new", name: "Jonas Weber" }, { id: "no-name" }] }, "Conflict"))
      .mockRejectedValue(new Error("stop"));
    renderWithProviders(<SendQuotationDialog open onClose={() => {}} q={q} />);
    const button = await screen.findByRole("button", { name: "Approve & send" });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.setup().click(button);
    const confirm = await screen.findByRole("dialog", { name: "First message to this contact" });
    const items = within(confirm).getAllByRole("listitem");
    expect(items.map((li) => li.textContent?.trim())).toEqual(["Jonas Weber", "A contact"]);
    await userEvent.setup().click(within(confirm).getByRole("button", { name: "Send anyway" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[0][2]).toMatchObject({ confirm_first_contact: false });
    expect(send.mock.calls[1][2]).toMatchObject({ confirm_first_contact: true });
  });
});
