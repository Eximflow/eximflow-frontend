import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { resetLocaleContext, setLocaleContext } from "@/lib/locale-context";
import { useToday } from "../shared";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  resetLocaleContext();
});

it.each([
  ["Asia/Kolkata", "2026-12-16T18:29:59Z"],
  ["UTC", "2026-12-16T23:59:59Z"],
])("updates an open form at midnight in %s", (workspaceTimeZone, start) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(start));
  setLocaleContext({ workspaceTimeZone, timeZone: "America/New_York" });
  const { result } = renderHook(useToday);
  expect(result.current).toBe("2026-12-16");
  act(() => { vi.advanceTimersByTime(1000); });
  expect(result.current).toBe("2026-12-17");
});

it("refreshes after a sleeping tab wakes and cancels the timer on unmount", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-16T18:29:59Z"));
  setLocaleContext({ workspaceTimeZone: "Asia/Kolkata" });
  const timers = vi.getTimerCount();
  const { result, unmount } = renderHook(useToday);
  vi.setSystemTime(new Date("2026-12-17T02:00:00Z"));
  act(() => { window.dispatchEvent(new Event("focus")); });
  expect(result.current).toBe("2026-12-17");
  unmount();
  expect(vi.getTimerCount()).toBe(timers);
});
