import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ApiError, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, resetDocumentsMock } from "@/lib/api/documents";
import { DispatchDialog } from "../dispatch-dialog";

beforeEach(() => {
  setApiMode("mock");
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
  vi.restoreAllMocks();
});

const fail = (status: number, details: Record<string, unknown>) => new ApiError({ title: "Request failed", status, details, detail: "server words" });
const ship = () => ids.shipment("EXP-0430");

async function openExisting(courier: "ups" | "other" = "ups") {
  const base = { shipment_id: ship(), recipient_name: "Banco Andino", recipient_country: "PE", contents: [{ document_id: null, label: "Covering letter", originals: 1, copies: 0 }] };
  const made = await documentsApi.createDispatch(courier === "other" ? { ...base, courier, courier_name: "Local Couriers", awb: "LOCAL12345" } : { ...base, courier, awb: "1Z999AA10123456784" });
  render(
    <Providers>
      <DispatchDialog open onClose={() => {}} dispatchId={made.id} />
    </Providers>,
  );
  const dialog = await screen.findByRole("dialog", { name: /·/ }, { timeout: 5000 });
  await within(dialog).findByRole("button", { name: "Save changes" }, { timeout: 5000 });
  return dialog;
}

describe("courier dispatch dialog error codes", () => {
  it("ac3_error_codes: each code renders its own message", async () => {
    const dialog = await openExisting();
    const cases: [number, Record<string, unknown>, RegExp][] = [
      [422, { code: "dispatch_document_foreign" }, /belongs to a different shipment/],
      [422, { code: "dispatch_set_foreign" }, /document set belongs to a different shipment/],
      [409, { code: "dispatch_archived" }, /This dispatch is archived/],
      [422, { code: "dispatch_dates_invalid" }, /Those dates don't fit/],
      [409, { code: "dispatch_transition_invalid", current: "delivered", target: "sent" }, /A dispatch that is Delivered can't become On the way\. It moves forward one step at a time\./],
      [409, { code: "illegal_move", current: "prepared", target: "delivered" }, /A dispatch that is Prepared can't become Delivered/],
    ];
    for (const [status, details, text] of cases) {
      vi.spyOn(documentsApi, "updateDispatch").mockRejectedValueOnce(fail(status, details));
      fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
      await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toMatch(text));
    }
  });

  it("ac3_error_codes: courier_name_required marks the courier's name field", async () => {
    const dialog = await openExisting("other");
    vi.spyOn(documentsApi, "updateDispatch").mockRejectedValueOnce(fail(422, { code: "courier_name_required", field: "courier_name" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toMatch(/Give the courier's name\./));
    expect(within(dialog).getByLabelText("Courier's name").getAttribute("aria-invalid")).toBe("true");
  });
});
