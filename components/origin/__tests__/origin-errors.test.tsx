import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockOriginApi, resetOriginMock } from "@/lib/api/origin";
import { unprocessable } from "@/lib/api/products/mock-kit";
import { OriginWorksheetScreen } from "../worksheet-screen";

vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const IPA = "00000011-0000-7000-8000-000000000001";

beforeEach(() => {
  resetOriginMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

/** The seeded worksheet on the page, with the next save refused by the server. */
async function refused(err: Error, pair?: { exporting_country: string | null; importing_country?: string | null; agreement_code?: string }) {
  let [seed] = (await mockOriginApi.list(IPA)).items;
  if (pair) seed = await mockOriginApi.update(seed.id, pair, seed.version);
  vi.spyOn(mockOriginApi, "update").mockRejectedValue(err);
  render(<Providers><OriginWorksheetScreen productId={IPA} worksheetId={seed.id} /></Providers>);
  const price = await screen.findByLabelText("Price", { exact: true });
  fireEvent.change(price, { target: { value: "1200" } });
  await screen.findByTestId("origin-error", {}, { timeout: 4000 });
  return price as HTMLInputElement;
}

describe("origin refusals", () => {
  it("ac3_basis_error_and_fix", async () => {
    await refused(unprocessable("origin_price_basis_not_accepted", "x", { agreement_code: "SYN-EU" }));
    expect(screen.getByTestId("origin-error").textContent).toBe("Synthetic regional agreement (heading shift, HS 2007) measures value on the ex-works price. Enter the price on that basis.");
    fireEvent.click(screen.getByRole("button", { name: "Use ex-works" }));
    await waitFor(() => expect(screen.queryByTestId("origin-error")).toBeNull());
  });

  it("ac4_party_and_date_errors", async () => {
    await refused(unprocessable("origin_party_not_in_force", "x", { country: "MM", agreement_code: "SYN-PARTY" }));
    expect(screen.getByTestId("origin-error").textContent).toMatch(/^Synthetic agreement with party dates \(CTH or RVC 40 %\) isn't in force for Myanmar.* A preference can't be claimed under it for this trade\.$/);
  });

  it("ac4_party_not_in_force_sits_on_the_country_field", async () => {
    await refused(unprocessable("origin_party_not_in_force", "x", { country: "PH", agreement_code: "SYN-PARTY" }), { agreement_code: "SYN-PARTY", exporting_country: "IN", importing_country: "PH" });
    const text = "Synthetic agreement with party dates (CTH or RVC 40 %) isn't in force for Philippines. A preference can't be claimed under it for this trade.";
    // Once in the callout, once on the importing country field.
    expect(screen.getAllByText(text)).toHaveLength(2);
  });

  it("ac4_agreement_date_error_sits_on_valid_from", async () => {
    await refused(unprocessable("origin_agreement_not_in_force", "x", { agreement_code: "SYN-FTA" }));
    expect(screen.getAllByText("Synthetic trade agreement (CTH or RVC 40 %) is in force from 1 May 2022.").length).toBeGreaterThan(1);
  });

  it("ac5_not_a_party_on_field", async () => {
    const price = await refused(unprocessable("origin_country_not_party", "x", { field: "exporting_country", agreement_code: "SYN-FTA" }), { exporting_country: "IN" });
    const text = "India isn't a party to Synthetic trade agreement (CTH or RVC 40 %).";
    // Once in the error callout, once on the exporting country field; what was typed stays.
    expect(screen.getAllByText(text)).toHaveLength(2);
    expect(price.value).toBe("1200");
    expect((screen.getByRole("combobox", { name: /Exporting country/ }) as HTMLInputElement).value).toBe("India");
  });

  it("ac7_hs_edition_changed_product_and_input", async () => {
    const price = await refused(unprocessable("origin_hs_edition_changed", "x", { agreement_code: "SYN-EU" }));
    expect(screen.getByTestId("origin-error").textContent).toBe("HS 29051220 changed after HS 2007, the edition Synthetic regional agreement (heading shift, HS 2007)'s rules are written in, so it can't be checked automatically. Ask a customs broker to check this worksheet.");
    expect(price.value).toBe("1200");
    expect(screen.queryByRole("button", { name: /retry|try again|Use /i })).toBeNull();
    expect((screen.getByRole("button", { name: "Confirm worksheet" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("ac7_hs_edition_changed_names_the_input", async () => {
    await refused(unprocessable("origin_hs_edition_changed", "x", { agreement_code: "SYN-EU", index: 1 }));
    expect(screen.getByTestId("origin-error").textContent).toMatch(/^Input 2: HS 38151200 changed after HS 2007/);
  });
});

describe("origin confirm refusal", () => {
  it("ac7_a_confirm_refused_for_a_changed_hs_code_stays_unconfirmed", async () => {
    const [seed] = (await mockOriginApi.list(IPA)).items;
    vi.spyOn(mockOriginApi, "confirm").mockRejectedValue(unprocessable("origin_hs_edition_changed", "x", { agreement_code: "SYN-EU" }));
    render(<Providers><OriginWorksheetScreen productId={IPA} worksheetId={seed.id} /></Providers>);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm worksheet" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    expect((await screen.findByTestId("origin-error")).textContent).toMatch(/changed after HS 2007/);
    expect((screen.getByRole("button", { name: "Confirm worksheet" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("origin header defaults", () => {
  it("changing_the_agreement_defaults_the_exporter_and_a_refused_stored_basis_is_switched", async () => {
    const [seed] = (await mockOriginApi.list(IPA)).items;
    render(<Providers><OriginWorksheetScreen productId={IPA} worksheetId={seed.id} /></Providers>);
    const exporting = (await screen.findByRole("combobox", { name: /Exporting country/ })) as HTMLInputElement;
    expect(exporting.value).toBe("");
    fireEvent.click(await screen.findByRole("combobox", { name: /Trade agreement/ }));
    fireEvent.click(await screen.findByRole("option", { name: /heading-shift/ }));
    await waitFor(() => expect(exporting.value).toBe("India"));
  });

  it("sf5_a_stored_basis_the_agreement_refuses_is_shown_switched", async () => {
    const [seed] = (await mockOriginApi.list(IPA)).items;
    vi.spyOn(mockOriginApi, "get").mockResolvedValue({ ...seed, agreement_code: "SYN-EU", price_basis: "FOB" } as typeof seed);
    render(<Providers><OriginWorksheetScreen productId={IPA} worksheetId={seed.id} /></Providers>);
    expect((await screen.findByTestId("origin-basis-changed")).textContent).toMatch(/Price basis changed to ex-works/);
  });
});
