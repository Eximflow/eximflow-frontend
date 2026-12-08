import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock } from "@/lib/api/sales";
import { quotationsApi, quotationsMock, type IncentiveLineRate, type IncentiveRatesPreview } from "@/lib/api/quotations";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { CostSheetTab } from "../cost-sheet";
import { IncentiveRatesPanel } from "../incentive-rates-panel";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/sales/quotations/x",
}));

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  vi.restoreAllMocks();
  setCurrentDemo(null);
  setApiMode(null);
});

const line = (n: number) => ({ product_id: sid("p", 4), description: `Item ${n}`, quantity: "100", unit: "kg", unit_price: "10.00", unit_cost: "7.00", discount_pct: "0" });
const draft = (direction: "export" | "import" = "export") =>
  quotationsApi.create({ customer_id: sid("c", 4), currency: "USD", incoterm: "FOB", incoterm_place: "Nhava Sheva", trade_direction: direction, insurance_cover_pct: "110", lines: [line(1), line(2), line(3)] });

/** Saves a sheet with RoDTEP from the pack straight through the mock (what an earlier session would have stored). */
async function storedPack(id: string, confirm: boolean) {
  const blank = await quotationsApi.costSheet(id);
  return quotationsApi.saveCostSheet(id, { apply_to_quotation: false, margin_pct: "20", lines: blank.lines.map((l) => ({ quotation_line_id: l.quotation_line_id, unit_cost: "7.00", packing_cost: "0" })), incentives: [{ code: "RODTEP", source: "pack", confirm_unverified: confirm }] }, 0);
}

const user = () => userEvent.setup();
const rodtepInput = () => screen.getByRole("textbox", { name: /RoDTEP/ });
const fobCell = () => within(screen.getByTestId("ladder")).getByText("FOB").closest("tr")!.querySelectorAll("td")[3].textContent;

async function open(id: string, canEdit = true) {
  const q = await quotationsApi.get(id);
  renderWithProviders(<CostSheetTab q={q} canEdit={canEdit} />);
  await screen.findByTestId("cost-sheet");
  return q;
}

describe("QUO-03 pack incentives in the cost sheet", () => {
  it("offers the pack source only for programmes with pack data", async () => {
    const q = await draft();
    await open(q.id);
    const tabs = await screen.findByRole("tablist", { name: "Rate for RoDTEP" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Type a rate", "Rate from your country pack"]);
    expect(within(tabs).getByRole("tab", { name: "Type a rate" })).toHaveAttribute("aria-selected", "true");
    // Duty drawback has no pack data: today's rate input only, no switch.
    expect(screen.queryByRole("tablist", { name: "Rate for Duty drawback" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Duty drawback/ })).toBeInTheDocument();
    await user().type(rodtepInput(), "2.5");
    await user().click(within(tabs).getByRole("tab", { name: "Rate from your country pack" }));
    expect(screen.queryByRole("textbox", { name: /RoDTEP/ })).not.toBeInTheDocument();
    expect(await screen.findByTestId("pack-rates-RODTEP")).toBeInTheDocument();
    await user().click(within(tabs).getByRole("tab", { name: "Type a rate" }));
    expect(rodtepInput()).toHaveValue("2.5");
  });

  it("shows each line's code, rate, cap, dates, status and sources", () => {
    const base = { programme: "RODTEP", confirmed: false, notes: [] as string[] };
    const rates: IncentiveLineRate[] = [
      { ...base, ref: "l1", line_no: 1, tariff_code: "29054400", code_source: "classification", status: "applied", status_label: "Applied", applied: true, rate_pct: "1.2000", notified_rate_pct: "1.5000", cap_amount: "4.2000", cap_currency: "INR", cap_unit: "KGM", matched_prefix: "290544", valid_from: "2026-04-01", valid_to: "2027-03-31", verified: true, sources: ["https://www.dgft.gov.in/x"] },
      { ...base, ref: "l2", line_no: 2, tariff_code: "17049090", code_source: "hs_code", status: "unverified", status_label: "x", applied: false, rate_pct: "0.9000", notified_rate_pct: "0.9000", valid_from: "2026-04-01", valid_to: null, verified: false, sources: ["Notification 12/2026", "https://example.com/n"], notes: ["Check the schedule"] },
      { ...base, ref: "l3", line_no: 3, tariff_code: null, code_source: "none", status: "no_code", status_label: "x", applied: false, verified: null, sources: [] },
    ];
    const preview: IncentiveRatesPreview = { quotation_id: "q", country: "IN", rates_on: "2026-12-08", destination_country: "VN", programmes: [{ code: "RODTEP", name: "RoDTEP" }], rates };
    const lines = [1, 2, 3].map((n) => ({ line_no: n, description: `Item ${n}`, product_id: "p-9" }));
    const props = { programme: { code: "RODTEP", name: "RoDTEP" }, confirm: false, savedConfirm: false, canEdit: true, lines, onConfirm: vi.fn() };
    const { rerender } = renderWithProviders(<IncentiveRatesPanel {...props} preview={preview} />);
    expect(screen.getByText(/Rates in force on .*2026.* for goods to Vietnam/)).toBeInTheDocument();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    const [a, b, c] = rows;
    expect(within(a).getByText("29054400")).toHaveClass("mono");
    expect(within(a).getByText("matches 290544")).toBeInTheDocument();
    expect(within(a).getByText("1.2%")).toBeInTheDocument();
    expect(within(a).getByText("notified 1.5%")).toBeInTheDocument();
    expect(within(a).getByText((_, el) => el?.tagName === "SPAN" && /^Cap.*per kg$/.test(el.textContent ?? "") && !!el.querySelector("span"))).toBeInTheDocument();
    expect(a.textContent).toMatch(/Cap.*4\.20?.*INR.*per kg/);
    expect(within(a).getByText(/In force .* to .*2027/)).toBeInTheDocument();
    expect(within(a).getByText("Applied")).toBeInTheDocument();
    const link = within(a).getByRole("link", { name: "www.dgft.gov.in" });
    expect(link).toHaveAttribute("href", "https://www.dgft.gov.in/x");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(within(b).getByText("HS code: no national export code on the product")).toBeInTheDocument();
    expect(within(b).queryByText(/notified/)).not.toBeInTheDocument();
    expect(within(b).getByText(/In force from/)).toBeInTheDocument();
    expect(within(b).getByText("Check the schedule")).toBeInTheDocument();
    expect(within(b).getByText("Notification 12/2026").closest("a")).toBeNull();
    expect(within(b).getByRole("link", { name: "example.com" })).toBeInTheDocument();
    expect(within(b).getByText("Not applied: the rate hasn't been checked against its source yet")).toBeInTheDocument();
    expect(within(c).getByText("No export code on this product for your country")).toBeInTheDocument();
    expect(within(c).getByRole("link", { name: "Add the export code" })).toHaveAttribute("href", "/products/p-9/classification");
    rerender(<IncentiveRatesPanel {...props} preview={{ ...preview, destination_country: null }} />);
    expect(screen.getByText(/The buyer has no country/)).toBeInTheDocument();
  });

  it("saves source pack without a rate, manual unchanged", async () => {
    const q = await draft();
    const save = vi.spyOn(quotationsMock, "saveCostSheet");
    await open(q.id);
    const u = user();
    await u.type(screen.getByRole("textbox", { name: "Target margin" }), "20");
    await u.type(screen.getByRole("textbox", { name: /Duty drawback/ }), "1.5");
    await u.click(within(await screen.findByRole("tablist", { name: "Rate for RoDTEP" })).getByRole("tab", { name: "Rate from your country pack" }));
    await u.click(screen.getByRole("button", { name: "Save cost sheet" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const sent = save.mock.calls[0][1].incentives as Record<string, unknown>[];
    expect(sent).toHaveLength(2);
    expect(sent).toContainEqual({ code: "RODTEP", source: "pack", confirm_unverified: false });
    expect(sent).toContainEqual({ code: "DBK", rate_pct: "1.5", source: "manual", confirm_unverified: false });
    expect(sent.find((i) => i.code === "RODTEP")).not.toHaveProperty("rate_pct");
    // The editor re-mounts with the saved sheet; a blank typed rate is left out again.
    const box = await screen.findByRole("textbox", { name: /Duty drawback/ });
    await waitFor(() => expect(box).toHaveValue("1.5"));
    await u.clear(box);
    await u.click(screen.getByRole("button", { name: "Save cost sheet" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][1].incentives).toEqual([{ code: "RODTEP", source: "pack", confirm_unverified: false }]);
  });

  it("confirms unverified rates per programme only through the save", async () => {
    const q = await draft();
    await storedPack(q.id, false);
    const save = vi.spyOn(quotationsMock, "saveCostSheet");
    await open(q.id);
    const u = user();
    expect(await screen.findByText(/Rates on 1 line\(s\) haven't been checked/)).toBeInTheDocument();
    expect(screen.queryByText("You confirmed this rate. It counts when you save the cost sheet.")).not.toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Use the unchecked rates anyway" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("You confirmed this rate. It counts when you save the cost sheet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Don't use them" })).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Save cost sheet" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1].incentives).toEqual([{ code: "RODTEP", source: "pack", confirm_unverified: true }]);
    expect(await screen.findByText("Applied: you confirmed this rate")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use the unchecked rates anyway" })).not.toBeInTheDocument();
    const saved = await quotationsApi.costSheet(q.id);
    const fob = saved.result!.ladder.find((t) => t.incoterm === "FOB")!;
    expect(fob.incentives[0].lines).toHaveLength(2);
    expect(fobCell()).toBe(`${fob.margin_with_incentives_pct}%`);
  });

  it("a saved confirmation does not carry over when the source is switched away and back", async () => {
    const q = await draft();
    await storedPack(q.id, true);
    const save = vi.spyOn(quotationsMock, "saveCostSheet");
    await open(q.id);
    const u = user();
    expect(await screen.findByText("Applied: you confirmed this rate")).toBeInTheDocument();
    // The banner stays while a confirmation is saved, with the way to clear it.
    expect(screen.getByRole("button", { name: "Don't use them" })).toBeInTheDocument();
    const tabs = screen.getByRole("tablist", { name: "Rate for RoDTEP" });
    await u.click(within(tabs).getByRole("tab", { name: "Type a rate" }));
    await u.click(within(tabs).getByRole("tab", { name: "Rate from your country pack" }));
    expect(screen.queryByText("Applied: you confirmed this rate")).not.toBeInTheDocument();
    expect(screen.getByText("Not applied: the rate hasn't been checked against its source yet")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Save cost sheet" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1].incentives).toEqual([{ code: "RODTEP", source: "pack", confirm_unverified: false }]);
  });

  it("ladder uses the saved server result for pack programmes until edited", async () => {
    const q = await draft();
    const saved = await storedPack(q.id, true);
    const fob = saved.result!.ladder.find((t) => t.incoterm === "FOB")!;
    expect(fob.margin_with_incentives_pct).not.toBe(fob.margin_pct);
    await open(q.id);
    await waitFor(() => expect(fobCell()).toBe(`${fob.margin_with_incentives_pct}%`));
    expect(screen.queryByText(/are added to "With incentives" when you save/)).not.toBeInTheDocument();
    const margin = screen.getByRole("textbox", { name: "Target margin" });
    await user().clear(margin);
    await user().type(margin, "5");
    // Edited: the client calculation, typed programmes only, and a hint that the pack's rates join on save.
    expect(await screen.findByText(/are added to "With incentives" when you save the cost sheet/)).toBeInTheDocument();
    expect(fobCell()).toMatch(/^\d+\.\d\d%$/);
    expect(fobCell()).not.toBe(`${fob.margin_with_incentives_pct}%`);
  });

  it("loading, error, read-only and no-request states", async () => {
    // Loading: a skeleton stands in for the panel of a stored pack programme.
    const q = await draft();
    await storedPack(q.id, false);
    const pending = vi.spyOn(quotationsMock, "incentiveRates").mockReturnValue(new Promise(() => {}));
    const first = renderWithProviders(<CostSheetTab q={await quotationsApi.get(q.id)} canEdit />);
    expect(await screen.findByTestId("pack-rates-loading")).toBeInTheDocument();
    first.unmount();
    pending.mockRestore();

    // Error: no switch, the typed input works, and the stored pack source is still sent on save.
    vi.spyOn(quotationsMock, "incentiveRates").mockRejectedValue(new Error("boom"));
    const save = vi.spyOn(quotationsMock, "saveCostSheet");
    const second = renderWithProviders(<CostSheetTab q={await quotationsApi.get(q.id)} canEdit />);
    expect(await screen.findByText("Your country pack's rates couldn't load. You can still type a rate.")).toHaveAttribute("role", "alert");
    expect(screen.queryByRole("tablist", { name: /Rate for/ })).not.toBeInTheDocument();
    expect(rodtepInput()).toBeEnabled();
    await user().click(screen.getByRole("button", { name: "Save cost sheet" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1].incentives).toEqual([{ code: "RODTEP", source: "pack", confirm_unverified: false }]);
    second.unmount();
    vi.restoreAllMocks();

    // Read-only: the source as text, the panel, no confirm button, no switch.
    renderWithProviders(<CostSheetTab q={await quotationsApi.get(q.id)} canEdit={false} />);
    expect(await screen.findByTestId("pack-rates-RODTEP")).toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: /Rate for/ })).not.toBeInTheDocument();
    expect(screen.getByText("Rate from your country pack")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use the unchecked rates anyway" })).not.toBeInTheDocument();
  });

  it("does not ask for pack rates on an import quotation", async () => {
    const imp = await draft("import");
    const spy = vi.spyOn(quotationsMock, "incentiveRates");
    await open(imp.id);
    expect(screen.queryByTestId("incentives")).not.toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });
});
