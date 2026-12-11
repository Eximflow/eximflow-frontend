import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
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

const ctxOf = (over: Partial<ShipmentRecordCtx> = {}): ShipmentRecordCtx => ({ routeKey: detail.ref, id: detail.id, detail, summary: undefined, canWrite: true, canFinance: true, readOnly: false, railVisible: false, href: (tab) => `/shipments/${detail.ref}/${tab}`, open: vi.fn(), ...over });

/** A trip in `dispatched` (the India pack asks for the e-way bill before it leaves). */
async function dispatchedTrip(): Promise<InlandTrip> {
  const t = await shipmentsApi.createTrip(S8, { leg: "pre_carriage", from_place: "Warehouse", to_place: "Mundra terminal", transporter_name: "Kutch Clearing", vehicle_number: "GJ 12 AB 4410" });
  return shipmentsApi.updateTrip(S8, t.id, { status: "dispatched", transport_permit_no: "331000000777" }, { ifMatch: etagFor(t.version) });
}

function renderEdit(trip: InlandTrip, onClose = vi.fn()) {
  render(
    <Providers>
      <TripDialog ctx={ctxOf()} open onClose={onClose} trip={trip} />
    </Providers>,
  );
  return onClose;
}

describe("TripDialog status", () => {
  it("ac3_next_statuses: a dispatched trip offers only in transit, delivered and cancelled; cancelling needs a reason", async () => {
    const trip = await dispatchedTrip();
    const onClose = renderEdit(trip);
    const status = await screen.findByRole("combobox", { name: /Status/ });
    fireEvent.keyDown(status, { key: "ArrowDown" });
    const labels = screen.getAllByRole("option").map((o) => o.textContent);
    expect(labels).toEqual(["Dispatched", "In transit", "Delivered", "Cancelled"]);
    expect(labels).not.toContain("Planned");
    await userEvent.click(screen.getByRole("option", { name: "Cancelled" }));

    // No reason: the form stays open and nothing is saved.
    fireEvent.click(screen.getByRole("button", { name: "Save trip" }));
    expect(await screen.findByText("Say why this trip is cancelled.")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect((await shipmentsApi.listTrips(S8))[0].status).toBe("dispatched");

    fireEvent.change(screen.getByLabelText(/Reason for cancelling/), { target: { value: "Truck broke down" } });
    fireEvent.click(screen.getByRole("button", { name: "Save trip" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await shipmentsApi.listTrips(S8))[0]).toMatchObject({ status: "cancelled", notes: "Truck broke down" });
  });

  it("a new trip is always planned: no status picker", () => {
    render(
      <Providers>
        <TripDialog ctx={ctxOf()} open onClose={vi.fn()} />
      </Providers>,
    );
    expect(screen.queryByRole("combobox", { name: /Status/ })).toBeNull();
  });
});

describe("TripDialog update body", () => {
  it("sends no status when it did not change: a delivered trip can still be edited", async () => {
    const t = await dispatchedTrip();
    const delivered = await shipmentsApi.updateTrip(S8, t.id, { status: "delivered" }, { ifMatch: etagFor(t.version) });
    const spy = vi.spyOn(shipmentsApi, "updateTrip");
    const onClose = renderEdit(delivered);
    fireEvent.change(await screen.findByLabelText(/^Driver$/), { target: { value: "Suresh" } });
    fireEvent.click(screen.getByRole("button", { name: "Save trip" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const body = spy.mock.calls[0][2];
    expect(body).toEqual({ driver_name: "Suresh" });
    expect(body).not.toHaveProperty("status");
  });

  it("an in-transit trip offers delivered and cancelled", async () => {
    const t = await dispatchedTrip();
    const moving = await shipmentsApi.updateTrip(S8, t.id, { status: "in_transit" }, { ifMatch: etagFor(t.version) });
    renderEdit(moving);
    fireEvent.keyDown(await screen.findByRole("combobox", { name: /Status/ }), { key: "ArrowDown" });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["In transit", "Delivered", "Cancelled"]);
  });
});

describe("TripDialog errors", () => {
  it("falls back to the form-level message for a field error the dialog does not show", async () => {
    const trip = await dispatchedTrip();
    renderEdit(trip);
    await screen.findByRole("combobox", { name: /Status/ });
    vi.spyOn(shipmentsApi, "updateTrip").mockRejectedValueOnce(apiErrorFrom({ title: "Validation failed", status: 422, detail: "Some fields need attention.", errors: [{ loc: ["body", "driver_phone"], msg: "That phone number is not valid.", type: "value_error" }] }));
    fireEvent.click(screen.getByRole("button", { name: "Save trip" }));
    expect(await screen.findByText("That phone number is not valid.")).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("ac4_error_messages: field-level 422, form-level 409, and 412 with reload", async () => {
    const trip = await dispatchedTrip();
    const onClose = renderEdit(trip);
    const save = () => fireEvent.click(screen.getByRole("button", { name: "Save trip" }));
    await screen.findByRole("combobox", { name: /Status/ });

    vi.spyOn(shipmentsApi, "updateTrip").mockRejectedValueOnce(apiErrorFrom({ title: "Validation failed", status: 422, detail: "Some fields need attention.", errors: [{ loc: ["body", "to_place"], msg: "That terminal is not on the route.", type: "value_error" }] }));
    save();
    expect(await screen.findByText("That terminal is not on the route.")).toBeTruthy();

    vi.spyOn(shipmentsApi, "updateTrip").mockRejectedValueOnce(apiErrorFrom({ title: "Conflict", status: 409, detail: "A dispatched trip can't move to planned.", details: { code: "trip_transition_invalid" } }));
    save();
    expect(await screen.findByText("A dispatched trip can't move to planned.")).toBeTruthy();

    vi.spyOn(shipmentsApi, "updateTrip").mockImplementationOnce(() => shipmentsApi.updateTrip(S8, "gone", {}, { ifMatch: etagFor(1) }).catch(() => Promise.reject(apiErrorFrom({ title: "Precondition failed", status: 412, details: { current_version: 9 } }))));
    save();
    expect(await screen.findByText("Someone else changed this trip")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    // The dialog stays open with the edits; the notice goes.
    await waitFor(() => expect(screen.queryByText("Someone else changed this trip")).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Save trip" })).toBeTruthy();
  });
});

describe("Inland trips section states", () => {
  const section = (ctx = ctxOf()) =>
    render(
      <Providers>
        <ShipmentRecordContext.Provider value={ctx}>
          <InlandTrips />
        </ShipmentRecordContext.Provider>
      </Providers>,
    );

  it("ac5_states: empty, list, error with retry, and no permission", async () => {
    section();
    expect(await screen.findByText("No inland trips yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add trip" })).toBeTruthy();
  });

  it("ac5_states: lists trips as 'from → to' with leg, transporter, vehicle and status", async () => {
    await dispatchedTrip();
    section();
    const row = (await screen.findByText(/Mundra terminal/)).closest("li")!;
    expect(within(row).getByText(/To the port \(pre-carriage\) · Kutch Clearing · GJ 12 AB 4410 · Dispatched/)).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Mark In transit" })).toBeTruthy();
  });

  it("ac5_states: a failed load shows the error and Try again", async () => {
    vi.spyOn(shipmentsApi, "listTrips").mockRejectedValueOnce(apiErrorFrom({ title: "Unavailable", status: 500, detail: null }));
    section();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No inland trips yet")).toBeTruthy();
  });

  it("ac5_states: a forbidden load says the role has no access", async () => {
    vi.spyOn(shipmentsApi, "listTrips").mockRejectedValueOnce(apiErrorFrom({ title: "Forbidden", status: 403, detail: null }));
    section();
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
    expect(screen.queryByText("No inland trips yet")).toBeNull();
  });

  it("ac5_states: without write access there are no add or edit buttons", async () => {
    await dispatchedTrip();
    section(ctxOf({ canWrite: false }));
    await screen.findByText(/Mundra terminal/);
    expect(screen.queryByRole("button", { name: "Add trip" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});
