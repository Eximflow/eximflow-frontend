import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ImportJob } from "@/lib/api/imports";
import { ImportWizard } from "../import/import-wizard";
import { renderWithProviders } from "./utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/x", useSearchParams: () => new URLSearchParams() }));

const priceListJob: ImportJob = {
  id: "imp_price_lists",
  kind: "price_lists",
  filename: "price-lists-2027.xlsx",
  status: "mapping_proposed",
  headers: ["Price list", "SKU", "Unit price"],
  mapping: null,
  proposal: [],
  row_count: 12,
  summary: { pending: 12, valid: 0, invalid: 0, duplicate: 0, created: 0, skipped: 0 },
  message: "",
  created_at: "2026-11-30T09:00:00Z",
  completed_at: null,
};

describe("Import wizard (IMX-02) with an import of a kind it doesn't offer", () => {
  it("refuses to resume it: a not-available state, no steps, no fallback to parties", () => {
    renderWithProviders(<ImportWizard resume={priceListJob} closeHref="/settings/data" />);
    expect(screen.getAllByText("This import can't be opened here yet").length).toBeGreaterThan(0);
    expect(screen.getByText(/price-lists-2027\.xlsx imports records this screen doesn't handle yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Close" })).toHaveAttribute("href", "/settings/data");
    expect(screen.queryByRole("list", { name: "Import steps" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Import parties/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue|Check \d+ rows/ })).not.toBeInTheDocument();
  });
});
