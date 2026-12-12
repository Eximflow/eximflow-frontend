import { Providers } from "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { toMessageView, type PurserMessageRead } from "@/lib/api/purser";
import { Composer } from "../composer";
import { AnswerMessage, segmentsText, toBlocks } from "../message";

const SHIP = "5a000000-0000-4000-8000-0000000001a5";

function answer(o: Partial<PurserMessageRead> = {}): PurserMessageRead {
  return {
    id: "m2",
    conversation_id: "c1",
    seq: 2,
    role: "assistant",
    content: `Two shipments could miss their vessel:\n\n- [[shipment:${SHIP}]]: SI cut-off in 20 h\n- documents pending\n\nEverything else is on track.`,
    status: "complete",
    stop_reason: null,
    tool_calls: [
      { id: "t1", name: "list_cutoffs", arguments: {}, status: "ok", records: [{ type: "shipment", id: SHIP, label: "EXP-0421" }], message: null },
      { id: "t2", name: "draft_message", arguments: { summary: "Buyer update to Demo Noor" }, status: "ok", records: [], message: "Drafted and waiting in Approvals: Buyer update to Demo Noor" },
    ],
    citations: [{ type: "shipment", id: SHIP, label: "EXP-0421" }],
    read_untrusted: false,
    approval_ids: ["a1"],
    memory_ids: [],
    created_at: new Date().toISOString(),
    ...o,
  } as PurserMessageRead;
}

describe("toBlocks", () => {
  it("splits paragraphs and bullets and keeps record chips inline", () => {
    const view = toMessageView(answer());
    const blocks = toBlocks(view.segments);
    expect(blocks.map((b) => b.kind)).toEqual(["p", "li", "li", "p"]);
    expect(blocks[1].parts.some((p) => p.kind === "citation")).toBe(true);
    expect(segmentsText(view.segments)).toContain("EXP-0421");
  });

  it("numbered lists and plain text", () => {
    const blocks = toBlocks([{ kind: "text", text: "1. First\n2. Second\nDone" }]);
    expect(blocks.map((b) => b.kind)).toEqual(["oli", "oli", "p"]);
  });
});

describe("AnswerMessage", () => {
  it("renders citations as links to the record and drafts as waiting in Approvals", () => {
    render(<AnswerMessage message={toMessageView(answer())} />);
    const chips = screen.getAllByRole("link", { name: "Open EXP-0421" });
    expect(chips[0].getAttribute("href")).toMatch(/\/shipments\//);
    expect(screen.getByText("Waiting in Approvals")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Review in Approvals/ }).getAttribute("href")).toBe("/approvals?id=a1");
  });

  it("says when outside content stopped further steps, and the stop reason", () => {
    render(<AnswerMessage message={toMessageView(answer({ read_untrusted: true, status: "stopped", stop_reason: "step_limit" }))} />);
    expect(screen.getByText(/read messages or documents from outside the company/)).toBeTruthy();
    expect(screen.getByText(/needed more steps than it takes in one answer/)).toBeTruthy();
  });

  it("names tools the role can't use, quietly", () => {
    const m = answer({ tool_calls: [{ id: "t1", name: "get_receivables", arguments: {}, status: "denied", records: [], message: "x" }], approval_ids: [] });
    render(<AnswerMessage message={toMessageView(m)} />);
    fireEvent.click(screen.getByRole("button", { name: /Checked 1 source/ }));
    expect(screen.getByText("Not available to your role")).toBeTruthy();
    expect(screen.getByText("Checked receivables")).toBeTruthy();
  });
});

describe("Composer", () => {
  it("Enter asks, Shift+Enter keeps writing, empty questions are refused", () => {
    const onAsk = vi.fn(() => true);
    render(<Composer onAsk={onAsk} />, { wrapper: Providers });
    const box = screen.getByRole("textbox", { name: "Your question for Purser" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onAsk).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Type a question first.");
    fireEvent.change(box, { target: { value: "Where is EXP-0418?" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(onAsk).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onAsk).toHaveBeenCalledWith("Where is EXP-0418?");
  });

  it("shows Stop while an answer streams", () => {
    const onStop = vi.fn();
    render(<Composer onAsk={() => true} streaming onStop={onStop} />, { wrapper: Providers });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalled();
  });
});
