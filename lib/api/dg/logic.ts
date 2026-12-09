/**
 * Dangerous goods declaration (SHP-20; IMDG Code 5.4.1 dangerous goods description, 5.4.2 container packing
 * certificate). Built from the products' DG data (UN number, proper shipping name, class, packing group, flash
 * point, EmS, marine pollutant), the cargo lines, and the containers the cargo was allocated to. Pure, no I/O.
 */
import { add, fixed, ZERO, type Dec } from "@/lib/api/shipment-ops/decimal";
import { toKg } from "@/lib/api/shipment-ops/units";
import type { OpsShipment } from "@/lib/api/shipment-ops/context";
import type { Container } from "@/lib/api/containers/types";
import type { DGInfo, DgDeclaration, DgDeclarationLine, DgDeclarationWrite } from "./types";

/** IMDG classes and divisions. */
export const IMDG_CLASSES = ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "2.1", "2.2", "2.3", "3", "4.1", "4.2", "4.3", "5.1", "5.2", "6.1", "6.2", "7", "8", "9"] as const;

/** Classes whose entries never carry a packing group (IMDG 2.0.1.3). */
const NO_PACKING_GROUP = new Set(["1", "2", "5.2", "6.2", "7"]);

/** "UN 1173", "un1173", "1173" → "1173"; null when it isn't four digits. */
export function normalizeUnNumber(raw: string | null | undefined): string | null {
  const m = /^(?:UN\s*)?(\d{4})$/i.exec((raw ?? "").trim());
  return m ? m[1] : null;
}

export function isImdgClass(v: string): boolean {
  return (IMDG_CLASSES as readonly string[]).includes(v) || v === "1" || v === "2" || v === "4" || v === "5" || v === "6";
}

/** Packing groups apply except to classes 1, 2, 5.2, 6.2 and 7. */
export function packingGroupApplies(imdgClass: string): boolean {
  const c = imdgClass.trim();
  return !NO_PACKING_GROUP.has(c) && !NO_PACKING_GROUP.has(c.split(".")[0]);
}

/** EmS: a fire schedule and a spillage schedule, "F-E, S-D". */
export function isEms(v: string): boolean {
  return /^F-[A-J],\s?S-[A-Z]$/.test(v.trim());
}

export type DgLineIssue = "un_number" | "class" | "packing_group_required" | "packing_group_not_applicable" | "packing_group_value" | "flash_point_required" | "ems_format" | "shipping_name_required" | "nos_technical_name" | "net_quantity_required" | "no_container";

/** Checks on one declared line, IMDG 5.4.1.4 order. */
export function validateDgLine(l: DgDeclarationLine, opts: { fcl?: boolean } = {}): DgLineIssue[] {
  const out: DgLineIssue[] = [];
  if (!normalizeUnNumber(l.un_number)) out.push("un_number");
  if (!isImdgClass(l.imdg_class)) out.push("class");
  if (!l.proper_shipping_name.trim()) out.push("shipping_name_required");
  if (/N\.?O\.?S\.?/i.test(l.proper_shipping_name) && !l.technical_name?.trim()) out.push("nos_technical_name");
  if (packingGroupApplies(l.imdg_class)) {
    if (!l.packing_group) out.push("packing_group_required");
    else if (!["I", "II", "III"].includes(l.packing_group)) out.push("packing_group_value");
  } else if (l.packing_group) out.push("packing_group_not_applicable");
  if (l.imdg_class === "3" && !l.flash_point_c) out.push("flash_point_required");
  if (l.ems && !isEms(l.ems)) out.push("ems_format");
  if (!l.net_quantity) out.push("net_quantity_required");
  if (opts.fcl && !l.container_ids.length) out.push("no_container");
  return out;
}

export type DgIssue = { code: "no_dg_lines" | "emergency_contact_required" | "signatory_required" | "place_required" } | { code: "line"; line_no: number; issues: DgLineIssue[] };

/** Everything that stops finalizing (the DGD the carrier receives must be complete). */
export function validateDgDeclaration(d: Pick<DgDeclaration, "lines" | "emergency_contact_name" | "emergency_contact_phone" | "signatory_name" | "place_of_signing">, opts: { fcl?: boolean } = {}): DgIssue[] {
  const out: DgIssue[] = [];
  if (!d.lines.length) out.push({ code: "no_dg_lines" });
  for (const l of d.lines) {
    const issues = validateDgLine(l, opts);
    if (issues.length) out.push({ code: "line", line_no: l.line_no, issues });
  }
  if (!d.emergency_contact_name?.trim() || !d.emergency_contact_phone?.trim()) out.push({ code: "emergency_contact_required" });
  if (!d.signatory_name?.trim()) out.push({ code: "signatory_required" });
  if (!d.place_of_signing?.trim()) out.push({ code: "place_required" });
  return out;
}

/**
 * The dangerous goods description in the IMDG order: UN number, proper shipping name (technical name), class
 * (subsidiary risks), packing group, then flash point and marine pollutant.
 * → "UN 1173, ETHYL ACETATE, 3, PG II, (-4 °C c.c.)"
 */
export function dgDescription(l: Pick<DgDeclarationLine, "un_number" | "proper_shipping_name" | "technical_name" | "imdg_class" | "subsidiary_risks" | "packing_group" | "flash_point_c" | "marine_pollutant" | "limited_quantity">): string {
  const parts = [`UN ${normalizeUnNumber(l.un_number) ?? l.un_number}`, l.technical_name ? `${l.proper_shipping_name} (${l.technical_name})` : l.proper_shipping_name];
  parts.push(l.subsidiary_risks.length ? `${l.imdg_class} (${l.subsidiary_risks.join(", ")})` : l.imdg_class);
  if (l.packing_group) parts.push(`PG ${l.packing_group}`);
  if (l.flash_point_c) parts.push(`(${l.flash_point_c} °C c.c.)`);
  if (l.marine_pollutant) parts.push("MARINE POLLUTANT");
  if (l.limited_quantity) parts.push("LIMITED QUANTITY");
  return parts.join(", ");
}

/** Declaration lines from the cargo lines whose product carries DG data, with the containers holding them. */
export function buildDgLines(s: Pick<OpsShipment, "lines" | "dg">, containers: readonly Container[], dgByProduct: Record<string, DGInfo> = s.dg): DgDeclarationLine[] {
  return [...s.lines]
    .sort((a, b) => a.line_no - b.line_no)
    .flatMap((line): DgDeclarationLine[] => {
      const dg = line.product_id ? dgByProduct[line.product_id] : undefined;
      if (!dg) return [];
      const holding = containers.filter((c) => (c.contents ?? []).some((x) => x.shipment_line_id === line.id)).map((c) => c.id);
      const gross = toKg(line.gross_weight, line.weight_unit);
      const net = toKg(line.net_weight, line.weight_unit);
      return [
        {
          line_id: line.id,
          line_no: line.line_no,
          product_id: line.product_id ?? "",
          un_number: dg.un_number,
          proper_shipping_name: dg.proper_shipping_name,
          technical_name: null,
          imdg_class: dg.imdg_class,
          subsidiary_risks: dg.subsidiary_risks,
          packing_group: dg.packing_group,
          flash_point_c: dg.flash_point_c,
          ems: dg.ems,
          marine_pollutant: dg.marine_pollutant,
          limited_quantity: false,
          packages_count: line.packages_count ?? 0,
          package_type: line.package_type,
          net_quantity: net ? fixed(net, 4) : null,
          net_quantity_unit: net ? "KGM" : null,
          gross_weight_kg: gross ? fixed(gross, 4) : null,
          container_ids: holding,
        },
      ];
    });
}

/** Re-read the lines from the shipment, keeping what the person entered per line. */
export function mergeDgLines(fresh: readonly DgDeclarationLine[], saved: readonly DgDeclarationLine[]): DgDeclarationLine[] {
  return fresh.map((f) => {
    const s = saved.find((x) => x.line_id === f.line_id);
    return s ? { ...f, technical_name: s.technical_name, limited_quantity: s.limited_quantity, net_quantity: s.net_quantity ?? f.net_quantity, net_quantity_unit: s.net_quantity_unit ?? f.net_quantity_unit } : f;
  });
}

/** Header fields a DGD can't be drafted without (same order as the backend's `missing`). */
export const DG_REQUIRED_HEADER = ["emergency_contact_name", "emergency_contact_phone", "signatory_name", "place_of_signing"] as const;

/** The backend rule: "N.O.S." (dots required) anywhere in the uppercased proper shipping name. */
const isNos = (name: string) => name.toUpperCase().includes("N.O.S.");

/** What the declaration still needs: empty required header fields, then `lines.<line_no>.technical_name` per n.o.s. line. */
export function dgMissing(d: Pick<DgDeclaration, "lines" | "emergency_contact_name" | "emergency_contact_phone" | "signatory_name" | "place_of_signing">): string[] {
  const out: string[] = DG_REQUIRED_HEADER.filter((k) => !d[k]?.trim());
  for (const l of d.lines) if (isNos(l.proper_shipping_name) && !l.technical_name?.trim()) out.push(`lines.${l.line_no}.technical_name`);
  return out;
}

export function applyDgWrite(d: DgDeclaration, w: DgDeclarationWrite): DgDeclaration {
  const next: DgDeclaration = { ...d };
  for (const k of ["emergency_contact_name", "emergency_contact_phone", "signatory_name", "signatory_position", "place_of_signing", "packing_certificate_name", "additional_information"] as const) {
    if (k in w) next[k] = w[k] ?? null;
  }
  if (w.lines) {
    next.lines = d.lines.map((l) => {
      const p = w.lines!.find((x) => x.line_id === l.line_id);
      return p ? { ...l, technical_name: p.technical_name ?? null, limited_quantity: p.limited_quantity ?? l.limited_quantity, net_quantity: p.net_quantity == null ? null : String(p.net_quantity), net_quantity_unit: p.net_quantity_unit ?? null } : l;
    });
  }
  next.missing = dgMissing(next);
  return next;
}

/** Gross kg of dangerous goods per class, for the header summary. */
export function grossByClass(lines: readonly DgDeclarationLine[]): { imdg_class: string; gross_kg: string }[] {
  const map = new Map<string, Dec>();
  for (const l of lines) if (l.gross_weight_kg) map.set(l.imdg_class, add(map.get(l.imdg_class) ?? ZERO, l.gross_weight_kg));
  return [...map].map(([imdg_class, d]) => ({ imdg_class, gross_kg: fixed(d, 4) })).sort((a, b) => a.imdg_class.localeCompare(b.imdg_class));
}

/** The shipment carries dangerous goods (a DG declaration and the DG cut-off apply). */
export function hasDangerousGoods(s: Pick<OpsShipment, "lines" | "dg">): boolean {
  return s.lines.some((l) => !!l.product_id && !!s.dg[l.product_id]);
}
