import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import "@/components/ui/__tests__/helpers";
import { Providers } from "@/components/ui/__tests__/helpers";
import { NeverList } from "../autonomy/never-list";

describe("NeverList", () => {
  it("lists every never-automatic action, including LC applications", () => {
    const { container } = render(
      <Providers>
        <NeverList />
      </Providers>,
    );
    expect(screen.getByText("Submit an LC application to the bank")).toBeTruthy();
    expect(screen.getByText("Move money")).toBeTruthy();
    const list = container.querySelector("[data-never-list]") as HTMLElement;
    expect(within(list).getAllByRole("listitem")).toHaveLength(14);
  });
});
