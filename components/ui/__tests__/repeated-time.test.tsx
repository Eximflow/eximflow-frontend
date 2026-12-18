import "./helpers";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DateTimeInput } from "../date-input";
import { wallMinuteOptions } from "../lib/dates";

afterEach(cleanup);

it("distinguishes skipped, normal and repeated local minutes", () => {
  expect(wallMinuteOptions("2027-03-14", "02:30", "America/New_York")).toEqual([]);
  expect(wallMinuteOptions("2027-03-14", "03:30", "America/New_York")).toHaveLength(1);
  expect(wallMinuteOptions("2027-04-04", "01:40", "Australia/Lord_Howe").map(o => o.offset)).toEqual([660,630]);
});

it("lets the user select either instant and retains the later offset on minute edits", () => {
  const onChange = vi.fn();
  const props = { label: "Planned", timeZone: "America/New_York", onChange };
  const first = "2027-11-07T05:40:00.000Z";
  const second = "2027-11-07T06:40:00.000Z";
  const { rerender } = render(<DateTimeInput {...props} value={first} />);
  fireEvent.click(screen.getByRole("button", { name: "UTC−05:00" }));
  expect(onChange).toHaveBeenLastCalledWith(second);
  rerender(<DateTimeInput {...props} value={second} />);
  const time = screen.getByDisplayValue("01:40");
  fireEvent.change(time, { target: { value: "01:45" } });
  fireEvent.blur(time);
  expect(onChange).toHaveBeenLastCalledWith("2027-11-07T06:45:00.000Z");
});
