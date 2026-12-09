import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockOriginApi, resetOriginMock } from "@/lib/api/origin";
import { unprocessable } from "@/lib/api/products/mock-kit";
import { mockProduct } from "@/lib/api/products/mock";
import { OriginTab } from "@/components/products/tabs/origin-tab";
import { OriginWorksheetScreen } from "../worksheet-screen";

const push = vi.fn();
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ push, replace: push, back: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const IPA = "00000011-0000-7000-8000-000000000001";
const PEPPER = "00000011-0000-7000-8000-000000000004";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

beforeEach(() => {
  resetOriginMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("origin tab (mock mode)", () => {
  it("lists the worksheets with the result pill and the way to a new one", async () => {
    render(<Providers><OriginTab product={mockProduct(IPA)!} readOnly={false} /></Providers>);
    await waitFor(() => expect(screen.getByTestId("origin-worksheets")).toBeTruthy());
    expect(screen.getByText("Qualifies")).toBeTruthy();
    expect(screen.getByText(/Synthetic trade agreement/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "New worksheet" })).toBeTruthy();
  });

  it("ac5_empty_state_and_no_new_button_when_read_only", async () => {
    render(<Providers><OriginTab product={mockProduct(PEPPER)!} readOnly /></Providers>);
    await waitFor(() => expect(screen.getByText("No origin worksheets yet")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "New worksheet" })).toBeNull();
  });

  it("ac3_lists_the_confirmed_worksheet_and_its_archived_predecessor", async () => {
    const [seed] = (await mockOriginApi.list(IPA)).items;
    const confirmed = await mockOriginApi.confirm(seed.id, seed.version);
    await mockOriginApi.update(seed.id, { price_amount: "1100" }, confirmed.version);
    render(<Providers><OriginTab product={mockProduct(IPA)!} readOnly={false} /></Providers>);
    await waitFor(() => expect(screen.getAllByTestId("origin-worksheet-row")).toHaveLength(2));
    expect(screen.getByText("Archived")).toBeTruthy();
    expect(screen.getAllByTestId("origin-worksheet-row").filter((r) => r.dataset.archived === "true")).toHaveLength(1);
  });
});

describe("origin tab on the real API", () => {
  beforeEach(() => setApiMode("http"));

  it("ac5_shows_the_error_and_the_no_access_state", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ title: "Boom", status: 500, detail: "Boom" }, 500)));
    const { unmount } = render(<Providers><OriginTab product={mockProduct(IPA)!} readOnly={false} /></Providers>);
    await waitFor(() => expect(screen.getByRole("button", { name: /retry|try again/i })).toBeTruthy());
    unmount();
    vi.stubGlobal("fetch", vi.fn(async () => json({ title: "Forbidden", status: 403, detail: "no", code: "forbidden", details: { permission: "trade:read" } }, 403)));
    render(<Providers><OriginTab product={mockProduct(PEPPER)!} readOnly={false} /></Providers>);
    await waitFor(() => expect(screen.getByText("You don't have access to this")).toBeTruthy());
    expect(screen.getByText("Your role can't see trade.")).toBeTruthy();
  });
});

describe("origin worksheet screen", () => {
  it("shows the result with the rule, the RVC % and a chip per input", async () => {
    const [seed] = (await mockOriginApi.list(IPA)).items;
    render(<Providers><OriginWorksheetScreen productId={IPA} worksheetId={seed.id} /></Providers>);
    await waitFor(() => expect(screen.getByTestId("origin-result")).toBeTruthy());
    expect(screen.getByText("Qualifies · CTH or RVC")).toBeTruthy();
    expect(screen.getAllByText("85.0 %").length).toBeGreaterThan(0);
    expect(screen.getAllByTestId("origin-input-finding")).toHaveLength(2);
    expect(screen.getByText("Originating")).toBeTruthy();
    expect(screen.getByText("Tariff shift ok")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Confirm worksheet" })).toBeTruthy();
  });

  it("ac2_a_save_that_fails_the_shift_flips_the_result_and_marks_the_input_as_failing", async () => {
    const [seed] = (await mockOriginApi.list(IPA)).items;
    render(<Providers><OriginWorksheetScreen productId={IPA} worksheetId={seed.id} /></Providers>);
    await waitFor(() => expect(screen.getByText("Qualifies · CTH or RVC")).toBeTruthy());
    // The server's answer to a save whose second input keeps the product's heading and most of the price.
    const saved = await mockOriginApi.update(seed.id, { inputs: [{ ...seed.inputs[0] }, { ...seed.inputs[1], hs_code: "29051100", value: "700" }] }, seed.version);
    expect(saved.result_status).toBe("fail");
    vi.spyOn(mockOriginApi, "update").mockResolvedValueOnce(saved);
    fireEvent.change(await screen.findByLabelText("Price"), { target: { value: "1001" } });
    await waitFor(() => expect(screen.getByText("Doesn't qualify · CTH or RVC")).toBeTruthy(), { timeout: 4000 });
    expect(screen.getByText("Fails")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Confirm worksheet" }).hasAttribute("disabled")).toBe(true);
  });

  it("ac4_use_the_price_currency_for_all_inputs_clears_the_mismatch", async () => {
    const [seed] = (await mockOriginApi.list(IPA)).items;
    const update = vi.spyOn(mockOriginApi, "update").mockRejectedValueOnce(unprocessable("origin_input_currency_mismatch", "x"));
    render(<Providers><OriginWorksheetScreen productId={IPA} worksheetId={seed.id} /></Providers>);
    fireEvent.change(await screen.findByLabelText("Price"), { target: { value: "1200" } });
    const fix = await screen.findByRole("button", { name: "Use USD for all inputs" }, { timeout: 4000 });
    fireEvent.click(fix);
    await waitFor(() => expect(screen.queryByTestId("origin-error")).toBeNull());
    update.mockRestore();
  });

  it("ac3_confirm_locks_the_worksheet_and_offers_a_new_version", async () => {
    const [seed] = (await mockOriginApi.list(IPA)).items;
    render(<Providers><OriginWorksheetScreen productId={IPA} worksheetId={seed.id} /></Providers>);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm worksheet" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit (new version)" })).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Confirm worksheet" })).toBeNull();
  });

  it("ac4_shows_the_server_error_for_a_currency_mismatch_inline", async () => {
    const [seed] = (await mockOriginApi.list(IPA)).items;
    const update = vi.spyOn(mockOriginApi, "update").mockRejectedValue(unprocessable("origin_input_currency_mismatch", "Input 1 is in USD, the price is in EUR."));
    render(<Providers><OriginWorksheetScreen productId={IPA} worksheetId={seed.id} /></Providers>);
    const price = await screen.findByLabelText("Price");
    fireEvent.change(price, { target: { value: "1200" } });
    fireEvent.blur(price);
    await waitFor(() => expect(screen.getByTestId("origin-error").textContent).toMatch(/another currency/), { timeout: 4000 });
    expect(update).toHaveBeenCalledTimes(1);
    update.mockRestore();
  });

  it("ac5_a_viewer_without_trade_write_gets_a_read_only_page", async () => {
    setCurrentDemo("demo_viewer");
    const [seed] = (await mockOriginApi.list(IPA)).items;
    render(<Providers><OriginWorksheetScreen productId={IPA} worksheetId={seed.id} /></Providers>);
    await waitFor(() => expect(screen.getByTestId("origin-result")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Confirm worksheet" })).toBeNull();
  });
});
