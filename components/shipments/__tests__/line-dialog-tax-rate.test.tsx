import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import { resetShipmentsMock, shipmentsApi, type ShipmentDetail, type ShipmentLine } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { LineDialog } from "../dialogs/line-dialog";
import { ShipmentRecordContext, type ShipmentRecordCtx } from "../record/context";
import { CargoTab } from "../tabs/cargo-tab";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/shipments/EXP-0427", useSearchParams: () => new URLSearchParams() }));

const S5 = shipmentId(5);
const RATE = /Tax rate %/;
const RANGE = "Enter a rate from 0 to 100 with up to 4 decimals";

const ctxOf = (detail: ShipmentDetail, over: Partial<ShipmentRecordCtx> = {}): ShipmentRecordCtx => ({ routeKey: detail.ref, id: detail.id, detail, summary: undefined, canWrite: true, canFinance: true, readOnly: false, railVisible: false, href: (tab) => `/shipments/${detail.ref}/${tab}`, open: vi.fn(), ...over });

async function lineWith(rate: string | null): Promise<{ detail: ShipmentDetail; line: ShipmentLine }> {
  const d = await shipmentsApi.get(S5);
  const line = await shipmentsApi.addLine(S5, { description: "Rate test goods", quantity: "10", quantity_unit: "KGM", tax_rate_pct: rate }, { ifMatch: etagFor(d.version) });
  return { detail: await shipmentsApi.get(S5), line };
}

function renderDialog(detail: ShipmentDetail, line?: ShipmentLine, onClose = vi.fn()) {
  render(
    <Providers>
      <LineDialog ctx={ctxOf(detail)} open onClose={onClose} line={line} />
    </Providers>,
  );
  return onClose;
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  resetShipmentsMock();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("cargo line dialog: tax rate", () => {
  it("ac1_sends_rate_string_and_null", async () => {
    // New line: "18" goes as the string "18".
    const d = await shipmentsApi.get(S5);
    const add = vi.spyOn(shipmentsApi, "addLine");
    const closeNew = renderDialog(d);
    fireEvent.change(await screen.findByLabelText(/^Description/), { target: { value: "Acetone" } });
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(RATE), { target: { value: "18" } });
    fireEvent.click(screen.getByRole("button", { name: "Add line" }));
    await waitFor(() => expect(closeNew).toHaveBeenCalled());
    expect(add.mock.calls[0][1].tax_rate_pct).toBe("18");
  });

  it("ac1: an untouched edit keeps the value, clearing sends null, a line without one never sends 0", async () => {
    const withRate = await lineWith("18");
    const update = vi.spyOn(shipmentsApi, "updateLine");
    const close = renderDialog(withRate.detail, withRate.line);
    expect((await screen.findByLabelText(RATE) as HTMLInputElement).value).toBe("18");
    fireEvent.click(screen.getByRole("button", { name: "Save line" }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(update.mock.calls[0][2].tax_rate_pct).toBe("18");
  });

  it("ac1: clearing the field sends null", async () => {
    const { detail, line } = await lineWith("18");
    const update = vi.spyOn(shipmentsApi, "updateLine");
    const close = renderDialog(detail, line);
    fireEvent.change(await screen.findByLabelText(RATE), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save line" }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(update.mock.calls[0][2].tax_rate_pct).toBeNull();
  });

  it("ac1: a line without a rate saves null, and a typed 0 is kept as the string 0", async () => {
    const { detail, line } = await lineWith(null);
    const update = vi.spyOn(shipmentsApi, "updateLine");
    const close = renderDialog(detail, line);
    fireEvent.click(await screen.findByRole("button", { name: "Save line" }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(update.mock.calls[0][2].tax_rate_pct).toBeNull();
  });

  it("ac1: zero is a stated rate", async () => {
    const { detail, line } = await lineWith(null);
    const update = vi.spyOn(shipmentsApi, "updateLine");
    const close = renderDialog(detail, line);
    fireEvent.change(await screen.findByLabelText(RATE), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save line" }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(update.mock.calls[0][2].tax_rate_pct).toBe("0");
  });

  it.each(["-1", "100.5", "12.12345"])("ac2: %s shows the range message and blocks Save", async (bad) => {
    const { detail, line } = await lineWith(null);
    const update = vi.spyOn(shipmentsApi, "updateLine");
    const close = renderDialog(detail, line);
    fireEvent.change(await screen.findByLabelText(RATE), { target: { value: bad } });
    fireEvent.click(screen.getByRole("button", { name: "Save line" }));
    expect(await screen.findByText(RANGE)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it("ac2_server_422_on_field: the server's message shows on the field and the dialog stays open", async () => {
    const { detail, line } = await lineWith(null);
    const close = renderDialog(detail, line);
    fireEvent.change(await screen.findByLabelText(RATE), { target: { value: "18" } });
    vi.spyOn(shipmentsApi, "updateLine").mockRejectedValueOnce(apiErrorFrom({ title: "Validation failed", status: 422, detail: "Some fields need attention.", errors: [{ loc: ["body", "tax_rate_pct"], msg: "That rate is not allowed here.", type: "value_error" }] }));
    fireEvent.click(screen.getByRole("button", { name: "Save line" }));
    expect(await screen.findByText("That rate is not allowed here.")).toBeTruthy();
    expect(close).not.toHaveBeenCalled();
    expect((screen.getByLabelText(RATE) as HTMLInputElement).value).toBe("18");
  });
});

describe("cargo grid: tax rate", () => {
  async function renderTab(hiddenPrefs = true) {
    if (hiddenPrefs) window.localStorage.setItem("eximflow:table:shipment-cargo-v2", JSON.stringify({ order: [], hidden: ["origin", "net", "gross", "volume", "marks"], widths: {} }));
    const detail = await shipmentsApi.get(S5);
    render(
      <Providers>
        <ShipmentRecordContext.Provider value={ctxOf(detail, { canFinance: false })}>
          <CargoTab />
        </ShipmentRecordContext.Provider>
      </Providers>,
    );
  }

  it("ac3_cargo_column: 18.0000, 0.0000 and null show as 18%, 0% and Not stated, without finance access", async () => {
    for (const [i, rate] of ["18.0000", "0.0000", null].entries()) {
      const d = await shipmentsApi.get(S5);
      await shipmentsApi.addLine(S5, { description: `Rated ${i}`, quantity: "1", quantity_unit: "KGM", tax_rate_pct: rate }, { ifMatch: etagFor(d.version) });
    }
    await renderTab();
    const cell = async (name: string) => (await screen.findByText(name)).closest("[role=row]") as HTMLElement;
    const rows = [await cell("Rated 0"), await cell("Rated 1"), await cell("Rated 2")];
    expect(rows[0].textContent).toContain("18%");
    expect(rows[1].textContent).toContain("0%");
    expect(rows[2].textContent).toContain("Not stated");
    expect(screen.getAllByText("Tax rate").length).toBeGreaterThan(0);
  });

  it("ac3: on a phone the card shows the rate in its meta line", async () => {
    const d = await shipmentsApi.get(S5);
    await shipmentsApi.addLine(S5, { description: "Phone goods", quantity: "1", quantity_unit: "KGM", tax_rate_pct: "5.5" }, { ifMatch: etagFor(d.version) });
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("899"), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false }) as unknown as MediaQueryList);
    await renderTab(false);
    const card = (await screen.findByText("Phone goods")).closest("li") as HTMLElement;
    expect(card.textContent).toContain("Tax rate");
    expect(card.textContent).toContain("5.5%");
  });
});
