import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import deShipments from "@/messages/de/shipments.json";
import { I18nProvider } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { resetShipmentsMock, shipmentsApi, type ShipmentDetail } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { DuplicateDialog } from "../dialogs/duplicate-dialog";
import { SplitMergeDialog } from "../dialogs/split-merge-dialog";
import { ShipmentRecordContext, type ShipmentRecordCtx } from "../record/context";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => "/shipments/EXP-0431", useSearchParams: () => new URLSearchParams() }));

const S2 = shipmentId(2);
let detail: ShipmentDetail;
beforeAll(async () => {
  detail = await shipmentsApi.get(S2);
});
afterEach(() => {
  resetShipmentsMock();
  vi.restoreAllMocks();
  push.mockClear();
});

const ctx = (): ShipmentRecordCtx => ({ routeKey: detail.ref, id: detail.id, detail, summary: undefined, canWrite: true, canFinance: true, readOnly: false, railVisible: false, href: (tab) => `/shipments/${detail.ref}/${tab}`, open: vi.fn() });

function renderDialog(mode: "split" | "merge" = "split") {
  const c = ctx();
  render(
    <Providers>
      <ShipmentRecordContext.Provider value={c}>
        <SplitMergeDialog ctx={c} open onClose={vi.fn()} mode={mode} />
      </ShipmentRecordContext.Provider>
    </Providers>,
  );
}

const problem = (status: number, code: string, details: Record<string, unknown> = {}, detail = "Server words") => apiErrorFrom({ title: "x", status, detail, details: { code, ...details } });

async function submitSplit() {
  fireEvent.click(await screen.findByRole("checkbox", { name: /Move line 1/ }));
  fireEvent.change(screen.getByRole("textbox", { name: /Quantity to move/ }), { target: { value: "10" } });
  fireEvent.click(screen.getByRole("button", { name: "Split into a new shipment" }));
}

/** A shipment that can be merged into the open one (same customer, route, terms), already in the mock. */
async function mergeable() {
  const other = await shipmentsApi.create({ trade_flow: "direct", customer_id: detail.customer_id, destination_country: "DE", incoterm: "CIF", payment_method: "lc_sight", pol: "INNSA", pod: "DEHAM" });
  await shipmentsApi.addLine(other.id, { description: "Reactive dye", quantity: "500", quantity_unit: "KGM", value_amount: "4475.00", value_currency: "EUR" }, {});
  return other;
}

async function pickAndMerge(other: { ref: string }) {
  fireEvent.click(await screen.findByRole("checkbox", { name: `Merge ${other.ref}` }));
  fireEvent.change(screen.getByLabelText(/Why merge/), { target: { value: "Same sailing" } });
}
const mergeButton = () => screen.getByRole("button", { name: /Merge 1 shipment/ });

describe("SplitMergeDialog guard errors (split)", () => {
  const cases: [string, number, Record<string, unknown>, RegExp][] = [
    ["shipment_not_splittable", 409, { reason: "closed", shipment_id: S2 }, /EXP-0431 is closed or cancelled, so it can't be split or merged\./],
    ["shipment_not_splittable", 409, { reason: "sailed", shipment_id: S2 }, /EXP-0431 is past cargo ready/],
    ["shipment_not_splittable", 409, { reason: "final_document", shipment_id: S2 }, /EXP-0431 has a finalised document/],
    ["shipment_not_splittable", 409, { reason: "a_new_reason", shipment_id: S2 }, /Server words/],
    ["line_packed", 409, { line_no: 1, container_ids: ["C1", "C2"] }, /Line 1 is packed in C1 and C2\. Unpack it first\./],
    ["line_packed", 409, { line_no: 1, container_ids: [] }, /Line 1 is on the packing list\. Unpack it first\./],
    ["line_reserved", 409, { line_no: 1, shipment_id: S2, kinds: ["lot_allocation"] }, /Line 1 still has stock reserved from a lot\. Release that first\./],
    ["split_quantity_invalid", 422, { problem: "not_positive", line_no: 1 }, /Line 1: Move a quantity above zero\./],
    ["split_quantity_invalid", 422, { problem: "above_line", line_no: 1 }, /Line 1: You can't move more than the line holds\./],
    ["split_quantity_invalid", 422, { problem: "precision", line_no: 1 }, /Line 1: The quantity has more decimals/],
    ["split_quantity_invalid", 422, { problem: "packages", line_no: 1 }, /Line 1: The number of packages must be a whole number/],
    ["split_quantity_invalid", 422, { problem: "unknown_line" }, /^One of the lines isn't on this shipment\.$/],
    ["split_quantity_invalid", 422, { problem: "duplicate_line" }, /^List each line once\.$/],
    ["split_quantity_invalid", 422, { problem: "something_new" }, /Server words/],
    ["split_takes_everything", 422, {}, /Leave at least part of one line on this shipment/],
  ];
  it.each(cases)("ac4_error_codes: %s %j", async (code, status, details, text) => {
    renderDialog();
    vi.spyOn(shipmentsApi, "split").mockRejectedValue(problem(status, code, details));
    await submitSplit();
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it("ac4_error_codes: a reserved line of another shipment names it", async () => {
    renderDialog();
    vi.spyOn(shipmentsApi, "split").mockRejectedValue(problem(409, "line_reserved", { line_no: 2, shipment_id: "elsewhere", kinds: ["licence_drawdown"] }));
    await submitSplit();
    expect(await screen.findByText(/Line 2 still has an export licence drawdown\. Release that first\./)).toBeTruthy();
  });

  it("ac4_error_codes: a 412 offers Reload", async () => {
    renderDialog();
    vi.spyOn(shipmentsApi, "split").mockRejectedValue(apiErrorFrom({ title: "x", status: 412, details: { current_version: 9 } }));
    await submitSplit();
    expect(await screen.findByRole("button", { name: "Reload" })).toBeTruthy();
  });
});

describe("SplitMergeDialog guard errors (merge)", () => {
  it("ac4_error_codes: merge guards name the shipment, the differing fields and the reason", async () => {
    const other = await mergeable();
    renderDialog("merge");
    await pickAndMerge(other);
    const spy = vi.spyOn(shipmentsApi, "merge");
    const cases: [string, Record<string, unknown>, RegExp][] = [
      ["merge_incompatible", { fields: ["currency", "incoterm", "entity"] }, /These shipments can't be merged: their currency, Incoterm, and legal entity differ\./],
      ["merge_source_not_planning", { shipment_id: other.id, status: "open", ops_state: "booked" }, new RegExp(`${other.ref} is past planning or no longer open`)],
      ["merge_has_children", { shipment_id: other.id, kinds: ["booking", "task"] }, new RegExp(`${other.ref} still has a booking and open tasks`)],
      ["shipment_not_splittable", { reason: "sailed", shipment_id: detail.id }, /EXP-0431 is past cargo ready/],
      ["line_reserved", { line_no: 3, shipment_id: other.id, kinds: ["lot_allocation"] }, new RegExp(`Line 3 of ${other.ref} still has stock reserved from a lot`)],
    ];
    for (const [code, details, text] of cases) {
      spy.mockRejectedValueOnce(problem(409, code, details));
      fireEvent.click(mergeButton());
      expect(await screen.findByText(text)).toBeTruthy();
    }
  });

  it("ac4_error_codes: an unknown shipment falls back to the server's words", async () => {
    const other = await mergeable();
    renderDialog("merge");
    await pickAndMerge(other);
    vi.spyOn(shipmentsApi, "merge").mockRejectedValueOnce(problem(409, "merge_source_not_planning", { shipment_id: "not-listed", status: "open", ops_state: "booked" }, "Shipment ZZ-1 is past planning."));
    fireEvent.click(mergeButton());
    expect(await screen.findByText("Shipment ZZ-1 is past planning.")).toBeTruthy();
  });

  it("ac4_error_codes: a packed line of a merged-in shipment names that shipment's containers", async () => {
    const other = await mergeable();
    const real = shipmentsApi.get.bind(shipmentsApi);
    vi.spyOn(shipmentsApi, "get").mockImplementation(async (id, opts) => {
      const r = await real(id, opts);
      return id === other.id ? ({ ...r, containers: [{ id: "src-c1", container_number: "SRCU1234567" }] } as unknown as ShipmentDetail) : r;
    });
    renderDialog("merge");
    await pickAndMerge(other);
    vi.spyOn(shipmentsApi, "merge").mockRejectedValueOnce(problem(409, "line_packed", { line_no: 1, container_ids: ["src-c1"] }));
    fireEvent.click(mergeButton());
    expect(await screen.findByText(/Line 1 is packed in SRCU1234567\. Unpack it first\./)).toBeTruthy();
  });
});

describe("SplitMergeDialog outcomes and keyboard", () => {
  it("ac1_toast_opens_new_shipment: a split toasts and its action opens the created shipment", async () => {
    renderDialog();
    await submitSplit();
    const open = await screen.findByRole("button", { name: /^Open EXP-\d+/ });
    expect(screen.getByText(/^Split into EXP-\d+/)).toBeTruthy();
    fireEvent.click(open);
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/shipments\/EXP-\d+$/));
    expect(push).not.toHaveBeenCalledWith("/shipments/EXP-0431");
  });

  it("ac2_merge_navigates: a merge sends into_version and goes to the target", async () => {
    const other = await mergeable();
    const spy = vi.spyOn(shipmentsApi, "merge");
    renderDialog("merge");
    await pickAndMerge(other);
    fireEvent.click(mergeButton());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/shipments/EXP-0431"));
    expect(spy.mock.calls[0][0]).toMatchObject({ into_shipment_id: detail.id, from_shipment_ids: [other.id], into_version: detail.version });
  });

  it("ac5_keyboard_and_phone: every step works with Tab, Space and Enter, and over-quantity is refused before a call", async () => {
    const user = userEvent.setup();
    renderDialog();
    const tabTo = async (name: RegExp | string) => {
      for (let i = 0; i < 15; i++) {
        await user.tab();
        const a = document.activeElement as HTMLElement | null;
        if (a && (a.getAttribute("aria-label") ?? a.textContent ?? "").match(name)) return a;
      }
      throw new Error(`Never reached ${String(name)} by keyboard`);
    };
    const box = await tabTo(/Move line 1/);
    await user.keyboard(" ");
    expect(box.getAttribute("aria-checked")).toBe("true");
    const qty = screen.getByRole("textbox", { name: /Quantity to move/ });
    for (let i = 0; i < 4 && document.activeElement !== qty; i++) await user.tab();
    expect(document.activeElement).toBe(qty);
    const spy = vi.spyOn(shipmentsApi, "split");
    await user.clear(qty);
    await user.type(qty, "99999999");
    const submit = await tabToButton(user, "Split into a new shipment");
    await user.keyboard("{Enter}");
    expect(spy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(submit);
    await user.clear(qty);
    await user.type(qty, "10");
    await tabToButton(user, "Split into a new shipment");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][1].lines).toEqual([{ line_id: detail.lines[0].id, quantity: "10" }]);
  });
});

async function tabToButton(user: ReturnType<typeof userEvent.setup>, name: string) {
  const button = screen.getByRole("button", { name });
  for (let i = 0; i < 15 && document.activeElement !== button; i++) await user.tab();
  expect(document.activeElement).toBe(button);
  return button;
}

describe("DuplicateDialog", () => {
  it("ac3_skipped_toast: opens the copy and says which archived records were left out", async () => {
    const c = ctx();
    vi.spyOn(shipmentsApi, "duplicate").mockResolvedValue({ shipment: { ...detail, id: "new", ref: "EXP-9001" }, skipped: [{ kind: "party", id: "p1", reason: "archived" }, { kind: "party", id: "p2", reason: "archived" }, { kind: "product", id: "q1", reason: "archived" }] });
    render(
      <Providers>
        <DuplicateDialog ctx={c} open onClose={vi.fn()} />
      </Providers>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Create the copy" }));
    expect(await screen.findByText("Left out because they are archived: 2 parties, 1 product.")).toBeTruthy();
    expect(push).toHaveBeenCalledWith("/shipments/EXP-9001");
  });

  it("ac3_skipped_toast: says nothing about skipped records when none were left out, and copies no lines by default", async () => {
    const c = ctx();
    const spy = vi.spyOn(shipmentsApi, "duplicate").mockResolvedValue({ shipment: { ...detail, id: "new", ref: "EXP-9002" }, skipped: [] });
    render(
      <Providers>
        <DuplicateDialog ctx={c} open onClose={vi.fn()} />
      </Providers>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Create the copy" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/shipments/EXP-9002"));
    expect(screen.queryByText(/Left out because/)).toBeNull();
    expect(spy.mock.calls[0][1]).toMatchObject({ copy_lines: false });
  });
});

describe("SplitMergeDialog merge candidates follow the backend's merge rules", () => {
  /** The candidate list with one shipment moved to `ops` (the mock list has none booked for this customer). */
  async function listWith(other: { id: string }, ops: string) {
    const real = shipmentsApi.list.bind(shipmentsApi);
    vi.spyOn(shipmentsApi, "list").mockImplementation(async (q, o) => {
      const r = await real(q, o);
      return { ...r, items: r.items.map((row) => (row.id === other.id ? { ...row, tracks: { ...row.tracks, ops: { ...row.tracks.ops, state: ops } } } : row)) } as typeof r;
    });
  }

  it("a booked candidate is listed but disabled with the backend's reason; a planning one on another route stays enabled", async () => {
    const booked = await mergeable();
    const elsewhere = await shipmentsApi.create({ trade_flow: "direct", customer_id: detail.customer_id, destination_country: "NL", incoterm: "CIF", payment_method: "lc_sight", pol: "INMUN", pod: "NLRTM" });
    await shipmentsApi.addLine(elsewhere.id, { description: "Reactive dye", quantity: "5", quantity_unit: "KGM", value_amount: "10.00", value_currency: "EUR" }, {});
    await listWith(booked, "booked");
    renderDialog("merge");
    const box = await screen.findByRole("checkbox", { name: `Merge ${booked.ref}` });
    expect(box.getAttribute("aria-disabled") === "true" || (box as HTMLInputElement).disabled || box.hasAttribute("disabled")).toBe(true);
    expect(await screen.findByText(`${booked.ref} is past planning or no longer open, so it can't be merged into another.`)).toBeTruthy();
    const free = await screen.findByRole("checkbox", { name: `Merge ${elsewhere.ref}` });
    expect(free.getAttribute("aria-disabled") === "true" || (free as HTMLInputElement).disabled || free.hasAttribute("disabled")).toBe(false);
  });

  it("the disabled reason is shown in the person's language (German), through the server-error keys", async () => {
    const booked = await mergeable();
    await listWith(booked, "booked");
    const Provide = I18nProvider as unknown as ComponentType<{ locale: "de"; messages: Messages; children?: ReactNode }>;
    const c = ctx();
    render(
      <Providers>
        <Provide locale="de" messages={{ shipments: deShipments } as unknown as Messages}>
          <ShipmentRecordContext.Provider value={c}>
            <SplitMergeDialog ctx={c} open onClose={vi.fn()} mode="merge" />
          </ShipmentRecordContext.Provider>
        </Provide>
      </Providers>,
    );
    const expected = (deShipments.splitMerge.error.merge_source_not_planning as string).replace("{ref}", booked.ref);
    expect(await screen.findByText(expected)).toBeTruthy();
    expect(screen.queryByText(/is past planning/)).toBeNull();
  });
});
