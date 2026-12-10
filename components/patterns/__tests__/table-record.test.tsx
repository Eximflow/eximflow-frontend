import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { mockError } from "@/lib/api/core";
import { ArchiveDialog } from "../record/archive";
import { analyseConflict, resolvePatch, useRecordWrite } from "../record/conflict";
import { FieldList, InlineField } from "../record/fields";
import { DataTable, type TableColumn } from "../table/data-table";
import { renderWithProviders } from "./utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/x", useSearchParams: () => new URLSearchParams() }));

interface Row {
  id: string;
  ref: string;
  status: string;
  value: { amount: string; currency: string };
  base: { amount: string; currency: string };
}

const rows: Row[] = [
  { id: "1", ref: "SO-1", status: "open", value: { amount: "100.10", currency: "EUR" }, base: { amount: "108.50", currency: "USD" } },
  { id: "2", ref: "SO-2", status: "won", value: { amount: "50.00", currency: "USD" }, base: { amount: "50.00", currency: "USD" } },
  { id: "3", ref: "SO-3", status: "open", value: { amount: "0.40", currency: "USD" }, base: { amount: "0.40", currency: "USD" } },
];
const columns: TableColumn<Row>[] = [
  { id: "ref", header: "Order", kind: "ref", value: (r) => r.ref },
  { id: "status", header: "Status", value: (r) => r.status },
  { id: "value", header: "Value", kind: "money", money: (r) => r.value, base: (r) => r.base, sum: true },
];

describe("DataTable", () => {
  it("shows rows, sorts on a header click and totals in base currency", () => {
    renderWithProviders(<DataTable label="Orders" rows={rows} columns={columns} getRowId={(r) => r.id} fill={false} />);
    const table = screen.getByRole("table", { name: "Orders" });
    expect(within(table).getAllByRole("row")).toHaveLength(1 + 3 + 1);
    expect(screen.getByText("Total in base currency")).toBeInTheDocument();
    expect(screen.getByText("158.90")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Value" }));
    expect(screen.getByRole("columnheader", { name: /Value/ })).toHaveAttribute("aria-sort", "ascending");
    const refs = within(table).getAllByRole("row").slice(1, 4).map((r) => r.textContent);
    expect(refs[0]).toContain("SO-3");
  });

  it("a click on a row's action menu runs that action, not the row's open", async () => {
    const onRowOpen = vi.fn();
    const onSelect = vi.fn();
    renderWithProviders(
      <DataTable label="Orders" rows={rows} columns={columns} getRowId={(r) => r.id} fill={false} onRowOpen={onRowOpen} rowActions={() => [{ id: "x", label: "Transfer", onSelect }]} />,
    );
    const trigger = screen.getAllByRole("button", { name: /actions/i })[0];
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    const item = await screen.findByRole("menuitem", { name: "Transfer" });
    fireEvent.click(item);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onRowOpen).not.toHaveBeenCalled();
  });

  it("selects rows (shift for ranges) and runs a bulk action", () => {
    const run = vi.fn();
    renderWithProviders(<DataTable label="Orders" rows={rows} columns={columns} getRowId={(r) => r.id} fill={false} bulkActions={[{ id: "a", label: "Archive", run }]} />);
    const boxes = screen.getAllByRole("checkbox", { name: "Select row" });
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[2], { shiftKey: true });
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(run.mock.calls[0][0].map((r: Row) => r.id)).toEqual(["1", "2", "3"]);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("3 selected")).not.toBeInTheDocument();
  });

  it("groups rows with counts and sums", () => {
    renderWithProviders(<DataTable label="Orders" rows={rows} columns={columns} getRowId={(r) => r.id} fill={false} groupBy="status" groups={[{ id: "status", label: "Status", value: (r) => r.status, order: ["won", "open"] }]} />);
    const headers = screen.getAllByRole("rowheader");
    expect(headers[0]).toHaveTextContent("won");
    expect(headers[1]).toHaveTextContent("open2");
    fireEvent.click(within(headers[1]).getByRole("button"));
    expect(screen.queryByText("SO-1")).not.toBeInTheDocument();
  });

  it("edits a cell inline and rolls back with a message when saving fails", async () => {
    const save = vi.fn().mockRejectedValue(mockError(409, "This order is locked."));
    const cols: TableColumn<Row>[] = [columns[0], { id: "status", header: "Status", value: (r) => r.status, edit: { type: "text", save } }];
    renderWithProviders(<DataTable label="Orders" rows={rows.slice(0, 1)} columns={cols} getRowId={(r) => r.id} fill={false} />);
    fireEvent.click(screen.getByRole("button", { name: /Status: open. Edit/ }));
    const input = screen.getByRole("textbox", { name: "Edit Status" });
    fireEvent.change(input, { target: { value: "won" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(save).toHaveBeenCalledWith(rows[0], "won");
    expect(await screen.findByText(/Couldn't save Status: This order is locked./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Status: open. Edit/ })).toBeInTheDocument();
  });

  it("moves between rows with the keyboard and opens with Enter", () => {
    const open = vi.fn();
    renderWithProviders(<DataTable label="Orders" rows={rows} columns={columns} getRowId={(r) => r.id} fill={false} onRowOpen={open} />);
    const first = screen.getAllByRole("row")[1];
    first.focus();
    fireEvent.keyDown(first, { key: "j" });
    const second = screen.getAllByRole("row")[2];
    fireEvent.keyDown(second, { key: "Enter" });
    expect(open).toHaveBeenCalledWith(rows[1]);
  });
});

interface Rec {
  id: string;
  version: number;
  incoterm: string;
  due: string;
  notes: string | null;
}

describe("conflicts (W-05)", () => {
  const fields = [
    { key: "incoterm", label: "Incoterm" },
    { key: "due", label: "Due" },
    { key: "notes", label: "Notes" },
  ];
  it("separates clashes from their other changes", () => {
    const base: Rec = { id: "1", version: 1, incoterm: "FOB", due: "2026-12-10", notes: null };
    const theirs: Rec = { ...base, version: 2, incoterm: "CIF", notes: "Buyer asked" };
    const state = analyseConflict(base, theirs, { incoterm: "DAP", due: "2026-12-12" }, fields);
    expect(state.clashes).toEqual(["incoterm"]);
    expect(state.theirOnly).toEqual(["notes"]);
    expect(resolvePatch(state, { incoterm: "theirs" })).toEqual({ due: "2026-12-12" });
    expect(resolvePatch(state, { incoterm: "mine" })).toEqual({ incoterm: "DAP", due: "2026-12-12" });
  });

  function Harness({ server }: { server: { rec: Rec } }) {
    const [rec, setRec] = useState<Rec>({ id: "1", version: 1, incoterm: "FOB", due: "2026-12-10", notes: null });
    const write = useRecordWrite<Rec>({
      record: rec,
      noun: "order",
      fields,
      save: async (patch, ifMatch) => {
        if (ifMatch !== `W/"${server.rec.version}"`) throw mockError(412, "changed", { current_version: server.rec.version });
        server.rec = { ...server.rec, ...patch, version: server.rec.version + 1 };
        return server.rec;
      },
      reload: async () => server.rec,
      onSaved: setRec,
      authorOf: () => "Arjun Mehta",
    });
    return (
      <>
        <FieldList>
          <InlineField label="Incoterm" value={rec.incoterm} display={rec.incoterm} onSave={(v) => write.save({ incoterm: v })} />
        </FieldList>
        <span data-testid="state">{`${rec.version}:${rec.incoterm}:${rec.notes ?? ""}`}</span>
        {write.dialog}
      </>
    );
  }

  it("asks field by field on a 412, then saves against their version", async () => {
    const server = { rec: { id: "1", version: 2, incoterm: "CIF", due: "2026-12-10", notes: "Buyer asked" } as Rec };
    renderWithProviders(<Harness server={server} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Incoterm" }));
    const input = screen.getByRole("textbox", { name: "Incoterm" });
    fireEvent.change(input, { target: { value: "DAP" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Someone else changed this order")).toBeInTheDocument();
    expect(screen.getByText(/Arjun Mehta saved this order/)).toBeInTheDocument();
    expect(screen.getByText("Buyer asked")).toBeInTheDocument();
    // The dialog's content is only accessible once its effect has called showModal(): wait for the button, don't query at once.
    fireEvent.click(await screen.findByRole("button", { name: "Save with my choices" }));
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("3:DAP:Buyer asked"));
  });

  it("keeps their version when the person discards their edit", async () => {
    const server = { rec: { id: "1", version: 2, incoterm: "CIF", due: "2026-12-10", notes: null } as Rec };
    renderWithProviders(<Harness server={server} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Incoterm" }));
    const input = screen.getByRole("textbox", { name: "Incoterm" });
    fireEvent.change(input, { target: { value: "EXW" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(await screen.findByRole("button", { name: "Discard my edit" }));
    expect(server.rec.incoterm).toBe("CIF");
  });
});

describe("ArchiveDialog (W-04)", () => {
  it("lists dependents with links on a 409 has_dependents", async () => {
    const onConfirm = vi.fn().mockRejectedValue(mockError(409, "used", { code: "has_dependents", dependents: [{ subject_type: "shipment", label: "Shipments", count: 2, refs: ["EXP-0418"] }] }));
    renderWithProviders(<ArchiveDialog open onClose={vi.fn()} label="SO-26-0142" noun="sales order" onConfirm={onConfirm} reasons={["Buyer cancelled"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Buyer cancelled" }));
    fireEvent.click(screen.getByRole("button", { name: "Archive SO-26-0142" }));
    expect(onConfirm).toHaveBeenCalledWith("Buyer cancelled");
    expect(await screen.findByText("SO-26-0142 is still in use")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "EXP-0418" })).toHaveAttribute("href", "/shipments?q=EXP-0418");
    expect(screen.getByText("+1")).toBeInTheDocument();
  });

  it("needs a reason to cancel", () => {
    const onConfirm = vi.fn();
    renderWithProviders(<ArchiveDialog open onClose={vi.fn()} mode="cancel" label="SO-1" noun="sales order" onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel SO-1" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Say why");
  });
});

describe("InlineField", () => {
  it("validates before saving and shows Hidden for your role", () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(
      <FieldList>
        <InlineField label="Margin" value="12.5" display="12.5%" field={{ type: "decimal", scale: 1 }} onSave={onSave} />
        <InlineField label="Unit cost" value="" display="" hidden />
      </FieldList>,
    );
    expect(screen.getByText("Hidden for your role")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit Margin" }));
    const input = screen.getByRole("textbox", { name: "Margin" });
    fireEvent.change(input, { target: { value: "12.55" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Use at most 1 decimal place");
    fireEvent.change(input, { target: { value: "13" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSave).toHaveBeenCalledWith("13");
  });
});
