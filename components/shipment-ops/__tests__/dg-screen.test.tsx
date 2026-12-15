import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SHIPMENT_IDS } from "@/lib/api/shipment-ops/fixtures";
import { resetShipmentOps } from "@/lib/api/shipment-ops/state";
import { conflict } from "@/lib/api/shipment-ops/errors";
import { dgApi, mockDgApi } from "@/lib/api/dg";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/shipments/EXP-0418/dg",
}));

const { DgDeclarationScreen } = await import("../dg-screen");

beforeEach(() => {
  resetShipmentOps();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

const renderScreen = (ref = "EXP-0418") =>
  render(
    <Providers>
      <DgDeclarationScreen refId={ref} />
    </Providers>,
  );

const finaliseButtons = () => screen.getAllByRole("button", { name: "Finalize & draft DGD" });

describe("SHP-20 DG declaration (#91)", () => {
  async function renderWithoutQuantity() {
    await dgApi.save(SHIPMENT_IDS.s0418, { signatory_name: "Priya Kulkarni" });
    const real = await mockDgApi.get(SHIPMENT_IDS.s0418);
    vi.spyOn(mockDgApi, "get").mockResolvedValueOnce({
      ...real, missing: [],
      lines: real.lines.map((line) => ({ ...line, net_quantity: null, net_quantity_unit: null })),
    });
    renderScreen();
    return (await screen.findAllByLabelText(/Net quantity/))[0];
  }

  it("blocks both finalize actions on line errors even with complete headers", async () => {
    await renderWithoutQuantity();
    for (const b of finaliseButtons()) expect((b as HTMLButtonElement).disabled).toBe(true);
  });

  it("persists the displayed default KGM when entering a quantity", async () => {
    const user = userEvent.setup();
    const input = await renderWithoutQuantity();
    const save = vi.spyOn(mockDgApi, "save");
    await user.type(input, "100");
    await user.tab();
    await waitFor(() => expect(save.mock.calls.at(-1)?.[1].lines?.[0]).toMatchObject({
      net_quantity: "100", net_quantity_unit: "KGM",
    }), { timeout: 3500 });
  });

  it("ac2_missing_checklist_disables_finalise", async () => {
    const user = userEvent.setup();
    renderScreen();
    const list = await screen.findByTestId("dg-missing");
    expect(within(list).getByText("Name of the person signing")).toBeTruthy();
    for (const b of finaliseButtons()) expect((b as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText(/Signed by/), "Priya Kulkarni");
    await waitFor(() => expect(screen.queryByTestId("dg-missing")).toBeNull());
    await waitFor(() => expect((finaliseButtons()[0] as HTMLButtonElement).disabled).toBe(false));
    await user.click(finaliseButtons()[0]);
    expect(await screen.findByText(/DGD .* drafted/)).toBeTruthy();
    expect((await dgApi.get(SHIPMENT_IDS.s0418)).status).toBe("final");
  });

  it("ac3_reason_on_final", async () => {
    const user = userEvent.setup();
    await dgApi.save(SHIPMENT_IDS.s0418, { signatory_name: "Priya Kulkarni" });
    await dgApi.finalize(SHIPMENT_IDS.s0418);
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "Revise" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /revise/i }));
    expect(await within(dialog).findByText("Say why it's being revised.")).toBeTruthy();
    expect((await dgApi.get(SHIPMENT_IDS.s0418)).status).toBe("final");
    await user.type(within(dialog).getByRole("textbox"), "no");
    await user.click(within(dialog).getByRole("button", { name: /revise/i }));
    expect(await screen.findByText("Give a reason of at least 5 characters.")).toBeTruthy();
    expect((await dgApi.get(SHIPMENT_IDS.s0418)).status).toBe("final");
    await user.type(within(dialog).getByRole("textbox"), " - carrier asked for a change");
    await user.click(within(dialog).getByRole("button", { name: /revise/i }));
    await waitFor(async () => expect((await dgApi.get(SHIPMENT_IDS.s0418)).status).toBe("draft"));
  });

  it("ac4_states", async () => {
    const user = userEvent.setup();
    // 409 no_dg_lines → the empty state
    vi.spyOn(mockDgApi, "get").mockRejectedValueOnce(conflict("no_dg_lines", "No dangerous goods lines."));
    const first = renderScreen();
    expect(await screen.findByText("No dangerous goods on this shipment.")).toBeTruthy();
    first.unmount();
    vi.restoreAllMocks();
    // 412 → reload prompt
    renderScreen();
    await screen.findByLabelText(/Signed by/);
    await dgApi.save(SHIPMENT_IDS.s0418, { additional_information: "Changed elsewhere" });
    await user.type(screen.getByLabelText(/Signed by/), "P");
    expect(await screen.findByText("This declaration changed", {}, { timeout: 4000 })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByText("This declaration changed")).toBeNull());
  });

  it("ac5_phone: the checklist leads the page and the sticky Finalise bar is disabled too", async () => {
    renderScreen();
    const list = await screen.findByTestId("dg-missing");
    expect(list.closest("aside")?.className).toContain("max-lg:order-first");
    const [desktop, phone] = finaliseButtons();
    expect(desktop.className).toContain("max-md:hidden");
    expect(phone.closest("div")?.className).toMatch(/fixed .*bottom-0.*md:hidden/);
    for (const b of [desktop, phone]) expect((b as HTMLButtonElement).disabled).toBe(true);
  });

  it("ac2b_stale_server_missing_clears: the server disagrees, the person fixes the field, autosave, Finalise enables", async () => {
    const user = userEvent.setup();
    await dgApi.save(SHIPMENT_IDS.s0418, { signatory_name: "Priya Kulkarni" });
    const real = await mockDgApi.get(SHIPMENT_IDS.s0418);
    vi.spyOn(mockDgApi, "get").mockResolvedValueOnce({ ...real, missing: ["place_of_signing"] });
    renderScreen();
    const list = await screen.findByTestId("dg-missing");
    expect(within(list).getByText("Place of signing")).toBeTruthy();
    const place = screen.getByLabelText(/Place of signing/);
    await user.clear(place);
    await user.type(place, "Mundra");
    await waitFor(() => expect(screen.queryByTestId("dg-missing")).toBeNull());
    await waitFor(() => expect((finaliseButtons()[0] as HTMLButtonElement).disabled).toBe(false), { timeout: 4000 });
    await user.click(finaliseButtons()[0]);
    expect(await screen.findByText(/DGD .* drafted/)).toBeTruthy();
  });
});
