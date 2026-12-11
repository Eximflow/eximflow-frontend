/**
 * Mock operations for returns (RET-01, RET-02), raising the backend's problems and codes (`details.code`):
 * `quantity_exceeds_shipped` (with `shipment_line_id`, `available`, `unit`), `line_not_on_shipment`, `shipment_not_export`,
 * `duplicate_line`, `unit_not_on_line`, `not_editable`, `transition_not_allowed`, `reason_required`,
 * `credit_note_not_possible`, `reimport_not_agreed`, `reimport_exists`, `reimport_not_applicable`, `permission_denied`,
 * `buyer_not_found`, `buyer_not_on_shipment`, `invoice_not_found`, `invoice_not_for_shipment`.
 * Shipments come from the shipments mock through `get_shipment`; the re-import shipment is a real import shipment made
 * through `create_shipment`; invoices are checked through `get_invoice`.
 */
import { etagOf } from "@/lib/api/core/etag";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { createMockStore, fromNow, mockError, mockResponse, DAY } from "@/lib/api/core/mock";
import * as D from "@/lib/api/payments/decimal";
import { conflict, requirePermission, unprocessable } from "@/lib/api/shipment-ops/errors";
import { partyId, sid, uid } from "@/lib/api/shipments/mock/ids";
import { partyName } from "@/lib/api/shipments/mock/fixtures";
import { shipmentsDb } from "@/lib/api/shipments/mock/state";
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

/** The shipments fixtures' record of a shipment, read synchronously (the seed is built before any operation runs). */
function fixtureShipment(n: number) {
  const rec = shipmentsDb().shipments.get(sid("sh", n));
  if (!rec) throw new Error(`The shipments fixtures have no shipment ${n}`);
  return rec;
}

function seed(): TradeReturn[] {
  const mk = (n: number, shipmentN: number, buyer: string, over: Partial<TradeReturn>, qty: string, reason: ReturnReason): TradeReturn => {
    const rec = fixtureShipment(shipmentN);
    const src = rec.lines[0];
    const currency = src.value_currency ?? null;
    const value = src.value_amount && currency ? D.roundMoney(D.mul(D.div(src.value_amount, src.quantity), qty), currency) : null;
    const line: ReturnLine = {
      id: uid(`return-line:${n}`),
      shipment_line_id: src.id,
      invoice_line_id: null,
      line_no: 1,
      product_id: src.product_id ?? uid("product:dye"),
      product_name: src.description,
      description: src.description,
      quantity: qty,
      unit: src.quantity_unit,
      reason,
      reason_label: REASON_LABELS[reason],
      note: reason === "damage" ? "Drums dented" : null,
      value,
      currency: value ? currency : null,
    };
    const base: TradeReturn = {
      id: uid(`return:${n}`),
      ref: `RET-26-${String(n).padStart(4, "0")}`,
      buyer_id: buyer,
      buyer_name: partyName(buyer),
      shipment_id: rec.row.id,
      shipment_ref: rec.row.ref,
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
      totals: { value: line.value, currency: line.currency },
      next_step: null,
      entity_id: uid("entity:main"),
      created_at: fromNow(-n * DAY),
      version: 1,
    };
    const out = { ...base, ...over };
    out.resolution_label = RESOLUTION_LABELS[out.resolution];
    return out;
  };
  // RET-26-0001 is in transit: its credit note is booked against the shipment's fixture invoice and its re-import
  // shipment is a fixture import shipment, so every link on the record lands.
  const invoice = shipmentsDb().related.invoices.find((i) => i.shipment_id === sid("sh", 1));
  const reimport = fixtureShipment(18);
  return [
    mk(3, 13, partyId("lyon"), {}, "400", "damage"),
    mk(2, 3, partyId("al-noor"), { resolution: "replacement", physical_return: false, status: "agreed", version: 2 }, "50", "quality"),
    mk(
      1,
      1,
      partyId("rhein-chemie"),
      {
        status: "in_transit",
        invoice_id: invoice?.id ?? null,
        invoice_number: invoice?.ref ?? null,
        invoice_note_id: invoice ? uid("note:return:1") : null,
        credit_note_number: invoice ? "CN-26-0007" : null,
        reimport_shipment_id: reimport.row.id,
        reimport_shipment_ref: reimport.row.ref,
        version: 4,
      },
      "120",
      "wrong_item",
    ),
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

/** The backend's `_check_invoice`: the invoice exists and belongs to the shipment and its buyer. Returns its number. */
async function checkInvoice(invoiceId: string, shipment: Shipment): Promise<string | null> {
  let invoice: Awaited<ReturnType<typeof getInvoice>>;
  try {
    invoice = await getInvoice(invoiceId);
  } catch {
    throw mockError(404, "We couldn't find that invoice in this workspace.", { code: "invoice_not_found" }, "Not found");
  }
  if (invoice.shipment_id !== shipment.id || invoice.customer_id !== shipment.customer_id) {
    throw unprocessable("invoice_not_for_shipment", `Invoice ${invoice.ref ?? "(draft)"} isn't an invoice of shipment ${shipment.ref}.`);
  }
  return invoice.ref ?? null;
}
/**
 * `get_invoice`, then the shipments fixtures' own invoices: the payments demo keeps its own shipment and buyer ids, so the
 * invoices the shipments demo shows (and the seeded credit note's) are only known there.
 */
async function getInvoice(id: string): Promise<{ ref: string | null; shipment_id: string | null; customer_id: string }> {
  try {
    return await callOp("get_invoice", { path: { invoice_id: id } });
  } catch (e) {
    const fixture = shipmentsDb().related.invoices.find((i) => i.id === id);
    if (!fixture) throw e;
    return fixture;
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

  const created = new Map<string, string>(); // Idempotency-Key → the return it made

  defineMockOp("create_return", async ({ body, idempotencyKey }) => {
    requirePermission("trade:write");
    const again = idempotencyKey ? created.get(idempotencyKey) : undefined;
    if (again && store.has(again)) return mockResponse(store.get(again));
    const b = body!;
    const shipment = await getShipment(b.shipment_id);
    if (shipment.trade_direction === "import") throw unprocessable("shipment_not_export", `Only goods we exported can be returned: ${shipment.ref} is an import.`);
    if (!partyName(b.buyer_id)) throw mockError(404, "We couldn't find that buyer in this workspace.", { code: "buyer_not_found" }, "Not found");
    if (shipment.customer_id !== b.buyer_id) throw unprocessable("buyer_not_on_shipment", `That buyer isn't the customer on shipment ${shipment.ref}.`);
    const invoiceNumber = b.invoice_id ? await checkInvoice(b.invoice_id, shipment) : null;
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
        invoice_number: invoiceNumber,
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
    if (idempotencyKey) created.set(idempotencyKey, row.id);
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
    if ("invoice_id" in b) {
      patch.invoice_id = b.invoice_id ?? null;
      patch.invoice_number = b.invoice_id ? await checkInvoice(b.invoice_id, await getShipment(cur.shipment_id)) : null;
    }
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

  defineMockOp("create_reimport_shipment", async ({ path, ifMatch }) => {
    requirePermission("trade:write");
    const cur = find(path!.return_id);
    if (!cur.physical_return) throw conflict("reimport_not_applicable", "Nothing comes back on this return, so there is nothing to re-import.");
    if (cur.reimport_shipment_id) throw conflict("reimport_exists", `This return already has its re-import shipment (${cur.reimport_shipment_ref}).`, { ref: cur.reimport_shipment_ref ?? "" });
    if (cur.status === "open") throw conflict("reimport_not_agreed", "Agree the return before creating its re-import shipment.");
    if (!["agreed", "in_transit", "received"].includes(cur.status)) throw conflict("not_editable", `This return is ${cur.status} and can't be changed any more.`, { status: cur.status });
    // The goods come back on a real import shipment (the shipments mock registers it), the way the backend's coordinator makes it.
    const original = await getShipment(cur.shipment_id);
    const made = await callOp("create_shipment", {
      body: {
        trade_direction: "import",
        trade_flow: "direct",
        customer_id: cur.buyer_id,
        mode: original.mode,
        is_fcl: original.is_fcl,
        origin_country: original.destination_country,
        destination_country: original.origin_country ?? "IN",
        pol: original.pod,
        pod: original.pol,
        incoterm: original.incoterm,
        incoterm_place: original.incoterm_place,
        payment_method: original.payment_method,
        notes: `Re-import of ${original.ref} (${cur.ref}).`,
      },
    });
    for (const l of cur.lines) {
      const source = original.lines.find((x) => x.id === l.shipment_line_id);
      await callOp("add_line", {
        path: { shipment_id: made.id },
        body: {
          product_id: l.product_id,
          description: l.description ?? l.product_name ?? source?.description ?? "Returned goods",
          hs_code: source?.hs_code ?? null,
          quantity: l.quantity,
          quantity_unit: l.unit,
          value_amount: l.value,
          value_currency: l.currency,
          origin_country: source?.origin_country ?? null,
        },
        ifMatch: etagOf(made),
      });
    }
    store.update(cur.id, { reimport_shipment_id: made.id, reimport_shipment_ref: made.ref }, ifMatch);
    return mockResponse({ shipment_id: made.id, ref: made.ref });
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
