import { act, render, screen } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { popModal, pushModal } from "@/components/ui/top-layer";
import { Providers } from "./helpers";

type Proto = Record<string, unknown>;
const saved: Array<[Proto, string, unknown]> = [];
let showPopover: ReturnType<typeof vi.fn>;

function define(proto: Proto, name: string, fn: unknown) {
  saved.push([proto, name, Object.getOwnPropertyDescriptor(proto, name)]);
  Object.defineProperty(proto, name, { value: fn, configurable: true, writable: true });
}

beforeEach(() => {
  showPopover = vi.fn();
  define(HTMLDialogElement.prototype as unknown as Proto, "showModal", function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  define(HTMLDialogElement.prototype as unknown as Proto, "close", function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  define(HTMLElement.prototype as unknown as Proto, "showPopover", showPopover);
  define(HTMLElement.prototype as unknown as Proto, "hidePopover", vi.fn());
});

afterEach(() => {
  for (const [proto, name, desc] of saved.reverse()) {
    if (desc) Object.defineProperty(proto, name, desc as PropertyDescriptor);
    else delete proto[name];
  }
  saved.length = 0;
});

const grabbed: { push: ReturnType<typeof useToast> } = { push: () => 0 };
const push = (text: string) => grabbed.push(text);
function Grab() {
  const toast = useToast();
  useEffect(() => {
    grabbed.push = toast;
  }, [toast]);
  return null;
}

function App({ one, two }: { one: boolean; two?: boolean }) {
  return (
    <Providers>
      <Grab />
      <Dialog open={one} onClose={() => {}} title="One">
        <p>body one</p>
        <Dialog open={!!two} onClose={() => {}} title="Two">
          <p>body two</p>
        </Dialog>
      </Dialog>
    </Providers>
  );
}

/** The region's classes on origin/dev (components/ui/toast.tsx), which must not change with no modal open. */
const REGION_CLASS =
  "pointer-events-none fixed inset-x-0 bottom-[max(calc(var(--toast-bottom,5rem)+env(safe-area-inset-bottom)),calc(var(--toast-lift,0px)+0.75rem))] z-[150] flex flex-col items-center gap-2 px-3 md:bottom-[calc(var(--toast-lift,0px)+1.5rem)] md:items-end md:px-6 print:hidden";

const regions = () => document.querySelectorAll('[aria-live="polite"]');
const dialogs = () => Array.from(document.querySelectorAll("dialog"));

describe("toast over a modal dialog", () => {
  it("renders in the page when no dialog is open", () => {
    render(<App one={false} />);
    act(() => void push("Hello"));
    expect(regions()).toHaveLength(1);
    const region = regions()[0]!;
    expect(region.closest("dialog")).toBeNull();
    expect(region.hasAttribute("popover")).toBe(false);
    expect(region.className).toBe(REGION_CLASS);
    expect(showPopover).not.toHaveBeenCalled();
  });

  it("moves into the open dialog as a popover", () => {
    const { rerender } = render(<App one={false} />);
    act(() => void push("Saved"));
    rerender(<App one />);
    expect(regions()).toHaveLength(1);
    const region = regions()[0]!;
    expect(region.closest("dialog")).toBe(dialogs()[0]);
    expect(region.getAttribute("popover")).toBe("manual");
    expect(showPopover.mock.contexts).toContain(region);
    expect(region).toHaveTextContent("Saved");
    expect(region.querySelector('button[aria-label="Dismiss"]')).not.toBeNull();
    expect(screen.getAllByText("Saved")).toHaveLength(1);
  });

  it("follows the top-most modal and returns to the page", () => {
    const { rerender } = render(<App one />);
    act(() => void push("First"));
    act(() => void push("Second"));
    const [d1, d2] = dialogs();
    expect(regions()).toHaveLength(1);
    expect(regions()[0]!.closest("dialog")).toBe(d1);

    rerender(<App one two />);
    expect(regions()).toHaveLength(1);
    expect(regions()[0]!.closest("dialog")).toBe(d2);

    rerender(<App one two={false} />);
    expect(regions()).toHaveLength(1);
    expect(regions()[0]!.closest("dialog")).toBe(d1);
    expect(regions()[0]).toHaveTextContent("First");
    expect(regions()[0]).toHaveTextContent("Second");

    rerender(<App one={false} />);
    expect(regions()).toHaveLength(1);
    expect(regions()[0]!.closest("dialog")).toBeNull();
    expect(regions()[0]).toHaveTextContent("First");
  });

  it("returns to the page when a dialog unmounts while open", () => {
    const { rerender } = render(<App one />);
    act(() => void push("Kept"));
    expect(regions()[0]!.closest("dialog")).not.toBeNull();
    rerender(
      <Providers>
        <Grab />
      </Providers>,
    );
    expect(regions()).toHaveLength(1);
    expect(regions()[0]!.closest("dialog")).toBeNull();
  });

  it("ignores an element that is not in the stack", () => {
    const stray = document.createElement("dialog");
    expect(() => popModal(stray)).not.toThrow();
    render(<App one={false} />);
    act(() => pushModal(stray));
    act(() => popModal(stray));
    act(() => popModal(stray));
    expect(regions()).toHaveLength(1);
    expect(regions()[0]!.closest("dialog")).toBeNull();
  });

  it("keeps the stack for a dialog that mounts already open under StrictMode", () => {
    render(
      <StrictMode>
        <App one />
      </StrictMode>,
    );
    act(() => void push("Strict"));
    expect(regions()).toHaveLength(1);
    expect(regions()[0]!.closest("dialog")).toBe(dialogs()[0]);
    expect(regions()[0]).toHaveTextContent("Strict");
  });

  it("returns to the page when the dialog is closed natively", () => {
    render(<App one />);
    act(() => void push("Native"));
    const d = dialogs()[0]!;
    expect(regions()[0]!.closest("dialog")).toBe(d);
    act(() => {
      d.close();
      d.dispatchEvent(new Event("close"));
    });
    expect(regions()).toHaveLength(1);
    expect(regions()[0]!.closest("dialog")).toBeNull();
    expect(regions()[0]).toHaveTextContent("Native");
  });
});
