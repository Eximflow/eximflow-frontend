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

it("opens a print preview for this submission rather than a document named new", async () => {
  setApiMode("mock");
  setCurrentDemo("demo_finance");
  resetTradeFinanceDb();
  const id = SUBMISSION_IDS.alNoorDraft;
  render(<Providers><BillRecord id={id} /></Providers>);
  const link = await screen.findByRole("link", { name: "Generate covering letter" });
  expect(link).toHaveAttribute("href", `/print/bank-covering-letter/${id}?source=bank_submission`);
});

it("prints the saved bank reference and bill-specific counts across shipments without inventing missing counts", async () => {
  const { BankSubmissionPrint } = await import("@/components/print/bank-submission-print");
  setApiMode("mock");
  setCurrentDemo("demo_finance");
  resetTradeFinanceDb();
  const id = SUBMISSION_IDS.alNoorDraft;
  const bill = await bankSubmissionsMock.get(id);
  vi.spyOn(bankSubmissionsMock, "get").mockResolvedValue({
    ...bill, bank_reference: "FBN/0099", amount: "29800.00",
    shipments: [{ shipment_id: "s1", ref: "EXP-01" }, { shipment_id: "s2", ref: "EXP-02" }],
    documents: [
      { document_id: "d1", document_type_code: "CI", file_name: "Invoice.pdf", originals: 0, copies: 1 },
      { document_id: "d2", document_type_code: "CI", file_name: "Invoice.pdf", originals: 2, copies: null },
    ],
  });
  render(<Providers><BankSubmissionPrint id={id} /></Providers>);
  const sheet = await screen.findByRole("article");
  for (const text of [bill.ref, "FBN/0099", "Draft", "EXP-01, EXP-02", "29,800.00 USD", bill.lc_number!]) {
    expect(sheet).toHaveTextContent(text);
  }
  const counts = Array.from(sheet.querySelectorAll("tbody tr"), (row) => Array.from(row.querySelectorAll("td"), (cell) => cell.textContent).slice(1));
  expect(counts).toEqual([["0", "1"], ["2", "—"]]);
});
