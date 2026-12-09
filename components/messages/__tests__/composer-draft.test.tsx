import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { defineMockOp, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { Composer } from "../composer";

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
const useAll = async () => fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }, { timeout: 5000 }));
const field_ = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement | HTMLTextAreaElement;

describe("composer Draft with AI", () => {
  it("email: sends the channel and what is typed, keeps typed text, fills the rest", async () => {
    const bodies: { current?: Record<string, unknown> }[] = [];
    defineMockOp("create_ai_draft", ({ body }) => (bodies.push(body as never), draftOf() as never));
    open();
    await screen.findByRole("textbox", { name: "Subject" });
    fireEvent.change(field_("Subject"), { target: { value: "My subject" } });
    await draftFromText();
    await useAll();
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
    await useAll();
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
    await useAll();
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
    await useAll();
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Use \d+ fields?$/ })).toBeNull());
    expect(field_("Message").value).toBe(before);
  });

  it("reports discarded when the composer closes unsent, and saved after a send", async () => {
    const first = open();
    await screen.findByRole("textbox", { name: "Subject" });
    await draftFromText();
    await useAll();
    await waitFor(() => expect(field_("Message").value).not.toBe(""), { timeout: 5000 });
    first.unmount();
    await waitFor(() => expect(mockDraftOutcomes()).toEqual([expect.objectContaining({ status: "discarded" })]));

    resetDraftMock();
    open();
    await screen.findByRole("textbox", { name: "Subject" });
    await draftFromText();
    await useAll();
    await waitFor(() => expect(field_("Message").value).not.toBe(""), { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: "Send email" }));
    const confirm = await screen.findByRole("button", { name: "Send anyway" }, { timeout: 1500 }).catch(() => null);
    if (confirm) fireEvent.click(confirm);
    await waitFor(() => expect(mockDraftOutcomes()).toEqual([expect.objectContaining({ status: "saved", changed: [] })]), { timeout: 5000 });
  });
});
