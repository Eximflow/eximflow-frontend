import { Providers } from "./helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Money, Quantity } from "@/lib/api/core/types";
import { Checkbox, Combobox, DateInput, Dialog, EmailInput, MoneyInput, MultiSelect, NumberInput, PhoneInput, QuantityInput, RadioGroup, Select, Switch, TextInput, countryForNumber, groupNational, isE164 } from "@/components/ui";

function Num(props: { initial?: string; scale?: number; min?: string; max?: string }) {
  const [v, setV] = useState(props.initial ?? "");
  return (
    <>
      <NumberInput label="Bags" value={v} onChange={setV} scale={props.scale} min={props.min} max={props.max} steppers />
      <output data-testid="v">{v}</output>
    </>
  );
}

describe("TextInput", () => {
  it("is labelled, shows its error and clears", async () => {
    const onChange = vi.fn();
    render(<TextInput label="Container number" value="MSCU 1" onChange={onChange} error="Use 4 letters and 7 digits" clearable />);
    const input = screen.getByLabelText("Container number");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Use 4 letters and 7 digits");
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onChange).toHaveBeenCalledWith("");
  });
  it("EmailInput checks the format on blur", async () => {
    function E() {
      const [v, setV] = useState("");
      return <EmailInput label="Email" value={v} onChange={setV} />;
    }
    render(<E />);
    const input = screen.getByLabelText("Email");
    await userEvent.type(input, "not-an-email");
    fireEvent.blur(input);
    expect(screen.getByText(/name@company.com/)).toBeInTheDocument();
  });
});

describe("NumberInput", () => {
  it("keeps an exact decimal string and steps with the arrows", async () => {
    render(<Num initial="1250" />);
    const input = screen.getByLabelText("Bags");
    input.focus();
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(screen.getByTestId("v")).toHaveTextContent("1251");
    fireEvent.keyDown(input, { key: "ArrowDown", shiftKey: true });
    expect(screen.getByTestId("v")).toHaveTextContent("1241");
    await userEvent.clear(input);
    await userEvent.type(input, "0.1");
    expect(screen.getByTestId("v")).toHaveTextContent("0.1");
  });
  it("flags too many decimals and out-of-range values", () => {
    const { unmount } = render(<Num initial="12.345" scale={2} />);
    expect(screen.getByText("Use at most 2 decimals")).toBeInTheDocument();
    unmount();
    render(<Num initial="9000" max="5000" />);
    expect(screen.getByText("Enter 5000 or less")).toBeInTheDocument();
  });
});

describe("MoneyInput", () => {
  it("follows the currency's minor units and never rounds", async () => {
    function M() {
      const [m, setM] = useState<Money>({ amount: "", currency: "JPY" });
      return (
        <>
          <MoneyInput label="Price" value={m} onChange={setM} />
          <output data-testid="m">{JSON.stringify(m)}</output>
        </>
      );
    }
    render(
      <Providers>
        <M />
      </Providers>,
    );
    await userEvent.type(screen.getByLabelText("Price"), "1250000.5");
    expect(screen.getByTestId("m")).toHaveTextContent('{"amount":"1250000.5","currency":"JPY"}');
    expect(screen.getByText(/JPY has no decimals/)).toBeInTheDocument();
  });
});

describe("QuantityInput", () => {
  it("shows exact equivalents", async () => {
    function Q() {
      const [q, setQ] = useState<Quantity>({ value: "18.4", unit: "TNE" });
      return <QuantityInput label="Net weight" value={q} onChange={setQ} />;
    }
    render(
      <Providers>
        <Q />
      </Providers>,
    );
    await waitFor(() => expect(screen.getByText(/18,400 kg/)).toBeInTheDocument());
  });
});

describe("PhoneInput", () => {
  it("finds the country from an E.164 number", () => {
    const list = [
      { iso2: "US", phone_prefix: "+1" },
      { iso2: "CA", phone_prefix: "+1" },
      { iso2: "DE", phone_prefix: "+49" },
      { iso2: "AE", phone_prefix: "+971" },
    ];
    expect(countryForNumber("+496215550142", list)).toBe("DE");
    expect(countryForNumber("+97150555", list)).toBe("AE");
    expect(countryForNumber("+14155550100", list, "CA")).toBe("CA");
    expect(isE164("+496215550142")).toBe(true);
    expect(isE164("0621 555")).toBe(false);
    expect(groupNational("6215550142")).toBe("621 555 0142");
  });
  it("writes E.164 as the person types national digits", async () => {
    const onChange = vi.fn();
    render(
      <Providers>
        <PhoneInput label="Phone" value="" onChange={onChange} defaultCountry="DE" />
      </Providers>,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: /Country code/ })).toHaveTextContent("+49"));
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "0621 5550142" } });
    expect(onChange).toHaveBeenLastCalledWith("+496215550142");
  });
});

describe("Combobox and Select", () => {
  const options = [
    { value: "de", label: "Rheinfeld Chemie", hint: "DE" },
    { value: "ae", label: "Noor Al Khaleej", hint: "AE" },
    { value: "br", label: "Vale Verde", hint: "BR" },
  ];
  it("filters, moves with arrows and picks with Enter", async () => {
    const onChange = vi.fn();
    render(<Combobox label="Buyer" value="" onChange={onChange} options={options} />);
    const input = screen.getByRole("combobox", { name: "Buyer" });
    await userEvent.type(input, "a");
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("br", expect.objectContaining({ label: "Vale Verde" }));
  });
  it("does not open on focus; ArrowDown and typing open it (also MultiSelect)", async () => {
    render(<Combobox label="Buyer" value="" onChange={() => {}} options={options} />);
    const input = screen.getByRole("combobox", { name: "Buyer" });
    input.focus();
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")).toHaveLength(3);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    await userEvent.type(input, "v");
    expect(screen.getAllByRole("option").length).toBeGreaterThan(0);
  });
  it("keeps stale supplier options out of the list during async filtering and resets on blur", async () => {
    const onChange = vi.fn();
    const onQueryChange = vi.fn();
    render(<MultiSelect label="Suppliers" value={[]} options={options} serverFiltered onQueryChange={onQueryChange} onChange={onChange} />);
    const input = screen.getByRole("combobox", { name: "Suppliers" });
    fireEvent.change(input, { target: { value: "new supplier" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    fireEvent.blur(input);
    await waitFor(() => expect(onQueryChange).toHaveBeenLastCalledWith(""));
  });

  it("MultiSelect does not open on focus", () => {
    render(<MultiSelect label="Buyers" value={[]} onChange={() => {}} options={options} />);
    const input = screen.getByRole("combobox", { name: "Buyers" });
    input.focus();
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });
  it("offers to create what was typed", async () => {
    const onCreate = vi.fn();
    render(<Combobox label="Buyer" value="" onChange={() => {}} options={options} create={{ label: (q) => `Add “${q}”`, onCreate }} />);
    await userEvent.type(screen.getByRole("combobox"), "Fjord Paints");
    await userEvent.click(screen.getByText("+ Add “Fjord Paints”"));
    expect(onCreate).toHaveBeenCalledWith("Fjord Paints");
  });
  it("Select supports type-ahead without opening", () => {
    const onChange = vi.fn();
    render(<Select label="Stage" value="de" onChange={onChange} options={options} />);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Stage" }), { key: "n" });
    expect(onChange).toHaveBeenCalledWith("ae");
  });
  it("MultiSelect toggles values and Backspace removes the last chip", async () => {
    function MS() {
      const [v, setV] = useState<string[]>(["de"]);
      return (
        <>
          <MultiSelect label="Buyers" value={v} onChange={setV} options={options} />
          <output data-testid="ms">{v.join(",")}</output>
        </>
      );
    }
    render(<MS />);
    const input = screen.getByRole("combobox", { name: "Buyers" });
    await userEvent.click(input);
    await userEvent.click(screen.getByRole("option", { name: /Vale Verde/ }));
    expect(screen.getByTestId("ms")).toHaveTextContent("de,br");
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(screen.getByTestId("ms")).toHaveTextContent("de");
  });
});

describe("choices", () => {
  it("Checkbox, Switch and RadioGroup are operable", async () => {
    const onCheck = vi.fn();
    const onSwitch = vi.fn();
    const onRadio = vi.fn();
    render(
      <>
        <Checkbox checked={false} onChange={onCheck} label="Dangerous goods" />
        <Switch checked={false} onChange={onSwitch} label="Live tracking" />
        <RadioGroup label="Mode" value="sea" onChange={onRadio} options={[{ value: "sea", label: "Sea" }, { value: "air", label: "Air" }]} />
      </>,
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Dangerous goods" }));
    expect(onCheck).toHaveBeenCalledWith(true);
    await userEvent.click(screen.getByRole("switch", { name: "Live tracking" }));
    expect(onSwitch).toHaveBeenCalledWith(true);
    await userEvent.click(screen.getByRole("radio", { name: "Air" }));
    expect(onRadio).toHaveBeenCalledWith("air");
  });
});

describe("DateInput", () => {
  it("keeps month navigation inside the native dialog so it cannot hit the backdrop", async () => {
    const close = vi.fn();
    const user = userEvent.setup();
    render(<Dialog open title="New enquiry" onClose={close}>
      <input aria-label="Draft" defaultValue="Hamburg" />
      <DateInput label="Required by" value="2026-12-15" onChange={vi.fn()} />
    </Dialog>);
    await user.click(screen.getByRole("button", { name: "Open calendar" }));
    const next = await screen.findByRole("button", { name: "Next month" });
    expect(next.closest("dialog")).toBe(screen.getByRole("dialog", { name: "New enquiry" }));
    await user.click(next);
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("Hamburg")).toBeTruthy();
  });

  it("commits typed dates as ISO and rejects nonsense", async () => {
    const onChange = vi.fn();
    render(<DateInput label="ETD" value={null} onChange={onChange} />);
    const input = screen.getByLabelText("ETD");
    await userEvent.type(input, "2026-12-24{Enter}");
    expect(onChange).toHaveBeenCalledWith("2026-12-24");
    await userEvent.clear(input);
    await userEvent.type(input, "someday{Enter}");
    expect(screen.getByText(/Enter a date like/)).toBeInTheDocument();
  });
});

it("does not prefix a search with the selected currency when options arrive after editing starts", async () => {
  const props = { label: "Currency", value: "USD", onChange: vi.fn() };
  const { rerender } = render(<Combobox {...props} loading options={[]} />);
  const input = screen.getByRole("combobox", { name: "Currency" });
  await userEvent.click(input);
  await userEvent.clear(input);
  rerender(<Combobox {...props} options={[{ value: "USD", label: "US Dollar" }, { value: "EUR", label: "Euro" }]} />);
  await userEvent.keyboard("EUR");
  expect(input).toHaveValue("EUR");
  fireEvent.blur(input);
  expect(input).toHaveValue("US Dollar");
  expect(props.onChange).not.toHaveBeenCalled();
});
