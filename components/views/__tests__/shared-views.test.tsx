import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { FindProvider, SearchField } from "@/components/search/find";
import { Combobox } from "@/components/ui/combobox";
import { ToastProvider } from "@/components/ui/toast";
import { Board, type BoardColumn } from "@/components/views";

interface Card {
  id: string;
  name: string;
}

const base: BoardColumn<Card>[] = [
  { key: "todo", label: "To do", items: [{ id: "a", name: "Alpha" }] },
  { key: "doing", label: "Doing", items: [] },
  { key: "done", label: "Done", items: [] },
];

function renderBoard(onMove: (c: Card, from: string, to: string) => Promise<unknown>, check?: (c: Card, from: string, to: string) => string | null) {
  return render(
    <ToastProvider>
      <Board label="Test board" columns={base} getId={(c) => c.id} getLabel={(c) => c.name} renderCard={(c) => <span>{c.name}</span>} move={{ onMove, check }} />
    </ToastProvider>,
  );
}

const col = (name: RegExp) => screen.getByRole("group", { name });

describe("Board", () => {
  it("moves a card with the keyboard and keeps it there while the save is pending", async () => {
    let resolve!: () => void;
    const onMove = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    renderBoard(onMove);
    const card = within(col(/^To do/)).getByText("Alpha").closest("[aria-roledescription]") as HTMLElement;
    card.focus();
    fireEvent.keyDown(card, { key: " " });
    fireEvent.keyDown(card, { key: "ArrowRight" });
    fireEvent.keyDown(card, { key: " " });
    expect(onMove).toHaveBeenCalledWith({ id: "a", name: "Alpha" }, "todo", "doing");
    expect(within(col(/^Doing/)).getByText("Alpha")).toBeInTheDocument();
    expect(within(col(/^To do/)).queryByText("Alpha")).toBeNull();
    await act(async () => resolve());
    expect(within(col(/^Doing/)).getByText("Alpha")).toBeInTheDocument();
  });

  it("puts the card back and says why when the save fails", async () => {
    const onMove = vi.fn(() => Promise.reject(new Error("Booking isn't confirmed yet")));
    renderBoard(onMove);
    const card = within(col(/^To do/)).getByText("Alpha").closest("[aria-roledescription]") as HTMLElement;
    fireEvent.keyDown(card, { key: " " });
    fireEvent.keyDown(card, { key: "ArrowRight" });
    fireEvent.keyDown(card, { key: "Enter" });
    await waitFor(() => expect(within(col(/^To do/)).getByText("Alpha")).toBeInTheDocument());
    expect(screen.getAllByText(/Booking isn't confirmed yet/).length).toBeGreaterThan(0);
  });

  it("refuses a drop the check rejects, without calling the server", () => {
    const onMove = vi.fn(() => Promise.resolve());
    renderBoard(onMove, (_c, _f, to) => (to === "done" ? "Finish the work first" : null));
    const card = within(col(/^To do/)).getByText("Alpha").closest("[aria-roledescription]") as HTMLElement;
    fireEvent.keyDown(card, { key: " " });
    fireEvent.keyDown(card, { key: "ArrowRight" });
    fireEvent.keyDown(card, { key: "ArrowRight" });
    expect(within(col(/^Done/)).getByText("Finish the work first")).toBeInTheDocument();
    fireEvent.keyDown(card, { key: " " });
    expect(onMove).not.toHaveBeenCalled();
    expect(within(col(/^To do/)).getByText("Alpha")).toBeInTheDocument();
  });

  it("Escape cancels a keyboard move", () => {
    const onMove = vi.fn(() => Promise.resolve());
    renderBoard(onMove);
    const card = within(col(/^To do/)).getByText("Alpha").closest("[aria-roledescription]") as HTMLElement;
    fireEvent.keyDown(card, { key: " " });
    fireEvent.keyDown(card, { key: "ArrowRight" });
    fireEvent.keyDown(card, { key: "Escape" });
    expect(onMove).not.toHaveBeenCalled();
  });
});

describe("Combobox", () => {
  function Harness({ onCreate }: { onCreate?: (q: string) => void }) {
    const [v, setV] = useState("");
    return (
      <>
        <label htmlFor="buyer">Customer</label>
        <Combobox
          id="buyer"
          value={v}
          onChange={setV}
          options={[
            { value: "rhein", label: "Demo Chemie Handel GmbH", hint: "DE" },
            { value: "busan", label: "Demo Textile Co.", hint: "KR" },
          ]}
          create={onCreate ? { label: (q) => `Add “${q}”`, onCreate } : undefined}
        />
        <output>{v}</output>
      </>
    );
  }

  it("filters as you type and picks with Enter", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "Customer" });
    fireEvent.change(input, { target: { value: "textile" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByRole("status", { hidden: true })).toHaveTextContent("busan");
    expect(input).toHaveValue("Demo Textile Co.");
  });

  it("offers to add a name that isn't in the list", () => {
    const onCreate = vi.fn();
    render(<Harness onCreate={onCreate} />);
    const input = screen.getByRole("combobox", { name: "Customer" });
    fireEvent.change(input, { target: { value: "Kobe Tools" } });
    fireEvent.click(screen.getByRole("option", { name: /Add “Kobe Tools”/ }));
    expect(onCreate).toHaveBeenCalledWith("Kobe Tools");
  });
});

describe("⌘F / Ctrl+F", () => {
  it("focuses the page's search field", () => {
    function Page() {
      const [q, setQ] = useState("");
      return <SearchField value={q} onChange={setQ} label="Search shipments" />;
    }
    render(
      <FindProvider>
        <Page />
      </FindProvider>,
    );
    const field = screen.getByRole("searchbox", { name: "Search shipments" });
    // jsdom has no layout, so give the field an offsetParent like a visible element has.
    Object.defineProperty(field, "offsetParent", { get: () => document.body });
    const ev = new KeyboardEvent("keydown", { key: "f", ctrlKey: true, cancelable: true });
    window.dispatchEvent(ev);
    expect(document.activeElement).toBe(field);
    expect(ev.defaultPrevented).toBe(true);
  });

  it("opens the find bar on pages without a search field", () => {
    render(
      <FindProvider>
        <main>
          <p>Approval limits</p>
        </main>
      </FindProvider>,
    );
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "f", metaKey: true, cancelable: true }));
    });
    expect(screen.getByRole("search", { name: "Find on this page" })).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Find on this page" }));
  });
});
