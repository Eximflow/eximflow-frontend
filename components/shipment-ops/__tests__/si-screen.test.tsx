import "@/components/ui/__tests__/helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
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
  d.si = { ...si, status, document_id: "doc-1", doc_number: "SI/0418", drafted_version: status === "draft" ? si.version - 1 : si.version, sent_at: status === "sent" ? new Date().toISOString() : null, sent_message_id: status === "sent" ? "msg-1" : null };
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

    await mockShippingInstructionsApi.send(S, { channel: "email", confirm_first_contact: true });
    const message = opsOf(S).messages.at(-1)!;
    message.status = "sent";
    message.sent_at = new Date().toISOString();
    message.thread_id = "thread-1";
    const third = renderScreen();
    expect(await screen.findByText(/^Sent to /)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open message" }).getAttribute("href")).toBe("/inbox?thread=thread-1");
    third.unmount();

    // Never drafted: no stale-document banner, Send opens the drawer, whose send is blocked with not_drafted.
    const d = opsOf(S);
    d.si = { ...siRead(S), status: "draft", document_id: null, drafted_version: null, doc_number: null };
    renderScreen();
    await screen.findByLabelText(/^Consignee/);
    expect(screen.queryByText(/Edited since the last SI document/)).toBeNull();
    const send = (await screen.findAllByRole("button", { name: "Send to forwarder" }))[0] as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect((await screen.findAllByText("Draft the SI document before sending.")).length).toBeGreaterThan(0);
    expect((screen.getByRole("button", { name: "Approve & send" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("ac4_errors: 422 si_field_invalid marks the field; 412 offers a reload", async () => {
    seedStatus("drafted");
    renderScreen();
    const consignee = (await screen.findByLabelText(/^Consignee/)) as HTMLTextAreaElement;
    // Over the backend's 1000-character limit: the mock answers 422 si_field_invalid {field: consignee}.
    fireEvent.change(consignee, { target: { value: "x".repeat(1001) } });
    fireEvent.keyDown(document.body, { key: "s", ctrlKey: true });
    const alert = await screen.findByRole("alert", {}, { timeout: 4000 });
    expect(alert.getAttribute("data-field-error")).toBe("consignee");

    // Someone else saved in between: the version moved on, so the next save is a 412.
    const d = opsOf(S);
    d.si = { ...d.si!, version: d.si!.version + 1 };
    fireEvent.change(consignee, { target: { value: "Changed again" } });
    fireEvent.keyDown(document.body, { key: "s", ctrlKey: true });
    expect(await screen.findByRole("button", { name: "Reload" }, { timeout: 4000 })).toBeTruthy();
  });

  it("reset: Reset to master data PUTs the master value", async () => {
    seedStatus("drafted");
    const master = siRead(S).consignee;
    await mockShippingInstructionsApi.save(S, { consignee: "Edited consignee" }, {});
    const save = vi.spyOn(mockShippingInstructionsApi, "save");
    renderScreen();
    const reset = await screen.findByRole("button", { name: "Reset to master data" });
    fireEvent.click(reset);
    fireEvent.keyDown(document.body, { key: "s", ctrlKey: true });
    await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 4000 });
    expect(save.mock.calls[0][1]).toEqual({ consignee: master });
    await waitFor(() => expect(siRead(S).edited_fields).not.toContain("consignee"));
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

describe("Shipping instructions route and delivery", () => {
  it.each([
    [null, null, "Not set → Not set"],
    ["Mumbai", null, "Mumbai → Not set"],
    [null, "Dubai", "Not set → Dubai"],
    ["Mumbai", "Dubai", "Mumbai → Dubai"],
  ] as const)("renders loading %s and discharge %s in the paper preview", async (loading, discharge, expected) => {
    vi.spyOn(mockShippingInstructionsApi, "get").mockResolvedValue({ ...siRead(S), port_of_loading: loading, port_of_discharge: discharge });
    renderScreen();
    expect(await screen.findByText((_, el) => el?.tagName === "SPAN" && !!el.textContent?.includes(expected))).toBeTruthy();
    expect(screen.queryByText(/null →|→ null/)).toBeNull();
  });

  it("uses the outbound queue during undo and explains an unlinked message", async () => {
    await mockShippingInstructionsApi.draft(S);
    await mockShippingInstructionsApi.send(S, { channel: "email", confirm_first_contact: true });
    renderScreen();
    expect(await screen.findByText("Waiting to send")).toBeTruthy();
    expect(screen.queryByText(/^Sent to /)).toBeNull();
    expect(screen.getByText("Message · Not linked yet")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open message" })).toBeNull();
  });
});

it("opens the sent SI after fifty newer outbound messages", async () => {
  await mockShippingInstructionsApi.draft(S);
  await mockShippingInstructionsApi.send(S, { channel: "email", confirm_first_contact: true });
  const list = opsOf(S).messages;
  const msg = list.at(-1)!;
  msg.status = "sent";
  msg.sent_at = new Date(Date.now() - 60_000).toISOString();
  msg.thread_id = "verified-si-thread";
  for (let i = 0; i < 50; i++) {
    list.push({ ...msg, id: "other-" + i, thread_id: "unrelated-" + i, sent_at: new Date(Date.now() - i).toISOString() });
  }
  const { messagesMock } = await import("@/lib/api/messages");
  const log = vi.spyOn(messagesMock, "communicationLog");
  renderScreen();
  expect((await screen.findByRole("link", { name: "Open message" })).getAttribute("href")).toBe("/inbox?thread=verified-si-thread");
  expect(log).toHaveBeenCalledTimes(2);
  expect(log.mock.calls[1][0]).toMatchObject({ subject_type: "shipment", subject_id: S, cursor: expect.any(String) });
});

it("stops at a repeated shipment cursor without inventing a sent thread", async () => {
  await mockShippingInstructionsApi.draft(S);
  await mockShippingInstructionsApi.send(S, { channel: "email", confirm_first_contact: true });
  const { messagesMock } = await import("@/lib/api/messages");
  const log = vi.spyOn(messagesMock, "communicationLog").mockResolvedValue({ items: [], next_cursor: "same" });
  renderScreen();
  expect(await screen.findByText("Message · Not linked yet")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Open message" })).toBeNull();
  expect(log).toHaveBeenCalledTimes(2);
});
