import "@/components/ui/__tests__/helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockError } from "@/lib/api/core/mock";
import { SHIPMENT_IDS } from "@/lib/api/shipment-ops/fixtures";
import { opsOf, resetShipmentOps } from "@/lib/api/shipment-ops/state";
import { mockShippingInstructionsApi, resetSiMock, siRead } from "@/lib/api/shipping-instructions";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ShippingInstructionsScreen } from "../si-screen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/shipments/EXP-0418/shipping-instructions",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const REF = "EXP-0418";
const S = SHIPMENT_IDS.s0418;

beforeEach(() => {
  resetShipmentOps();
  resetSiMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

function renderScreen() {
  return render(
    <Providers>
      <ShippingInstructionsScreen refId={REF} />
    </Providers>,
  );
}

/** Put the SI into a given status without going through the UI. */
function seedStatus(status: "draft" | "drafted" | "sent") {
  const si = siRead(S);
  const d = opsOf(S);
  d.si = { ...si, status, document_id: status === "draft" ? si.document_id : "doc-1", doc_number: "SI/0418", drafted_version: status === "draft" ? null : si.version, sent_at: status === "sent" ? new Date().toISOString() : null, sent_message_id: status === "sent" ? "msg-1" : null };
}

describe("SHP-13 shipping instructions screen", () => {
  it("ac3_banner_and_send: the banner and the Send button follow status", async () => {
    seedStatus("draft");
    const first = renderScreen();
    expect(await screen.findByText(/Edited since the last SI document: draft it again before sending/)).toBeTruthy();
    expect(((await screen.findAllByRole("button", { name: "Send to forwarder" }))[0] as HTMLButtonElement).disabled).toBe(true);
    first.unmount();

    seedStatus("drafted");
    const second = renderScreen();
    expect(await screen.findByText(/matches these instructions and is ready to send/)).toBeTruthy();
    await waitFor(async () => expect(((await screen.findAllByRole("button", { name: "Send to forwarder" }))[0] as HTMLButtonElement).disabled).toBe(false));
    second.unmount();

    seedStatus("sent");
    renderScreen();
    expect(await screen.findByText(/^Sent to /)).toBeTruthy();
  });

  it("ac4_errors: 422 si_field_invalid marks the field; 412 offers a reload", async () => {
    seedStatus("drafted");
    const save = vi.spyOn(mockShippingInstructionsApi, "save");
    save.mockRejectedValueOnce(mockError(422, "Consignee is too long.", { code: "si_field_invalid", field: "consignee" }, "Invalid"));
    renderScreen();
    const consignee = (await screen.findByLabelText(/^Consignee/)) as HTMLTextAreaElement;
    fireEvent.change(consignee, { target: { value: "Changed consignee" } });
    fireEvent.keyDown(document.body, { key: "s", ctrlKey: true });
    const alert = await screen.findByRole("alert", {}, { timeout: 4000 });
    expect(alert.getAttribute("data-field-error")).toBe("consignee");

    save.mockRejectedValueOnce(mockError(412, "Someone changed these shipping instructions.", { current_version: 9 }, "The record changed since you loaded it"));
    fireEvent.change(consignee, { target: { value: "Changed again" } });
    fireEvent.keyDown(document.body, { key: "s", ctrlKey: true });
    expect(await screen.findByRole("button", { name: "Reload" }, { timeout: 4000 })).toBeTruthy();
  });

  it("ac5_phone: the data/preview switch and the bottom action bar are there for phones", async () => {
    seedStatus("drafted");
    renderScreen();
    await screen.findByText(/matches these instructions/);
    expect(screen.getByRole("tab", { name: "Preview" })).toBeTruthy();
    expect((await screen.findAllByRole("button", { name: "Send to forwarder" })).length).toBeGreaterThanOrEqual(2);
    fireEvent.click(screen.getByRole("tab", { name: "Preview" }));
    expect(screen.getByTestId("si-paper")).toBeTruthy();
  });
});
