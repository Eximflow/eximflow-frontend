import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ViewToolbar } from "../toolbar";

const display = {
  groupOptions: [
    { key: "state", label: "State" },
    { key: "owner", label: "Owner" },
  ],
  groupBy: "state",
  onGroupBy: () => {},
  showEmpty: false,
  onShowEmpty: () => {},
};

describe("ViewToolbar (AC4: same English text from the catalogue)", () => {
  it("labels the Filter and Display options buttons", () => {
    render(<ViewToolbar tabs={null} countText="3 orders" filter={<p>body</p>} display={display} />);
    expect(screen.getByRole("button", { name: "Filter" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Display options" })).toBeTruthy();
  });

  it("names the active filter count", () => {
    render(<ViewToolbar tabs={null} countText="3 orders" filter={<p>body</p>} filterCount={2} />);
    expect(screen.getByRole("button", { name: "Filter, 2 active" })).toBeTruthy();
  });

  it("shows the display popover copy", () => {
    render(<ViewToolbar tabs={null} countText="3 orders" display={display} />);
    fireEvent.click(screen.getByRole("button", { name: "Display options" }));
    const dialog = screen.getByRole("dialog", { name: "Display options" });
    expect(dialog.textContent).toContain("Group by");
    expect(screen.getByRole("group", { name: "Group by" })).toBeTruthy();
    expect(screen.getByRole("switch")).toBeTruthy();
    expect(dialog.textContent).toContain("Show empty groups");
    expect(dialog.textContent).toContain("Saved as your view for this page. Admins can set the team default in Settings.");
  });
});
