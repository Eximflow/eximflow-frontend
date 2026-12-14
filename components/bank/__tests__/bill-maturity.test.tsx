import "@/components/ui/__tests__/helpers";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { SUBMISSION_IDS } from "@/lib/api/bank-submissions/fixtures";
import { bankSubmissionsMock } from "@/lib/api/bank-submissions/mock";
import { resetTradeFinanceDb } from "@/lib/api/lc/mock-db";
import { setCurrentDemo } from "@/lib/auth/demo";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/bank-submissions/x",
}));
const { BillRecord } = await import("../bill-record");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  setApiMode(null);
  setCurrentDemo(null);
});

it("shows the same 60-day maturity on the accepted bill and in its deadline rail", async () => {
  vi.setSystemTime(new Date("2026-12-14T09:32:42Z"));
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("min-width: 1280px"), media: q,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  }));
  setApiMode("mock");
  setCurrentDemo("demo_finance");
  resetTradeFinanceDb();
  const id = SUBMISSION_IDS.naniwa;
  const bill = await bankSubmissionsMock.get(id);
  vi.spyOn(bankSubmissionsMock, "get").mockResolvedValue({
    ...bill, acceptance_date: "2026-12-14", tenor_days: 60, maturity_date: "2027-02-12", days_to_maturity: 60,
  });
  render(<Providers><BillRecord id={id} /></Providers>);
  await screen.findByText(bill.ref);
  const maturity = screen.getAllByText("Maturity").find((node) => node.closest("li"))?.closest("li");
  expect(maturity?.querySelector("time")?.getAttribute("datetime")).toBe("2027-02-12");
  expect(screen.getAllByText("in 60 days")).toHaveLength(2);
});
