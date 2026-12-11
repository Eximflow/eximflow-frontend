/**
 * Mock operations for returns (RET-01, RET-02), raising the backend's problems and codes (`details.code`):
 * `quantity_exceeds_shipped` (with `shipment_line_id`, `available`, `unit`), `line_not_on_shipment`, `shipment_not_export`,
 * `duplicate_line`, `unit_not_on_line`, `not_editable`, `transition_not_allowed`, `reason_required`,
 * `credit_note_not_possible`, `reimport_not_agreed`, `reimport_exists`, `reimport_not_applicable`, `permission_denied`.
 * Shipments come from the shipments mock through `get_shipment`.
 */
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { createMockStore, fromNow, mockError, mockResponse, DAY } from "@/lib/api/core/mock";
import * as D from "@/lib/api/payments/decimal";
import { conflict, requirePermission, unprocessable } from "@/lib/api/shipment-ops/errors";
import { partyId, sid, uid } from "@/lib/api/shipments/mock/ids";
import { agreePermission, nextMoves } from "./logic";
import type { ReturnLine, ReturnLineIn, ReturnReason, ReturnResolution, TradeReturn } from "./types";

const RESOLUTION_LABELS: Record<ReturnResolution, string> = {
  credit_note: "Credit note",
  replacement: "Replacement",
  repair: "Repair",
  discount_kept: "Buyer keeps the goods at a discount",
  write_off: "Write-off",
};
const REASON_LABELS: Record<ReturnReason, string> = {
  quality: "Quality",
  damage: "Damage",
  wrong_item: "Wrong item",
  short_shelf_life: "Short shelf life",
  excess: "Excess quantity",
  other: "Other",
};

const totalsOf = (lines: ReturnLine[]): TradeReturn["totals"] => {
  const valued = lines.filter((l) => l.value != null && l.currency);
  if (!valued.length || new Set(valued.map((l) => l.currency)).size > 1) return { value: null, currency: null };
  return { value: D.sum(valued.map((l) => l.value)), currency: valued[0].currency };
};

function seed(): TradeReturn[] {
  const mk = (n: number, shipmentN: number, shipmentRef: string, buyer: string, buyerName: string, over: Partial<TradeReturn>, qty: string, reason: ReturnReason): TradeReturn => {
    const line: ReturnLine = {
      id: uid(`return-line:${n}`),
      shipment_line_id: uid(`line:${shipmentN}:0`),
      invoice_line_id: null,
      line_no: 1,
      product_id: uid("product:dye"),
      product_name: "Reactive Red 195 dye, 150% strength",
      description: "Reactive Red 195 dye, 150% strength",
      quantity: qty,
      unit: "KGM",
      reason,
      reason_label: REASON_LABELS[reason],
      note: reason === "damage" ? "Drums dented" : null,
      value: D.roundMoney(D.mul(qty, "11.2"), "EUR"),
      currency: "EUR",
    };
    const base: TradeReturn = {
      id: uid(`return:${n}`),
      ref: `RET-26-${String(n).padStart(4, "0")}`,
      buyer_id: buyer,
      buyer_name: buyerName,
      shipment_id: sid("sh", shipmentN),
      shipment_ref: shipmentRef,
      invoice_id: null,
      invoice_number: null,
      lines: [line],
      resolution: "credit_note",
      resolution_label: RESOLUTION_LABELS.credit_note,
      physical_return: true,
      status: "open",
      status_reason: null,
      invoice_note_id: null,
      credit_note_number: null,
      reimport_shipment_id: null,
      reimport_shipment_ref: null,
      totals: { value: line.value, currency: "EUR" },
      next_step: null,
      entity_id: uid("entity:main"),
      created_at: fromNow(-n * DAY),
      version: 1,
    };
    const out = { ...base, ...over };
    out.resolution_label = RESOLUTION_LABELS[out.resolution];
    return out;
  };
  return [
    mk(3, 13, "EXP-0412", partyId("lyon"), "Maison Lyonnaise Textiles SAS", {}, "400", "damage"),
    mk(2, 3, "EXP-0402", partyId("al-noor"), "Al Noor Foodstuff Trading LLC", { resolution: "replacement", physical_return: false, status: "agreed", version: 2 }, "50", "quality"),
    mk(1, 1, "EXP-0418", partyId("rhein-chemie"), "Rhein Chemie Handel GmbH", { status: "in_transit", invoice_number: "INV-26-0102", credit_note_number: "CN-26-0007", reimport_shipment_id: uid("shipment:imp-0031"), reimport_shipment_ref: "IMP-0031", version: 4 }, "120", "wrong_item"),
  ];
}

const store = createMockStore<TradeReturn>(seed, { idPrefix: "ret", label: "Return" });
let counter = 3;

export function resetReturnsMock(): void {
  store.reset();
  counter = 3;
}

const find = (id: string): TradeReturn => {
  if (!store.has(id)) throw mockError(404, "We couldn't find that return.", { code: "return_not_found" }, "Not found");
  return store.get(id);
};

type Shipment = Awaited<ReturnType<typeof getShipment>>;
async function getShipment(id: string) {
  try {
    return await callOp("get_shipment", { path: { shipment_id: id } });
  } catch {
    throw mockError(404, "We couldn't find that shipment in this workspace.", { code: "shipment_not_found" }, "Not found");
  }
}

function earlierReturned(shipmentId: string, lineId: string, unit: string, excludeId?: string): string {
  return D.sum(
    store
      .all()
      .filter((r) => r.shipment_id === shipmentId && r.status !== "cancelled" && r.id !== excludeId)
      .flatMap((r) => r.lines)
      .filter((l) => l.shipment_line_id === lineId && l.unit === unit)
      .map((l) => l.quantity),
  );
}

function buildLines(shipment: Shipment, lines: readonly ReturnLineIn[], excludeId?: string): ReturnLine[] {
  const seen = new Set<string>();
  return lines.map((x, i) => {
    if (!x.shipment_line_id) throw unprocessable("line_not_on_shipment", "Invoices don't carry lines of their own yet: pick the shipment line instead.");
    if (seen.has(x.shipment_line_id)) throw unprocessable("duplicate_line", "A shipment line can appear only once on a return.");
    seen.add(x.shipment_line_id);
    const source = shipment.lines.find((l) => l.id === x.shipment_line_id);
    if (!source) throw unprocessable("line_not_on_shipment", `That line isn't on shipment ${shipment.ref}.`);
    if (!source.product_id) throw unprocessable("line_without_product", `Line ${source.line_no} of ${shipment.ref} has no product, so it can't be returned.`);
    if (x.unit !== source.quantity_unit) throw unprocessable("unit_not_on_line", `Line ${source.line_no} is counted in ${source.quantity_unit}: return it in one of those, not ${x.unit}.`);
    const qty = String(x.quantity);
    const returned = earlierReturned(shipment.id, source.id, x.unit, excludeId);
    const available = D.max(D.sub(source.quantity, returned), "0");
    if (D.gt(qty, available)) {
      throw unprocessable("quantity_exceeds_shipped", `Only ${D.normalize(available)} ${x.unit} of line ${source.line_no} can still come back (${D.normalize(source.quantity)} shipped, ${D.normalize(returned)} already returned).`, {
        shipment_line_id: source.id,
        available: D.normalize(available),
        unit: x.unit,
      });
    }
    const value = source.value_amount ? D.roundMoney(D.mul(D.div(source.value_amount, source.quantity), qty), source.value_currency ?? "USD") : null;
    return {
      id: uid(`return-line:${shipment.id}:${source.id}:${i}:${qty}`),
      shipment_line_id: source.id,
      invoice_line_id: null,
      line_no: source.line_no,
      product_id: source.product_id,
      product_name: source.description,
      description: source.description,
      quantity: D.normalize(qty),
      unit: x.unit,
      reason: x.reason,
      reason_label: REASON_LABELS[x.reason],
      note: x.note ?? null,
      value,
      currency: value ? (source.value_currency ?? null) : null,
    };
  });
}

function withDerived(r: TradeReturn): TradeReturn {
  return { ...r, resolution_label: RESOLUTION_LABELS[r.resolution], totals: totalsOf(r.lines) };
}

let registered = false;

export function registerReturnMocks(): void {
  if (registered) return;
  registered = true;

  defineMockOp("list_returns", ({ query }) => {
    const rows = store
      .list({ filter: (r) => (!query?.status || r.status === query.status) && (!query?.buyer_id || r.buyer_id === query.buyer_id) && (!query?.shipment_id || r.shipment_id === query.shipment_id) })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const start = query?.cursor ? Number.parseInt(query.cursor, 10) || 0 : 0;
    const limit = query?.limit ?? 50;
    return mockResponse({ items: rows.slice(start, start + limit), next_cursor: start + limit < rows.length ? String(start + limit) : null });
  });

  defineMockOp("get_return", ({ path }) => mockResponse(find(path!.return_id)));

  defineMockOp("create_return", async ({ body }) => {
    requirePermission("trade:write");
    const b = body!;
    const shipment = await getShipment(b.shipment_id);
    if (shipment.trade_direction === "import") throw unprocessable("shipment_not_export", `Only goods we exported can be returned: ${shipment.ref} is an import.`);
    if (shipment.customer_id !== b.buyer_id) throw unprocessable("buyer_not_on_shipment", `That buyer isn't the customer on shipment ${shipment.ref}.`);
    const lines = buildLines(shipment, b.lines);
    counter += 1;
    const row = store.create(
      withDerived({
        id: uid(`return:new:${counter}:${Date.now()}`),
        ref: `RET-26-${String(counter).padStart(4, "0")}`,
        buyer_id: b.buyer_id,
        buyer_name: shipment.customer_name ?? null,
        shipment_id: shipment.id,
        shipment_ref: shipment.ref,
        invoice_id: b.invoice_id ?? null,
        invoice_number: null,
        lines,
        resolution: b.resolution,
        resolution_label: RESOLUTION_LABELS[b.resolution],
        physical_return: b.physical_return ?? false,
        status: "open",
        status_reason: null,
        invoice_note_id: null,
        credit_note_number: null,
        reimport_shipment_id: null,
        reimport_shipment_ref: null,
        totals: { value: null, currency: null },
        next_step: null,
        entity_id: uid("entity:main"),
        created_at: new Date().toISOString(),
        version: 1,
      }),
    );
    return mockResponse(row);
  });

  defineMockOp("update_return", async ({ path, body, ifMatch }) => {
    requirePermission("trade:write");
    const cur = find(path!.return_id);
    if (cur.status !== "open") throw conflict("not_editable", `This return is ${cur.status} and can't be changed any more.`, { status: cur.status });
    const b = body!;
    const patch: Partial<TradeReturn> = {};
    if (b.lines) patch.lines = buildLines(await getShipment(cur.shipment_id), b.lines, cur.id);
    if (b.resolution) patch.resolution = b.resolution;
    if (b.physical_return != null) patch.physical_return = b.physical_return;
    if ("invoice_id" in b) patch.invoice_id = b.invoice_id ?? null;
    return mockResponse(store.update(cur.id, withDerived({ ...cur, ...patch }), ifMatch));
  });

  defineMockOp("agree_return", ({ path, ifMatch }) => {
    const cur = find(path!.return_id);
    try {
      requirePermission(agreePermission(cur.resolution));
    } catch {
      throw mockError(403, cur.resolution === "credit_note" ? "Agreeing a credit note needs finance access." : "Agreeing a return needs trade access.", { code: "permission_denied" }, "Forbidden");
    }
    if (cur.status !== "open") throw conflict("transition_not_allowed", `A return that is ${cur.status} can't be moved to agreed.`, { status: cur.status, to: "agreed" });
    const patch: Partial<TradeReturn> = { status: "agreed" };
    if (cur.resolution === "credit_note") {
      if (!cur.invoice_id) throw conflict("credit_note_not_possible", "Link the invoice first: a credit note is raised against it.");
      if (!cur.totals.value) throw conflict("credit_note_not_possible", "The returned lines have no value, so there is no amount to credit.");
      patch.credit_note_number = `CN-26-${String(7 + store.all().filter((r) => r.credit_note_number).length).padStart(4, "0")}`;
      patch.invoice_note_id = uid(`note:${cur.id}`);
    }
    return mockResponse(store.update(cur.id, patch, ifMatch));
  });

  defineMockOp("create_reimport_shipment", ({ path, ifMatch }) => {
    requirePermission("trade:write");
    const cur = find(path!.return_id);
    if (!cur.physical_return) throw conflict("reimport_not_applicable", "Nothing comes back on this return, so there is nothing to re-import.");
    if (cur.reimport_shipment_id) throw conflict("reimport_exists", `This return already has its re-import shipment (${cur.reimport_shipment_ref}).`, { ref: cur.reimport_shipment_ref ?? "" });
    if (cur.status === "open") throw conflict("reimport_not_agreed", "Agree the return before creating its re-import shipment.");
    if (!["agreed", "in_transit", "received"].includes(cur.status)) throw conflict("not_editable", `This return is ${cur.status} and can't be changed any more.`, { status: cur.status });
    const ref = `IMP-${String(31 + store.all().filter((r) => r.reimport_shipment_id).length).padStart(4, "0")}`;
    store.update(cur.id, { reimport_shipment_id: uid(`shipment:${ref}`), reimport_shipment_ref: ref }, ifMatch);
    return mockResponse({ shipment_id: uid(`shipment:${ref}`), ref });
  });

  defineMockOp("transition_return", ({ path, body, ifMatch }) => {
    requirePermission("trade:write");
    const cur = find(path!.return_id);
    const to = body!.to;
    if (!nextMoves({ status: cur.status, physical_return: true }).includes(to)) throw conflict("transition_not_allowed", `A return that is ${cur.status} can't be moved to ${to}.`, { status: cur.status, to });
    if (to === "in_transit" && !cur.physical_return) throw conflict("transition_not_allowed", `Nothing comes back on this return, so it can't be ${to}.`, { status: cur.status, to });
    if (to === "closed" && cur.status === "agreed" && cur.physical_return) throw conflict("transition_not_allowed", "The goods come back on this return: record them in transit first.", { status: cur.status, to });
    if (to === "cancelled" && (cur.invoice_note_id || cur.reimport_shipment_id)) throw conflict("transition_not_allowed", "This return already has a credit note or a re-import shipment: cancel those first.", { status: cur.status, to });
    const reason = (body!.reason ?? "").trim() || null;
    if (to === "cancelled" && !reason) throw unprocessable("reason_required", "Say why you are cancelling this return.");
    return mockResponse(store.update(cur.id, { status: to, ...(reason ? { status_reason: reason } : {}) }, ifMatch));
  });
}
