import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { incentivesApi, incentivesMock } from "@/lib/api/incentives";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { UpdateClaimDialog } from "../claim-dialogs";
import { IncentivesScreen } from "../incentives-screen";

let search = "";
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/incentives",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

let qc: QueryClient;
function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  search = "";
  setApiMode("mock");
  resetAllMoneyMocks();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

const claims = async () => (await incentivesApi.list({ limit: 200 })).items;
const fromBill = async () => (await claims()).find((c) => c.claimed_amount_source === "declaration")!;

describe("claimed amount source (#254)", () => {
  it("ac4_mock_has_sources: the mock has a claim per source value, the declaration one with its shipping bill", async () => {
    const all = await claims();
    expect(new Set(all.map((c) => c.claimed_amount_source ?? null))).toEqual(new Set(["declaration", "person", null]));
    const d = await fromBill();
    expect(d.declaration_ref).toBeTruthy();
    expect(d.claimed_amount).not.toBeNull();
    // the mock follows the contract: no key leaves the source, a typed value takes it over, null clears it
    const kept = await incentivesApi.update(d.id, { notes: "chased" }, d.version);
    expect(kept.claimed_amount_source).toBe("declaration");
    const typed = await incentivesApi.update(d.id, { claimed_amount: "1.00" }, kept.version);
    expect(typed.claimed_amount_source).toBe("person");
    const cleared = await incentivesApi.update(d.id, { claimed_amount: null }, typed.version);
    expect(cleared.claimed_amount_source).toBeNull();
  });

  it("ac1_source_labels: each claimed amount says where it came from; no amount, no line", async () => {
    const d = await fromBill();
    render(<IncentivesScreen />, { wrapper: Providers });
    await waitFor(() => expect(screen.getAllByText(`From shipping bill ${d.declaration_ref}`).length).toBeGreaterThan(0));
    expect(screen.getAllByText("Typed").length).toBeGreaterThan(0);
    const all = await claims();
    // every source line is one of the two labels
    expect(screen.getAllByText(/^(From shipping bill .+|Typed)$/).length).toBeGreaterThan(0);
    // the claim with no source (and no amount) has a row that shows neither label
    const none = all.find((c) => c.claimed_amount_source == null && c.declaration_ref)!;
    const rows = screen.getAllByRole("row").filter((r) => r.textContent?.includes(none.programme_name) && r.textContent?.includes(none.declaration_ref!));
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(within(r).queryByText("Typed")).toBeNull();
      expect(within(r).queryByText(/From shipping bill/)).toBeNull();
    }
  });

  it("ac1: hidden amounts get no source line, on the component and on the screen", async () => {
    const d = await fromBill();
    const { ClaimSource } = await import("../claim-dialogs");
    const { unmount } = render(<ClaimSource claim={{ ...d, amounts_visible: true }} />);
    expect(screen.getByText(/From shipping bill/)).toBeTruthy();
    unmount();
    render(<ClaimSource claim={{ ...d, amounts_visible: false }} />);
    expect(screen.queryByText(/From shipping bill/)).toBeNull();
    cleanup();
    setCurrentDemo("demo_viewer"); // no finance:read: amounts are hidden
    render(<IncentivesScreen />, { wrapper: Providers });
    await screen.findAllByText(/Incentives/);
    await waitFor(() => expect(screen.queryAllByRole("row").length).toBeGreaterThan(0));
    expect(screen.queryByText(/From shipping bill/)).toBeNull();
    expect(screen.queryByText("Typed")).toBeNull();
  });

  it("ac2_hint_before_save: status-only save sends no claimed_amount; editing it shows the hint first", async () => {
    const d = await fromBill();
    const update = vi.spyOn(incentivesMock, "update");
    render(<UpdateClaimDialog claim={d} onClose={() => {}} />, { wrapper: Providers });
    expect(screen.queryByText(/replaces the shipping bill/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Notes/), { target: { value: "chased the broker" } });
    fireEvent.click(screen.getByRole("button", { name: "Save claim" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect("claimed_amount" in update.mock.calls[0][1]).toBe(false);
  });

  it("ac2_hint_before_save: typing an amount shows the hint and sends it", async () => {
    const d = await fromBill();
    const update = vi.spyOn(incentivesMock, "update");
    render(<UpdateClaimDialog claim={d} onClose={() => {}} />, { wrapper: Providers });
    const input = screen.getAllByLabelText(/Claimed/)[0];
    fireEvent.change(input, { target: { value: "99.00" } });
    expect(screen.getByText(/Typing an amount replaces the shipping bill's/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save claim" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1].claimed_amount).toBe("99"); // the money input normalises 99.00
  });

  it("ac2_hint_before_save: clearing the amount shows no hint (it replaces nothing)", async () => {
    const d = await fromBill();
    render(<UpdateClaimDialog claim={d} onClose={() => {}} />, { wrapper: Providers });
    fireEvent.change(screen.getAllByLabelText(/Claimed/)[0], { target: { value: "" } });
    expect(screen.queryByText(/Typing an amount replaces/)).toBeNull();
  });

  it("a currency change on a shipping bill claim drops the copied amount and its source (mock follows the backend)", async () => {
    const d = await fromBill();
    const r = await incentivesApi.update(d.id, { currency: "USD" }, d.version);
    expect(r.claimed_amount).toBeNull();
    expect(r.claimed_amount_source).toBeNull();
  });

  it("ac3_viewer_sees_source_read_only: a viewer sees the source line and no edit action", async () => {
    // demo_admin has finance:read (amounts and the source are visible) but not finance:write; the plain viewer role cannot see amounts at all.
    setCurrentDemo("demo_admin");
    const d = await fromBill();
    render(<IncentivesScreen />, { wrapper: Providers });
    await waitFor(() => expect(screen.getAllByText(`From shipping bill ${d.declaration_ref}`).length).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: /New claim/i })).toBeNull();
    // the open record is the ?id= flag; the row click only sets it
    cleanup();
    search = `id=${d.id}`;
    render(<IncentivesScreen />, { wrapper: Providers });
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("button", { name: "Save claim" })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Done" })).toBeTruthy();
  });
});

it("loads the exact linked claim even when it is outside the first list page", async () => {
  const target = await fromBill();
  search = `id=${target.id}`;
  vi.spyOn(incentivesMock, "list").mockResolvedValue({ items: [], next_cursor: null });
  const get = vi.spyOn(incentivesMock, "get");
  render(<IncentivesScreen />, { wrapper: Providers });
  expect(await screen.findByRole("dialog")).toHaveTextContent(target.declaration_ref!);
  expect(get).toHaveBeenCalledWith(target.id);
});
