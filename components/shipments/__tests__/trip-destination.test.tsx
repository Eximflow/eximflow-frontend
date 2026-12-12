import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { resetShipmentsMock, shipmentsApi, type InlandTrip, type ShipmentDetail } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { TripDialog } from "../dialogs/trip-dialog";
import { ShipmentRecordContext, type ShipmentRecordCtx } from "../record/context";
import { InlandTrips } from "../tabs/plan-tab";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/shipments/EXP-0415", useSearchParams: () => new URLSearchParams() }));

const S8 = shipmentId(8);
let detail: ShipmentDetail;
beforeAll(async () => {
  detail = await shipmentsApi.get(S8);
});
afterEach(() => {
  resetShipmentsMock();
  vi.restoreAllMocks();
});

const ctxOf = (over: Partial<ShipmentRecordCtx> = {}, pol?: string): ShipmentRecordCtx => ({ routeKey: detail.ref, id: detail.id, detail: pol ? { ...detail, pol } : detail, summary: undefined, canWrite: true, canFinance: true, readOnly: false, railVisible: false, href: (tab) => `/shipments/${detail.ref}/${tab}`, open: vi.fn(), ...over });

function renderDialog(ctx = ctxOf(), trip?: InlandTrip, onClose = vi.fn()) {
  render(
    <Providers>
      <TripDialog ctx={ctx} open onClose={onClose} trip={trip} />
    </Providers>,
  );
  return onClose;
}
const field = (name: RegExp | string) => screen.getByLabelText(name) as HTMLInputElement;
const save = (name = "Add trip") => fireEvent.click(screen.getByRole("button", { name }));
const fillBase = () => {
  fireEvent.change(field("Transporter name"), { target: { value: "Kutch Clearing" } });
  fireEvent.change(field(/^From/), { target: { value: "Works" } });
};

describe("trip destination in the dialog", () => {
  it("ac1_sends_three_fields: create sends the typed values, update sends null for a cleared one", async () => {
    const create = vi.spyOn(shipmentsApi, "createTrip");
    const onClose = renderDialog();
    fillBase();
    await waitFor(() => expect(field(/Destination state/).value).toBe("IN-GJ"));
    fireEvent.change(field(/Destination PIN code/), { target: { value: "361 008" } });
    fireEvent.change(field(/Destination state/), { target: { value: "in-gj" } });
    fireEvent.change(field(/Distance/), { target: { value: "312" } });
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(create.mock.calls[0][1]).toMatchObject({ to_postal_code: "361 008", to_region: "IN-GJ", distance_km: 312 });
    expect(typeof create.mock.calls[0][1].distance_km).toBe("number");

    const trip = (await shipmentsApi.listTrips(S8))[0];
    const update = vi.spyOn(shipmentsApi, "updateTrip");
    const done = vi.fn();
    cleanup();
    renderDialog(ctxOf(), trip, done);
    fireEvent.change(field(/Destination PIN code/), { target: { value: "" } });
    fireEvent.change(field(/Distance/), { target: { value: "" } });
    save("Save trip");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(update.mock.calls[0][2]).toEqual({ to_postal_code: null, distance_km: null });
  });

  it("ac2_client_validation: a bad region, postal code or distance shows its message and blocks Save", async () => {
    const create = vi.spyOn(shipmentsApi, "createTrip");
    renderDialog();
    fillBase();
    fireEvent.change(field(/Destination state/), { target: { value: "Gujarat" } });
    fireEvent.change(field(/Destination PIN code/), { target: { value: "36#008" } });
    for (const km of ["-1", "10001", "12.5"]) {
      fireEvent.change(field(/Distance/), { target: { value: km } });
      save();
      expect(await screen.findByText("Enter a whole number of km from 0 to 10000.")).toBeTruthy();
    }
    expect(screen.getByText("Use the country and region code, like IN-GJ.")).toBeTruthy();
    expect(screen.getByText("Use letters, digits, spaces or hyphens, up to 16 characters.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it("ac2_server_422_on_field: the message lands on the field, the dialog stays open, the input is kept", async () => {
    const onClose = renderDialog();
    fillBase();
    fireEvent.change(field(/Destination PIN code/), { target: { value: "361008" } });
    vi.spyOn(shipmentsApi, "createTrip").mockRejectedValueOnce(apiErrorFrom({ title: "Validation failed", status: 422, detail: "Some fields need attention.", errors: [{ loc: ["body", "to_region"], msg: "That region isn't known.", type: "value_error" }] }));
    save();
    expect(await screen.findByText("That region isn't known.")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(field(/Destination PIN code/).value).toBe("361008");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ac3_india_labels_and_region_prefill: Indian labels, e-way hint, region prefilled, the rest blank, editable", async () => {
    renderDialog();
    expect(screen.getByText("Needed for the E-way bill file")).toBeTruthy();
    expect(field(/Destination PIN code/).value).toBe("");
    expect(field(/Distance/).value).toBe("");
    await waitFor(() => expect(field(/Destination state/).value).toBe("IN-GJ"));
    fireEvent.change(field(/Destination state/), { target: { value: "IN-MH" } });
    expect(field(/Destination state/).value).toBe("IN-MH");
    expect(screen.getByText("Country and region code, e.g. IN-GJ")).toBeTruthy();
  });

  it("ac3_neutral_labels: a trip in Germany gets pack-neutral labels; a port without a subdivision gets no prefill; an edit gets none", async () => {
    renderDialog(ctxOf({}, "DEHAM"));
    expect(field(/^Destination postal code/)).toBeTruthy();
    expect(field(/^Destination region/)).toBeTruthy();
    expect(screen.queryByText("Needed for the E-way bill file")).toBeNull();
    await waitFor(() => expect(field(/^Destination region/).value).toBe("DE-HH"));
    cleanup();

    renderDialog(ctxOf({}, "CNSHA"));
    await screen.findByLabelText(/^Destination region/);
    await new Promise((r) => setTimeout(r, 50));
    expect(field(/^Destination region/).value).toBe("");
    cleanup();

    const trip = await shipmentsApi.createTrip(S8, { leg: "pre_carriage", from_place: "W", to_place: "Mundra terminal", transporter_name: "K" });
    renderDialog(ctxOf(), trip);
    await new Promise((r) => setTimeout(r, 50));
    expect(field(/Destination state/).value).toBe("");
  });
});

describe("trip destination in the plan tab", () => {
  const section = (ctx = ctxOf()) =>
    render(
      <Providers>
        <ShipmentRecordContext.Provider value={ctx}>
          <InlandTrips />
        </ShipmentRecordContext.Provider>
      </Providers>,
    );

  it("ac4_trip_row_text: shows 'to 361008, IN-GJ · 312 km' only when set", async () => {
    await shipmentsApi.createTrip(S8, { leg: "pre_carriage", from_place: "Plain works", to_place: "Plain port", transporter_name: "K" });
    await shipmentsApi.createTrip(S8, { leg: "pre_carriage", from_place: "Works", to_place: "Mundra terminal", transporter_name: "K", to_postal_code: "361008", to_region: "IN-GJ", distance_km: 312 });
    section();
    const row = (await screen.findByText(/Mundra terminal/)).closest("li")!;
    expect(within(row).getByText(/to 361008, IN-GJ · 312 km/)).toBeTruthy();
    const plain = screen.getByText(/Plain port/).closest("li")!;
    expect(plain.textContent).not.toMatch(/ km|to \d/);
  });

  it("ac5_read_only: without write access the fields show and there is no edit control", async () => {
    await shipmentsApi.createTrip(S8, { leg: "pre_carriage", from_place: "Works", to_place: "Mundra terminal", transporter_name: "K", to_postal_code: "361008", to_region: "IN-GJ", distance_km: 312 });
    const { unmount } = section();
    expect(await screen.findByRole("button", { name: "Edit" })).toBeTruthy();
    unmount();
    section(ctxOf({ canWrite: false }));
    const row = (await screen.findByText(/Mundra terminal/)).closest("li")!;
    expect(within(row).getByText(/to 361008, IN-GJ · 312 km/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add trip" })).toBeNull();
  });
});
