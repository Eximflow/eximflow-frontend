import "./helpers";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button, ConfirmDialog, Dialog, IconButton, Kbd, SplitButton, shortcutParts } from "@/components/ui";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { IconEdit } from "@/components/ui/icons";

describe("Button", () => {
  it("is a real button that blocks clicks while loading", async () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Approve & send</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Approve & send" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <Button onClick={onClick} loading>
        Approve & send
      </Button>,
    );
    expect(screen.getByRole("button")).toBeDisabled();
    expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "true");
  });
  it("AI variant carries the AI mark; IconButton has an accessible name", () => {
    render(
      <>
        <Button variant="ai">Draft with AI</Button>
        <IconButton label="Edit" icon={<IconEdit />} />
      </>,
    );
    expect(screen.getByRole("button", { name: "Draft with AI" }).querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });
  it("SplitButton runs the main action and exposes the menu trigger", async () => {
    const save = vi.fn();
    render(<SplitButton onClick={save} items={[{ key: "d", label: "Save as draft" }]}>Save quotation</SplitButton>);
    await userEvent.click(screen.getByRole("button", { name: "Save quotation" }));
    expect(save).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "More options" })).toHaveAttribute("aria-haspopup", "menu");
  });
});

describe("Kbd", () => {
  it("maps mod to ⌘ on Mac and Ctrl elsewhere", () => {
    expect(shortcutParts("mod+k", true)).toEqual([["⌘", "K"]]);
    expect(shortcutParts("mod+shift+k", false)).toEqual([["Ctrl", "Shift", "K"]]);
    expect(shortcutParts("g s", false)).toEqual([["G"], ["S"]]);
    render(<Kbd keys="mod+k" />);
    expect(screen.getAllByText("K")).toHaveLength(1);
  });
});

describe("Dialog", () => {
  it("labels itself with the title and closes from the close button", async () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Edit party" description="Changes are recorded in History.">
        <p>Body</p>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog", { hidden: true });
    expect(dialog).toHaveAccessibleName("Edit party");
    await userEvent.click(screen.getByRole("button", { name: "Close", hidden: true }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe("ConfirmDialog", () => {
  it("requires the typed confirmation for irreversible actions", async () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog open onClose={() => {}} onConfirm={onConfirm} title="Delete rows?" confirmLabel="Delete 12 rows" tone="danger" typeToConfirm="IMP-0042" />);
    const btn = screen.getByRole("button", { name: "Delete 12 rows", hidden: true });
    expect(btn).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox", { hidden: true }), "IMP-0042");
    expect(btn).toBeEnabled();
    await userEvent.click(btn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

function ToastDemo({ onUndo }: { onUndo: () => void }) {
  const toast = useToast();
  const [n, setN] = useState(0);
  return (
    <button
      type="button"
      onClick={() => {
        setN(n + 1);
        toast("Archived 3 parties", { undo: onUndo });
      }}
    >
      archive
    </button>
  );
}

describe("Toast", () => {
  it("offers undo and dismisses itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const undo = vi.fn();
    render(
      <ToastProvider>
        <ToastDemo onUndo={undo} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText("archive"));
    expect(screen.getByRole("status")).toHaveTextContent("Archived 3 parties");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalled();
    expect(screen.queryByText("Archived 3 parties")).toBeNull();
    fireEvent.click(screen.getByText("archive"));
    await act(async () => {
      vi.advanceTimersByTime(8100);
    });
    expect(screen.queryByText("Archived 3 parties")).toBeNull();
    vi.useRealTimers();
  });
});

describe("Toast clears dialog footers", () => {
  it("lifts the toast stack while a footer reaches the bottom edge and restores it on close", () => {
    const rect = (top: number, bottom: number) => ({ top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect(window.innerHeight - 64, window.innerHeight));
    const { unmount } = render(
      <Dialog open onClose={() => {}} title="Add party" footer={<button type="button">Add party</button>}>
        <p>Body</p>
      </Dialog>,
    );
    expect(document.documentElement.style.getPropertyValue("--toast-lift")).toBe("64px");
    unmount();
    expect(document.documentElement.style.getPropertyValue("--toast-lift")).toBe("");
    spy.mockRestore();
  });
});
