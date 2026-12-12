import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockOriginApi, resetOriginMock } from "@/lib/api/origin";
import { ResultPanel } from "../result-panel";

const PEPPER = "00000011-0000-7000-8000-000000000004";

beforeEach(() => {
  resetOriginMock();
  setCurrentDemo("demo_owner");
});

async function panel(hs: string) {
  const w = await mockOriginApi.create(PEPPER, { agreement_code: "SYN-EU", hs_code: hs, price_basis: "EXW", price_amount: "1000", price_currency: "USD", inputs: [] });
  render(<Providers><ResultPanel worksheet={w} busy={false} stale={false} /></Providers>);
  return w;
}

describe("result panel textile chapters", () => {
  it("ac8_excluded_chapter_shows_no_tolerance", async () => {
    await panel("52083190");
    const note = await screen.findByTestId("origin-textile-note");
    expect(note.textContent).toMatch(/no value tolerance/);
    expect(screen.getByText("No tolerance")).toBeTruthy();
    expect(screen.queryByText(/% allowed/)).toBeNull();
  });

  it("ac8_other_chapters_are_unchanged", async () => {
    await panel("29051220");
    await waitFor(() => expect(screen.getByText("Not needed (10 % allowed)")).toBeTruthy());
    expect(screen.queryByTestId("origin-textile-note")).toBeNull();
  });
});
