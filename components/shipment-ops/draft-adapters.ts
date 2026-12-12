// Put the fields of an AI draft (backend kinds `shipment_booking` and `packing_list`) into the booking drawer and the
// packing list editor. Form state only: nothing is saved here. The caller has already dropped paths the person filled.
import type { DraftField } from "@/lib/api/ai-drafts";
import { isFilledValue, sameValue, type OutcomeNormaliser } from "@/lib/api/ai-drafts/form-drafts";
import { lookupPath } from "@/lib/api/ai-drafts/paths";
import type { BookingCreate } from "@/lib/api/bookings";
import type { PackageRowWrite } from "@/lib/api/packing-lists";

/* ------------------------------------------------------------------ booking */

const BOOKING_TEXT = ["booking_number", "booking_request_ref", "vessel_name", "voyage_no", "service_code", "empty_pickup_depot"] as const;
/** The date-times the drawer's inputs take: UTC ISO strings, shown in the port's zone by the input. Never re-parsed here. */
export const BOOKING_DATES = ["etd", "eta", "si_cutoff", "vgm_cutoff", "doc_cutoff", "cy_cutoff", "dg_cutoff"] as const;
const BOOKING_DAYS = ["free_days_origin", "free_days_destination"] as const;
/** Every path the booking draft may fill. `carrier_id` and `forwarder_id` are the person's (or the current booking's) and are never applied. */
export const BOOKING_DRAFT_PATHS = [...BOOKING_TEXT, "vessel_imo", ...BOOKING_DATES, ...BOOKING_DAYS, "carrier_id", "forwarder_id"] as const;

type BookingValues = Partial<BookingCreate>;

/** Every filled drafted value of the form, in the create-body shape. */
export function bookingDraftCurrent(v: BookingValues): Record<string, unknown> {
  const all = v as Record<string, unknown>;
  return Object.fromEntries(BOOKING_DRAFT_PATHS.filter((k) => isFilledValue(all[k])).map((k) => [k, all[k]]));
}

/** What a booking draft puts in the drawer: a patch of values and the fields it used. */
export function applyBookingDraft(fields: readonly DraftField[]): { patch: BookingValues; applied: DraftField[] } {
  const patch: Record<string, unknown> = {};
  const applied: DraftField[] = [];
  for (const f of fields) {
    const value = f.value.trim();
    if (!value) continue;
    if ((BOOKING_TEXT as readonly string[]).includes(f.path)) patch[f.path] = value;
    else if (f.path === "vessel_imo") patch.vessel_imo = value.replace(/^IMO\s*/i, "").replace(/\s+/g, "");
    else if ((BOOKING_DATES as readonly string[]).includes(f.path)) {
      if (Number.isNaN(Date.parse(value))) continue;
      patch[f.path] = value;
    } else if ((BOOKING_DAYS as readonly string[]).includes(f.path)) {
      const n = Number(value);
      // A count past the drawer's limit is applied as it is: the form's own check shows the error.
      if (!Number.isInteger(n) || n < 0) continue;
      patch[f.path] = n;
    } else continue;
    applied.push(f);
  }
  return { patch: patch as BookingValues, applied };
}

/** Date-times compare as instants: the saved value may spell the same UTC instant another way. */
export const bookingOutcomeNormaliser: OutcomeNormaliser = (path, drafted, saved) => {
  if (!(BOOKING_DATES as readonly string[]).includes(path)) return null;
  const was = lookupPath(saved, path);
  return typeof was === "string" && Date.parse(was) === Date.parse(drafted);
};

/** The drafted booking fields still showing in the drawer: an applied field the person has changed no longer says "Suggested by AI". */
export function stillSuggestedBooking(applied: readonly DraftField[], v: BookingValues): DraftField[] {
  const now = v as Record<string, unknown>;
  return applied.filter((f) => {
    const cur = now[f.path];
    if ((BOOKING_DATES as readonly string[]).includes(f.path)) return typeof cur === "string" && Date.parse(cur) === Date.parse(f.value);
    return sameValue(f.path === "vessel_imo" ? f.value.replace(/^IMO\s*/i, "").replace(/\s+/g, "") : f.value, cur);
  });
}

/* ------------------------------------------------------------------ packing list */

const ROW_TEXT = ["package_type", "marks", "batch", "quantity_unit", "weight_unit", "dimension_unit"] as const;
const ROW_NUMBER = ["quantity_per_package", "net_weight_per_package", "gross_weight_per_package", "length", "width", "height"] as const;
const DECIMAL = /^\d+(\.\d+)?$/;
/** The most rows the backend drafts in one go (`MAX_PACKING_ROWS` in app/ai/drafts/kinds.py). */
export const PACKING_DRAFT_ROWS = 33;

/** What the packing editor holds that the draft may fill: only the shipping marks. Rows are only ever added, so they are never sent as `current`. */
export function packingDraftCurrent(shippingMarks: string): Record<string, unknown> {
  return shippingMarks.trim() ? { shipping_marks: shippingMarks.trim() } : {};
}

const rangesOverlap = (a: number, b: number, rows: readonly Pick<PackageRowWrite, "package_from" | "package_to">[]) => rows.some((r) => a <= r.package_to && b >= r.package_from);

/**
 * New rows for a packing draft, after the rows already in the editor. Totals are never taken from the draft (the editor
 * computes them). A shipment line the shipment doesn't have stays empty so the person picks it. A package range that would
 * overlap an earlier row moves to the first free numbers, keeping its length.
 */
export function applyPackingDraft(
  fields: readonly DraftField[],
  existing: readonly PackageRowWrite[],
  lineIds: ReadonlySet<string>,
): { rows: PackageRowWrite[]; shippingMarks: string | null; applied: DraftField[] } {
  const byRow = new Map<number, DraftField[]>();
  const applied: DraftField[] = [];
  let shippingMarks: string | null = null;
  for (const f of fields) {
    const m = /^packages\.(\d+)\.(\w+)$/.exec(f.path);
    if (m) byRow.set(Number(m[1]), [...(byRow.get(Number(m[1])) ?? []), f]);
    else if (f.path === "shipping_marks" && f.value.trim()) {
      shippingMarks = f.value.trim();
      applied.push(f);
    }
  }
  const rows: PackageRowWrite[] = [];
  for (const index of [...byRow.keys()].sort((a, b) => a - b).slice(0, PACKING_DRAFT_ROWS)) {
    const used: DraftField[] = [];
    const row: Record<string, unknown> = { shipment_line_id: "" };
    let from: number | null = null;
    let to: number | null = null;
    for (const f of byRow.get(index)!) {
      const key = f.path.split(".")[2];
      const value = f.value.trim();
      if (!value) continue;
      if (key === "shipment_line_id") {
        // A line the shipment doesn't have is dropped: the picker stays empty.
        if (!lineIds.has(value)) continue;
        row.shipment_line_id = value;
      } else if (key === "package_from" || key === "package_to") {
        if (!/^[1-9]\d*$/.test(value)) continue;
        if (key === "package_from") from = Number(value);
        else to = Number(value);
      } else if ((ROW_TEXT as readonly string[]).includes(key)) row[key] = value;
      else if ((ROW_NUMBER as readonly string[]).includes(key)) {
        if (!DECIMAL.test(value)) continue;
        row[key] = value;
      } else continue;
      used.push(f);
    }
    if (!used.length) continue;
    const all = [...existing, ...rows];
    const next = all.reduce((m, r) => Math.max(m, r.package_to), 0) + 1;
    const start = from ?? (to !== null && to >= next ? to : next);
    const end = to !== null && to >= start ? to : start;
    const length = end - start;
    const free = rangesOverlap(start, end, all) ? next : start;
    row.package_from = free;
    row.package_to = free + length;
    rows.push(row as unknown as PackageRowWrite);
    // A range that moved is reported as the numbers the row now has, so the outcome compares what the person was given.
    applied.push(...used.map((f) => (f.path.endsWith(".package_from") ? { ...f, value: String(row.package_from) } : f.path.endsWith(".package_to") ? { ...f, value: String(row.package_to) } : f)));
  }
  return { rows, shippingMarks, applied };
}

/**
 * Drafted rows compare with the saved row that starts at the same package number (the saved list holds the existing rows
 * first, so the draft's row numbers are not the saved ones). A row the person renumbered counts as changed.
 */
export const packingOutcomeNormaliser: OutcomeNormaliser = (path, drafted, saved, applied) => {
  const m = /^packages\.(\d+)\.(\w+)$/.exec(path);
  if (!m) return null;
  const from = applied[`packages.${m[1]}.package_from`];
  const rows = lookupPath(saved, "packages");
  if (from === undefined || !Array.isArray(rows)) return false;
  const row = rows.find((r) => sameValue((r as Record<string, unknown>).package_from, from));
  return !!row && sameValue(drafted, (row as Record<string, unknown>)[m[2]]);
};
