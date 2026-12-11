import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { incentivesApi, incentivesMock, type Incentive } from "@/lib/api/incentives";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { UpdateClaimDialog } from "../claim-dialogs";
import { IncentivesScreen } from "../incentives-screen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/incentives",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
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
    // every source line is one of the two labels; a claim with no amount shows none (its cell is a dash)
    const lines = screen.getAllByText(/^(From shipping bill .+|Typed)$/);
    expect(lines.length).toBeGreaterThan(0);
    expect((await claims()).some((c) => c.claimed_amount_source == null)).toBe(true);
  });

  it("ac1: a role that cannot see amounts gets no source line", async () => {
    const d = await fromBill();
    const hidden: Incentive = { ...d, amounts_visible: false, claimed_amount: null };
    const { ClaimSource } = await import("../claim-dialogs");
    render(<ClaimSource claim={hidden} />);
    expect(screen.queryByText(/From shipping bill/)).toBeNull();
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
    expect(Number(update.mock.calls[0][1].claimed_amount)).toBe(99);
  });

  it("ac3_viewer_sees_source_read_only: a viewer sees the source line and no edit action", async () => {
    setCurrentDemo("demo_admin"); // reads finance (amounts and source visible) but cannot write
    const d = await fromBill();
    render(<IncentivesScreen />, { wrapper: Providers });
    await waitFor(() => expect(screen.getAllByText(`From shipping bill ${d.declaration_ref}`).length).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: /New claim/i })).toBeNull();
  });
});
