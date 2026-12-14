/**
 * Containers and cargo allocation (SHP-03e, SHP-09, SHP-10): validation of the container dialog, what each
 * cargo line has left to allocate, the backend's over-allocation rule, per-container load against typical
 * capacity, an allocation planner, and the archive pre-check. Exact decimals throughout. Pure, no I/O.
 */
import { add, cmp, dec, decOrNull, div, fixed, gt, isDecimalString, lt, mul, ratio, sub, sum, ZERO, type Dec } from "@/lib/api/shipment-ops/decimal";
import { convert, isMassUnit, isVolumeUnit, normalizeUnit, toKg } from "@/lib/api/shipment-ops/units";
import { describeContainerType, formatContainerNumber, typicalSpecs, validateContainerNumber, validateContainerType } from "./iso6346";
import type { Container, ContainerContent, ContainerContentCreate, ContainerContentUpdate, ContainerCreate, ContainerCreateInput, ShipmentLine } from "./types";

export * from "./iso6346";

/** Weights allocated to containers may exceed the line by rounding only (backend WEIGHT_SLACK). */
export const WEIGHT_SLACK = "0.001";
export const MAX_SEALS = 10;

/* ------------------------------------------------------------------ container dialog (SHP-09) */

export type ContainerFormErrors = Partial<Record<"container_number" | "size_type" | "seal_numbers" | "tare_weight" | "reefer_temp_c" | "weight_unit" | "cargo_weight", string>>;

export interface ContainerFormResult {
  errors: ContainerFormErrors;
  /** The ISO "remainder 10" warning: the number is valid but discouraged. */
  warnings: ("check_digit_ten" | "duplicate_number" | "reefer_type_mismatch")[];
  /** The check digit the number should have, when it's wrong. */
  expectedCheckDigit: number | null;
}

/**
 * Check the container dialog. `others` are the shipment's other live containers (a number can be on a shipment
 * once: the API answers 409 `container_exists`).
 */
export function validateContainerForm(v: Partial<ContainerCreateInput>, others: readonly Pick<Container, "id" | "container_number">[] = []): ContainerFormResult {
  const errors: ContainerFormErrors = {};
  const warnings: ContainerFormResult["warnings"] = [];
  let expectedCheckDigit: number | null = null;
  if (v.container_number) {
    const check = validateContainerNumber(v.container_number);
    if (!check.ok) {
      errors.container_number = check.code;
      if (check.code === "check_digit") expectedCheckDigit = check.expected ?? null;
    } else {
      if (check.warning) warnings.push(check.warning);
      if (others.some((o) => o.container_number && o.container_number === check.value)) errors.container_number = "container_exists";
    }
  }
  if (v.size_type) {
    const t = validateContainerType(v.size_type);
    if (!t.ok) errors.size_type = t.code;
    else if (v.is_reefer && !t.type.isReefer) warnings.push("reefer_type_mismatch");
  }
  const seals = validateSeals(v.seal_numbers ?? []);
  if (seals) errors.seal_numbers = seals;
  for (const k of ["tare_weight", "cargo_weight"] as const) {
    const w = v[k];
    if (w !== null && w !== undefined && w !== "") {
      if (!isDecimalString(String(w)) || lt(String(w), "0")) errors[k] = "not_a_weight";
      else if (!v.weight_unit) errors.weight_unit = "weight_unit_required";
    }
  }
  if (v.weight_unit && !isMassUnit(v.weight_unit)) errors.weight_unit = "not_a_mass_unit";
  if (v.is_reefer) {
    const t = v.reefer_temp_c;
    if (t === null || t === undefined || t === "") errors.reefer_temp_c = "required";
    else if (!isDecimalString(String(t)) || lt(String(t), "-70") || gt(String(t), "40")) errors.reefer_temp_c = "reefer_range";
  }
  return { errors, warnings, expectedCheckDigit };
}

/** Seals: at most 10, 1–40 characters each, no repeats. Returns the first problem's code. */
export function validateSeals(seals: readonly string[]): string | null {
  if (seals.length > MAX_SEALS) return "too_many_seals";
  const seen = new Set<string>();
  for (const s of seals) {
    const v = s.trim();
    if (!v) return "seal_empty";
    if (v.length > 40) return "seal_too_long";
    if (seen.has(v.toUpperCase())) return "seal_duplicate";
    seen.add(v.toUpperCase());
  }
  return null;
}

/** "HL 4471203, HL 4471204" or pasted lines → clean list. */
export function parseSeals(text: string): string[] {
  return text
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The body for POST /containers: normalised number, ISO type, seals trimmed, empty strings → null. */
export function toContainerCreate(v: Partial<ContainerCreateInput>): ContainerCreate {
  const number = v.container_number ? validateContainerNumber(v.container_number) : null;
  const type = v.size_type ? describeContainerType(v.size_type) : null;
  const blank = (x: unknown) => (x === "" || x === undefined ? null : x);
  return {
    container_number: number?.ok ? number.value : ((blank(v.container_number) as string | null) ?? null),
    size_type: type?.code ?? ((blank(v.size_type) as string | null) ?? null),
    booking_id: v.booking_id ?? null,
    seal_numbers: (v.seal_numbers ?? []).map((s) => s.trim()).filter(Boolean),
    tare_weight: blank(v.tare_weight) as string | null,
    cargo_weight: blank(v.cargo_weight) as string | null,
    weight_unit: v.weight_unit ? normalizeUnit(v.weight_unit) : null,
    is_reefer: v.is_reefer ?? type?.isReefer ?? false,
    reefer_temp_c: v.is_reefer ? (blank(v.reefer_temp_c) as string | null) : null,
  };
}

/* ------------------------------------------------------------------ view model */

export type VgmState = "missing" | "declared" | "submitted";

export interface ContainerView {
  id: string;
  number: string | null;
  /** "HLXU 234011 7" */
  numberLabel: string | null;
  sizeType: string | null;
  typeLabel: string | null;
  teu: string | null;
  seals: string[];
  isReefer: boolean;
  reeferTempC: string | null;
  vgm: VgmState;
  vgmWeight: string | null;
  weightUnit: string | null;
  packages: number;
  load: ContainerLoad;
}

export function vgmState(c: Pick<Container, "vgm_declaration" | "vgm_submitted_at" | "vgm_weight">): VgmState {
  const d = c.vgm_declaration;
  if ((d && d.submitted_at) || c.vgm_submitted_at) return "submitted";
  if (d || c.vgm_weight) return "declared";
  return "missing";
}

export function toContainerView(c: Container): ContainerView {
  const type = describeContainerType(c.size_type);
  const contents = c.contents ?? [];
  return {
    id: c.id,
    number: c.container_number,
    numberLabel: c.container_number ? formatContainerNumber(c.container_number) : null,
    sizeType: type?.code ?? c.size_type,
    typeLabel: type?.description ?? null,
    teu: type?.teu ?? null,
    seals: c.seal_numbers,
    isReefer: c.is_reefer,
    reeferTempC: c.reefer_temp_c,
    vgm: vgmState(c),
    vgmWeight: c.vgm_weight,
    weightUnit: c.weight_unit,
    packages: contents.reduce((n, x) => n + x.packages_count, 0),
    load: containerLoad(c, contents),
  };
}

/** Total TEU of the live containers ("2.25" for one 45 ft). */
export function totalTeu(containers: readonly Pick<Container, "size_type">[]): string {
  return fixed(sum(containers.map((c) => describeContainerType(c.size_type)?.teu ?? "0")), 2).replace(/\.?0+$/, "") || "0";
}

/* ------------------------------------------------------------------ load and utilisation */

export interface ContainerLoad {
  packages: number;
  grossKg: string | null;
  netKg: string | null;
  volumeM3: string | null;
  /** Gross cargo + tare against the typical maximum gross mass (0–1+), null without a figure. */
  loadedKg: string | null;
  maxGrossKg: string | null;
  grossRatio: number | null;
  volumeRatio: number | null;
  /** Cargo + tare above the typical maximum gross mass. */
  overweight: boolean;
}

function sumKg(contents: readonly ContainerContent[], key: "gross_weight" | "net_weight"): Dec | null {
  if (!contents.length) return null;
  let total: Dec = ZERO;
  for (const c of contents) {
    const kg = toKg(c[key], c.weight_unit);
    if (kg === null) return null;
    total = add(total, kg);
  }
  return total;
}

function sumM3(contents: readonly ContainerContent[]): Dec | null {
  if (!contents.length) return null;
  let total: Dec = ZERO;
  for (const c of contents) {
    if (!c.volume || !c.volume_unit || !isVolumeUnit(c.volume_unit)) return null;
    total = add(total, convert(c.volume, c.volume_unit, "MTQ"));
  }
  return total;
}

export function containerLoad(c: Pick<Container, "size_type" | "tare_weight" | "weight_unit">, contents: readonly ContainerContent[]): ContainerLoad {
  const gross = sumKg(contents, "gross_weight");
  const net = sumKg(contents, "net_weight");
  const volume = sumM3(contents);
  const spec = typicalSpecs(c.size_type);
  const tare = toKg(c.tare_weight, c.weight_unit) ?? (spec ? dec(spec.tareKg) : null);
  const loaded = gross && tare ? add(gross, tare) : null;
  return {
    packages: contents.reduce((n, x) => n + x.packages_count, 0),
    grossKg: gross ? fixed(gross, 4) : null,
    netKg: net ? fixed(net, 4) : null,
    volumeM3: volume ? fixed(volume, 4) : null,
    loadedKg: loaded ? fixed(loaded, 4) : null,
    maxGrossKg: spec?.maxGrossKg ?? null,
    grossRatio: loaded && spec ? ratio(loaded, spec.maxGrossKg) : null,
    volumeRatio: volume && spec?.volumeM3 ? ratio(volume, spec.volumeM3) : null,
    overweight: !!(loaded && spec && gt(loaded, spec.maxGrossKg)),
  };
}

/* ------------------------------------------------------------------ allocation (SHP-10) */

export interface LineAllocation {
  line: ShipmentLine;
  packed: number;
  /** Packages still to put into a container (null when the line doesn't state a count). */
  remaining: number | null;
  /** Gross/net allocated, in the line's weight unit. */
  grossAllocated: string | null;
  netAllocated: string | null;
  grossRemaining: string | null;
  over: OverAllocation | null;
  complete: boolean;
}

export interface OverAllocation {
  code: "over_allocated";
  line_no: number;
  what: string;
  available: string;
  allocated: string;
}

function weightIn(contents: readonly Pick<ContainerContent, "gross_weight" | "net_weight" | "weight_unit">[], key: "gross_weight" | "net_weight", unit: string): Dec {
  let total: Dec = ZERO;
  for (const c of contents) {
    const v = c[key];
    if (v !== null && v !== undefined && c.weight_unit) total = add(total, convert(v, c.weight_unit, unit));
  }
  return total;
}

function plainText(d: Dec): string {
  const s = fixed(d, 4);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

/** The backend's `check_allocation`: a line's contents can't exceed its packages or weights. */
export function overAllocation(line: ShipmentLine, contents: readonly Pick<ContainerContent, "packages_count" | "gross_weight" | "net_weight" | "weight_unit">[]): OverAllocation | null {
  const packed = contents.reduce((n, c) => n + c.packages_count, 0);
  if (line.packages_count !== null && packed > line.packages_count) {
    return { code: "over_allocated", line_no: line.line_no, what: "packages", available: String(line.packages_count), allocated: String(packed) };
  }
  if (!line.weight_unit) return null;
  for (const key of ["gross_weight", "net_weight"] as const) {
    const limit = decOrNull(line[key]);
    if (!limit) continue;
    const total = weightIn(contents, key, line.weight_unit);
    if (gt(total, add(limit, WEIGHT_SLACK))) {
      return { code: "over_allocated", line_no: line.line_no, what: `${key.replace("_", " ")} (${line.weight_unit})`, available: plainText(limit), allocated: plainText(total) };
    }
  }
  return null;
}

/** Per cargo line: packed, remaining, weights allocated, over-allocation. `contents` are the shipment's. */
export function allocationByLine(lines: readonly ShipmentLine[], contents: readonly ContainerContent[]): LineAllocation[] {
  return [...lines]
    .sort((a, b) => a.line_no - b.line_no)
    .map((line) => {
      const mine = contents.filter((c) => c.shipment_line_id === line.id);
      const packed = mine.reduce((n, c) => n + c.packages_count, 0);
      const unit = line.weight_unit;
      const gross = unit ? weightIn(mine, "gross_weight", unit) : null;
      const net = unit ? weightIn(mine, "net_weight", unit) : null;
      const lineGross = decOrNull(line.gross_weight);
      const remaining = line.packages_count === null ? null : line.packages_count - packed;
      return {
        line,
        packed,
        remaining,
        grossAllocated: gross && mine.length ? fixed(gross, 4) : null,
        netAllocated: net && mine.length ? fixed(net, 4) : null,
        grossRemaining: lineGross && gross ? fixed(sub(lineGross, gross), 4) : null,
        over: overAllocation(line, mine),
        complete: remaining !== null ? remaining === 0 : mine.length > 0,
      };
    });
}

/** Every line fully allocated, none over. */
export function allocationComplete(rows: readonly LineAllocation[]): boolean {
  return rows.length > 0 && rows.every((r) => r.complete && !r.over);
}

export type ContentFormErrors = Partial<Record<"packages_count" | "gross_weight" | "net_weight" | "weight_unit" | "volume" | "volume_unit" | "shipment_line_id", string>>;

/** The content row checks the API makes (400): weights need a unit, gross ≥ net, volume needs a unit. */
export function validateContent(v: Partial<ContainerContentCreate & ContainerContentUpdate>): ContentFormErrors {
  const e: ContentFormErrors = {};
  if ("shipment_line_id" in v && !v.shipment_line_id) e.shipment_line_id = "required";
  if (v.packages_count !== undefined && v.packages_count !== null && (!Number.isInteger(v.packages_count) || v.packages_count < 0 || v.packages_count > 1_000_000)) e.packages_count = "packages_range";
  const net = v.net_weight;
  const gross = v.gross_weight;
  for (const [k, w] of [["net_weight", net], ["gross_weight", gross]] as const) {
    if (w !== null && w !== undefined && w !== "" && (!isDecimalString(String(w)) || lt(String(w), "0"))) e[k] = "not_a_weight";
  }
  if ((net || gross) && !v.weight_unit) e.weight_unit = "weight_unit_required";
  if (v.weight_unit && !isMassUnit(v.weight_unit)) e.weight_unit = "not_a_mass_unit";
  if (net && gross && !e.net_weight && !e.gross_weight && lt(String(gross), String(net))) e.gross_weight = "gross_below_net";
  if (v.volume && !v.volume_unit) e.volume_unit = "volume_unit_required";
  if (v.volume_unit && !isVolumeUnit(v.volume_unit)) e.volume_unit = "not_a_volume_unit";
  return e;
}

/** Weights for `packages` of a line, pro rata to its packages (exact, 4 places). */
export function proRata(line: ShipmentLine, packages: number): Pick<ContainerContentCreate, "gross_weight" | "net_weight" | "weight_unit" | "volume" | "volume_unit"> {
  const count = line.packages_count;
  const share = (v: string | null) => (v && count ? mulDiv(v, packages, count) : null);
  return {
    gross_weight: share(line.gross_weight),
    net_weight: share(line.net_weight),
    weight_unit: line.weight_unit,
    volume: share(line.volume),
    volume_unit: line.volume ? line.volume_unit : null,
  };
}

/** v × n ÷ d, rounded half-up to 4 places. */
function mulDiv(v: string, n: number, d: number): string {
  return fixed(div(mul(v, n), d, 8), 4);
}

export interface PlanInput {
  lines: readonly ShipmentLine[];
  containers: readonly Pick<Container, "id" | "size_type" | "tare_weight" | "weight_unit">[];
  contents: readonly ContainerContent[];
}

/**
 * A proposal for the allocate dialog's "Fill containers" action: each line's remaining packages go into the
 * containers in order, filling each up to its typical maximum gross mass (packages are never split). Lines
 * without a package count or weights are spread evenly. Returns new content rows; nothing is saved.
 */
export function planAllocation({ lines, containers, contents }: PlanInput): (ContainerContentCreate & { container_id: string })[] {
  if (!containers.length) return [];
  const capacity = new Map<string, Dec | null>();
  for (const c of containers) {
    const spec = typicalSpecs(c.size_type);
    const tare = toKg(c.tare_weight, c.weight_unit) ?? (spec ? dec(spec.tareKg) : null);
    const loaded = sumKg(contents.filter((x) => x.container_id === c.id), "gross_weight") ?? ZERO;
    capacity.set(c.id, spec && tare ? sub(sub(spec.maxGrossKg, tare), loaded) : null);
  }
  const out: (ContainerContentCreate & { container_id: string })[] = [];
  for (const row of allocationByLine(lines, contents)) {
    const { line } = row;
    let left = row.remaining ?? 0;
    if (left <= 0 || !line.packages_count) continue;
    const perPkgKg = line.gross_weight && line.weight_unit ? convert(dec(mulDiv(line.gross_weight, 1, line.packages_count)), line.weight_unit, "KGM") : null;
    for (let i = 0; i < containers.length && left > 0; i++) {
      const c = containers[i];
      const cap = capacity.get(c.id) ?? null;
      let take = left;
      if (perPkgKg && cap && gt(perPkgKg, "0")) {
        if (i < containers.length - 1) {
          let fit = 0;
          // packages that fit = floor(cap / perPkg)
          let acc: Dec = ZERO;
          while (fit < left && cmp(add(acc, perPkgKg), cap) <= 0) {
            acc = add(acc, perPkgKg);
            fit += 1;
          }
          take = fit;
        }
      } else if (!perPkgKg) {
        const rest = containers.length - i;
        take = Math.ceil(left / rest);
      }
      if (take <= 0) continue;
      out.push({ container_id: c.id, shipment_line_id: line.id, packages_count: take, ...proRata(line, take) });
      if (perPkgKg && cap) capacity.set(c.id, sub(cap, convert(dec(mulDiv(line.gross_weight!, take, line.packages_count)), line.weight_unit!, "KGM")));
      left -= take;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ archive pre-check */

export interface ArchiveDependent {
  subject_type: "container_content" | "packing_list_package" | "vgm_declaration";
  count: number;
}

/**
 * What would stop `DELETE /containers/{id}` (409 has_dependents): its contents, packing-list packages in it, and
 * a VGM declaration already sent to the carrier. A declared-but-unsent VGM goes with the container.
 */
export function archiveDependents(c: Container, packingRowsInContainer: number): ArchiveDependent[] {
  const out: ArchiveDependent[] = [];
  const contents = c.contents?.length ?? 0;
  if (contents) out.push({ subject_type: "container_content", count: contents });
  if (packingRowsInContainer) out.push({ subject_type: "packing_list_package", count: packingRowsInContainer });
  if (c.vgm_declaration?.submitted_at) out.push({ subject_type: "vgm_declaration", count: 1 });
  return out;
}
