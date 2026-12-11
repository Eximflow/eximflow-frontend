import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSalesMock, salesDb } from "@/lib/api/sales";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { quotationsApi } from "@/lib/api/quotations";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { QuotationScreen } from "../quotation-screen";
import { QuotationsScreen } from "../quotations-screen";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/sales/quotations",
  notFound: () => {
    throw new Error("not found");
  },
}));

const APPROVAL = sid("appr", 5);
const WITH_SOURCE = sid("q", 5);
const WITHOUT_SOURCE = sid("q", 1);

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setCurrentDemo(null);
  setApiMode(null);
});

describe("QUO-02 source approval banner", () => {
  it("ac1_banner_and_link", async () => {
    renderWithProviders(<QuotationScreen id={WITH_SOURCE} />);
    expect(await screen.findByText("Drafted with Purser and approved in Approvals")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Open approval" });
    expect(link).toHaveAttribute("href", `/approvals?id=${APPROVAL}`);
    expect(link.className).toContain("min-h-11");
  });

  it("ac1_no_banner_without_source", async () => {
    renderWithProviders(<QuotationScreen id={WITHOUT_SOURCE} />);
    await screen.findAllByText("QT-26-0118");
    expect(screen.queryByText("Drafted with Purser and approved in Approvals")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open approval" })).not.toBeInTheDocument();
  });

  it("ac3_viewer_sees_banner", async () => {
    setCurrentDemo("demo_viewer");
    renderWithProviders(<QuotationScreen id={WITH_SOURCE} />);
    expect(await screen.findByText("Drafted with Purser and approved in Approvals")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open approval" })).toHaveAttribute("href", `/approvals?id=${APPROVAL}`);
  });
});

describe("QUO-01 source approval mark", () => {
  it("ac2_list_mark", async () => {
    renderWithProviders(<QuotationsScreen />);
    const marks = await screen.findAllByRole("img", { name: "Drafted with Purser" });
    expect(marks.length).toBeGreaterThan(0);
    for (const m of marks) expect(within(m.closest("tr") ?? document.body).getByText("QT-26-0125")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText("QT-26-0118").length).toBeGreaterThan(0));
    for (const r of screen.getAllByText("QT-26-0118")) expect(within(r.parentElement as HTMLElement).queryByRole("img", { name: "Drafted with Purser" })).toBeNull();
  });
});

describe("mock fixtures", () => {
  it("ac4_mock_fixture_shape", async () => {
    const all = salesDb().quotations.all();
    const withSource = all.filter((q) => q.source_approval_id);
    expect(withSource.map((q) => q.id)).toEqual([WITH_SOURCE]);
    expect(all.filter((q) => !q.source_approval_id).every((q) => q.source_approval_id === null)).toBe(true);
    const detail = await quotationsApi.get(WITH_SOURCE);
    expect(detail.source_approval_id).toBe(APPROVAL);
    expect((await quotationsApi.get(WITHOUT_SOURCE)).source_approval_id).toBeNull();
    const page = await quotationsApi.list({} as never);
    expect(page.items.find((r) => r.id === WITH_SOURCE)?.source_approval_id).toBe(APPROVAL);
  });
});
