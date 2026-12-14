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
  it.each(["Tally", "Voice notes"])("wraps Tab both ways in %s and restores focus on cancel", async (title) => {
    const user = userEvent.setup();
    function Example() {
      const [open, setOpen] = useState(false);
      const [label, setLabel] = useState("");
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          <Dialog open={open} onClose={() => setOpen(false)} title={title} footer={<button disabled={!label}>Save</button>}>
            {title === "Tally" ? (
              <input value={label} onChange={(e) => setLabel(e.target.value)} />
            ) : (
              <>
                <button>Record</button>
                <button role="combobox" aria-expanded="false" aria-controls="languages">Detect automatically</button>
                <button>Cancel</button>
              </>
            )}
            <button hidden>Hidden</button>
            <button tabIndex={-1}>Skip</button>
          </Dialog>
          <button>Outside</button>
        </>
      );
    }
    render(<Example />);
    const opener = screen.getByText("Open");
    await user.click(opener);
    const close = screen.getByRole("button", { name: "Close" });
    const last = title === "Tally" ? screen.getByRole("textbox") : screen.getByText("Cancel");
    close.focus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab();
    expect(title === "Tally" ? last : screen.getByText("Record")).toHaveFocus();
    if (title === "Tally") {
      await user.keyboard("Office");
      await user.tab();
      expect(screen.getByText("Save")).toHaveFocus();
      await user.tab();
      expect(close).toHaveFocus();
    }
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(opener).toHaveFocus();
  });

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
  const rect = (top: number, bottom: number) => ({ top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  const lift = () => document.documentElement.style.getPropertyValue("--toast-lift");
  const H = window.innerHeight;
  function mockRects(byLabel: Record<string, DOMRect>) {
    return vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const label = this.querySelector("button")?.textContent ?? "";
      return byLabel[label] ?? rect(0, 0);
    });
  }
  const footerDialog = (label: string) => (
    <Dialog key={label} open onClose={() => {}} title={label} footer={<button type="button">{label}</button>}>
      <p>Body</p>
    </Dialog>
  );

  it("lifts while a footer reaches the bottom edge and restores it on close", () => {
    const spy = mockRects({ A: rect(H - 64, H) });
    const { unmount } = render(footerDialog("A"));
    expect(lift()).toBe("64px");
    unmount();
    expect(lift()).toBe("");
    spy.mockRestore();
  });

  it("recomputes to the remaining footer when two are removed in reverse order", () => {
    const spy = mockRects({ A: rect(H - 64, H), B: rect(H - 120, H) });
    const a = render(footerDialog("A"));
    const b = render(footerDialog("B"));
    expect(lift()).toBe("120px");
    b.unmount();
    expect(lift()).toBe("64px");
    a.unmount();
    expect(lift()).toBe("");
    spy.mockRestore();
  });

  it("does not lift for a footer away from the bottom", () => {
    const spy = mockRects({ A: rect(200, 264) });
    const { unmount } = render(footerDialog("A"));
    expect(lift()).toBe("");
    unmount();
    spy.mockRestore();
  });
});
