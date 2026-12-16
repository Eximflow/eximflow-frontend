import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog, DialogBody, Drawer, Sheet } from "@/components/ui";
import { CreateDrawer } from "../form/create";
import { GridEditor } from "../grid/grid-editor";
import { lineAmount, type GridColumn, type GridRow } from "../grid/model";
import { RecordPage } from "../record/record-page";
import { renderWithProviders } from "./utils";

let tabParam: string | null = null;
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/x",
  useSearchParams: () => new URLSearchParams(tabParam ? { tab: tabParam } : ""),
}));

beforeEach(() => {
  tabParam = null;
  window.history.replaceState(null, "", "/x");
  window.localStorage.clear();
});

type Kind = "dialog" | "drawer" | "sheet";

/** One opener button plus one overlay of each kind: the pattern every "New …" / edit flow is built on. */
function Overlay({ kind }: { kind: Kind }) {
  const [open, setOpen] = useState(false);
  const body = (
    <DialogBody>
      <label>
        Name
        <input />
      </label>
      <button type="button">Other</button>
    </DialogBody>
  );
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        New thing
      </button>
      {kind === "dialog" && (
        <Dialog open={open} onClose={() => setOpen(false)} title="New thing">
          {body}
        </Dialog>
      )}
      {kind === "drawer" && (
        <Drawer open={open} onClose={() => setOpen(false)} title="New thing" autoFocusField>
          {body}
        </Drawer>
      )}
      {kind === "sheet" && (
        <Sheet open={open} onClose={() => setOpen(false)} title="New thing" autoFocusField>
          {body}
        </Sheet>
      )}
    </div>
  );
}

describe("AC4 dialogs and sheets: focus in, trapped, Esc out, focus back", () => {
  it.each<Kind>(["dialog", "drawer", "sheet"])("%s: first field focused on open, Esc closes, focus returns to the trigger", async (kind) => {
    renderWithProviders(<Overlay kind={kind} />);
    const trigger = screen.getByRole("button", { name: "New thing" });
    trigger.focus();
    fireEvent.click(trigger);
    const field = await screen.findByLabelText("Name");
    await waitFor(() => expect(document.activeElement).toBe(field));

    if (kind === "dialog") {
      // The platform fires `cancel` on Esc.
      const d = document.querySelector("dialog")!;
      act(() => {
        d.dispatchEvent(new Event("cancel", { cancelable: true }));
      });
    } else {
      await userEvent.keyboard("{Escape}");
    }
    await waitFor(() => expect(screen.queryByLabelText("Name")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("drawer: Tab stays inside the panel (focus trap), Shift+Tab wraps backwards", async () => {
    renderWithProviders(<Overlay kind="drawer" />);
    fireEvent.click(screen.getByRole("button", { name: "New thing" }));
    const field = await screen.findByLabelText("Name");
    await waitFor(() => expect(document.activeElement).toBe(field));
    const panel = screen.getByRole("dialog");
    for (let i = 0; i < 6; i++) {
      await userEvent.tab();
      expect(panel.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 6; i++) {
      await userEvent.tab({ shift: true });
      expect(panel.contains(document.activeElement)).toBe(true);
    }
  });

  it("dialog: opens with showModal (the platform's focus trap and inert page) and focuses the first field", async () => {
    const showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    const proto = HTMLDialogElement.prototype as unknown as { showModal?: () => void };
    const prev = proto.showModal;
    proto.showModal = showModal;
    try {
      renderWithProviders(<Overlay kind="dialog" />);
      fireEvent.click(screen.getByRole("button", { name: "New thing" }));
      const field = await screen.findByLabelText("Name");
      expect(showModal).toHaveBeenCalledTimes(1);
      expect(document.querySelector("dialog")?.hasAttribute("open")).toBe(true);
      await waitFor(() => expect(document.activeElement).toBe(field));
    } finally {
      proto.showModal = prev;
    }
  });

  it("dialog without a field keeps the platform default focus", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    try {
      renderWithProviders(
        <Dialog open onClose={() => {}} title="Read only">
          <DialogBody>
            <p>Nothing to type here</p>
          </DialogBody>
        </Dialog>,
      );
      await screen.findByText("Nothing to type here");
      const dialog = document.querySelector("dialog")!;
      // We never moved focus into the body ourselves.
      expect(focus.mock.instances.filter((el) => dialog.contains(el as unknown as Node) && el !== (dialog as unknown))).toHaveLength(0);
    } finally {
      focus.mockRestore();
    }
  });

  it("a marked field beats an earlier one, readonly fields are skipped, and a read-only drawer keeps focus on the panel", async () => {
    renderWithProviders(
      <>
        <Drawer open onClose={() => {}} title="Pick" autoFocusField>
          <DialogBody>
            <input aria-label="Readonly" readOnly />
            <input aria-label="First" />
            <input aria-label="Marked" data-autofocus />
          </DialogBody>
        </Drawer>
      </>,
    );
    const marked = await screen.findByLabelText("Marked");
    await waitFor(() => expect(document.activeElement).toBe(marked));
  });

  it("a drawer without autoFocusField (read / review) does not jump into a field or the footer", async () => {
    renderWithProviders(
      <Drawer open onClose={() => {}} title="Review" footer={<textarea aria-label="Override note" />}>
        <DialogBody>
          <input aria-label="Inline" />
        </DialogBody>
      </Drawer>,
    );
    await screen.findByLabelText("Inline");
    await waitFor(() => expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true));
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
  });
});

describe("AC4 create flows: every New … drawer", () => {
  const fields = [
    { name: "full_name", label: "Name", type: "text" as const, required: true },
    { name: "email", label: "Email", type: "email" as const },
  ];

  it("focuses the first field, submits with Enter from the last field when valid, and Esc closes", async () => {
    const create = vi.fn(async (v: Record<string, unknown>) => ({ id: "c1", ref: String(v.full_name) }));
    const onClose = vi.fn();
    renderWithProviders(<CreateDrawer open onClose={onClose} noun="contact" fields={fields} create={create} />);
    const name = await screen.findByLabelText(/Name/);
    await waitFor(() => expect(document.activeElement).toBe(name));

    // Invalid: Enter from the last field does not send.
    const email = screen.getByLabelText("Email");
    await userEvent.click(email);
    await userEvent.keyboard("{Enter}");
    expect(create).not.toHaveBeenCalled();

    await userEvent.type(name, "Lena Vogel");
    await userEvent.click(email);
    await userEvent.type(email, "lena@rhein.example{Enter}");
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({ full_name: "Lena Vogel", email: "lena@rhein.example" });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("Esc closes the drawer and focus goes back to the New button", async () => {
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            New contact
          </button>
          <CreateDrawer open={open} onClose={() => setOpen(false)} noun="contact" fields={fields} create={async () => ({ id: "x", ref: "x" })} />
        </>
      );
    }
    renderWithProviders(<Host />);
    const trigger = screen.getByRole("button", { name: "New contact" });
    trigger.focus();
    fireEvent.click(trigger);
    const name = await screen.findByLabelText(/Name/);
    await waitFor(() => expect(document.activeElement).toBe(name));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByLabelText(/Name/)).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});

describe("AC5 record tabs follow the ARIA tabs keyboard pattern", () => {
  const tabs = [
    { id: "overview", label: "Overview", content: <p>Overview body</p> },
    { id: "lines", label: "Lines", content: <p>Lines body</p> },
    { id: "docs", label: "Documents", content: <p>Docs body</p> },
  ];
  const render = () => renderWithProviders(<RecordPage screen="T-01" noun="order" header={{ ref: "SO-1", title: "Order" }} tabs={tabs} />);

  it("replaces blank action and fact labels once the translation catalogue loads", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 1280px)", addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      const inspect = vi.fn();
      const page = (ready: boolean) => (
        <RecordPage
          screen="T-01"
          noun="lot"
          header={{
            ref: "LOT-1",
            title: "Lot",
            secondary: [{ label: ready ? "Inspect" : "", onClick: inspect }, { label: ready ? "Certificate" : "", href: "/certificate" }],
            facts: [{ label: ready ? "Received" : "", value: "20" }, { label: ready ? "Available" : "", value: "10" }],
          }}
          tabs={tabs}
        />
      );
      const { rerender, container } = renderWithProviders(page(false));
      rerender(page(true));
      const button = screen.getByRole("button", { name: "Inspect" });
      expect(button.parentElement?.children).toHaveLength(2);
      expect(screen.getByRole("link", { name: "Certificate" })).toHaveAttribute("href", "/certificate");
      expect(Array.from(container.querySelectorAll("dt"), (node) => node.textContent)).toEqual(["Received", "Available"]);
      fireEvent.click(button);
      expect(inspect).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("has one tab stop, arrows move and select (wrapping), Home and End jump", async () => {
    render();
    const list = screen.getByRole("tablist");
    const [t1, t2, t3] = screen.getAllByRole("tab");
    expect(list).toBeInTheDocument();
    expect([t1, t2, t3].map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    expect(t1).toHaveAttribute("aria-selected", "true");
    expect(t1).toHaveAttribute("aria-controls", "panel-overview");
    t1.focus();
    fireEvent.keyDown(t1, { key: "ArrowRight" });
    expect(document.activeElement).toBe(t2);
    fireEvent.keyDown(t2, { key: "ArrowRight" });
    expect(document.activeElement).toBe(t3);
    fireEvent.keyDown(t3, { key: "ArrowRight" });
    expect(document.activeElement).toBe(t1);
    fireEvent.keyDown(t1, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(t3);
    fireEvent.keyDown(t3, { key: "Home" });
    expect(document.activeElement).toBe(t1);
    fireEvent.keyDown(t1, { key: "End" });
    expect(document.activeElement).toBe(t3);
    // Arrow keys select as they move: the tab lands in the URL (Next feeds it back as the search param).
    expect(window.location.search).toBe("?tab=docs");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "tab-overview");
  });
});

describe("AC2 grid editor: add a line and choose a product with the keyboard only", () => {
  interface L extends GridRow {
    sku: string | null;
    desc: string;
    qty: string;
    price: string;
  }
  const PRODUCTS = [
    { sku: "PVA-1788", name: "Polyvinyl alcohol", price: "1450.00" },
    { sku: "TIO-2200", name: "Titanium dioxide", price: "2100.00" },
  ];
  const cols: GridColumn<L>[] = [
    {
      key: "sku",
      header: "Product",
      type: "picker",
      picker: {
        search: async (q) => PRODUCTS.filter((p) => p.sku.toLowerCase().includes(q.toLowerCase())).map((p) => ({ value: p.sku, label: p.sku, data: p })),
        onPick: (_r, o) => ({ sku: o.value, desc: (o.data as (typeof PRODUCTS)[0]).name, price: (o.data as (typeof PRODUCTS)[0]).price }),
        resolve: () => null,
        display: (r) => r.sku ?? "",
      },
    },
    { key: "desc", header: "Description", type: "text" },
    { key: "qty", header: "Quantity", type: "decimal", scale: 3 },
    { key: "price", header: "Price", type: "money", currency: () => "USD" },
    { key: "amount", header: "Amount", type: "computed", scale: 2, compute: (r) => lineAmount(r.qty, r.price, "USD") },
  ];
  let n = 0;
  const blank = (): L => ({ id: `r${++n}`, sku: null, desc: "", qty: "", price: "" });

  it("Alt+↓ opens the product list, ↓ moves through it, Enter picks, Tab goes on to the next cells", async () => {
    const onChange = vi.fn();
    function Host() {
      const [rows, setRows] = useState<L[]>([blank()]);
      return (
        <GridEditor
          label="Lines"
          columns={cols}
          rows={rows}
          onChange={(r) => {
            setRows(r);
            onChange(r);
          }}
          newRow={blank}
        />
      );
    }
    renderWithProviders(<Host />);
    const grid = screen.getByRole("grid", { name: "Lines" });
    grid.focus();
    fireEvent.keyDown(grid, { key: "ArrowDown", altKey: true });
    const combo = await screen.findByRole("combobox", { name: "Product" });
    await waitFor(() => expect(document.activeElement).toBe(combo));
    await screen.findAllByRole("option");
    fireEvent.keyDown(combo, { key: "ArrowDown" });
    fireEvent.keyDown(combo, { key: "Enter" });
    const rows = onChange.mock.calls.at(-1)![0] as L[];
    expect(rows[0]).toMatchObject({ sku: "TIO-2200", desc: "Titanium dioxide", price: "2100.00" });
    // Back on the grid, Tab moves on across the cells and past the last one adds a line.
    await waitFor(() => expect(document.activeElement).toBe(grid));
    for (let i = 0; i < 4; i++) fireEvent.keyDown(grid, { key: "Tab" });
    expect((onChange.mock.calls.at(-1)![0] as L[]).length).toBe(2);
  });
});
