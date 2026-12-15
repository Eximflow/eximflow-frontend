import { act, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { GridEditor } from "../grid/grid-editor";
import { allErrors, applyPaste, guessMapping, isBlankRow, lineAmount, looksLikeHeader, normalize, parseTSV, toTSV, validateCell, type GridColumn, type GridRow, type Messages } from "../grid/model";
import { renderWithProviders } from "./utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

interface L extends GridRow {
  sku: string | null;
  desc: string;
  qty: string;
  unit: string;
  price: string;
}

const PRODUCTS = [{ sku: "PVA-1788", name: "Polyvinyl alcohol", price: "1450.00", unit: "MT" }];

const cols: GridColumn<L>[] = [
  {
    key: "sku",
    header: "Product",
    type: "picker",
    aliases: ["sku", "item"],
    picker: {
      search: async (q) => PRODUCTS.filter((p) => p.sku.toLowerCase().includes(q.toLowerCase())).map((p) => ({ value: p.sku, label: p.sku, data: p })),
      onPick: (_r, o) => ({ sku: o.value, desc: (o.data as (typeof PRODUCTS)[0]).name, price: (o.data as (typeof PRODUCTS)[0]).price, unit: "MT" }),
      resolve: (text) => (PRODUCTS.find((p) => p.sku === text) ? { value: text, label: text, data: PRODUCTS.find((p) => p.sku === text) } : null),
      display: (r) => r.sku ?? "",
    },
  },
  { key: "desc", header: "Description", type: "text", required: true },
  { key: "qty", header: "Quantity", type: "decimal", scale: 3, required: true, aliases: ["qty"] },
  { key: "unit", header: "Unit", type: "select", options: [{ value: "MT", label: "MT" }, { value: "BAG", label: "Bags" }] },
  { key: "price", header: "Price", type: "money", currency: () => "USD" },
  { key: "amount", header: "Amount", type: "computed", scale: 2, compute: (r) => lineAmount(r.qty, r.price, "USD") },
];

const M: Messages = { required: (h) => `${h} required`, number: "number", wholeNumber: "whole", decimals: (n) => `max ${n}`, min: (m) => `min ${m}`, choose: "choose", pick: "pick" };
let n = 0;
const blank = (): L => ({ id: `r${++n}`, sku: null, desc: "", qty: "", unit: "", price: "" });

describe("grid model", () => {
  it("parses Excel clipboard text (quotes, tabs and newlines inside cells, CRLF, trailing newline)", () => {
    expect(parseTSV('a\tb\r\n"x\ty"\t"line1\nline2"\r\n')).toEqual([
      ["a", "b"],
      ["x\ty", "line1\nline2"],
    ]);
    expect(parseTSV('He said ""hi""\t1')).toEqual([['He said ""hi""', "1"]]);
    expect(parseTSV(toTSV([["a\tb", 'q"t'], ["c", ""]]))).toEqual([
      ["a\tb", 'q"t'],
      ["c", ""],
    ]);
  });

  it("guesses columns from headers and aliases", () => {
    expect(guessMapping(["SKU", "Description", "Qty", "UOM", "Price"], cols)).toEqual(["sku", "desc", "qty", null, "price"]);
    expect(looksLikeHeader(["SKU", "Qty"], cols)).toBe(true);
    expect(looksLikeHeader(["PVA-1788", "12.5"], cols)).toBe(false);
  });

  it("normalises numbers and choices", () => {
    expect(normalize(cols[2], "1.234,5")).toBe("1234.5");
    expect(normalize(cols[3], "bags")).toBe("BAG");
  });

  it("validates per cell, ignoring blank rows", () => {
    const r: L = { id: "x", sku: null, desc: "", qty: "1.2345", unit: "KG", price: "10.005" };
    expect(validateCell(cols[1], r, M)).toBe("Description required");
    expect(validateCell(cols[2], r, M)).toBe("max 3");
    expect(validateCell(cols[3], r, M)).toBe("choose");
    expect(validateCell(cols[4], r, M)).toBe("max 2");
    expect(isBlankRow(blank(), cols)).toBe(true);
    expect(allErrors([blank(), r], cols, M).every((e) => e.row === 1)).toBe(true);
  });

  it("computes line amounts exactly", () => {
    expect(lineAmount("18.400", "1450.00", "USD")).toBe("26680.00");
    expect(lineAmount("3", "0.1", "USD")).toBe("0.30");
    expect(lineAmount("1000", "1.5", "JPY")).toBe("1500");
  });

  it("pastes into rows, resolves known SKUs and flags unknown ones", () => {
    const res = applyPaste([blank()], cols, [["PVA-1788", "", "2"], ["NOPE-1", "Thing", "1,5"]], { row: 0, col: 0 }, blank);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]).toMatchObject({ sku: "PVA-1788", desc: "Polyvinyl alcohol", qty: "2", price: "1450.00" });
    expect(res.rows[1]).toMatchObject({ sku: "NOPE-1", sku__unresolved: "NOPE-1", qty: "1.5" });
    expect(validateCell(cols[0], res.rows[1], M)).toBe("pick");
  });

  it("pastes with a column mapping", () => {
    const res = applyPaste([], cols, [["2", "Bags item"]], { row: 0, col: 0 }, blank, ["qty", "desc"]);
    expect(res.rows[0]).toMatchObject({ qty: "2", desc: "Bags item" });
  });
});

function Harness({ onChange }: { onChange?: (rows: L[]) => void }) {
  const [rows, setRows] = useState<L[]>([{ id: "a", sku: "PVA-1788", desc: "Polyvinyl alcohol", qty: "2", unit: "MT", price: "1450.00" }]);
  return (
    <GridEditor
      label="Lines"
      columns={cols}
      rows={rows}
      onChange={(r) => {
        setRows(r);
        onChange?.(r);
      }}
      newRow={blank}
      totals={(r) => [{ label: "Subtotal", value: r.map((x) => lineAmount(x.qty, x.price, "USD") ?? "").join("+") }]}
    />
  );
}

const cell = (r: number, c: number) => screen.getByRole("grid").querySelector(`[aria-colindex="${c + 1}"]`) && screen.getAllByRole("row")[r + 1].querySelectorAll("[role=gridcell]")[c] as HTMLElement;

describe("GridEditor", () => {
  it("moves with the arrow keys, edits by typing and commits with Enter (adding a row at the end)", () => {
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);
    const grid = screen.getByRole("grid", { name: "Lines" });
    grid.focus();
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(cell(0, 2)).toHaveAttribute("data-active", "true");
    fireEvent.keyDown(grid, { key: "5" });
    const input = screen.getByRole("textbox", { name: "Quantity" });
    fireEvent.change(input, { target: { value: "5,25" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const rows = onChange.mock.calls.at(-1)![0] as L[];
    expect(rows[0].qty).toBe("5.25");
    expect(rows).toHaveLength(2);
    expect(screen.getByText("7612.50")).toBeInTheDocument();
  });

  it("pastes tab-separated rows from Excel at the active cell", () => {
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);
    const grid = screen.getByRole("grid");
    grid.focus();
    fireEvent.paste(grid, { clipboardData: { getData: () => "PVA-1788\t\t3\nNEW-9\tSecond\t4,5\n" } });
    const rows = onChange.mock.calls.at(-1)![0] as L[];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ sku: "PVA-1788", desc: "Polyvinyl alcohol", qty: "3", price: "1450.00" });
    expect(rows[1]).toMatchObject({ sku: "NEW-9", desc: "Second", qty: "4.5" });
    expect(screen.getByText(/1 cell needs attention/)).toBeInTheDocument();
  });

  it("opens the column mapping when the paste has a header row", async () => {
    renderWithProviders(<Harness />);
    const grid = screen.getByRole("grid");
    grid.focus();
    fireEvent.paste(grid, { clipboardData: { getData: () => "Qty\tDescription\n4\tFrom Excel\n" } });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /Field for Qty/ })).toHaveValue("qty");
    fireEvent.click(screen.getByRole("button", { name: /Paste 1 row/ }));
    expect(screen.getByText("From Excel")).toBeInTheDocument();
  });

  it("clears cells with Delete and undoes with ⌘Z", () => {
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);
    const grid = screen.getByRole("grid");
    grid.focus();
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    fireEvent.keyDown(grid, { key: "Delete" });
    expect((onChange.mock.calls.at(-1)![0] as L[])[0].desc).toBe("");
    fireEvent.keyDown(grid, { key: "z", metaKey: true });
    expect((onChange.mock.calls.at(-1)![0] as L[])[0].desc).toBe("Polyvinyl alcohol");
  });

  it("fills down with ⌘D and counts invalid cells", async () => {
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);
    const grid = screen.getByRole("grid");
    grid.focus();
    fireEvent.keyDown(grid, { key: "Tab" });
    for (let i = 0; i < 4; i++) fireEvent.keyDown(grid, { key: "Tab" });
    // Tab past the last cell adds a row: it is blank, so not counted as invalid.
    fireEvent.keyDown(grid, { key: "Tab" });
    fireEvent.keyDown(grid, { key: "ArrowUp", shiftKey: true });
    await act(async () => undefined);
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(screen.queryByText(/need attention/)).not.toBeInTheDocument();
  });
});

describe("picker fill down", () => {
  it.each([true, false])("copies the selected identity and its resolution state across 40 rows (resolved=%s)", (resolved) => {
    const key = resolved ? "10cc699e-0000-4000-8000-000000000001" : "UNKNOWN";
    const initial = Array.from({ length: 40 }, (_, i) => ({
      ...blank(), sku: i ? "bad" : key, sku__unresolved: i ? "bad" : resolved ? undefined : key,
      desc: `Item ${i + 1}`, qty: "500", price: "1.45", unit: "MT",
    }));
    const onChange = vi.fn();
    renderWithProviders(<GridEditor label="Lines" columns={cols} rows={initial} newRow={blank} onChange={onChange} />);
    const grid = screen.getByRole("grid");
    grid.focus();
    for (let i = 1; i < initial.length; i++) fireEvent.keyDown(grid, { key: "ArrowDown", shiftKey: true });
    fireEvent.keyDown(grid, { key: "d", metaKey: true });
    const rows = onChange.mock.calls[0][0] as L[];
    expect(rows.map((r) => r.sku)).toEqual(Array(40).fill(key));
    expect(rows.map((r) => r.desc)).toEqual(initial.map((r) => r.desc));
    expect(rows.map((r) => r.price)).toEqual(initial.map((r) => r.price));
    expect(allErrors(rows, cols, M)).toHaveLength(resolved ? 0 : 40);
  });
});

it("fills related picker labels but skips read-only target rows", () => {
  const columns: GridColumn<L>[] = [{
    ...cols[0],
    readOnly: (row) => row.id === "locked",
    picker: { ...cols[0].picker!, copySelection: (source) => ({ label: source.label }) },
  }];
  const rows = [
    { ...blank(), sku: "chosen-id", label: "Chosen" },
    { ...blank(), id: "locked", sku: "original", label: "Original" },
    { ...blank(), sku: "other-id", label: "Other" },
  ];
  const onChange = vi.fn();
  renderWithProviders(<GridEditor label="Lines" columns={columns} rows={rows} newRow={blank} onChange={onChange} />);
  const grid = screen.getByRole("grid");
  grid.focus();
  fireEvent.keyDown(grid, { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(grid, { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(grid, { key: "d", ctrlKey: true });
  const next = onChange.mock.calls[0][0] as L[];
  expect(next[1]).toEqual(rows[1]);
  expect(next[2]).toMatchObject({ sku: "chosen-id", label: "Chosen" });
});
