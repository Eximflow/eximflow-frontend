import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { ToastProvider } from "@/components/ui/toast";
import { bankAccountsMock } from "@/lib/api/bank-accounts";
import { setMockRefundRules } from "@/lib/api/bank-accounts/mock";
import { setApiMode } from "@/lib/api/core/config";
import { incentivesApi } from "@/lib/api/incentives";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { previousMonth } from "@/lib/api/tax-returns/logic";
import { dayKey } from "@/lib/dates";
import { blockerFixHref } from "../blocker-fix";
import { UpdateClaimDialog } from "../claim-dialogs";
import { IncentivesScreen } from "../incentives-screen";
import { RefundAccountBanner } from "../refund-account-banner";

vi.mock("next/navigation", () => ({ usePathname: () => "/payments/incentives", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));

let qc: QueryClient;
function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

const inr = async () => (await bankAccountsMock.list()).items.find((a) => a.currency === "INR")!;
const setStatus = async (status: "none" | "registered" | "validated" | "not_validated") => {
  const a = await inr();
  await bankAccountsMock.setRefundStatus(a.id, { status, checked_on: null }, `W/"${a.version}"`);
};
/** Both reads (rules and accounts) have answered. */
const settled = () => waitFor(() => expect(qc.getQueryCache().findAll().length >= 2 && qc.getQueryCache().findAll().every((q) => q.state.status !== "pending")).toBe(true));
const PERIOD = previousMonth(dayKey(Date.now()));

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
  resetSetupMocks();
  setMockRefundRules(null);
  setCurrentDemo("demo_owner");
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

describe("INC-04 refund account banner (#366)", () => {
  it("ac3_registered_only_shows_the_warn_callout_with_the_link", async () => {
    await setStatus("registered");
    render(<RefundAccountBanner />, { wrapper: Providers });
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("No bank account is validated for IGST refunds. Customs only pays refunds into an account validated on ICEGATE.");
    expect(within(note).getByRole("link", { name: "Open bank accounts" })).toHaveAttribute("href", "/settings/bank-accounts");
  });

  it("ac3_nothing_set_up_warns_too", async () => {
    render(<RefundAccountBanner />, { wrapper: Providers });
    expect(await screen.findByRole("note")).toHaveTextContent("No bank account is validated for IGST refunds");
  });

  it("ac2_not_validated_shows_the_block_callout_with_the_rule_text", async () => {
    await setStatus("not_validated");
    render(<RefundAccountBanner />, { wrapper: Providers });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your refund bank account is not validated");
    expect(alert).toHaveTextContent("ICEGATE: IEC-wise PFMS invalidated accounts report");
    expect(within(alert).getByRole("link", { name: "Open bank accounts" })).toHaveAttribute("href", "/settings/bank-accounts");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("ac4_a_validated_account_hides_both", async () => {
    await setStatus("validated");
    render(<RefundAccountBanner />, { wrapper: Providers });
    await settled();
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ac6_a_pack_without_the_rule_shows_nothing", async () => {
    setMockRefundRules([]);
    await setStatus("not_validated").catch(() => undefined);
    render(<RefundAccountBanner />, { wrapper: Providers });
    await settled();
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("claim blockers with their Fix it links (#366)", () => {
  const claims = async () => (await incentivesApi.list({ limit: 200 })).items;

  it("ac8_the_mock_has_one_blocked_claim_per_tax_return_code, with the right month in the link", async () => {
    const all = await claims();
    const mismatch = all.find((c) => c.blockers.some((b) => b.code === "tax_return_mismatch"))!;
    const missing = all.find((c) => c.blockers.some((b) => b.code === "tax_return_missing"))!;
    expect(mismatch.status).toBe("blocked");
    expect(mismatch.blockers.find((b) => b.code === "tax_return_mismatch")!.message).toMatch(/\(refund error SB005\)$/);
    expect(missing.blockers.find((b) => b.code === "tax_return_missing")!.message).toMatch(/has no line for declaration 7801240/);
    for (const c of [mismatch, missing]) expect(blockerFixHref(c, c.blockers.find((b) => b.code.startsWith("tax_return"))!)).toBe(`/payments/incentives/igst-check?period=${PERIOD}`);
  });

  it("ac8_the_claim_dialog_shows_the_message_and_the_link", async () => {
    const mismatch = (await claims()).find((c) => c.blockers.some((b) => b.code === "tax_return_mismatch"))!;
    render(<UpdateClaimDialog claim={mismatch} onClose={() => undefined} />, { wrapper: Providers });
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText(/doesn't match this shipping bill, so the refund will be held/)).toBeInTheDocument();
    expect(within(dlg).getByRole("link", { name: "Fix it" })).toHaveAttribute("href", `/payments/incentives/igst-check?period=${PERIOD}`);
  });

  it("ac2_a_not_validated_account_blocks_the_open_igst_claim_with_a_link_to_bank_accounts", async () => {
    expect((await claims()).some((c) => c.blockers.some((b) => b.code === "refund_bank_not_validated"))).toBe(false);
    await setStatus("not_validated");
    const blocked = (await claims()).filter((c) => c.blockers.some((b) => b.code === "refund_bank_not_validated"));
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked.every((c) => c.programme_code === "IGST_REFUND" && c.status === "blocked")).toBe(true);
    render(<UpdateClaimDialog claim={blocked[0]} onClose={() => undefined} />, { wrapper: Providers });
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText(/PFMS hasn't validated the bank account/)).toBeInTheDocument();
    expect(within(dlg).getAllByRole("link", { name: "Fix it" }).some((l) => l.getAttribute("href") === "/settings/bank-accounts")).toBe(true);
    // a validated account clears it again
    await setStatus("validated");
    expect((await claims()).some((c) => c.blockers.some((b) => b.code === "refund_bank_not_validated"))).toBe(false);
  });

  it("ac8_the_list_row_links_the_first_blocker", async () => {
    render(<IncentivesScreen />, { wrapper: Providers });
    await waitFor(() => expect(screen.getAllByText(/doesn't match this shipping bill/).length).toBeGreaterThan(0));
    const row = screen.getAllByRole("row").find((r) => r.textContent?.includes("doesn't match this shipping bill"))!;
    expect(within(row).getByRole("link", { name: "Fix it" })).toHaveAttribute("href", `/payments/incentives/igst-check?period=${PERIOD}`);
  });

  it("moving a held claim to claimed is refused with claim_blocked", async () => {
    const mismatch = (await claims()).find((c) => c.blockers.some((b) => b.code === "tax_return_mismatch"))!;
    await expect(incentivesApi.update(mismatch.id, { status: "claimed", claimed_amount: "31500.00" }, mismatch.version)).rejects.toMatchObject({ code: "claim_blocked" });
  });

  it("only the three codes get a link", () => {
    expect(blockerFixHref({ declaration_date: "2026-11-07" }, { code: "refund_bank_not_validated" })).toBe("/settings/bank-accounts");
    expect(blockerFixHref({ declaration_date: null }, { code: "tax_return_missing" })).toBe("/payments/incentives/igst-check");
    expect(blockerFixHref({ declaration_date: "2026-11-07" }, { code: "declaration_required" })).toBeNull();
  });
});
