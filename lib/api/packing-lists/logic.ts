/**
 * The packing-list builder (SHP-11, backend ADR 0092; port of `app/services/shipments/packing.py` and the
 * `PackageRowWrite` / `PackingListWrite` validators). A packing list is a set of package ranges ("packages 1–40
 * of cargo line 1, 25 kg bags, batch B7, in container MSCU…"). From them come per-row and grand totals (kg, m³;
 * null where a row lacks the value) and the checks that keep it consistent with the cargo lines and the
 * container contents. Blocking checks stop finalize. Exact decimals; pure, no I/O.
 */
import { abs, add, cmp, dec, div, sub, decOrNull, fixed, gte, isDecimalString, lt, mul, plain, quantize, sumOrNull, type Dec } from "@/lib/api/shipment-ops/decimal";
import { convert, IncompatibleUnitsError, isLengthUnit, isMassUnit, normalizeUnit, unitInfo } from "@/lib/api/shipment-ops/units";
import type { ShipmentLine } from "@/lib/api/containers/types";
import type { PackageRow, PackageRowWrite, PackingCheck, PackingCheckCode, PackingList, PackingListWrite, PackingSuggestion, PackingTotals } from "./types";

/** Weights agree when equal to the gram, volumes to the litre. */
export const WEIGHT_TOLERANCE = "0.001";
const PLACES = 4;

export const BLOCKING_CHECKS: ReadonlySet<PackingCheckCode> = new Set([
  "no_packages",
  "gross_total_below_net",
  "line_packages_mismatch",
  "line_weight_mismatch",
  "container_contents_mismatch",
  "package_unallocated",
]);

export const VOLUME_UNITS_ALLOWED = ["MTQ", "LTR", "FTQ"] as const;

const q = (d: Dec) => quantize(d, PLACES);
const str = (d: Dec | null) => (d ? fixed(d, PLACES) : null);
const blank = (v: unknown) => v === null || v === undefined || v === "";

function num(v: string | number | null | undefined): Dec | null {
  if (blank(v)) return null;
  return decOrNull(v as string | number);
}

export function rowCount(r: Pick<PackageRowWrite, "package_from" | "package_to">): number {
  return r.package_to - r.package_from + 1;
}

/* ------------------------------------------------------------------ row totals */

export interface RowTotals {
  count: number;
  quantity: string | null;
  netKg: string | null;
  grossKg: string | null;
  volumeM3: string | null;
}

function kg(v: Dec | null, unit: string | null | undefined): Dec | null {
  if (!v || !unit) return null;
  return convert(v, unit, "KGM");
}

export function rowTotals(r: PackageRowWrite): RowTotals {
  const n = dec(rowCount(r));
  const qpp = num(r.quantity_per_package);
  const net = kg(num(r.net_weight_per_package), r.weight_unit);
  const gross = kg(num(r.gross_weight_per_package), r.weight_unit);
  let volume: Dec | null = null;
  const [l, w, h] = [num(r.length), num(r.width), num(r.height)];
  if (l && w && h && r.dimension_unit) {
    volume = mul(mul(convert(l, r.dimension_unit, "MTR"), convert(w, r.dimension_unit, "MTR")), convert(h, r.dimension_unit, "MTR"));
  } else {
    const vpp = num(r.volume_per_package);
    if (vpp && r.volume_unit) volume = convert(vpp, r.volume_unit, "MTQ");
  }
  return {
    count: rowCount(r),
    quantity: qpp ? str(q(mul(qpp, n))) : null,
    netKg: net ? str(q(mul(net, n))) : null,
    grossKg: gross ? str(q(mul(gross, n))) : null,
    volumeM3: volume ? str(q(mul(volume, n))) : null,
  };
}

export function packingTotals(rows: readonly RowTotals[]): PackingTotals {
  const s = (k: "netKg" | "grossKg" | "volumeM3") => {
    const total = sumOrNull(rows.map((r) => r[k]));
    return total ? fixed(q(total), PLACES) : null;
  };
  return { packages: rows.reduce((n, r) => n + r.count, 0), net_weight_kg: s("netKg"), gross_weight_kg: s("grossKg"), volume_m3: s("volumeM3") };
}

/* ------------------------------------------------------------------ checks */

export interface ContentFacts {
  container_id: string;
  shipment_line_id: string;
  packages_count: number;
}

export interface Overrides {
  net_kg?: string | null;
  gross_kg?: string | null;
  volume_m3?: string | null;
}

export interface Assessment {
  rows: RowTotals[];
  computed: PackingTotals;
  declared: PackingTotals;
  checks: PackingCheck[];
  canFinalize: boolean;
}

function differs(a: Dec, b: Dec): boolean {
  return gte(abs(sub(a, b)), WEIGHT_TOLERANCE);
}

function check(code: PackingCheckCode, message: string, data: Record<string, unknown> = {}): PackingCheck {
  return { code, message, data, blocking: BLOCKING_CHECKS.has(code) };
}

function span(a: number, b: number): string {
  return a === b ? String(a) : `${a}-${b}`;
}

/**
 * Totals and checks of a packing list against the shipment's lines and container contents (backend `assess`).
 * Messages are the backend's English copy; screens show them through the catalogue by `code` + `data`.
 */
export function assessPacking(rows: readonly PackageRowWrite[], lines: readonly ShipmentLine[], contents: readonly ContentFacts[], o: Overrides = {}, containerNumbers: Record<string, string | null> = {}): Assessment {
  const perRow = rows.map(rowTotals);
  const computed = packingTotals(perRow);
  const declared: PackingTotals = {
    packages: computed.packages,
    net_weight_kg: !blank(o.net_kg) ? fixed(o.net_kg as string, PLACES) : computed.net_weight_kg,
    gross_weight_kg: !blank(o.gross_kg) ? fixed(o.gross_kg as string, PLACES) : computed.gross_weight_kg,
    volume_m3: !blank(o.volume_m3) ? fixed(o.volume_m3 as string, PLACES) : computed.volume_m3,
  };
  const checks: PackingCheck[] = [];
  if (!rows.length) checks.push(check("no_packages", "The packing list has no packages yet."));
  checks.push(...lineChecks(rows, perRow, lines));
  checks.push(...containerChecks(rows, lines, contents, containerNumbers));
  checks.push(...gapChecks(rows));
  const { gross_weight_kg: gross, net_weight_kg: net } = declared;
  if (gross != null && net != null && lt(gross, net)) {
    checks.push(check("gross_total_below_net", "The gross total can't be below the net total."));
  }
  checks.push(...overrideChecks(computed, o));
  return { rows: perRow, computed, declared, checks, canFinalize: !checks.some((c) => c.blocking) };
}

function lineChecks(rows: readonly PackageRowWrite[], perRow: readonly RowTotals[], lines: readonly ShipmentLine[]): PackingCheck[] {
  const out: PackingCheck[] = [];
  for (const line of [...lines].sort((a, b) => a.line_no - b.line_no)) {
    const items = rows.map((r, i) => [r, perRow[i]] as const).filter(([r]) => r.shipment_line_id === line.id);
    if (rows.length && !items.length) {
      out.push(check("line_packages_mismatch", `Cargo line ${line.line_no} has no packages on the packing list.`, { line_no: line.line_no, expected: line.packages_count, packed: 0 }));
      continue;
    }
    if (!items.length) continue;
    const packed = items.reduce((n, [, t]) => n + t.count, 0);
    if (line.packages_count !== null && packed !== line.packages_count) {
      out.push(check("line_packages_mismatch", `Cargo line ${line.line_no}: ${packed} packages on the packing list, ${line.packages_count} on the line.`, { line_no: line.line_no, expected: line.packages_count, packed }));
    }
    for (const [label, key, value] of [
      ["net", "netKg", line.net_weight],
      ["gross", "grossKg", line.gross_weight],
    ] as const) {
      const lineKg = kg(num(value), line.weight_unit);
      const rowKg = sumOrNull(items.map(([, t]) => t[key]));
      if (lineKg && rowKg && differs(lineKg, rowKg)) {
        out.push(
          check("line_weight_mismatch", `Cargo line ${line.line_no}: ${label} weight ${plain(rowKg)} kg on the packing list, ${plain(q(lineKg))} kg on the line.`, {
            line_no: line.line_no,
            weight: label,
            expected_kg: fixed(q(lineKg), PLACES),
            packed_kg: fixed(rowKg, PLACES),
          }),
        );
      }
    }
    const quantity = lineQuantity(line, items.map(([r]) => r));
    if (quantity && cmp(quantity, line.quantity) !== 0) {
      out.push(
        check("line_quantity_differs", `Cargo line ${line.line_no}: ${plain(quantity)} ${line.quantity_unit} packed, ${plain(line.quantity)} ${line.quantity_unit} on the line.`, {
          line_no: line.line_no,
          expected: line.quantity,
          packed: fixed(quantity, PLACES),
          unit: line.quantity_unit,
        }),
      );
    }
  }
  return out;
}

/** The rows' total quantity in the line's unit when every row states one we can convert. */
function lineQuantity(line: ShipmentLine, rows: readonly PackageRowWrite[]): Dec | null {
  let total: Dec = dec(0);
  for (const r of rows) {
    const qpp = num(r.quantity_per_package);
    if (!qpp || !r.quantity_unit) return null;
    let each: Dec;
    try {
      if (r.quantity_unit === line.quantity_unit) each = qpp;
      else if (unitInfo(r.quantity_unit) && unitInfo(line.quantity_unit)) each = convert(qpp, r.quantity_unit, line.quantity_unit);
      else throw new IncompatibleUnitsError(r.quantity_unit, line.quantity_unit);
    } catch {
      return null;
    }
    total = add(total, mul(each, rowCount(r)));
  }
  return q(total);
}

function containerChecks(rows: readonly PackageRowWrite[], lines: readonly ShipmentLine[], contents: readonly ContentFacts[], numbers: Record<string, string | null>): PackingCheck[] {
  if (!contents.length) return [];
  const lineNo = new Map(lines.map((l) => [l.id, l.line_no]));
  const out: PackingCheck[] = [];
  const unallocated = [...new Set(rows.filter((r) => !r.container_id).map((r) => r.package_from))].sort((a, b) => a - b);
  if (unallocated.length) {
    out.push(check("package_unallocated", `${unallocated.length} package ranges aren't in a container.`, { package_from: unallocated.slice(0, 20) }));
  }
  const key = (c: string, l: string) => `${c}|${l}`;
  const packed = new Map<string, number>();
  for (const r of rows) if (r.container_id) packed.set(key(r.container_id, r.shipment_line_id), (packed.get(key(r.container_id, r.shipment_line_id)) ?? 0) + rowCount(r));
  const stuffed = new Map<string, number>();
  for (const c of contents) stuffed.set(key(c.container_id, c.shipment_line_id), (stuffed.get(key(c.container_id, c.shipment_line_id)) ?? 0) + c.packages_count);
  const keys = [...new Set([...packed.keys(), ...stuffed.keys()])].sort((a, b) => {
    const [ca, la] = a.split("|");
    const [cb, lb] = b.split("|");
    return ca === cb ? (lineNo.get(la) ?? 0) - (lineNo.get(lb) ?? 0) : ca.localeCompare(cb);
  });
  for (const k of keys) {
    const p = packed.get(k) ?? 0;
    const s = stuffed.get(k) ?? 0;
    if (p === s) continue;
    const [container, line] = k.split("|");
    const label = numbers[container] ?? "an unnumbered container";
    out.push(
      check("container_contents_mismatch", `Container ${label}, cargo line ${lineNo.get(line) ?? "?"}: ${p} packages on the packing list, ${s} allocated to the container.`, {
        container_id: container,
        line_no: lineNo.get(line) ?? null,
        packed: p,
        stuffed: s,
      }),
    );
  }
  return out;
}

/** Missing package numbers ("1-3", "41"), the backend's `_gaps`. */
export function packageGaps(rows: readonly Pick<PackageRowWrite, "package_from" | "package_to">[]): string[] {
  const ranges = rows.map((r) => [r.package_from, r.package_to] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (!ranges.length) return [];
  const missing: string[] = [];
  if (ranges[0][0] > 1) missing.push(span(1, ranges[0][0] - 1));
  for (let i = 1; i < ranges.length; i++) {
    const prevTo = ranges[i - 1][1];
    const nextFrom = ranges[i][0];
    if (nextFrom > prevTo + 1) missing.push(span(prevTo + 1, nextFrom - 1));
  }
  return missing;
}

function gapChecks(rows: readonly PackageRowWrite[]): PackingCheck[] {
  const missing = packageGaps(rows);
  if (!missing.length) return [];
  return [check("package_number_gap", `Package numbers ${missing.slice(0, 5).join(", ")} are missing.`, { missing: missing.slice(0, 20) })];
}

function overrideChecks(computed: PackingTotals, o: Overrides): PackingCheck[] {
  const out: PackingCheck[] = [];
  for (const [label, given, calc] of [
    ["net weight (kg)", o.net_kg, computed.net_weight_kg],
    ["gross weight (kg)", o.gross_kg, computed.gross_weight_kg],
    ["volume (m³)", o.volume_m3, computed.volume_m3],
  ] as const) {
    if (blank(given)) continue;
    const g = dec(given as string);
    if (calc !== null && !differs(g, dec(calc))) continue;
    out.push(
      check("total_overridden", `The declared ${label} is ${plain(g)}; the packages add up to ${calc !== null ? plain(calc) : "-"}.`, {
        total: label,
        declared: fixed(g, PLACES),
        computed: calc,
      }),
    );
  }
  return out;
}

/* ------------------------------------------------------------------ validation (422 on the server) */

export type RowIssue =
  | "range_reversed"
  | "package_number_range"
  | "quantity_needs_unit"
  | "weight_needs_unit"
  | "weight_unit_not_mass"
  | "gross_below_net"
  | "dimensions_incomplete"
  | "dimension_unit_not_length"
  | "dimensions_and_volume"
  | "volume_needs_unit"
  | "volume_unit_invalid"
  | "not_a_number"
  | "line_required";

/** The `PackageRowWrite` validator, field by field (a grid cell shows its own error). */
export function validateRow(r: Partial<PackageRowWrite>): Partial<Record<keyof PackageRowWrite | "_", RowIssue>> {
  const e: Partial<Record<keyof PackageRowWrite | "_", RowIssue>> = {};
  if (!r.shipment_line_id) e.shipment_line_id = "line_required";
  const from = r.package_from;
  const to = r.package_to;
  if (!Number.isInteger(from) || (from as number) < 1 || (from as number) > 10_000_000) e.package_from = "package_number_range";
  if (!Number.isInteger(to) || (to as number) < 1 || (to as number) > 10_000_000) e.package_to = "package_number_range";
  if (!e.package_from && !e.package_to && (to as number) < (from as number)) e.package_to = "range_reversed";
  const numeric: (keyof PackageRowWrite)[] = ["quantity_per_package", "net_weight_per_package", "gross_weight_per_package", "length", "width", "height", "volume_per_package"];
  for (const k of numeric) {
    const v = r[k];
    if (!blank(v) && (!isDecimalString(String(v)) || lt(String(v), "0"))) e[k] = "not_a_number";
  }
  if (blank(r.quantity_per_package) !== blank(r.quantity_unit)) e[blank(r.quantity_unit) ? "quantity_unit" : "quantity_per_package"] = "quantity_needs_unit";
  const hasWeight = !blank(r.net_weight_per_package) || !blank(r.gross_weight_per_package);
  if (hasWeight && blank(r.weight_unit)) e.weight_unit = "weight_needs_unit";
  if (!blank(r.weight_unit) && !(MASS.has(r.weight_unit!) && isMassUnit(r.weight_unit))) e.weight_unit = "weight_unit_not_mass";
  if (!e.net_weight_per_package && !e.gross_weight_per_package && !blank(r.net_weight_per_package) && !blank(r.gross_weight_per_package) && lt(String(r.gross_weight_per_package), String(r.net_weight_per_package))) {
    e.gross_weight_per_package = "gross_below_net";
  }
  const dims = [r.length, r.width, r.height];
  if (dims.some((d) => !blank(d))) {
    if (dims.some(blank) || blank(r.dimension_unit)) e.length = "dimensions_incomplete";
    else if (!(LENGTH.has(r.dimension_unit!) && isLengthUnit(r.dimension_unit))) e.dimension_unit = "dimension_unit_not_length";
    if (!blank(r.volume_per_package)) e.volume_per_package = "dimensions_and_volume";
  }
  if (blank(r.volume_per_package) !== blank(r.volume_unit)) e[blank(r.volume_unit) ? "volume_unit" : "volume_per_package"] ??= "volume_needs_unit";
  if (!blank(r.volume_unit) && !VOLUME.has(r.volume_unit!)) e.volume_unit = "volume_unit_invalid";
  return e;
}

const MASS = new Set(["KGM", "GRM", "TNE", "LBR"]);
const LENGTH = new Set(["MTR", "CMT", "MMT", "INH", "FOT"]);
const VOLUME = new Set<string>(VOLUME_UNITS_ALLOWED);

export type ListIssue = { code: "override_reason_required" } | { code: "gross_total_below_net" } | { code: "ranges_overlap"; a: string; b: string } | { code: "too_many_rows" };

/** The `PackingListWrite` validator. */
export function validatePackingList(w: Pick<PackingListWrite, "packages" | "total_net_weight_kg" | "total_gross_weight_kg" | "total_volume_m3" | "override_reason">): ListIssue[] {
  const out: ListIssue[] = [];
  if (w.packages.length > 2000) out.push({ code: "too_many_rows" });
  const overrides = [w.total_net_weight_kg, w.total_gross_weight_kg, w.total_volume_m3];
  if (overrides.some((o) => !blank(o)) && blank(w.override_reason)) out.push({ code: "override_reason_required" });
  if (!blank(w.total_net_weight_kg) && !blank(w.total_gross_weight_kg) && lt(String(w.total_gross_weight_kg), String(w.total_net_weight_kg))) out.push({ code: "gross_total_below_net" });
  const overlap = overlappingRanges(w.packages);
  if (overlap) out.push({ code: "ranges_overlap", a: overlap[0], b: overlap[1] });
  return out;
}

/** The first two ranges that share a package number ("1-40", "35-60"), or null. */
export function overlappingRanges(rows: readonly Pick<PackageRowWrite, "package_from" | "package_to">[]): [string, string] | null {
  const ranges = rows.map((r) => [r.package_from, r.package_to] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (let i = 1; i < ranges.length; i++) {
    const [aFrom, aTo] = ranges[i - 1];
    const [bFrom, bTo] = ranges[i];
    if (bFrom <= aTo) return [span(aFrom, aTo), span(bFrom, bTo)];
  }
  return null;
}

/* ------------------------------------------------------------------ editing helpers */

/** The next free package number after every range (1 for an empty list). */
export function nextPackageNumber(rows: readonly Pick<PackageRowWrite, "package_to">[]): number {
  return rows.reduce((m, r) => Math.max(m, r.package_to), 0) + 1;
}

/**
 * Rows for a product-packing suggestion (`suggestions[]` on GET): full packages as one range and, when the last
 * package holds less, a second range of one. Numbers continue after `start - 1`.
 */
export function rowsFromSuggestion(s: PackingSuggestion, start: number, containerId: string | null = null): PackageRowWrite[] {
  const perPackage = s.full_packages > 0 ? plain(quantize(divExact(s.quantity, s.packages, s.last_package_quantity), PLACES)) : null;
  const common = {
    shipment_line_id: s.shipment_line_id,
    product_packing_id: s.product_packing_id,
    package_type: s.package_type,
    quantity_unit: s.quantity_unit,
    container_id: containerId,
  };
  const out: PackageRowWrite[] = [];
  if (s.full_packages > 0) out.push({ ...common, package_from: start, package_to: start + s.full_packages - 1, quantity_per_package: perPackage });
  if (s.last_package_quantity && s.packages > s.full_packages) {
    const n = start + s.full_packages;
    out.push({ ...common, package_from: n, package_to: n, quantity_per_package: s.last_package_quantity });
  }
  if (!s.weight_unit || s.packages <= 0 || cmp(s.quantity, 0) <= 0) return out;
  // The catalogue reports totals. Net scales with contents, but each bag (even a partial one)
  // carries the same tare. Do not infer either component when only gross is known.
  const tare = s.gross_weight != null && s.net_weight != null
    ? div(sub(s.gross_weight, s.net_weight), s.packages, PLACES)
    : null;
  return out.map((row) => {
    const net = s.net_weight != null && row.quantity_per_package != null
      ? div(mul(s.net_weight, row.quantity_per_package), s.quantity, PLACES)
      : null;
    const gross = net && tare ? plain(add(net, tare))
      : s.gross_weight != null && (s.full_packages === s.packages || s.packages === 1)
        ? plain(div(s.gross_weight, s.packages, PLACES)) : null;
    return { ...row, net_weight_per_package: net ? plain(net) : null, gross_weight_per_package: gross, weight_unit: net || gross ? s.weight_unit : null };
  });
}

/** Quantity per full package: (total − last) ÷ full packages, or total ÷ packages when they're all full. */
function divExact(quantity: string, packages: number, last: string | null): Dec {
  const full = last ? packages - 1 : packages;
  const rest = last ? sub(quantity, last) : dec(quantity);
  // exact to 8 places is plenty for per-package quantities
  const scaled = (rest.u * BigInt(10 ** 8)) / BigInt(full);
  return { u: scaled, s: rest.s + 8 };
}

/** Split a range at `at` (the first number of the second part). */
export function splitRow(r: PackageRowWrite, at: number): [PackageRowWrite, PackageRowWrite] | null {
  if (at <= r.package_from || at > r.package_to) return null;
  return [
    { ...r, package_to: at - 1 },
    { ...r, package_from: at },
  ];
}

/** Renumber ranges in their current order so they run 1…n without gaps. */
export function renumber(rows: readonly PackageRowWrite[]): PackageRowWrite[] {
  let next = 1;
  return rows.map((r) => {
    const n = rowCount(r);
    const out = { ...r, package_from: next, package_to: next + n - 1 };
    next += n;
    return out;
  });
}

/** Per-package figures from a total for the row (e.g. a scale ticket): 1000 kg over 40 bags → "25". */
export function perPackage(total: string, count: number): string | null {
  if (!isDecimalString(total) || count <= 0) return null;
  const x = dec(total);
  return plain(quantize({ u: (x.u * BigInt(10 ** 8)) / BigInt(count), s: x.s + 8 }, PLACES));
}

/* ------------------------------------------------------------------ mappers */

/** GET → PUT: the rows as the API accepts them (read-only columns dropped). */
export function toWriteRow(r: PackageRow): PackageRowWrite {
  return {
    shipment_line_id: r.shipment_line_id,
    container_id: r.container_id,
    package_from: r.package_from,
    package_to: r.package_to,
    package_type: r.package_type,
    marks: r.marks,
    batch: r.batch,
    pallet_no: r.pallet_no,
    quantity_per_package: r.quantity_per_package,
    quantity_unit: r.quantity_unit,
    net_weight_per_package: r.net_weight_per_package,
    gross_weight_per_package: r.gross_weight_per_package,
    weight_unit: r.weight_unit,
    length: r.length,
    width: r.width,
    height: r.height,
    dimension_unit: r.dimension_unit,
    volume_per_package: r.volume_per_package,
    volume_unit: r.volume_unit,
    product_packing_id: r.product_packing_id ?? null,
  };
}

export function toWrite(pl: PackingList, overrides: Partial<PackingListWrite> = {}): PackingListWrite {
  return {
    packages: pl.packages.map(toWriteRow),
    shipping_marks: pl.shipping_marks,
    notes: pl.notes,
    total_net_weight_kg: pl.total_net_weight_kg,
    total_gross_weight_kg: pl.total_gross_weight_kg,
    total_volume_m3: pl.total_volume_m3,
    override_reason: pl.override_reason,
    ...overrides,
  };
}

/** A row as the API echoes it, with its derived totals (for the mock and for optimistic updates). */
export function toReadRow(r: PackageRowWrite, i: number, id: string, lines: readonly ShipmentLine[], containerNumbers: Record<string, string | null>): PackageRow {
  const t = rowTotals(r);
  const line = lines.find((l) => l.id === r.shipment_line_id);
  const s = (v: string | number | null | undefined) => (blank(v) ? null : String(v));
  return {
    id,
    seq: i + 1,
    shipment_line_id: r.shipment_line_id,
    line_no: line?.line_no ?? null,
    line_description: line?.description ?? null,
    container_id: r.container_id ?? null,
    container_number: r.container_id ? (containerNumbers[r.container_id] ?? null) : null,
    package_from: r.package_from,
    package_to: r.package_to,
    package_count: t.count,
    package_type: r.package_type ?? null,
    marks: r.marks ?? null,
    batch: r.batch ?? null,
    pallet_no: r.pallet_no ?? null,
    quantity_per_package: s(r.quantity_per_package),
    quantity_unit: r.quantity_unit ?? null,
    total_quantity: t.quantity,
    net_weight_per_package: s(r.net_weight_per_package),
    gross_weight_per_package: s(r.gross_weight_per_package),
    weight_unit: r.weight_unit ? normalizeUnit(r.weight_unit) : null,
    net_weight_kg: t.netKg,
    gross_weight_kg: t.grossKg,
    length: s(r.length),
    width: s(r.width),
    height: s(r.height),
    dimension_unit: r.dimension_unit ?? null,
    volume_per_package: s(r.volume_per_package),
    volume_unit: r.volume_unit ?? null,
    volume_m3: t.volumeM3,
    product_packing_id: r.product_packing_id ?? null,
  };
}

/** Summary for the containers tab's packing card. */
export function packingSummary(pl: PackingList | null | undefined): { state: "none" | "draft" | "final"; packages: number; grossKg: string | null; blocking: number; warnings: number } {
  if (!pl || !pl.exists) return { state: "none", packages: 0, grossKg: null, blocking: 0, warnings: 0 };
  return {
    state: pl.status,
    packages: pl.declared.packages,
    grossKg: pl.declared.gross_weight_kg,
    blocking: pl.checks.filter((c) => c.blocking).length,
    warnings: pl.checks.filter((c) => !c.blocking).length,
  };
}

/** True when the totals the person declared differ from the computed ones (needs an override reason). */
export function hasOverride(w: Pick<PackingListWrite, "total_net_weight_kg" | "total_gross_weight_kg" | "total_volume_m3">): boolean {
  return [w.total_net_weight_kg, w.total_gross_weight_kg, w.total_volume_m3].some((v) => !blank(v));
}

