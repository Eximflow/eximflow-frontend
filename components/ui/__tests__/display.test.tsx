import { Providers } from "./helpers";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Countdown, DiffView, EmptyState, KeyValueList, MoneyText, PartyChip, PhasePill, QuantityText, RefChip, TrackLanes, Avatar, initialsOf, Ring, DocPips } from "@/components/ui";
import { FieldList, detectDocKind, Uploader } from "@/components/ui/documents";
import { acceptsFile } from "@/components/ui/file-drop";
import { setLocaleContext, resetLocaleContext } from "@/lib/locale-context";

describe("MoneyText and QuantityText", () => {
  it("shows exact amounts with the code muted after", () => {
    setLocaleContext({ formatLocale: "en-US" });
    render(
      <>
        <MoneyText amount="12450" currency="USD" />
        <MoneyText amount="-3200.5" currency="EUR" accounting />
        <MoneyText amount={null} currency="USD" />
        <MoneyText amount="900" currency="USD" hidden />
        <QuantityText value="80" unit="XDR" />
        <QuantityText value="1" unit="XPX" />
        <QuantityText value="18.4" unit="TNE" digits={3} />
      </>,
    );
    expect(screen.getByText("12,450.00")).toBeInTheDocument();
    expect(screen.getByText("(3,200.50)")).toBeInTheDocument();
    expect(screen.getByText("Not stated")).toBeInTheDocument();
    expect(screen.getByText("Hidden for your role")).toBeInTheDocument();
    expect(screen.getByText("80 drums")).toBeInTheDocument();
    expect(screen.getByText("1 pallet")).toBeInTheDocument();
    expect(screen.getByText("18.400 MT")).toBeInTheDocument();
    resetLocaleContext();
  });
});

describe("Countdown", () => {
  it("changes tone at 48 h and 6 h, and reads missed", () => {
    const H = 3_600_000;
    render(
      <>
        <Countdown to={new Date(Date.now() + 80 * H).toISOString()} />
        <Countdown to={new Date(Date.now() + 30 * H).toISOString()} />
        <Countdown to={new Date(Date.now() + 2 * H).toISOString()} />
        <Countdown to={new Date(Date.now() - 5 * H).toISOString()} />
      </>,
    );
    const times = document.querySelectorAll("time");
    expect(times[0].className).toContain("text-ink-3");
    expect(times[1].className).toContain("text-warn-ink");
    expect(times[2].className).toContain("text-block-ink");
    expect(times[3]).toHaveTextContent(/Missed/);
  });
});

describe("chips, tracks and lists", () => {
  it("RefChip copies its value", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: write } });
    render(
      <Providers>
        <RefChip value="EXP-0418" />
      </Providers>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy EXP-0418" }));
    });
    expect(write).toHaveBeenCalledWith("EXP-0418");
  });
  it("PartyChip shows flag and role; Avatar derives initials", () => {
    render(
      <>
        <PartyChip name="Demo Rheinfeld Chemie" country="DE" role="Customer" outside />
        <Avatar name="Priya Kapoor" />
      </>,
    );
    expect(document.querySelector('img[src="/flags/DE.svg"]')).not.toBeNull();
    expect(screen.getByText("· Customer")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Priya Kapoor" })).toHaveTextContent("PK");
    expect(initialsOf("Omar")).toBe("OM");
  });
  it("PhasePill, TrackLanes, DocPips and Ring describe themselves", () => {
    render(
      <>
        <PhasePill phase="in_transit" />
        <TrackLanes lanes={[{ key: "documents", steps: 5, done: 2, tone: "warn", status: "BL draft awaited" }]} />
        <DocPips pips={[2, 3]} names={["Invoice", "BL"]} />
        <Ring pct={84} label="84% of documents ready" />
      </>,
    );
    expect(screen.getByText("In transit")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Documents: 2 of 5 steps done/ })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Invoice: verified, BL: mismatch" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "84% of documents ready" })).toBeInTheDocument();
  });
  it("KeyValueList and DiffView never leave blanks", () => {
    render(
      <>
        <KeyValueList items={[{ key: "a", label: "LC number", value: null }, { key: "b", label: "Margin", value: "18%", hidden: true }]} />
        <DiffView changes={[{ field: "pod", label: "Port", before: "NLRTM", after: "DEHAM" }, { field: "lc", label: "LC", before: "", after: "LC-1" }]} />
        <EmptyState title="No shipments yet" drawing="ship" />
      </>,
    );
    expect(screen.getAllByText("Not stated")).toHaveLength(2);
    expect(screen.getByText("Hidden for your role")).toBeInTheDocument();
    expect(screen.getByText("NLRTM").tagName).toBe("DEL");
    expect(screen.getByText("DEHAM").tagName).toBe("INS");
  });
});

describe("documents", () => {
  it("detects document types from file names", () => {
    expect(detectDocKind("CI-0091 commercial invoice.pdf")).toBe("commercial_invoice");
    expect(detectDocKind("packing_list_exp0418.xlsx")).toBe("packing_list");
    expect(detectDocKind("MSCU BL draft.pdf")).toBe("bill_of_lading");
    expect(detectDocKind("certificate of origin.pdf")).toBe("certificate_of_origin");
    expect(detectDocKind("scan 0001.jpg")).toBe("other");
    expect(acceptsFile({ name: "a.PDF", type: "application/pdf" }, ".pdf,image/*")).toBe(true);
    expect(acceptsFile({ name: "a.png", type: "image/png" }, ".pdf,image/*")).toBe(true);
    expect(acceptsFile({ name: "a.exe", type: "" }, ".pdf,image/*")).toBe(false);
  });
  it("Uploader shows progress and finishes with a type", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const done = vi.fn();
    render(
      <Providers>
        <Uploader onUploaded={done} />
      </Providers>,
    );
    const file = new File(["x".repeat(1000)], "BL draft EXP-0418.pdf", { type: "application/pdf" });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ kind: "bill_of_lading", state: "done" }));
    vi.useRealTimers();
  });
  it("FieldList: arrows move, Enter selects, E edits", () => {
    const onSelect = vi.fn();
    const onEdit = vi.fn();
    render(
      <FieldList
        onSelect={onSelect}
        onEdit={onEdit}
        fields={[
          { key: "inco", label: "Incoterm", value: "CIF Hamburg", confidence: 0.95, boxId: "b1" },
          { key: "qty", label: "Quantity", value: "18.400 MT", confidence: 0.8 },
          { key: "lc", label: "LC number", value: null, status: "missing" },
        ]}
      />,
    );
    expect(screen.getByText("2 to review")).toBeInTheDocument();
    const items = document.querySelectorAll<HTMLElement>("[data-field]");
    items[0].focus();
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: "qty" }));
    fireEvent.keyDown(items[1], { key: "e" });
    const input = screen.getByRole("textbox", { name: "Quantity" });
    fireEvent.change(input, { target: { value: "18.500 MT" } });
    fireEvent.submit(input.closest("form")!);
    expect(onEdit).toHaveBeenCalledWith("qty", "18.500 MT");
  });
});
