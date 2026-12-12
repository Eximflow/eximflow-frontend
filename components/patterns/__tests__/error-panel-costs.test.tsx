import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { ErrorPanel } from "../states/states";
import { renderWithProviders } from "./utils";

describe("ErrorPanel with a role that can't see supplier costs (FE #432)", () => {
  it("shows the no-access state in words, not a failed load", () => {
    const error = apiErrorFrom({ title: "Forbidden", status: 403, code: "costs_hidden", detail: "Your role can't see what we pay suppliers." });
    renderWithProviders(<ErrorPanel error={error} onRetry={() => {}} />);
    expect(screen.getByText("You don't have access to this")).toBeTruthy();
    expect(screen.getByText("Your role can't see costs and margins.")).toBeTruthy();
    expect(screen.queryByText("This didn't load")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
