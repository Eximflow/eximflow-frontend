import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockOriginApi, resetOriginMock } from "@/lib/api/origin";
import { minValidFrom } from "@/lib/api/origin";
import { MOCK_AGREEMENTS } from "@/lib/api/origin/evaluate";
import { NewWorksheetDialog } from "../new-worksheet-dialog";

const push = vi.fn();
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ push, replace: push, back: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const PEPPER = "00000011-0000-7000-8000-000000000004";

beforeEach(() => {
  resetOriginMock();
  push.mockClear();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

function open() {
  render(<Providers><NewWorksheetDialog productId={PEPPER} onClose={() => {}} /></Providers>);
}

async function pickAgreement(name: RegExp) {
  fireEvent.click(await screen.findByRole("combobox", { name: /Trade agreement/ }));
  fireEvent.click(await screen.findByRole("option", { name }));
}

const field = (name: RegExp) => screen.getByRole("combobox", { name }) as HTMLInputElement;

async function optionsOf(name: RegExp): Promise<string[]> {
  const box = field(name);
  fireEvent.focus(box);
  fireEvent.click(box);
  const list = await screen.findByRole("listbox");
  const names = within(list).getAllByRole("option").map((o) => o.textContent ?? "");
  fireEvent.keyDown(box, { key: "Escape" });
  return names;
}

async function pickCountry(name: RegExp, country: RegExp) {
  fireEvent.click(field(name));
  fireEvent.click(await screen.findByRole("option", { name: country }));
}

describe("trading pair in the new worksheet dialog", () => {
  it("ac1_defaults_and_options", async () => {
    open();
    expect(field(/Exporting country/).disabled).toBe(true);
    await pickAgreement(/heading-shift/);
    await waitFor(() => expect(field(/Exporting country/).value).toBe("India"));
    expect(field(/Importing country/).value).toBe("");
    const names = await optionsOf(/Importing country/);
    expect(names.join(" ")).toMatch(/India/);
    expect(names.join(" ")).toMatch(/Vietnam/);
    expect(names.join(" ")).not.toMatch(/Singapore|Germany/);
  });

  it("ac1_clears_when_agreement_changes", async () => {
    open();
    await pickAgreement(/heading-shift/);
    await waitFor(() => expect(field(/Exporting country/).value).toBe("India"));
    await pickAgreement(/regional agreement/);
    await waitFor(() => expect(field(/Exporting country/).value).toBe(""));
  });

  it("ac2_required_when_per_party_dates", async () => {
    const create = vi.spyOn(mockOriginApi, "create");
    open();
    await pickAgreement(/party dates/);
    fireEvent.change(screen.getByLabelText("Price", { exact: true }), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Create worksheet" }));
    expect(await screen.findByText(/entered into force on different dates/)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    // Without per-party dates both countries stay optional.
    await pickAgreement(/heading-shift/);
    fireEvent.click(screen.getByRole("button", { name: "Create worksheet" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][1]).toMatchObject({ exporting_country: "IN", importing_country: null });
  });

  it("ac3_bases_offered_and_hint", async () => {
    open();
    await pickAgreement(/regional agreement/);
    expect(screen.queryByText("Free on board (FOB)")).toBeNull();
    expect(screen.getByText("Ex works (EXW)")).toBeTruthy();
    expect((await screen.findByTestId("origin-basis-hint")).textContent).toMatch(/measures value on the ex-works price/);
    expect(screen.getByTestId("origin-basis-changed").textContent).toBe("Price basis changed to ex-works for Synthetic regional agreement (heading shift, HS 2007).");
    await pickAgreement(/party dates/);
    expect(screen.getByText("Ex works (EXW)")).toBeTruthy();
    expect(screen.getByText("Free on board (FOB)")).toBeTruthy();
    expect(screen.getAllByTestId("origin-basis-hint")[0].textContent).toBe("On an FOB price the value rules are 5 points stricter.");
  });

  it("ac4_in_force_lines_and_min_date", async () => {
    const party = MOCK_AGREEMENTS.find((a) => a.code === "SYN-PARTY")!;
    expect(minValidFrom(party, { exporting: "IN", importing: "PH" })).toBe("2023-06-02");
    open();
    await pickAgreement(/party dates/);
    await pickCountry(/Importing country/, /Philippines/);
    expect((await screen.findAllByTestId("origin-in-force")).map((e) => e.textContent)).toContain("In force from 2 Jun 2023 for Philippines");
    await pickCountry(/Importing country/, /Myanmar/);
    expect((await screen.findByTestId("origin-not-in-force")).textContent).toMatch(/isn't in force for Myanmar/);
    expect((screen.getByRole("button", { name: "Create worksheet" }) as HTMLButtonElement).disabled).toBe(true);
    // The valid-from date can't be earlier than the latest in-force date (2 Jun 2023 for the Philippines).
    await pickCountry(/Importing country/, /Philippines/);
    const date = screen.getByLabelText(/^Valid from/);
    fireEvent.change(date, { target: { value: "1 Jan 2023" } });
    fireEvent.blur(date);
    expect(await screen.findByText("This date is outside the allowed range")).toBeTruthy();
    fireEvent.change(date, { target: { value: "2 Jun 2023" } });
    fireEvent.blur(date);
    await waitFor(() => expect(screen.queryByText("This date is outside the allowed range")).toBeNull());
  });

  it("ac9_the_agreement_list_failing_shows_a_retry", async () => {
    vi.spyOn(mockOriginApi, "agreements").mockRejectedValueOnce(new Error("offline"));
    open();
    const retry = await screen.findByRole("button", { name: /retry|try again/i });
    fireEvent.click(retry);
    await pickAgreement(/heading-shift/);
    await waitFor(() => expect(field(/Exporting country/).value).toBe("India"));
  });

  it("ac6_eu_expanded", async () => {
    open();
    await pickAgreement(/regional agreement/);
    const names = (await optionsOf(/Exporting country/)).join(" | ");
    expect(names).toMatch(/Germany/);
    expect(names).toMatch(/France/);
    expect(names).toMatch(/South Korea|Korea/);
    expect(names).not.toMatch(/Norway|European Union/);
  });

  it("ac7_edition_note", async () => {
    open();
    await pickAgreement(/regional agreement/);
    expect((await screen.findByTestId("origin-edition-note")).textContent).toMatch(/written in HS 2007\./);
    await pickAgreement(/heading-shift/);
    expect(screen.queryByTestId("origin-edition-note")).toBeNull();
  });
});
