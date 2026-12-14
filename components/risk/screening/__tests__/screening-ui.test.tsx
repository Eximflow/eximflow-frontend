import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetRiskMock, setRiskMockActor } from "@/lib/api/risk";
import { PARTIES } from "@/lib/api/risk/mock/world";
import { listsSeed, LISTS_NOTICE } from "@/lib/api/risk/mock/fixtures";
import { mockRiskApi } from "@/lib/api/risk/mock/adapter";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { PartyScreenings } from "@/components/parties/screening";
import { ListsPanel } from "../lists-panel";
import { ScreeningDrawer } from "../screening-drawer";
import { serverFilters } from "../screening-screen";

async function latestRun(partyId: string) {
  return (await mockRiskApi.listScreenings({ party_id: partyId })).items[0];
}

beforeEach(() => {
  resetRiskMock();
  setRiskMockActor(null);
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  setRiskMockActor(null);
});

describe("SCR-01 screening", () => {
  it("names unloaded enabled sources without giving a clear verdict", async () => {
    setCurrentDemo("demo_owner");
    const run = await latestRun(PARTIES.rhein.id);
    const lists = listsSeed().map((l) => ["eu_fsf", "ca_sema", "au_dfat"].includes(l.list_code)
      ? { ...l, enabled: true, current: null }
      : l);
    const spy = vi.spyOn(mockRiskApi, "listScreeningLists").mockResolvedValue({ lists, notice: LISTS_NOTICE });
    try {
      renderWithProviders(<ScreeningDrawer id={run.id} onClose={() => undefined} onOpen={() => undefined} />);
      const warning = await screen.findByText(/Lists not checked in this screening/);
      for (const name of ["EU", "Canada", "Australia"]) expect(warning.textContent).toContain(name);
      expect(screen.queryByText("Clear")).toBeNull();
      expect(screen.queryByText("No potential matches on any list.")).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
  it("AC1: status, unresolved, latest only and party go to list_screenings", () => {
    expect(
      serverFilters(
        [
          { field: "unresolved", op: "is_true", values: [] },
          { field: "latest", op: "is_true", values: [] },
          { field: "status", op: "in", values: ["potential_match"] },
        ],
        "p1",
      ),
    ).toEqual({ unresolved: true, latest_only: true, status: "potential_match", party_id: "p1" });
    expect(serverFilters([{ field: "status", op: "in", values: ["partial"] }])).toEqual({ status: "clear" });
    expect(serverFilters([{ field: "status", op: "in", values: ["clear", "potential_match"] }])).toEqual({});
  });

  it("AC2/AC3: the drawer shows each match's list details; an owner sees clear, confirm and authorise", async () => {
    setCurrentDemo("demo_owner");
    const run = await latestRun(PARTIES.baltic.id);
    renderWithProviders(<ScreeningDrawer id={run.id} onClose={() => undefined} onOpen={() => undefined} />);
    const card = await screen.findByRole("article");
    expect(within(card).getByText(/UK Sanctions List · version 2026-11-28/)).toBeTruthy();
    expect(within(card).getByText("Formerly known as")).toBeTruthy();
    expect(within(card).getByText("Listed as Baltic Petro Logistics")).toBeTruthy();
    expect(within(card).getByText("SYN-RUS0981")).toBeTruthy();
    expect(within(card).getByText("Synthetic regime B (demo)")).toBeTruthy();
    expect(within(card).getByText("EE")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Clear match" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Confirm match" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Authorise trade" })).toBeTruthy();
  });

  it("AC3: finance can clear but not authorise; operations sees the match but no buttons", async () => {
    setCurrentDemo("demo_finance");
    const run = await latestRun(PARTIES.baltic.id);
    const view = renderWithProviders(<ScreeningDrawer id={run.id} onClose={() => undefined} onOpen={() => undefined} />);
    const card = await screen.findByRole("article");
    expect(within(card).getByRole("button", { name: "Clear match" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Authorise trade" })).toBeNull();
    view.unmount();
    setCurrentDemo("demo_ops");
    renderWithProviders(<ScreeningDrawer id={run.id} onClose={() => undefined} onOpen={() => undefined} />);
    const card2 = await screen.findByRole("article");
    expect(within(card2).queryByRole("button", { name: "Clear match" })).toBeNull();
    expect(within(card2).getByText("Only an owner or a finance person can decide matches.")).toBeTruthy();
  });

  it("AC3: authorising asks for the licence or legal basis and records it", async () => {
    setCurrentDemo("demo_owner");
    const run = await latestRun(PARTIES.anatolia.id);
    renderWithProviders(<ScreeningDrawer id={run.id} onClose={() => undefined} onOpen={() => undefined} />);
    const card = await screen.findByRole("article");
    expect(screen.getByText("Confirmed match")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Authorise trade" }));
    const dialog = await screen.findByRole("dialog", { name: "Authorise this trade" });
    fireEvent.change(within(dialog).getByLabelText(/^Why/), { target: { value: "Goods are outside the measures (legal opinion attached)." } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Authorise trade" }));
    expect(await within(dialog).findByText("Enter the licence or legal basis that permits this trade.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Licence or legal basis/), { target: { value: "LGL-2026-14" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Authorise trade" }));
    await waitFor(() => expect(screen.getByText("Authorisation: LGL-2026-14")).toBeTruthy());
  });

  it("AC5: the lists panel shows each list, on or off, and the notice", () => {
    renderWithProviders(<ListsPanel lists={{ lists: listsSeed(), notice: LISTS_NOTICE }} />);
    expect(screen.getByText(LISTS_NOTICE)).toBeTruthy();
    expect(screen.getByText("Swiss sanctions list")).toBeTruthy();
    expect(screen.getAllByText("Off")).toHaveLength(1);
    expect(screen.getAllByText("On")).toHaveLength(6);
  });
});

describe("PTY-03 Screenings tab", () => {
  it("AC4: lists the party's runs and screen now adds the new run on top", async () => {
    setCurrentDemo("demo_owner");
    renderWithProviders(<PartyScreenings partyId={PARTIES.lakeshore.id} partyName={PARTIES.lakeshore.name} />);
    const list = await screen.findByRole("list", { name: "Screenings" });
    const before = within(list).getAllByRole("listitem").length;
    fireEvent.click(screen.getByRole("button", { name: "Screen now" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Screenings" })).getAllByRole("listitem")).toHaveLength(before + 1));
    expect(within(screen.getByRole("list", { name: "Screenings" })).getAllByRole("listitem")[0].textContent).toContain("Screened by hand");
  });
});
