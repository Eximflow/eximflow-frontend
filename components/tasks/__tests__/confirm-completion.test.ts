import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useConfirmCompletion } from "../confirm-completion";

it("asks for a deliberate override with the unfinished count and skips finished checklists", () => {
  const dialog = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const task = { status: "blocked", checklist_total: 2, checklist_done: 1 };
  try {
    const { result } = renderHook(useConfirmCompletion);
    expect(result.current([task])).toBe(false);
    expect(dialog).toHaveBeenCalledWith(expect.stringContaining("1"));
    expect(result.current([task, task])).toBe(true);
    expect(dialog).toHaveBeenLastCalledWith(expect.stringContaining("2"));
    expect(result.current([{ ...task, checklist_done: 2 }])).toBe(true);
    expect(dialog).toHaveBeenCalledTimes(2);
  } finally {
    dialog.mockRestore();
  }
});
