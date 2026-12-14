import "./helpers";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CountryPicker } from "../pickers";

vi.mock("@/lib/api/reference", async (original) => ({
  ...(await original<typeof import("@/lib/api/reference")>()),
  useCountries: () => ({
    data: [
      { iso2: "IO", iso3: "IOT", name: "British Indian Ocean Territory" },
      { iso2: "IN", iso3: "IND", name: "India" },
    ],
    isLoading: false,
  }),
}));

it.each(["India", " india "])("Enter chooses the exact country for %s before a substring", (query) => {
  const onChange = vi.fn();
  render(<CountryPicker label="Country" value="" onChange={onChange} />);
  const input = screen.getByRole("combobox", { name: "Country" });
  fireEvent.change(input, { target: { value: query } });
  expect(screen.getAllByRole("option")[0]).toHaveTextContent("India");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onChange).toHaveBeenCalledWith("IN", expect.objectContaining({ label: "India" }));
});
