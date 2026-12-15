/**
 * Guards for the P1 dialogs whose endpoints aren't in openapi.json yet: split and merge (SHP-17), duplicate
 * (SHP-22), inland trips (SHP-18) and share links (SHP-21). The mock adapter enforces them; the dialogs use them
 * to say what's wrong before asking the server.
 */
import type { InlandTrip, InlandTripCreate, InlandTripStatus, ShareLinkCreate, Shipment, ShipmentLine, ShipmentMergeRequest, ShipmentSplitRequest } from "../types";
import * as dec from "./decimal";

export interface Issue {
  field: string;
  code: string;
  message: string;
  /** What the sentence is about, so the dialog can render its translated text (the merge guards). */
  params?: { ref?: string; role?: "target" | "source"; fields?: readonly string[] };
}

const terminal = (s: Pick<Shipment, "status">) => s.status === "closed" || s.status === "cancelled";
/** Cargo can be split or merged until it's gated in at the port (after that the containers are on their way). */
export const SPLITTABLE_OPS = new Set(["planning", "booked", "cargo_ready"]);

/* ---------------- split ---------------- */

export function validateSplit(s: Pick<Shipment, "status" | "tracks">, lines: readonly ShipmentLine[], req: ShipmentSplitRequest, packed: ReadonlySet<string> = new Set()): Issue[] {
  const issues: Issue[] = [];
  if (terminal(s)) return [{ field: "_", code: "closed", message: "This shipment is closed or cancelled and can't be changed." }];
  if (!SPLITTABLE_OPS.has(s.tracks.ops.state)) issues.push({ field: "_", code: "too_late", message: "Cargo that has gated in can't be split. Roll the containers over instead." });
  if (!req.lines.length) issues.push({ field: "lines", code: "nothing", message: "Choose at least one line to move." });
  let moving = 0;
  let whole = 0;
  req.lines.forEach((r, i) => {
    const line = lines.find((l) => l.id === r.line_id);
    if (!line) {
      issues.push({ field: `lines.${i}.line_id`, code: "unknown_line", message: "That line isn't on this shipment." });
      return;
    }
    if (packed.has(line.id)) issues.push({ field: `lines.${i}.line_id`, code: "line_has_contents", message: "This cargo line is packed in a container. Remove it from the container first." });
    if (!dec.isDecimal(r.quantity) || !dec.gt(r.quantity, "0")) {
      issues.push({ field: `lines.${i}.quantity`, code: "quantity_positive", message: "The quantity must be more than zero." });
      return;
    }
    if (dec.gt(r.quantity, line.quantity)) issues.push({ field: `lines.${i}.quantity`, code: "over_quantity", message: `Only ${line.quantity} ${line.quantity_unit} on this line.` });
    if (r.packages_count != null && line.packages_count != null && r.packages_count > line.packages_count) {
      issues.push({ field: `lines.${i}.packages_count`, code: "over_packages", message: `Only ${line.packages_count} packages on this line.` });
    }
    moving += 1;
    if (dec.eq(r.quantity, line.quantity)) whole += 1;
  });
  if (moving && whole === lines.length) issues.push({ field: "lines", code: "everything", message: "Leave something on this shipment, or duplicate it instead." });
  return issues;
}

/**
 * Split one line: the part that moves and what stays, with weights, volume, packages and value pro rata
 * (exact; each rounded to the source's precision, the remainder takes the rounding so parts add up).
 */
export function splitLine(line: ShipmentLine, quantity: string, packages?: number | null): { moved: ShipmentLine; kept: ShipmentLine } {
  const share = (v: string | null, decimals: number) => (v === null ? null : dec.round(dec.div(dec.mul(v, quantity), line.quantity, decimals + 2), decimals));
  const places = (v: string | null) => (v && v.includes(".") ? v.split(".")[1].length : 0);
  const moved: ShipmentLine = {
    ...line,
    quantity,
    net_weight: share(line.net_weight, places(line.net_weight)),
    gross_weight: share(line.gross_weight, places(line.gross_weight)),
    volume: share(line.volume, places(line.volume)),
    value_amount: share(line.value_amount, Math.max(2, places(line.value_amount))),
    packages_count: packages ?? (line.packages_count === null ? null : Math.round((line.packages_count * Number(quantity)) / Number(line.quantity))),
  };
  const rest = (a: string | null, b: string | null) => (a === null || b === null ? a : dec.sub(a, b));
  const kept: ShipmentLine = {
    ...line,
    quantity: dec.sub(line.quantity, quantity),
    net_weight: rest(line.net_weight, moved.net_weight),
    gross_weight: rest(line.gross_weight, moved.gross_weight),
    volume: rest(line.volume, moved.volume),
    value_amount: rest(line.value_amount, moved.value_amount),
    packages_count: line.packages_count === null ? null : line.packages_count - (moved.packages_count ?? 0),
  };
  return { moved, kept };
}

/* ---------------- merge ---------------- */

/** Ops states a merge target may be in (the backend's `MERGE_TARGET_OPS`: the same as a split source). */
export const MERGE_TARGET_OPS = SPLITTABLE_OPS;
/** Ops states a merge source may be in (the backend's `MERGE_SOURCE_OPS`): it must still be in planning. */
export const MERGE_SOURCE_OPS = new Set(["planning"]);
/** Fields that must agree for shipments to merge, in the order the backend reports them (`MERGE_FIELDS`). */
export const MERGE_FIELDS = ["customer", "consignee", "trade_direction", "currency", "incoterm", "entity"] as const;
export type MergeField = (typeof MERGE_FIELDS)[number];

/**
 * What a merge compares. A list row doesn't carry the consignee or the Incoterm, so those can be left out
 * (undefined = not known here, the server decides); a value of null is a known "none".
 */
export type Mergeable = Pick<Shipment, "id" | "ref" | "status" | "customer_id" | "trade_direction" | "tracks"> & {
  entity_id?: string | null;
  incoterm?: string;
  consignee_id?: string | null;
  consignee_text?: string | null;
  /** The currency of the shipment's valued lines; when absent the header's `value_currency` is used. */
  currency?: string | null;
  value_currency?: string | null;
};

/** The backend's `consignee_label`: the consignee party, else its free text with case and spacing ignored
 * (`str.casefold()`; upper then lower case maps ß and ſ the same way, so "STRASSE" and "straße" agree). */
export function consigneeLabel(s: Pick<Mergeable, "consignee_id" | "consignee_text">): string | null | undefined {
  if (s.consignee_id === undefined && s.consignee_text === undefined) return undefined;
  if (s.consignee_id) return `party:${s.consignee_id}`;
  const folded = (s.consignee_text ?? "").split(/\s+/).filter(Boolean).join(" ").toUpperCase().toLowerCase();
  return folded || null;
}

/** A shipment's merge currency (the backend's `_merge_key`): its lines' one currency, else the header's. */
export function mergeCurrency(lines: readonly Pick<ShipmentLine, "value_currency">[] | undefined, header: string | null | undefined): string | null {
  const currencies = new Set((lines ?? []).map((l) => l.value_currency).filter(Boolean));
  return currencies.size === 1 ? [...currencies][0]! : (header ?? null);
}

/** The backend's `MAX_MERGE_SOURCES` and the shortest reason it accepts (after trimming). */
export const MAX_MERGE_SOURCES = 10;
export const MIN_MERGE_REASON = 3;

const currencyOf = (s: Mergeable) => (s.currency !== undefined ? s.currency : (s.value_currency ?? null));

/** The backend's `merge_source_ok`: still open and in planning. */
export const mergeSourceOk = (s: Pick<Mergeable, "status" | "tracks">) => !terminal(s) && MERGE_SOURCE_OPS.has(s.tracks.ops.state);

/**
 * The backend's `incompatible_fields`. Every field but currency is compared between the target and each source;
 * currency is compared across all of them together (one merged shipment carries one currency, so two sources in
 * different currencies clash even when the target has no value yet). A field either side doesn't know is skipped.
 */
export function mergeIncompatibleFields(into: Mergeable, from: readonly Mergeable[]): MergeField[] {
  const found = new Set<MergeField>();
  const key = (name: Exclude<MergeField, "currency">, s: Mergeable) =>
    name === "customer" ? s.customer_id : name === "consignee" ? consigneeLabel(s) : name === "trade_direction" ? s.trade_direction : name === "incoterm" ? s.incoterm : s.entity_id;
  for (const src of from) {
    for (const name of MERGE_FIELDS) {
      if (name === "currency") continue;
      const a = key(name, into);
      const b = key(name, src);
      if (a !== undefined && b !== undefined && a !== b) found.add(name);
    }
  }
  const currencies = new Set([into, ...from].map(currencyOf).filter((c): c is string => !!c));
  if (currencies.size > 1) found.add("currency");
  return MERGE_FIELDS.filter((f) => found.has(f));
}

const FIELD_WORDS: Record<MergeField, string> = { customer: "customer", consignee: "consignee", trade_direction: "trade direction", currency: "currency", incoterm: "Incoterm", entity: "legal entity" };

/**
 * Merge guards, the backend's rules (`ShipmentCoordinator.merge`, `split_merge`): the target is open and still
 * re-plannable (planning, booked or cargo ready); every source is open and in planning; customer, consignee,
 * trade direction, currency, Incoterm and legal entity agree. Route and mode are not compared. What only the
 * server can see (documents issued on the target, bookings, containers, documents, open tasks or licence
 * drawdowns on a source) is left to its 409.
 */
export function validateMerge(into: Mergeable, from: readonly Mergeable[], req: Pick<ShipmentMergeRequest, "reason">): Issue[] {
  const issues: Issue[] = [];
  const at = "from_shipment_ids";
  if (!from.length) issues.push({ field: at, code: "nothing", message: "Choose a shipment to merge in." });
  // What the request schema refuses with a 422: a reason of 3 to 500 characters, at most 10 sources, each once.
  const reason = (req.reason ?? "").trim();
  if (!reason) issues.push({ field: "reason", code: "reason_required", message: "Give a reason for merging." });
  else if (reason.length < MIN_MERGE_REASON) issues.push({ field: "reason", code: "reason_short", message: `Give a reason of at least ${MIN_MERGE_REASON} characters.` });
  if (from.length > MAX_MERGE_SOURCES) issues.push({ field: at, code: "too_many", message: `Merge at most ${MAX_MERGE_SOURCES} shipments at a time.` });
  if (new Set(from.map((s) => s.id)).size !== from.length) issues.push({ field: at, code: "duplicate", message: "List each shipment once." });
  if (terminal(into)) issues.push({ field: at, code: "closed", message: `${into.ref} is closed or cancelled, so it can't be split or merged.`, params: { ref: into.ref, role: "target" } });
  else if (!MERGE_TARGET_OPS.has(into.tracks.ops.state)) issues.push({ field: at, code: "too_late", message: `${into.ref} is past cargo ready, so it can't be split or merged any more.`, params: { ref: into.ref, role: "target" } });
  for (const s of from) {
    if (s.id === into.id) issues.push({ field: at, code: "same", message: "A shipment can't be merged into itself." });
    else if (!mergeSourceOk(s)) issues.push({ field: at, code: "too_late", message: `${s.ref} is past planning or no longer open, so it can't be merged into another.`, params: { ref: s.ref, role: "source" } });
  }
  const reported = new Set<MergeField>();
  for (const s of from) {
    const fields = mergeIncompatibleFields(into, [s]);
    fields.forEach((f) => reported.add(f));
    if (fields.length) issues.push({ field: at, code: "different", message: `${s.ref} has a different ${fields.map((f) => FIELD_WORDS[f]).join(", ")}.`, params: { ref: s.ref, fields } });
  }
  const all = mergeIncompatibleFields(into, from);
  if (all.includes("currency") && !reported.has("currency")) issues.push({ field: at, code: "different", message: "The shipments chosen are in different currencies.", params: { fields: ["currency"] } });
  return issues;
}

/* ---------------- duplicate ---------------- */

/** The create body for a duplicate (SHP-22): parties, route and terms copied; dates, tracks and bookings not. */
export function duplicateBody(s: Shipment, opts: { copy_parties?: boolean; copy_route?: boolean; etd?: string | null } = {}) {
  const parties = opts.copy_parties ?? true;
  const route = opts.copy_route ?? true;
  return {
    customer_id: s.customer_id,
    destination_country: s.destination_country,
    origin_country: s.origin_country,
    incoterm: s.incoterm,
    incoterm_place: s.incoterm_place,
    payment_method: s.payment_method,
    payment_terms_days: s.payment_terms_days,
    mode: s.mode,
    is_fcl: s.is_fcl,
    trade_direction: s.trade_direction,
    packing_material: s.packing_material,
    freight_terms: s.freight_terms ?? null,
    insurance_responsibility: s.insurance_responsibility ?? null,
    lc_id: null,
    sales_order_id: null,
    owner_user_id: s.owner_user_id,
    shipper_id: parties ? s.shipper_id : null,
    consignee_id: parties ? s.consignee_id : null,
    consignee_text: parties ? s.consignee_text : null,
    notify_party_id: parties ? s.notify_party_id : null,
    notify_text: parties ? s.notify_text : null,
    forwarder_id: parties ? (s.forwarder_id ?? null) : null,
    cha_id: parties ? (s.cha_id ?? null) : null,
    pol: route ? s.pol : null,
    pod: route ? s.pod : null,
    place_of_receipt: route ? s.place_of_receipt : null,
    place_of_delivery: route ? s.place_of_delivery : null,
    etd: opts.etd ?? null,
    eta: null,
    notes: null,
  };
}

/* ---------------- inland trips ---------------- */

// Mirrors the backend (trip_transition_allowed): forward only, a trip may skip ahead (recorded after the fact),
// and it can be cancelled from any status that isn't final.
export const TRIP_FLOW: Record<InlandTripStatus, readonly InlandTripStatus[]> = {
  planned: ["dispatched", "in_transit", "delivered", "cancelled"],
  dispatched: ["in_transit", "delivered", "cancelled"],
  in_transit: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export function canMoveTrip(from: InlandTripStatus, to: InlandTripStatus): boolean {
  return from === to || TRIP_FLOW[from].includes(to);
}

/**
 * Trip validation. `permitRequired` comes from the country pack (India: an e-way bill for consignments over
 * the threshold); nothing here assumes a country.
 */
export function validateTrip(t: Partial<InlandTripCreate & InlandTrip>, opts: { permitRequired?: boolean; permitLabel?: string; now?: number } = {}): Issue[] {
  const issues: Issue[] = [];
  if (!t.transporter_party_id && !t.transporter_name?.trim()) issues.push({ field: "transporter_name", code: "required", message: "Choose or name the transporter." });
  if (!t.from_place?.trim()) issues.push({ field: "from_place", code: "required", message: "Where does the trip start?" });
  if (!t.to_place?.trim()) issues.push({ field: "to_place", code: "required", message: "Where does the trip end?" });
  if (t.vehicle_number && !/^[A-Z0-9][A-Z0-9 -]{2,14}$/i.test(t.vehicle_number.trim())) issues.push({ field: "vehicle_number", code: "format", message: "Check the vehicle number." });
  if (t.to_postal_code?.trim() && !/^[A-Za-z0-9 -]{1,16}$/.test(t.to_postal_code.trim())) issues.push({ field: "to_postal_code", code: "to_postal_code_format", message: "Use letters, digits, spaces or hyphens (up to 16)." });
  if (t.to_region?.trim() && !/^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(t.to_region.trim().toUpperCase())) issues.push({ field: "to_region", code: "to_region_format", message: "Use the country and region code, like IN-GJ." });
  if (t.distance_km != null && !(Number.isInteger(t.distance_km) && t.distance_km >= 0 && t.distance_km <= 10_000)) issues.push({ field: "distance_km", code: "distance_range", message: "Distance is a whole number of km from 0 to 10000." });
  const moving = t.status && t.status !== "planned" && t.status !== "cancelled";
  if (opts.permitRequired && moving && !t.transport_permit_no?.trim()) {
    issues.push({ field: "transport_permit_no", code: "permit_required", message: `${opts.permitLabel ?? "The transport permit"} is needed before the truck leaves.` });
  }
  if (t.transport_permit_valid_until && t.planned_departure_at && Date.parse(t.transport_permit_valid_until) < Date.parse(t.planned_departure_at)) {
    issues.push({ field: "transport_permit_valid_until", code: "expires_before", message: "The permit expires before the planned departure." });
  }
  if (t.departed_at && t.arrived_at && Date.parse(t.arrived_at) < Date.parse(t.departed_at)) issues.push({ field: "arrived_at", code: "order", message: "Arrival is before departure." });
  return issues;
}

/* ---------------- share links ---------------- */

export const SHARE_MAX_DAYS = 90;
export const SHARE_DEFAULT_DAYS = 14;

export function validateShareLink(req: ShareLinkCreate, now: number = Date.now()): Issue[] {
  const issues: Issue[] = [];
  const exp = Date.parse(req.expires_at);
  if (Number.isNaN(exp)) issues.push({ field: "expires_at", code: "required", message: "Choose when the link expires." });
  else if (exp <= now) issues.push({ field: "expires_at", code: "past", message: "Pick an expiry in the future." });
  else if (exp - now > SHARE_MAX_DAYS * 86_400_000) issues.push({ field: "expires_at", code: "too_long", message: `A link can last at most ${SHARE_MAX_DAYS} days.` });
  if (req.scope === "document_set" && !req.document_ids?.length) issues.push({ field: "document_ids", code: "nothing", message: "Choose the documents to share." });
  return issues;
}

export function shareLinkActive(l: { revoked_at: string | null; expires_at: string }, now: number = Date.now()): boolean {
  return !l.revoked_at && Date.parse(l.expires_at) > now;
}
