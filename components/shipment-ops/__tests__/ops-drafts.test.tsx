import "@/components/ui/__tests__/helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { setApiMode } from "@/lib/api/core/config";
import { callOp, defineMockOp } from "@/lib/api/core";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { mockDraftOutcomes, resetDraftMock } from "@/lib/api/ai-drafts/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SHIPMENT_IDS } from "@/lib/api/shipment-ops/fixtures";
import { shipmentContext } from "@/lib/api/shipment-ops/context";
import { resetShipmentOps } from "@/lib/api/shipment-ops/state";
import { Providers } from "@/components/ui/__tests__/helpers";
import { BookingDrawer } from "../booking-drawer";
import { PackingListScreen } from "../packing-list-screen";
import { applyBookingDraft, applyPackingDraft, bookingDraftCurrent, bookingOutcomeNormaliser, packingDraftCurrent, packingOutcomeNormaliser, stillSuggestedBooking } from "../draft-adapters";

vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }) }));

beforeEach(() => {
  resetShipmentOps();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetDraftMock();
});
afterEach(() => {
  cleanup();
  resetMockGates();
  resetDraftMock();
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

type Req = { kind: string; subject?: { type: string; id: string }; source?: { text?: string }; current?: Record<string, unknown> };
const field = (path: string, label: string, value: string, confidence = 0.95) => ({ path, label, value, display: null, confidence, reasoning: null, evidence: [{ kind: "text", quote: value, source_label: "Pasted text", verified: true }] });
const reply = (kind: string, fields: object[], missing: object[] = [], id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb") => mockResponse({ draft_id: id, kind, fields, missing, run: { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", model: "m", prompt_version: `${kind}@1` } } as never);
const outcomes: { status: string; kept: string[]; changed: string[] }[] = [];
/** The mock only takes an outcome for a draft it made: these tests answer the draft themselves, so they take the outcome too. */
function takeOutcomes() {
  outcomes.length = 0;
  defineMockOp("record_ai_draft_outcome", ({ body }) => {
    outcomes.push(body as never);
    return undefined as never;
  });
}
const quiet = () => new Promise((r) => setTimeout(r, 50));

/** EXP-0421: Mundra (Asia/Kolkata, +05:30) to Savannah. */
const facts = () => ({ ...shipmentContext(SHIPMENT_IDS.s0421) });

async function draftFromText(text = "Booking 4471209 MV NORTHERN JADE V. 612E") {
  const user = userEvent.setup();
  fireEvent.click(await screen.findByRole("button", { name: "Draft with AI" }));
  const source = (await screen.findByText(/^Choose what to draft from/)).closest("dialog") as HTMLElement;
  await user.click(within(source).getByRole("radio", { name: "Pasted text" }));
  fireEvent.change(within(source).getByLabelText("Text to draft from"), { target: { value: text } });
  fireEvent.click(within(source).getByRole("button", { name: "Draft" }));
  return source;
}
const useFields = async () => fireEvent.click(await screen.findByRole("button", { name: /^Use \d+ fields?$/ }));

/** The date and the time showing in a date-time field. */
function shown(label: string) {
  const date = screen.getByLabelText(label) as HTMLInputElement;
  const box = date.closest("div.flex-col") as HTMLElement;
  const time = within(box.parentElement as HTMLElement).getAllByLabelText("Time")[0] as HTMLInputElement;
  return { date: date.value, time: time.value };
}

/** Each package row of the grid as its cells' text or input values. */
function gridRows() {
  return within(screen.getByRole("grid"))
    .getAllByRole("row")
    .map((r) => Array.from(r.querySelectorAll("[role=gridcell],td")).map((c) => (c as HTMLElement).textContent || (c.querySelector("input") as HTMLInputElement | null)?.value || ""))
    .filter((cells) => cells.length > 3);
}

function bookingDrawer() {
  return render(<BookingDrawer facts={facts()} booking={null} mode="create" onClose={vi.fn()} />, { wrapper: Providers });
}

describe("booking draft", () => {
  it("ac1_booking_draft_utc_cutoffs", async () => {
    const seen: Req[] = [];
    defineMockOp("create_ai_draft", ({ body }) => {
      seen.push(structuredClone(body) as Req);
      return reply(
        "shipment_booking",
        [field("booking_number", "Booking number", "4471209"), field("vessel_name", "Vessel", "NORTHERN JADE"), field("voyage_no", "Voyage", "612E"), field("si_cutoff", "SI cut-off", "2026-12-12T06:30:00Z"), field("vgm_cutoff", "VGM cut-off", "2026-12-13T04:30:00Z")],
        [{ path: "dg_cutoff", label: "DG cut-off", reason: "port_timezone_unknown" }, { path: "doc_cutoff", label: "Document cut-off", reason: "ambiguous_date" }],
      );
    });
    bookingDrawer();
    await draftFromText();
    const use = await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    const review = use.closest("dialog") as HTMLElement;
    expect(within(review).getByText("Left out: the port’s time zone isn’t known")).toBeInTheDocument();
    expect(within(review).getByText("Left out: the date could be read more than one way")).toBeInTheDocument();
    // The shipment is the subject; the carrier and forwarder the shipment already has are sent as current.
    expect(seen[0]).toMatchObject({ kind: "shipment_booking", subject: { type: "shipment", id: SHIPMENT_IDS.s0421 }, source: { text: "Booking 4471209 MV NORTHERN JADE V. 612E" } });
    expect(seen[0].current).toHaveProperty("carrier_id");
    fireEvent.click(use);
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Booking number/ })).toHaveValue("4471209"));
    expect(screen.getByRole("textbox", { name: /^Vessel/ })).toHaveValue("NORTHERN JADE");
    expect(screen.getByRole("textbox", { name: /^Voyage/ })).toHaveValue("612E");
    // The UTC values show in the port's local time (Asia/Kolkata): 06:30Z is 12:00, 04:30Z is 10:00.
    expect(shown("SI cut-off").time).toBe("12:00");
    expect(shown("SI cut-off").date).toMatch(/12 Dec/);
    expect(shown("VGM cut-off").time).toBe("10:00");
    expect(screen.getByTestId("booking-draft-suggested")).toHaveTextContent("Suggested by AI: Booking number, Vessel, Voyage, SI cut-off, VGM cut-off");
    expect(await screen.findByText("5 fields filled by AI")).toBeInTheDocument();
    expect(mockDraftOutcomes()).toHaveLength(0);
  });

  it("saving reports the draft as saved; a changed cut-off is changed", async () => {
    takeOutcomes();
    defineMockOp("create_ai_draft", () => reply("shipment_booking", [field("booking_number", "Booking number", "4471209"), field("si_cutoff", "SI cut-off", "2026-12-12T06:30:00Z")]));
    const user = userEvent.setup();
    bookingDrawer();
    await draftFromText();
    await useFields();
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Booking number/ })).toHaveValue("4471209"));
    expect(shown("SI cut-off").time).toBe("12:00");
    await user.click(screen.getByRole("radio", { name: /Confirmed/ }));
    fireEvent.click(screen.getAllByRole("button", { name: /^Record booking/ }).at(-1)!);
    await waitFor(() => expect(outcomes).toHaveLength(1));
    const o = outcomes[0];
    expect(o.status).toBe("saved");
    expect(o.kept).toEqual(["booking_number", "si_cutoff"]);
    expect(o.changed).toEqual([]);
  });
});

describe("packing list draft", () => {
  async function packing() {
    render(<PackingListScreen refId="EXP-0421" />, { wrapper: Providers });
    await screen.findByText("From product packings");
  }

  it("ac2_packing_rows_no_totals", async () => {
    const line = facts().lines[0];
    const seen: Req[] = [];
    defineMockOp("create_ai_draft", ({ body }) => {
      seen.push(structuredClone(body) as Req);
      return reply(
        "packing_list",
        [
          field("packages.0.shipment_line_id", "Shipment line", line.id),
          field("packages.0.package_from", "Packages from", "1"),
          field("packages.0.package_to", "Packages to", "20"),
          field("packages.0.package_type", "Package type", "BOX"),
          field("packages.0.net_weight_per_package", "Net weight per package", "25"),
          field("packages.0.gross_weight_per_package", "Gross weight per package", "26"),
          field("packages.1.package_from", "Packages from", "21"),
          field("packages.1.package_to", "Packages to", "30"),
          field("packages.1.package_type", "Package type", "BOX"),
          field("packages.1.net_weight_per_package", "Net weight per package", "10"),
          field("packages.1.gross_weight_per_package", "Gross weight per package", "11"),
          field("packages.1.shipment_line_id", "Shipment line", "00000000-0000-4000-8000-000000000000"),
          field("total_net_weight_kg", "Total net weight", "999"),
          field("shipping_marks", "Shipping marks", "MERIDIAN / SAVANNAH / 1-30"),
        ],
        [{ path: "packages.1.shipment_line_id", label: "Shipment line", reason: "no_shipment_line" }],
      );
    });
    await packing();
    await draftFromText("Cartons 1-20 25 kg net 26 kg gross; cartons 21-30 10 / 11 kg. Total 600 kg");
    const use = await screen.findByRole("button", { name: /^Use \d+ fields?$/ });
    expect(within(use.closest("dialog") as HTMLElement).getByText("No matching shipment line: choose it yourself")).toBeInTheDocument();
    expect(seen[0]).toMatchObject({ kind: "packing_list", subject: { type: "shipment", id: SHIPMENT_IDS.s0421 } });
    fireEvent.click(use);
    await waitFor(() => expect(screen.getByTestId("packing-draft-suggested")).toHaveTextContent("Suggested by AI: 2 rows added"));
    // The draft's own total (999 kg) is never applied: the declared totals stay empty and the editor adds up the rows itself.
    expect(screen.getByRole("textbox", { name: /^Net kg/ })).toHaveValue("");
    expect(document.body.textContent).toMatch(/Packages30Net600\s?kgGross630\s?kg/);
    expect(document.body.textContent).not.toMatch(/999/);
    expect(screen.queryByText(/Declared totals differ/i)).toBeNull();
    // Row 0: its shipment line, range, type, weights; row 1 names a line this shipment doesn't have, so the picker stays empty.
    const [first, second] = gridRows();
    expect(first.slice(0, 7)).toEqual(["#1 Forged steel crankshafts, machined", "", "1", "20", "20", "BOX", ""]);
    expect(first.slice(11, 13)).toEqual(["25.0000", "26.0000"]);
    expect(second.slice(0, 7)).toEqual(["", "", "21", "30", "10", "BOX", ""]);
    expect(screen.getByRole("textbox", { name: /^Shipping marks/ })).toHaveValue("MERIDIAN / SAVANNAH / 1-30");
    expect(screen.getByTestId("packing-draft-suggested")).toHaveTextContent("Shipping marks");
    expect(mockDraftOutcomes()).toHaveLength(0);
  });

  it("existing rows stay; a draft that overlaps them continues after them; saving reports the outcome", async () => {
    const line = shipmentContext(SHIPMENT_IDS.s0418).lines[0];
    takeOutcomes();
    defineMockOp("create_ai_draft", () =>
      reply("packing_list", [field("packages.0.shipment_line_id", "Shipment line", line.id), field("packages.0.package_from", "Packages from", "1"), field("packages.0.package_to", "Packages to", "20"), field("packages.0.package_type", "Package type", "DR"), field("packages.0.net_weight_per_package", "Net weight per package", "180"), field("packages.0.gross_weight_per_package", "Gross weight per package", "195")]),
    );
    render(<PackingListScreen refId="EXP-0418" />, { wrapper: Providers });
    await screen.findByText("From product packings");
    await waitFor(() => expect(gridRows().length).toBeGreaterThan(0));
    const before = gridRows();
    const last = Number(before.at(-1)![3]);
    await draftFromText();
    await useFields();
    await waitFor(() => expect(screen.getByTestId("packing-draft-suggested")).toBeInTheDocument());
    const after = gridRows();
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after).toHaveLength(before.length + 1);
    // 1-20 would overlap the rows already there: the new row takes the next free numbers, keeping its length.
    expect(after.at(-1)!.slice(2, 5)).toEqual([String(last + 1), String(last + 20), "20"]);
    fireEvent.click(screen.getAllByRole("button", { name: "Save" }).at(0)!);
    await waitFor(() => expect(outcomes).toHaveLength(1));
    const o = outcomes[0];
    expect(o.status).toBe("saved");
    expect(o.changed).toEqual([]);
    expect(o.kept).toEqual(expect.arrayContaining(["packages.0.package_from", "packages.0.package_to", "packages.0.shipment_line_id", "packages.0.package_type", "packages.0.net_weight_per_package", "packages.0.gross_weight_per_package"]));
  });
});

describe("gating, errors and blanks", () => {
  it("ac5_gating_errors_and_blanks", async () => {
    // A filled field is sent in current and never overwritten.
    const seen: Req[] = [];
    defineMockOp("create_ai_draft", ({ body }) => {
      seen.push(structuredClone(body) as Req);
      return reply("shipment_booking", [field("booking_number", "Booking number", "4471209"), field("vessel_name", "Vessel", "NORTHERN JADE")]);
    });
    const user = userEvent.setup();
    const first = bookingDrawer();
    await user.type(await screen.findByRole("textbox", { name: /^Booking number/ }), "MINE-1");
    await draftFromText();
    await useFields();
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Vessel/ })).toHaveValue("NORTHERN JADE"));
    expect(seen[0].current).toMatchObject({ booking_number: "MINE-1" });
    expect(screen.getByRole("textbox", { name: /^Booking number/ })).toHaveValue("MINE-1");
    first.unmount();

    // Hidden: AI off, no trade:write, kind not listed (booking drawer and packing list).
    setMockWorkspaceAi(false);
    const off = bookingDrawer();
    await screen.findByRole("textbox", { name: /^Booking number/ });
    await quiet();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    off.unmount();
    const offPacking = render(<PackingListScreen refId="EXP-0418" />, { wrapper: Providers });
    await screen.findByText("From product packings");
    await quiet();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    offPacking.unmount();
    resetMockGates();
    setCurrentDemo("demo_viewer");
    const viewer = bookingDrawer();
    await screen.findByRole("textbox", { name: /^Booking number/ });
    await quiet();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    viewer.unmount();
    setCurrentDemo("demo_owner");
    defineMockOp("list_ai_draft_kinds", () => mockResponse([{ kind: "party", label: "Party", fields: [] }]) as never);
    const unlisted = bookingDrawer();
    await screen.findByRole("textbox", { name: /^Booking number/ });
    await quiet();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    unlisted.unmount();
    const unlistedPacking = render(<PackingListScreen refId="EXP-0418" />, { wrapper: Providers });
    await screen.findByText("From product packings");
    await quiet();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    unlistedPacking.unmount();
    resetDraftMock();

    // The shared messages.
    bookingDrawer();
    const failWith = (status: number, code: string, detail: string) =>
      defineMockOp("create_ai_draft", async () => {
        throw mockError(status, detail, { code });
      });
    failWith(503, "draft_deferred", "Busy");
    const source = await draftFromText();
    expect(await within(source).findByRole("alert")).toHaveTextContent("Drafting is busy right now. Try again in a few minutes.");
    failWith(422, "draft_failed", "We couldn't draft this one.");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(within(source).getByRole("alert")).toHaveTextContent("We couldn't draft this one."));
    failWith(404, "not_found", "That shipment was not found.");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(within(source).getByRole("alert")).toHaveTextContent("That shipment was not found."));
    failWith(409, "ai_feature_disabled", "AI is off for drafts");
    fireEvent.click(within(source).getByRole("button", { name: /^Draft$/ }));
    await waitFor(() => expect(screen.queryByText(/^Choose what to draft from/)).toBeNull());
    expect(await screen.findByText("AI is off for drafts")).toBeInTheDocument();
  });
});

describe("phone and mock", () => {
  it("ac6_phone_and_mock", async () => {
    // Mock mode lists the four kinds.
    const kinds = (await callOp("list_ai_draft_kinds", {})) as { kind: string; fields: { path: string }[] }[];
    expect(kinds.map((k) => k.kind)).toEqual(expect.arrayContaining(["shipment_booking", "packing_list", "product_dg", "party_document_requirements"]));
    // The packing kind never offers totals; the booking kind never offers anything the person must state.
    const packing = kinds.find((k) => k.kind === "packing_list")!;
    expect(packing.fields.map((x) => x.path).join(",")).not.toMatch(/total|override/);

    // The packing fixture's stated total (600 kg) disagrees with its rows (20 x 25 + 10 x 12.5 = 625 kg net); only the rows come back.
    const d = (await callOp("create_ai_draft", { body: { kind: "packing_list", subject: { type: "shipment", id: SHIPMENT_IDS.s0421 }, source: { text: "Cartons 1-20 25 kg net; 21-30 12.5 kg net; total 600 kg" }, current: {} } })) as { fields: { path: string; value: string; evidence: { quote?: string }[] }[]; missing: { path: string; reason: string }[] };
    const net = d.fields.filter((x) => /^packages\.\d+\.net_weight_per_package$/.test(x.path)).map((x) => Number(x.value));
    const counts = [20, 10];
    expect(net.reduce((sum, n, i) => sum + n * counts[i], 0)).toBe(625);
    expect(d.fields.some((x) => /600 kg/.test(x.evidence[0]?.quote ?? ""))).toBe(true);
    expect(d.fields.map((x) => x.path).join(",")).not.toMatch(/total/);
    expect(d.fields.find((x) => x.path === "packages.0.shipment_line_id")?.value).toBe(facts().lines[0].id);
    expect(d.missing).toContainEqual(expect.objectContaining({ path: "packages.1.shipment_line_id", reason: "no_shipment_line" }));
    // An unknown shipment is a 404 (the backend does not require a subject, so there is no 422 for a missing one).
    await expect(callOp("create_ai_draft", { body: { kind: "shipment_booking", subject: { type: "shipment", id: "00000000-0000-4000-8000-000000000000" }, source: { text: "x" }, current: {} } })).rejects.toMatchObject({ status: 404 });

    // The button is in the drawer's header row: 44 px high on a phone.
    bookingDrawer();
    const button = await screen.findByRole("button", { name: "Draft with AI" });
    expect(button.className).toMatch(/max-md:min-h-11/);
    // The mock's own booking fixture shows its cut-offs in the port's time (Mundra is +05:30).
    await draftFromText();
    await useFields();
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^Booking number/ })).toHaveValue("4471209"));
    expect(shown("SI cut-off").time).toBe("12:00");
    expect(shown("VGM cut-off").time).toBe("10:00");
    cleanup();
    render(<PackingListScreen refId="EXP-0421" />, { wrapper: Providers });
    await screen.findByText("From product packings");
    expect((await screen.findByRole("button", { name: "Draft with AI" })).className).toMatch(/max-md:min-h-11/);
  });
});

describe("ops draft adapters", () => {
  const f = (path: string, value: string) => ({ path, label: path, value, confidence: 0.99, evidence: [] });

  it("booking: UTC date-times go in as they are; text, IMO and free days are cleaned; carrier and forwarder are never applied", () => {
    const r = applyBookingDraft([f("booking_number", " 4471209 "), f("vessel_imo", "IMO 9 395 044"), f("si_cutoff", "2026-12-12T06:30:00Z"), f("etd", "not a date"), f("free_days_origin", "7"), f("free_days_destination", "999"), f("carrier_id", "c1"), f("forwarder_id", "f1")]);
    expect(r.patch).toEqual({ booking_number: "4471209", vessel_imo: "9395044", si_cutoff: "2026-12-12T06:30:00Z", free_days_origin: 7, free_days_destination: 999 });
    // A count past the drawer's limit is applied as drafted: the form's own check shows the error.
    expect(r.applied.map((x) => x.path)).toEqual(["booking_number", "vessel_imo", "si_cutoff", "free_days_origin", "free_days_destination"]);
  });

  it("booking: current has the filled drafted fields only; cut-offs compare as instants; marks drop once edited", () => {
    expect(bookingDraftCurrent({ booking_number: "A", vessel_name: " ", carrier_id: "c1", status: "requested", si_cutoff: "2026-12-12T06:30:00Z" } as never)).toEqual({ booking_number: "A", carrier_id: "c1", si_cutoff: "2026-12-12T06:30:00Z" });
    expect(bookingOutcomeNormaliser("si_cutoff", "2026-12-12T06:30:00Z", { si_cutoff: "2026-12-12T06:30:00.000Z" }, {})).toBe(true);
    expect(bookingOutcomeNormaliser("si_cutoff", "2026-12-12T06:30:00Z", { si_cutoff: "2026-12-12T07:30:00Z" }, {})).toBe(false);
    expect(bookingOutcomeNormaliser("booking_number", "A", {}, {})).toBeNull();
    const applied = [f("booking_number", "A"), f("si_cutoff", "2026-12-12T06:30:00Z")];
    expect(stillSuggestedBooking(applied, { booking_number: "B", si_cutoff: "2026-12-12T06:30:00.000Z" } as never).map((x) => x.path)).toEqual(["si_cutoff"]);
  });

  it("packing: rows are added after the existing ones, totals are ignored, an unknown line stays empty", () => {
    const existing = [{ shipment_line_id: "l1", package_from: 1, package_to: 10 }] as never;
    const r = applyPackingDraft(
      [f("packages.0.shipment_line_id", "l1"), f("packages.0.package_from", "5"), f("packages.0.package_to", "9"), f("packages.0.net_weight_per_package", "25"), f("packages.0.quantity_unit", "KGM"), f("packages.1.shipment_line_id", "nope"), f("packages.1.package_type", "BOX"), f("packages.1.length", "abc"), f("total_net_weight_kg", "600"), f("total_gross_weight_kg", "700"), f("shipping_marks", "MARKS")],
      existing,
      new Set(["l1"]),
    );
    expect(r.rows).toEqual([
      { shipment_line_id: "l1", package_from: 11, package_to: 15, net_weight_per_package: "25", quantity_unit: "KGM" },
      { shipment_line_id: "", package_type: "BOX", package_from: 16, package_to: 16 },
    ]);
    expect(r.shippingMarks).toBe("MARKS");
    expect(r.applied.map((x) => x.path)).toEqual(["shipping_marks", "packages.0.shipment_line_id", "packages.0.package_from", "packages.0.package_to", "packages.0.net_weight_per_package", "packages.0.quantity_unit", "packages.1.package_type"]);
    // The range that moved is reported as the numbers the row has.
    expect(r.applied.find((x) => x.path === "packages.0.package_from")?.value).toBe("11");
  });

  it("packing: at most 33 rows; current is the shipping marks only; the outcome finds a row by its first package number", () => {
    const many = Array.from({ length: 60 }, (_, i) => f(`packages.${i}.package_type`, "BOX"));
    expect(applyPackingDraft(many, [], new Set()).rows).toHaveLength(33);
    expect(packingDraftCurrent("  ")).toEqual({});
    expect(packingDraftCurrent("M1")).toEqual({ shipping_marks: "M1" });
    const saved = { packages: [{ package_from: 1, package_type: "CTN" }, { package_from: 11, package_type: "BOX" }] };
    const applied = { "packages.0.package_from": "11", "packages.0.package_type": "BOX" };
    expect(packingOutcomeNormaliser("packages.0.package_type", "BOX", saved, applied)).toBe(true);
    expect(packingOutcomeNormaliser("packages.0.package_type", "DR", saved, applied)).toBe(false);
    expect(packingOutcomeNormaliser("shipping_marks", "M", saved, applied)).toBeNull();
  });
});
