/**
 * Verified gross mass (SHP-12; SOLAS VI/2, IMO MSC.1/Circ.1475), a port of the backend's
 * `app/services/shipments/vgm.py` so the dialog's calculator shows exactly what the API will record.
 *
 * - Method 1: the packed and sealed container is weighed; the weighed figure is the VGM.
 * - Method 2: packages and cargo items (with pallets, dunnage and securing material) are weighed and the
 *   container's tare is added. The method must be certified by the State where packing was completed.
 * - The container must not be packed beyond the maximum gross mass on its CSC plate.
 * - Accuracy standards are the State's: a method 1 figure that differs from tare + contents is reported
 *   (`difference`), never corrected or refused.
 */
import { add, dec, decOrNull, eq, fixed, gt, isDecimalString, lte, plain, quantize, sub, type Dec } from "@/lib/api/shipment-ops/decimal";
import { convert, inUnit } from "@/lib/api/shipment-ops/units";
import type { VgmDeclare, VgmMassUnit, VgmMethod } from "./types";

export type VgmErrorCode = "vgm_required" | "vgm_tare_required" | "vgm_cargo_required" | "vgm_sum_mismatch" | "vgm_not_above_tare" | "vgm_exceeds_max_gross";

export class VgmError extends Error {
  readonly code: VgmErrorCode;
  readonly data: Record<string, string>;
  constructor(code: VgmErrorCode, message: string, data: Record<string, string> = {}) {
    super(message);
    this.name = "VgmError";
    this.code = code;
    this.data = data;
  }
}

export interface VgmInput {
  method: VgmMethod;
  unit: VgmMassUnit;
  verified_gross_mass?: string | null;
  tare_mass?: string | null;
  cargo_mass?: string | null;
  packing_mass?: string | null;
  max_gross_mass?: string | null;
  /** From master data when the person didn't give them (in `unit`): the marked tare and the packed gross. */
  container_tare?: string | null;
  contents_gross?: string | null;
}

export interface VgmResult {
  verified_gross_mass: string;
  tare_mass: string | null;
  cargo_mass: string | null;
  packing_mass: string | null;
  /** Method 1: what tare + contents (+ packing) add up to, and the weighed figure minus that. */
  expected_gross_mass: string | null;
  difference: string | null;
}

const text = (d: Dec | null) => (d ? plain(d) : null);

/** The backend's `compute`. Throws `VgmError` with the API's codes (422 on the server). */
export function computeVgm(data: VgmInput): VgmResult {
  const tare = decOrNull(data.tare_mass) ?? decOrNull(data.container_tare);
  const packing = decOrNull(data.packing_mass);
  const given = decOrNull(data.verified_gross_mass);
  let vgm: Dec;
  let cargo: Dec | null;
  let expected: Dec | null = null;
  let difference: Dec | null = null;
  if (data.method === "method_2") {
    cargo = decOrNull(data.cargo_mass) ?? decOrNull(data.contents_gross);
    if (!tare) throw new VgmError("vgm_tare_required", "Method 2 adds the container's tare: give it (it is marked on the container).");
    if (!cargo) throw new VgmError("vgm_cargo_required", "Method 2 adds the weighed packages and cargo items: give their mass, or record the gross weights of what was packed into the container.");
    const total = add(add(cargo, packing ?? "0"), tare);
    if (given && !eq(given, total)) {
      throw new VgmError("vgm_sum_mismatch", `Method 2: the parts add up to ${plain(total)} ${data.unit}, not ${plain(given)}.`, { computed: plain(total) });
    }
    vgm = total;
  } else {
    if (!given) throw new VgmError("vgm_required", "Method 1: give the weighed verified gross mass.");
    vgm = given;
    cargo = decOrNull(data.cargo_mass);
    const known = cargo ?? decOrNull(data.contents_gross);
    expected = tare && known ? add(add(tare, known), packing ?? "0") : null;
    difference = expected ? sub(vgm, expected) : null;
  }
  if (tare && lte(vgm, tare)) throw new VgmError("vgm_not_above_tare", `A packed container weighs more than its tare (${plain(tare)} ${data.unit}).`);
  const maxGross = decOrNull(data.max_gross_mass);
  if (maxGross && gt(vgm, maxGross)) {
    throw new VgmError("vgm_exceeds_max_gross", `${plain(vgm)} ${data.unit} is above the container's maximum gross mass (${plain(maxGross)} ${data.unit}, CSC plate). It can't be loaded.`);
  }
  return {
    verified_gross_mass: plain(vgm),
    tare_mass: text(tare),
    cargo_mass: text(cargo),
    packing_mass: text(packing),
    expected_gross_mass: text(expected),
    difference: text(difference),
  };
}

/** `computeVgm` that returns the error instead of throwing (live calculator). */
export function tryComputeVgm(data: VgmInput): { ok: true; result: VgmResult } | { ok: false; error: VgmError } {
  try {
    return { ok: true, result: computeVgm(data) };
  } catch (e) {
    if (e instanceof VgmError) return { ok: false, error: e };
    throw e;
  }
}

export type VgmFormErrors = Partial<Record<"verified_gross_mass" | "tare_mass" | "cargo_mass" | "packing_mass" | "max_gross_mass" | "method_approval_reference" | "signatory_name" | "weighed_at" | "signed_at" | "submitted_at" | "weighing_place", string>>;

const HOUR = 3_600_000;

/** The schema's and service's checks on the declare form (field → code). */
export function validateVgmForm(v: Partial<VgmDeclare> & { signatory?: { name?: string | null; position?: string | null } }, now = Date.now()): VgmFormErrors {
  const e: VgmFormErrors = {};
  const positive = (k: "verified_gross_mass" | "tare_mass" | "cargo_mass" | "max_gross_mass") => {
    const x = v[k];
    if (x === null || x === undefined || x === "") return;
    if (!isDecimalString(String(x)) || lte(String(x), "0")) e[k] = "must_be_positive";
  };
  positive("verified_gross_mass");
  positive("tare_mass");
  positive("cargo_mass");
  positive("max_gross_mass");
  if (v.packing_mass !== null && v.packing_mass !== undefined && v.packing_mass !== "" && (!isDecimalString(String(v.packing_mass)) || dec(String(v.packing_mass)).u < BigInt(0))) e.packing_mass = "not_a_weight";
  if (v.method === "method_1" && (v.verified_gross_mass === null || v.verified_gross_mass === undefined || v.verified_gross_mass === "")) e.verified_gross_mass = "method1_requires_vgm";
  if (v.method === "method_1" && v.method_approval_reference) e.method_approval_reference = "approval_ref_method2_only";
  const name = v.signatory?.name?.trim() ?? "";
  if (name.length < 2) e.signatory_name = "signatory_required";
  if (v.weighing_place !== undefined && v.weighing_place !== null && !v.weighing_place.trim()) e.weighing_place = "required";
  for (const k of ["weighed_at", "signed_at", "submitted_at"] as const) {
    const at = v[k];
    if (at && new Date(at).getTime() > now + HOUR) e[k] = "not_in_future";
  }
  return e;
}

/** Signatory names are printed in capitals on the declaration (MSC.1/Circ.1475 §6.2). */
export function signatoryPrintName(name: string): string {
  return name.trim().toLocaleUpperCase("en");
}

/** The gross of a container's contents in `unit` when every row has a weight (the service's `contents_gross`). */
export function contentsGross(contents: readonly { gross_weight: string | null; weight_unit: string | null }[], unit: VgmMassUnit): string | null {
  if (!contents.length || contents.some((c) => c.gross_weight === null || !c.weight_unit)) return null;
  let total = dec("0");
  for (const c of contents) total = add(total, convert(c.gross_weight!, c.weight_unit!, unit));
  return fixed(total, 4);
}

/** A container's marked tare in the declaration's unit. */
export function tareIn(tare: string | null, tareUnit: string | null, unit: VgmMassUnit): string | null {
  return inUnit(tare, tareUnit, unit);
}

/** Method 1 difference as a share of the expected figure, for the "differs by x%" hint (display only). */
export function differenceShare(result: Pick<VgmResult, "difference" | "expected_gross_mass">): number | null {
  if (!result.difference || !result.expected_gross_mass || dec(result.expected_gross_mass).u === BigInt(0)) return null;
  return Number(result.difference) / Number(result.expected_gross_mass);
}

export interface ShipmentVgmProgress {
  containers: number;
  declared: number;
  submitted: number;
  /** Every live container's VGM sent: the VGM cut-off is done. */
  complete: boolean;
  /** Containers that can't be declared yet (no number). */
  unnumbered: number;
}

export function vgmProgress(containers: readonly { container_number: string | null; vgm_declaration?: { submitted_at: string | null } | null; vgm_submitted_at: string | null }[]): ShipmentVgmProgress {
  const declared = containers.filter((c) => !!c.vgm_declaration).length;
  const submitted = containers.filter((c) => !!(c.vgm_declaration?.submitted_at ?? c.vgm_submitted_at)).length;
  return {
    containers: containers.length,
    declared,
    submitted,
    complete: containers.length > 0 && submitted === containers.length,
    unnumbered: containers.filter((c) => !c.container_number).length,
  };
}

/** The declare body from the form: numbers as strings, empty → null, method 1 drops method-2 fields. */
export function toVgmDeclare(v: Partial<VgmDeclare> & { signatory: { name: string; position?: string | null } }): VgmDeclare {
  const blank = (x: unknown) => (x === "" || x === undefined ? null : (x as string | null));
  const m1 = v.method === "method_1";
  return {
    method: v.method ?? "method_1",
    mass_unit: v.mass_unit ?? "KGM",
    verified_gross_mass: blank(v.verified_gross_mass),
    tare_mass: blank(v.tare_mass),
    cargo_mass: blank(v.cargo_mass),
    packing_mass: blank(v.packing_mass),
    max_gross_mass: blank(v.max_gross_mass),
    method_approval_reference: m1 ? null : blank(v.method_approval_reference),
    weighed_at: blank(v.weighed_at),
    weighing_place: blank(v.weighing_place),
    weighing_reference: blank(v.weighing_reference),
    signatory: { name: v.signatory.name.trim(), position: blank(v.signatory.position) },
    signed_at: blank(v.signed_at),
    submitted_at: blank(v.submitted_at),
  };
}

/** Keep the calculation in the original precision and round only at the display boundary. */
export function displayMass(value: string): string {
  return isDecimalString(value) && (value.split(".")[1]?.length ?? 0) > 4 ? plain(quantize(value, 4)) : value;
}
