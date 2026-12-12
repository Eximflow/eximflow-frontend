import "@/components/ui/__tests__/helpers";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { lcMock, resetTradeFinanceDb } from "@/lib/api/lc";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ScrutinyTab } from "../scrutiny-tab";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/letters-of-credit", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  resetTradeFinanceDb();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

describe("LC scrutiny: a decision made while the post-save refetch is in flight", () => {
  it("stays unsaved", async () => {
    const lc = await lcMock.get(LC_IDS.alNoor);
    renderWithProviders(<ScrutinyTab lc={lc} readOnly={false} onRequestAmendment={() => {}} />);
    const groups = await screen.findAllByRole("tablist", { name: /^Decision on / });
    const okOf = (i: number) => within(screen.getAllByRole("tablist", { name: /^Decision on / })[i]).getByRole("tab", { name: "OK" });
    fireEvent.click(okOf(0));
    await screen.findByText("1 decision not saved");

    const real = lcMock.scrutiny.bind(lcMock);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const get = vi.spyOn(lcMock, "scrutiny").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    fireEvent.click(screen.getByRole("button", { name: "Save decisions" }));
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(groups.length).toBeGreaterThan(1);
    fireEvent.click(okOf(1));
    await act(async () => release());
    await screen.findByText("Decisions saved");
    await screen.findByText("1 decision not saved");
  });

  it("a plain save with no edit meanwhile leaves nothing unsaved", async () => {
    const lc = await lcMock.get(LC_IDS.alNoor);
    renderWithProviders(<ScrutinyTab lc={lc} readOnly={false} onRequestAmendment={() => {}} />);
    await screen.findAllByRole("tablist", { name: /^Decision on / });
    fireEvent.click(within(screen.getAllByRole("tablist", { name: /^Decision on / })[0]).getByRole("tab", { name: "OK" }));
    await screen.findByText("1 decision not saved");
    fireEvent.click(screen.getByRole("button", { name: "Save decisions" }));
    await screen.findByText("Decisions saved");
    await waitFor(() => expect(screen.queryByText("1 decision not saved")).toBeNull());
  });
});
