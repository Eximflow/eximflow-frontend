import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { defineMockOp, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { threadsSeed } from "@/lib/api/inbox/seed";
import { messagesApi } from "@/lib/api/messages";
import { Composer } from "../composer";
import { UndoChip } from "../undo";

const uid = (ns: string, n: number) => `${[...ns.slice(0, 4).padEnd(4, "-")].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").slice(0, 8)}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const SHIP = uid("shp", 418);

const ev = { kind: "text", message_id: null, document_id: null, record_type: null, record_id: null, page: null, bbox: null, quote: "q", source_label: "Pasted text", verified: true };
const field = (path: string, label: string, value: string) => ({ path, label, value, display: null, confidence: 0.9, reasoning: null, evidence: [ev] });
const draftOf = (fields = [field("subject", "Subject", "Drafted subject"), field("body", "Message", "Drafted body")]) => ({
  draft_id: "11111111-1111-4111-8111-111111111111",
  kind: "message",
  fields,
  missing: [],
  run: { id: "22222222-2222-4222-8222-222222222222", model: "m", prompt_version: "v" },
});

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetDraftMock();
});
afterEach(() => {
  resetDraftMock();
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = () => render(<Composer mode={{ kind: "record", subject: { type: "shipment", id: SHIP } }} onClose={() => {}} />, { wrapper: Providers });

async function draftFromText(text = "Please send the documents.") {
  const user = userEvent.setup();
  fireEvent.click(await screen.findByRole("button", { name: "Draft with AI" }));
  const dlg = await screen.findByRole("dialog", { name: "Draft with AI" });
  await user.click(within(dlg).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(dlg).getByLabelText("Text to draft from"), { target: { value: text } });
  fireEvent.click(within(dlg).getByRole("button", { name: "Draft" }));
}
const chooseAll = async () => fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }, { timeout: 5000 }));
const field_ = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement | HTMLTextAreaElement;

describe("composer Draft with AI", () => {
  it("email: sends the channel and what is typed, keeps typed text, fills the rest", async () => {
    const bodies: { current?: Record<string, unknown> }[] = [];
    defineMockOp("create_ai_draft", ({ body }) => (bodies.push(body as never), draftOf() as never));
    open();
    await screen.findByRole("textbox", { name: "Subject" });
    fireEvent.change(field_("Subject"), { target: { value: "My subject" } });
    await draftFromText();
    await chooseAll();
    expect(bodies[0]!.current).toEqual({ channel: "email", subject: "My subject" });
    expect(field_("Subject").value).toBe("My subject");
    await waitFor(() => expect(field_("Message").value).toBe("Drafted body"));
  });

  it("whatsapp: no subject is sent and none is applied", async () => {
    const bodies: { current?: Record<string, unknown> }[] = [];
    defineMockOp("create_ai_draft", ({ body }) => (bodies.push(body as never), draftOf() as never));
    open();
    fireEvent.click(await screen.findByRole("tab", { name: "WhatsApp" }));
    expect(screen.queryByRole("textbox", { name: "Subject" })).toBeNull();
    await draftFromText();
    await chooseAll();
    expect(bodies[0]!.current).toEqual({ channel: "whatsapp" });
    await waitFor(() => expect(field_("Message").value).toBe("Drafted body"));
    fireEvent.click(screen.getByRole("tab", { name: "Email" }));
    expect(field_("Subject").value).toBe("");
  });

  it("switching to WhatsApp while the draft is out drops the subject on apply", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    defineMockOp("create_ai_draft", async () => {
      await gate;
      return draftOf() as never;
    });
    open();
    await screen.findByRole("textbox", { name: "Subject" });
    await draftFromText();
    fireEvent.click(screen.getByRole("tab", { name: "WhatsApp" }));
    release();
    await chooseAll();
    await waitFor(() => expect(field_("Message").value).toBe("Drafted body"));
    fireEvent.click(screen.getByRole("tab", { name: "Email" }));
    expect(field_("Subject").value).toBe("");
  });

  it("a template's body is not replaced", async () => {
    defineMockOp("create_ai_draft", () => draftOf([field("body", "Message", "Drafted body")]) as never);
    open();
    await screen.findByRole("textbox", { name: "Subject" });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("combobox", { name: "Template" }));
    const options = await screen.findAllByRole("option");
    await user.click(options[1]!);
    await waitFor(() => expect(field_("Message").value).not.toBe(""), { timeout: 5000 });
    const before = field_("Message").value;
    await draftFromText();
    await chooseAll();
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Use \d+ fields?$/ })).toBeNull());
    expect(field_("Message").value).toBe(before);
  });

  it("reports discarded when the composer closes unsent", async () => {
    const first = open();
    await screen.findByRole("textbox", { name: "Subject" });
    await draftFromText();
    await chooseAll();
    await waitFor(() => expect(field_("Message").value).not.toBe(""), { timeout: 5000 });
    first.unmount();
    await waitFor(() => expect(mockDraftOutcomes()).toEqual([expect.objectContaining({ status: "discarded" })]));
  });

  // The send's undo window (and the toast) run on long timers: capture them so the test decides when the window closes.
  function captureLongTimers() {
    const real = globalThis.setTimeout;
    const fired: (() => void)[] = [];
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
      if ((ms ?? 0) >= 20_000) {
        fired.push(fn);
        return 0 as never;
      }
      return real(fn, ms, ...rest);
    }) as never);
    return () => fired.forEach((f) => f());
  }
  async function draftAndSend() {
    await screen.findByRole("textbox", { name: "Subject" });
    await draftFromText();
    await chooseAll();
    await waitFor(() => expect(field_("Message").value).not.toBe(""), { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: "Send email" }));
    const confirm = await screen.findByRole("button", { name: "Send anyway" }, { timeout: 1500 }).catch(() => null);
    if (confirm) fireEvent.click(confirm);
  }

  it("reports saved once the undo window closes after a send", async () => {
    const closeWindow = captureLongTimers();
    open();
    await draftAndSend();
    await screen.findByRole("button", { name: /^Undo/ }, { timeout: 5000 });
    expect(mockDraftOutcomes()).toEqual([]);
    closeWindow();
    await waitFor(() => expect(mockDraftOutcomes()).toEqual([expect.objectContaining({ status: "saved", changed: [] })]), { timeout: 5000 });
  });

  it("reports discarded, once, when the send is undone", async () => {
    const closeWindow = captureLongTimers();
    open();
    await draftAndSend();
    fireEvent.click(await screen.findByRole("button", { name: /^Undo/ }, { timeout: 5000 }));
    await waitFor(() => expect(mockDraftOutcomes()).toEqual([expect.objectContaining({ status: "discarded", kept: [], changed: [] })]), { timeout: 5000 });
    // The window timer firing afterwards must not report a second outcome.
    closeWindow();
    await new Promise((r) => setTimeout(r, 50));
    expect(mockDraftOutcomes()).toHaveLength(1);
  });

  it("undo from the Sending-in chip reports discarded once, never saved", async () => {
    const closeWindow = captureLongTimers();
    open();
    await draftAndSend();
    await screen.findByRole("button", { name: /^Undo/ }, { timeout: 5000 });
    const log = await messagesApi.communicationLog({ subject_type: "shipment", subject_id: SHIP });
    const outboxId = log.items[0]!.outbox_item_id!;
    // Another surface (thread pane, approval detail) shows the chip for the same message.
    render(<UndoChip outboxItemId={outboxId} status="queued" />, { wrapper: Providers });
    const chips = screen.getAllByRole("button", { name: /^Undo/ });
    fireEvent.click(chips[chips.length - 1]!);
    await waitFor(() => expect(mockDraftOutcomes()).toEqual([expect.objectContaining({ status: "discarded" })]), { timeout: 5000 });
    closeWindow();
    window.dispatchEvent(new Event("pagehide"));
    await new Promise((r) => setTimeout(r, 50));
    expect(mockDraftOutcomes()).toHaveLength(1);
  });

  it("reply mode offers the inbound email as the draft source", async () => {
    const thread = threadsSeed()[0]!.detail;
    const inbound = thread.messages.filter((m) => m.direction === "inbound").sort((a, b) => (a.sent_at ?? "").localeCompare(b.sent_at ?? "")).at(-1)!;
    const bodies: { source?: Record<string, unknown>; subject?: unknown }[] = [];
    defineMockOp("create_ai_draft", ({ body }) => (bodies.push(body as never), draftOf() as never));
    render(<Composer mode={{ kind: "reply", threadId: thread.id }} onClose={() => {}} />, { wrapper: Providers });
    fireEvent.click(await screen.findByRole("button", { name: "Draft with AI" }));
    const dlg = await screen.findByRole("dialog", { name: "Draft with AI" });
    expect(within(dlg).getByRole("radio", { name: "The email you are replying to" })).toBeChecked();
    fireEvent.click(within(dlg).getByRole("button", { name: "Draft" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]!.source).toEqual({ message_id: inbound.id });
    expect(bodies[0]!.subject).toEqual({ type: "message_thread", id: thread.id });
  });

  it("a new message has no inbound email source", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Draft with AI" }));
    const dlg = await screen.findByRole("dialog", { name: "Draft with AI" });
    expect(within(dlg).queryByRole("radio", { name: "The email you are replying to" })).toBeNull();
  });
});
