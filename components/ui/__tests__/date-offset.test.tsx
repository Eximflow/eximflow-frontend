import "./helpers";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DateTimeInput, timeZoneOptions } from "../date-input";
import { tzShortName } from "../lib/dates";

it("labels Berlin noon with the selected instant's offset without changing UTC", () => {
  const props = { label: "Planned", timeZone: "Europe/Berlin", onChange: vi.fn() };
  const winter = "2027-01-11T11:00:00Z";
  const summer = "2027-04-11T10:00:00Z";
  const { rerender } = render(<DateTimeInput {...props} value={winter} />);
  for (const value of [winter, summer]) {
    rerender(<DateTimeInput {...props} value={value} />);
    expect(screen.getByDisplayValue("12:00")).toBeTruthy();
    expect(screen.getByText(/Europe\/Berlin/)).toHaveTextContent(tzShortName(props.timeZone, "en", new Date(value)));
  }
  expect(props.onChange).not.toHaveBeenCalled();
});

it("refreshes time zone menu labels across seasonal changes", () => {
  for (const value of ["2027-04-11T10:00:00Z", "2027-01-11T11:00:00Z"]) {
    const berlin = timeZoneOptions("en", value).find((o) => o.value === "Europe/Berlin");
    expect(berlin?.hint).toBe(tzShortName("Europe/Berlin", "en", new Date(value)));
  }
});
