import { afterEach, describe, expect, it, vi } from "vitest";
import { holdOutcome, holdSendOutcome, outcomeUndone } from "../held-outcomes";

const hold = () => ({ saved: vi.fn(), discarded: vi.fn() });
const NOW = Date.parse("2026-12-09T10:00:00Z");
const iso = (ms: number) => new Date(NOW + ms).toISOString();

afterEach(() => {
  vi.useRealTimers();
  // Settle anything a test left held.
  window.dispatchEvent(new Event("pagehide"));
});

describe("held draft outcomes", () => {
  it("a send in its short window is held, then saved when the window closes", () => {
    vi.useFakeTimers({ now: NOW });
    const h = hold();
    holdSendOutcome({ outbox_item_id: "o1", status: "queued", send_at: null, undo_until: iso(30_000) }, h, NOW);
    expect(h.saved).not.toHaveBeenCalled();
    vi.advanceTimersByTime(32_000);
    expect(h.saved).toHaveBeenCalledTimes(1);
    expect(h.discarded).not.toHaveBeenCalled();
  });

  it("a scheduled send is reported saved at once (no day-long timer)", () => {
    const h = hold();
    holdSendOutcome({ outbox_item_id: "o2", status: "scheduled", send_at: iso(86_400_000), undo_until: iso(86_400_000) }, h, NOW);
    expect(h.saved).toHaveBeenCalledTimes(1);
  });

  it("any undo path settles discarded once and never saved", () => {
    vi.useFakeTimers({ now: NOW });
    const h = hold();
    holdSendOutcome({ outbox_item_id: "o3", status: "queued", send_at: null, undo_until: iso(30_000) }, h, NOW);
    outcomeUndone("o3");
    outcomeUndone("o3");
    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event("pagehide"));
    expect(h.discarded).toHaveBeenCalledTimes(1);
    expect(h.saved).not.toHaveBeenCalled();
  });

  it("pagehide inside the window flushes held drafts as saved, once", () => {
    vi.useFakeTimers({ now: NOW });
    const a = hold();
    const b = hold();
    holdOutcome("o4", a, 30_000);
    holdOutcome("o5", b, 30_000);
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pagehide"));
    vi.advanceTimersByTime(60_000);
    expect(a.saved).toHaveBeenCalledTimes(1);
    expect(b.saved).toHaveBeenCalledTimes(1);
    outcomeUndone("o4");
    expect(a.discarded).not.toHaveBeenCalled();
  });
});
