/**
 * Synthetic product catalogue for mock mode: chemicals, spices, rice, textiles, ceramics, engineering and
 * electronics, with HS codes, national codes, DG details, unit conversions, packings, specs, approved
 * suppliers and price history. Times are relative to now. Factories return fresh copies (stores reset).
 */
import { DAY, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { fixtureId } from "./mock-kit";
import { BUYERS, SUPPLIERS } from "./parties";
import type { DGInfoRead, PackingRead, PriceHistoryEntry, ProductDetail, ProductSpec, ProductSupplier, SpecParameter, SpecRevision } from "./types";

export const K = { product: 0x11, packing: 0x12, spec: 0x13, supplier: 0x14, history: 0x15, image: 0x16 } as const;

export const pid = (n: number) => fixtureId(K.product, n);
export const packId = (n: number) => fixtureId(K.packing, n);

type Seed = Pick<ProductDetail, "sku" | "name" | "category" | "unit"> & Partial<ProductDetail>;

function product(n: number, s: Seed, ageDays: number): ProductDetail {
  return {
    id: pid(n),
    description: null,
    hs_code: null,
    hs_country: null,
    default_packing: null,
    net_weight_per_unit: null,
    weight_unit: null,
    origin_country: "IN",
    is_dg: false,
    attributes: {},
    cas_number: null,
    customs_description: null,
    technical_name: null,
    grade: null,
    variant_of_id: null,
    archived_at: null,
    images: [],
    version: 1 + (n % 4),
    created_at: fromNow(-ageDays * DAY),
    updated_at: fromNow(-Math.max(1, Math.floor(ageDays / 5)) * DAY),
    ...s,
  };
}

export function productFixtures(): ProductDetail[] {
  return [
    product(1, { sku: "CHM-IPA-99", name: "Isopropyl alcohol 99.9%", category: "chemicals", unit: "KGM", hs_code: "29051220", hs_country: "IN", is_dg: true, cas_number: "67-63-0", technical_name: "Propan-2-ol", grade: "Technical, 99.9% min", customs_description: "Isopropyl alcohol (propan-2-ol), purity 99.9% min, in drums", default_packing: "160 kg HDPE drum", net_weight_per_unit: "1", weight_unit: "KGM", description: "Solvent grade IPA for coatings, inks and electronics cleaning.", attributes: { purity: "99.9%", water_max: "0.1%" } }, 420),
    product(2, { sku: "CHM-AA-GL", name: "Glacial acetic acid", category: "chemicals", unit: "KGM", hs_code: "29152100", hs_country: "IN", is_dg: true, cas_number: "64-19-7", technical_name: "Ethanoic acid", grade: "Glacial, 99.85% min", customs_description: "Acetic acid glacial 99.85% min", default_packing: "1,000 kg IBC", net_weight_per_unit: "1", weight_unit: "KGM" }, 380),
    product(3, { sku: "DYE-RR-195", name: "Reactive Red 195", category: "chemicals", unit: "KGM", hs_code: "32041610", hs_country: "IN", cas_number: "93050-79-4", technical_name: "C.I. Reactive Red 195", grade: "150%", customs_description: "Synthetic organic reactive dye, red", default_packing: "25 kg carton", origin_country: "CN", attributes: { strength: "150%", shade: "Bluish red" } }, 300),
    product(4, { sku: "SPC-BP-550", name: "Black pepper 550 GL", category: "agri", unit: "KGM", hs_code: "09041110", hs_country: "IN", customs_description: "Black pepper, whole, 550 g/l, machine cleaned", default_packing: "25 kg PP bag", grade: "550 GL ASTA", attributes: { density: "550 g/l", moisture_max: "12%" } }, 260),
    product(5, { sku: "SPC-CRD-8MM", name: "Green cardamom 8 mm bold", category: "agri", unit: "KGM", hs_code: "09083120", hs_country: "IN", customs_description: "Cardamom, small green, 8 mm and above", default_packing: "10 kg carton", grade: "AGEB 8 mm" }, 240),
    product(6, { sku: "RCE-1121-SLA", name: "1121 Basmati rice, steam sella", category: "food", unit: "KGM", hs_code: "10063020", hs_country: "IN", customs_description: "Basmati rice, parboiled (sella), 1121 variety, average grain length 8.35 mm", default_packing: "25 kg non-woven bag", attributes: { grain_length: "8.35 mm", broken_max: "1%" } }, 200),
    product(7, { sku: "TEX-CPW-58", name: "Cotton poplin, dyed, 58\"", category: "textiles", unit: "MTR", hs_code: "52083190", hs_country: "IN", customs_description: "Woven fabric of cotton 100%, plain weave, dyed, 110 g/m², width 147 cm", default_packing: "100 m roll", net_weight_per_unit: "0.162", weight_unit: "KGM", attributes: { gsm: "110", width: "147 cm" } }, 180),
    product(8, { sku: "TEX-TWL-500", name: "Terry kitchen towel 50×70", category: "textiles", unit: "C62", hs_code: "63026010", hs_country: "IN", customs_description: "Kitchen towels of cotton terry towelling, 50 x 70 cm, 500 GSM", default_packing: "Carton of 120", net_weight_per_unit: "0.175", weight_unit: "KGM" }, 170),
    product(9, { sku: "CER-GVT-6060", name: "Glazed vitrified tile 600×600 Carrara", category: "ceramics", unit: "MTK", hs_code: "69072100", hs_country: "IN", customs_description: "Glazed vitrified ceramic floor tiles 600 x 600 mm, water absorption < 0.5%", default_packing: "Box of 4 (1.44 m²)", net_weight_per_unit: "19.5", weight_unit: "KGM" }, 150),
    product(10, { sku: "ENG-CP-50", name: "Centrifugal pump 5 HP, cast iron", category: "engineering", unit: "C62", hs_code: "84137010", hs_country: "IN", origin_country: "TR", customs_description: "Centrifugal monoblock pump for water, 5 HP, cast iron body", default_packing: "Wooden crate", net_weight_per_unit: "48", weight_unit: "KGM" }, 130),
    product(11, { sku: "ENG-FLG-WN4", name: "Weld-neck flange 4\" ANSI 150 A105", category: "engineering", unit: "C62", hs_code: "73079190", hs_country: "IN", customs_description: "Forged carbon steel weld neck flange 4 inch class 150, ASTM A105", default_packing: "Wooden box of 20", net_weight_per_unit: "6.8", weight_unit: "KGM" }, 110),
    product(12, { sku: "CHM-THN-NC", name: "NC thinner", category: "chemicals", unit: "LTR", hs_code: "38140010", hs_country: "IN", is_dg: true, customs_description: "Organic composite solvent (nitrocellulose thinner)", default_packing: "20 l jerrican" }, 95),
    product(13, { sku: "PHM-PCM-500", name: "Paracetamol tablets 500 mg", category: "pharma", unit: "C62", hs_code: "30049099", hs_country: "IN", customs_description: "Paracetamol tablets IP 500 mg, blister of 10", default_packing: "Carton of 100 blisters", technical_name: "Acetaminophen", cas_number: "103-90-2" }, 80),
    product(14, { sku: "ELC-TRF-1K", name: "Control transformer 1 kVA", category: "electronics", unit: "C62", hs_code: "85043100", hs_country: "IN", origin_country: "VN", customs_description: "Single-phase control transformer, 1 kVA, 415/230 V", net_weight_per_unit: "9.2", weight_unit: "KGM" }, 60),
    product(15, { sku: "SPC-BP-500", name: "Black pepper 500 GL", category: "agri", unit: "KGM", hs_code: "09041110", hs_country: "IN", customs_description: "Black pepper, whole, 500 g/l", default_packing: "25 kg PP bag", variant_of_id: pid(4), grade: "500 GL" }, 40),
    product(16, { sku: "TEX-CPW-44", name: "Cotton poplin, greige, 44\"", category: "textiles", unit: "MTR", hs_code: "52081190", hs_country: "IN", archived_at: fromNow(-12 * DAY), customs_description: "Unbleached cotton poplin, width 112 cm" }, 500),
    product(17, { sku: "MISC-SMPL", name: "Trade samples (no commercial value)", category: "other", unit: "C62", origin_country: null }, 20),
    product(18, { sku: "SEA-SHR-HLSO", name: "Frozen shrimp, headless shell-on 16/20", category: "food", unit: "KGM", customs_description: "Shrimp, raw, headless, shell-on, block frozen", default_packing: "10 × 1.8 kg carton" }, 15),
  ];
}

/* ---------------- classifications: stored codes per product per country ---------------- */

export interface StoredClassification {
  product_id: string;
  country: string;
  export_code: string | null;
  import_code: string | null;
  notes: string | null;
  version: number;
  updated_at: string;
}

export function classificationFixtures(): StoredClassification[] {
  const c = (n: number, country: string, exp: string | null, imp: string | null, notes: string | null = null): StoredClassification => ({
    product_id: pid(n),
    country,
    export_code: exp,
    import_code: imp,
    notes,
    version: 1,
    updated_at: fromNow(-(n * 3) * DAY),
  });
  return [
    c(1, "IN", "29051220", null),
    c(1, "US", null, "2905122000"),
    c(1, "DE", null, "29051200", "EU buyer files under CN 2905 12 00."),
    c(2, "IN", "29152100", null),
    c(2, "BR", null, "29152100"),
    c(3, "IN", null, "32041610", "Imported from Ningbo for re-export."),
    c(3, "IN", "32041610", null),
    c(4, "IN", "09041110", null),
    c(4, "US", null, "0904110020"),
    c(4, "DE", null, "09041100"),
    c(5, "IN", "09083120", null),
    c(5, "AE", null, "09083100"),
    c(6, "IN", "10063020", null, "Basmati: APEDA registration needed for each contract."),
    c(6, "AE", null, "10063010"),
    c(8, "IN", "63026010", null),
    c(8, "KE", null, "63026000"),
    c(9, "IN", "69072100", null),
    c(9, "VN", null, "69072193"),
    c(10, "IN", "84137010", null),
    c(10, "BR", null, "84137010"),
    c(11, "IN", "73079190", null),
  ].map((r, i) => ({ ...r, country: r.country, version: 1 + (i % 3) }))
    // Product 3 has an import and an export code in India: merge the two rows.
    .reduce<StoredClassification[]>((acc, r) => {
      const prev = acc.find((x) => x.product_id === r.product_id && x.country === r.country);
      if (prev) {
        prev.export_code ??= r.export_code;
        prev.import_code ??= r.import_code;
        prev.notes ??= r.notes;
      } else acc.push(r);
      return acc;
    }, []);
}

/* ---------------- dangerous goods ---------------- */

export function dgFixtures(): DGInfoRead[] {
  return [
    { product_id: pid(1), un_number: "1219", proper_shipping_name: "ISOPROPANOL (ISOPROPYL ALCOHOL)", imdg_class: "3", subsidiary_risks: [], packing_group: "II", marine_pollutant: false, flash_point_c: "12", ems: "F-E, S-D" },
    { product_id: pid(2), un_number: "2789", proper_shipping_name: "ACETIC ACID, GLACIAL", imdg_class: "8", subsidiary_risks: ["3"], packing_group: "II", marine_pollutant: false, flash_point_c: "39", ems: "F-E, S-C" },
    { product_id: pid(12), un_number: "1263", proper_shipping_name: "PAINT RELATED MATERIAL", imdg_class: "3", subsidiary_risks: [], packing_group: "II", marine_pollutant: true, flash_point_c: "4", ems: "F-E, S-E" },
  ];
}

/* ---------------- unit conversions (typed ones; fixed SI ones are derived) ---------------- */

export function unitFixtures(): Record<string, Record<string, string>> {
  return {
    [pid(1)]: { XDR: "160", LTR: "0.786" },
    [pid(2)]: { XPK: "1000" },
    [pid(3)]: { XCT: "25" },
    [pid(4)]: { XBG: "25", TNE: "1000" },
    [pid(5)]: { XCT: "10" },
    [pid(6)]: { XBG: "25", TNE: "1000" },
    [pid(7)]: { XBE: "100", KGM: "6.1728" },
    [pid(8)]: { DZN: "12", XCT: "120" },
    [pid(9)]: { XBX: "1.44", C62: "0.36" },
    [pid(11)]: { XBX: "20" },
    [pid(12)]: { XPK: "20" },
    [pid(13)]: { XCT: "1000" },
    [pid(15)]: { XBG: "25" },
  };
}

/* ---------------- packings ---------------- */

function packing(n: number, productN: number, p: Partial<PackingRead> & Pick<PackingRead, "name" | "package_type" | "quantity_per_package" | "quantity_unit">): PackingRead {
  return {
    id: packId(n),
    product_id: pid(productN),
    package_type_name: null,
    inner_package_type: null,
    inner_count: null,
    net_weight: null,
    tare_weight: null,
    gross_weight: null,
    weight_unit: null,
    length: null,
    width: null,
    height: null,
    dimension_unit: null,
    volume_cbm: null,
    packages_per_pallet: null,
    container_fill: [],
    is_default: false,
    notes: null,
    archived_at: null,
    version: 1,
    created_at: fromNow(-(200 - n) * DAY),
    updated_at: fromNow(-(30 - (n % 20)) * DAY),
    ...p,
  };
}

export function packingFixtures(): PackingRead[] {
  return [
    packing(1, 1, { name: "160 kg HDPE drum", package_type: "DR", package_type_name: "Drum", quantity_per_package: "160", quantity_unit: "KGM", net_weight: "160", tare_weight: "9.5", gross_weight: "169.5", weight_unit: "KGM", length: "58", width: "58", height: "93", dimension_unit: "CMT", volume_cbm: "0.312852", packages_per_pallet: 4, container_fill: [{ container_type: "22G1", packages: 80 }], is_default: true, version: 3 }),
    packing(2, 1, { name: "800 kg IBC", package_type: "WA", package_type_name: "Intermediate bulk container", quantity_per_package: "800", quantity_unit: "KGM", net_weight: "800", tare_weight: "62", gross_weight: "862", weight_unit: "KGM", length: "120", width: "100", height: "116", dimension_unit: "CMT", volume_cbm: "1.392000", container_fill: [{ container_type: "22G1", packages: 18 }, { container_type: "42G1", packages: 20 }] }),
    packing(3, 2, { name: "1,000 kg IBC", package_type: "WA", package_type_name: "Intermediate bulk container", quantity_per_package: "1000", quantity_unit: "KGM", net_weight: "1000", tare_weight: "60", gross_weight: "1060", weight_unit: "KGM", length: "120", width: "100", height: "116", dimension_unit: "CMT", volume_cbm: "1.392000", container_fill: [{ container_type: "22G1", packages: 18 }], is_default: true }),
    packing(4, 3, { name: "25 kg carton", package_type: "CT", package_type_name: "Carton", quantity_per_package: "25", quantity_unit: "KGM", inner_package_type: "BG", inner_count: 1, net_weight: "25", tare_weight: "0.8", gross_weight: "25.8", weight_unit: "KGM", length: "40", width: "30", height: "35", dimension_unit: "CMT", volume_cbm: "0.042000", packages_per_pallet: 40, container_fill: [{ container_type: "22G1", packages: 560 }], is_default: true }),
    packing(5, 4, { name: "25 kg PP bag", package_type: "BG", package_type_name: "Bag", quantity_per_package: "25", quantity_unit: "KGM", net_weight: "25", tare_weight: "0.12", gross_weight: "25.12", weight_unit: "KGM", container_fill: [{ container_type: "22G1", packages: 640 }, { container_type: "42G1", packages: 1080 }], is_default: true, version: 2 }),
    packing(6, 4, { name: "50 kg jute bag", package_type: "BG", package_type_name: "Bag", quantity_per_package: "50", quantity_unit: "KGM", net_weight: "50", tare_weight: "0.65", gross_weight: "50.65", weight_unit: "KGM", container_fill: [{ container_type: "22G1", packages: 320 }] }),
    packing(7, 5, { name: "10 kg carton", package_type: "CT", package_type_name: "Carton", quantity_per_package: "10", quantity_unit: "KGM", net_weight: "10", tare_weight: "0.9", gross_weight: "10.9", weight_unit: "KGM", length: "50", width: "35", height: "30", dimension_unit: "CMT", volume_cbm: "0.052500", is_default: true }),
    packing(8, 6, { name: "25 kg non-woven bag", package_type: "BG", package_type_name: "Bag", quantity_per_package: "25", quantity_unit: "KGM", net_weight: "25", tare_weight: "0.15", gross_weight: "25.15", weight_unit: "KGM", container_fill: [{ container_type: "22G1", packages: 1000 }], is_default: true }),
    packing(9, 6, { name: "5 kg printed pouch × 4 in bag", package_type: "BG", package_type_name: "Bag", quantity_per_package: "20", quantity_unit: "KGM", inner_package_type: "SA", inner_count: 4, net_weight: "20", tare_weight: "0.35", gross_weight: "20.35", weight_unit: "KGM", container_fill: [{ container_type: "22G1", packages: 1150 }], notes: "Private label for Al Noor; artwork v3 approved." }),
    packing(10, 7, { name: "100 m roll", package_type: "RO", package_type_name: "Roll", quantity_per_package: "100", quantity_unit: "MTR", net_weight: "16.2", tare_weight: "0.6", gross_weight: "16.8", weight_unit: "KGM", length: "150", width: "18", height: "18", dimension_unit: "CMT", volume_cbm: "0.048600", is_default: true }),
    packing(11, 8, { name: "Carton of 120", package_type: "CT", package_type_name: "Carton", quantity_per_package: "120", quantity_unit: "C62", inner_package_type: "BE", inner_count: 10, net_weight: "21", tare_weight: "1.1", gross_weight: "22.1", weight_unit: "KGM", length: "60", width: "40", height: "40", dimension_unit: "CMT", volume_cbm: "0.096000", packages_per_pallet: 16, container_fill: [{ container_type: "42G1", packages: 650 }, { container_type: "45G1", packages: 720 }], is_default: true }),
    packing(12, 9, { name: "Box of 4 (1.44 m²)", package_type: "BX", package_type_name: "Box", quantity_per_package: "1.44", quantity_unit: "MTK", net_weight: "28.08", tare_weight: "0.5", gross_weight: "28.58", weight_unit: "KGM", length: "61", width: "61", height: "4.5", dimension_unit: "CMT", volume_cbm: "0.016745", packages_per_pallet: 40, container_fill: [{ container_type: "22G1", packages: 960 }], is_default: true }),
    packing(13, 10, { name: "Wooden crate", package_type: "CS", package_type_name: "Case", quantity_per_package: "1", quantity_unit: "C62", net_weight: "48", tare_weight: "11", gross_weight: "59", weight_unit: "KGM", length: "70", width: "45", height: "55", dimension_unit: "CMT", volume_cbm: "0.173250", is_default: true }),
    packing(14, 11, { name: "Wooden box of 20", package_type: "BX", package_type_name: "Box", quantity_per_package: "20", quantity_unit: "C62", net_weight: "136", tare_weight: "14", gross_weight: "150", weight_unit: "KGM", length: "60", width: "40", height: "35", dimension_unit: "CMT", volume_cbm: "0.084000", is_default: true }),
    packing(15, 12, { name: "20 l jerrican", package_type: "JC", package_type_name: "Jerrican, rectangular", quantity_per_package: "20", quantity_unit: "LTR", net_weight: "17.4", tare_weight: "1.1", gross_weight: "18.5", weight_unit: "KGM", is_default: true }),
    packing(16, 4, { name: "1 kg retail pouch (old artwork)", package_type: "SA", package_type_name: "Sack", quantity_per_package: "1", quantity_unit: "KGM", archived_at: fromNow(-40 * DAY) }),
  ];
}

/* ---------------- specifications and approved suppliers ---------------- */

export function specFixtures(): ProductSpec[] {
  let n = 0;
  const s = (productN: number, parameter: string, method: string | null, unit: string | null, min: string | null, max: string | null, text: string | null = null): ProductSpec => ({
    id: fixtureId(K.spec, ++n),
    product_id: pid(productN),
    parameter,
    method,
    unit,
    min_value: min,
    max_value: max,
    text_limit: text,
    position: n,
    version: 1,
    updated_at: fromNow(-n * DAY),
  });
  return [
    s(1, "Appearance", "Visual", null, null, null, "Clear, colourless liquid"),
    s(1, "Purity (GC)", "ASTM D2804", "%", "99.9", null),
    s(1, "Water", "ASTM E203", "%", null, "0.1"),
    s(1, "Colour", "ASTM D1209", "Pt-Co", null, "10"),
    s(1, "Density at 20 °C", "ASTM D4052", "g/ml", "0.7850", "0.7865"),
    s(2, "Assay", "Titration", "%", "99.85", null),
    s(2, "Freezing point", "ASTM D1493", "°C", "16.35", null),
    s(4, "Bulk density", "ASTA 1.0", "g/l", "550", null),
    s(4, "Moisture", "ASTA 2.0", "%", null, "12"),
    s(4, "Light berries", "ISO 959-1", "%", null, "2"),
    s(6, "Average grain length", "Image analysis", "mm", "8.30", null),
    s(6, "Broken grains", "ISO 7301", "%", null, "1"),
    s(6, "Moisture", "ISO 712", "%", null, "13"),
  ];
}

/**
 * The revisions: every product with lines has one active revision (grade Standard) whose parameters keep the
 * ids of `specFixtures` (lots point at them). Product 1 also has a superseded revision 1 and a draft revision 3
 * based on the active one; product 2 has an archived draft.
 */
export function specRevisionFixtures(): SpecRevision[] {
  const lines = specFixtures();
  const productNs = [...new Set(lines.map((l) => Number(BigInt("0x" + l.product_id.slice(-12)))))];
  let rev = 0;
  let extra = 0;
  const param = (l: ProductSpec, specification: string, position: number, id = l.id): SpecParameter => ({
    id,
    position,
    name: l.parameter,
    method: l.method,
    kind: l.min_value || l.max_value ? "numeric" : "text",
    unit: l.unit,
    min_value: l.min_value,
    max_value: l.max_value,
    min_inclusive: true,
    max_inclusive: true,
    target_value: null,
    typical_value: null,
    round_to: null,
    accepted_values: l.text_limit ? [l.text_limit] : [],
    required: true,
    notes: null,
    specification,
  });
  const revision = (productN: number, r: number, status: SpecRevision["status"], over: Partial<SpecRevision>, params: SpecParameter[]): SpecRevision => {
    const id = fixtureId(0x17, ++rev);
    return {
      id,
      product_id: pid(productN),
      grade: "Standard",
      revision: r,
      title: null,
      status,
      status_label: status === "active" ? "Active" : status === "draft" ? "Draft" : "Superseded",
      effective_from: null,
      effective_to: null,
      based_on_id: null,
      notes: null,
      parameters: params.map((p) => ({ ...p, specification: id })),
      activated_at: status === "draft" ? null : fromNow(-90 * DAY),
      activated_by: null,
      version: 1,
      archived_at: null,
      created_at: fromNow(-100 * DAY),
      updated_at: fromNow(-30 * DAY),
      ...over,
    };
  };
  const out: SpecRevision[] = [];
  for (const n of productNs) {
    const mine = lines.filter((l) => l.product_id === pid(n));
    const active = revision(n, n === 1 ? 2 : 1, "active", { effective_from: dayFromNow(-60), title: n === 1 ? "Sorbitol-grade spec" : null }, mine.map((l, i) => param(l, "", i + 1)));
    if (n === 1) {
      const widened = mine.map((l, i) => param({ ...l, max_value: l.parameter === "Water" ? "0.2" : l.max_value }, "", i + 1, fixtureId(0x18, ++extra)));
      out.push(revision(n, 1, "superseded", { effective_from: dayFromNow(-400), effective_to: dayFromNow(-61), based_on_id: null }, widened));
      out.push(active);
      out.push(revision(n, 3, "draft", { based_on_id: active.id, notes: "Tighter water limit proposed" }, mine.map((l, i) => param({ ...l, max_value: l.parameter === "Water" ? "0.05" : l.max_value }, "", i + 1, fixtureId(0x18, ++extra)))));
    } else {
      out.push(active);
    }
    if (n === 2) out.push(revision(n, 2, "draft", { archived_at: fromNow(-10 * DAY), notes: "Abandoned draft" }, mine.map((l, i) => param(l, "", i + 1, fixtureId(0x18, ++extra)))));
  }
  return out;
}

export function supplierFixtures(): ProductSupplier[] {
  let n = 0;
  const s = (productN: number, supplierIdx: number, price: string | null, currency: string, lead: number, moq: string | null, unit: string, preferred = false, extra: Partial<ProductSupplier> = {}): ProductSupplier => {
    const sup = SUPPLIERS[supplierIdx];
    return {
      id: fixtureId(K.supplier, ++n),
      product_id: pid(productN),
      supplier_id: sup.id,
      supplier_name: sup.name,
      supplier_archived: false,
      supplier_product_code: null,
      supplier_product_name: null,
      approval_status: "approved",
      approval_label: "Approved",
      approved_on: dayFromNow(-200 + n * 7),
      approved_by: null,
      preferred,
      lead_time_days: lead,
      moq,
      moq_unit: moq ? unit : null,
      last_price: price,
      last_price_currency: price ? currency : null,
      last_price_unit: price ? unit : null,
      last_price_on: price ? dayFromNow(-20 - n) : null,
      last_price_source: price ? "manual" : null,
      last_purchase_order_id: null,
      last_purchase_order_ref: null,
      costs_visible: true,
      notes: null,
      version: 1,
      archived_at: null,
      created_at: fromNow(-n * 2 * DAY),
      updated_at: fromNow(-n * 2 * DAY),
      ...extra,
    };
  };
  return [
    s(1, 0, "92.50", "INR", 7, "3200", "KGM", true, { supplier_product_code: "NS-IPA-99", supplier_product_name: "IPA 99.9% drum grade", last_price_source: "purchase_order", last_purchase_order_id: fixtureId(0x41, 1), last_purchase_order_ref: "PO-26-0042" }),
    s(2, 0, "48.75", "INR", 10, "5000", "KGM", true),
    s(3, 5, "6.85", "USD", 35, "1000", "KGM", true),
    s(4, 1, "612.00", "INR", 5, "1000", "KGM", true),
    s(5, 1, "2350.00", "INR", 5, "200", "KGM", true),
    s(7, 2, "64.00", "INR", 21, "5000", "MTR", true),
    s(8, 2, "71.50", "INR", 28, "6000", "C62", true),
    s(9, 3, "410.00", "INR", 14, "1440", "MTK", true),
    s(10, 4, "212.00", "EUR", 45, "10", "C62", true),
    s(11, 6, "540.00", "INR", 30, "200", "C62", true),
    s(1, 1, null, "INR", 12, null, "KGM", false, { approval_status: "pending", approval_label: "Pending approval", approved_on: null, approved_by: null }),
  ];
}

/* ---------------- price history (quotations and sales orders, by buyer) ---------------- */

export function priceHistoryFixtures(): PriceHistoryEntry[] {
  let n = 0;
  const e = (productN: number, buyerIdx: number, kind: "quotation" | "sales_order", ref: string, daysAgo: number, currency: string, incoterm: string | null, place: string | null, qty: string, unit: string, price: string | null, status: string, statusLabel: string, discount = "0"): PriceHistoryEntry & { product_id: string } => {
    const buyer = BUYERS[buyerIdx];
    return {
      product_id: pid(productN),
      kind,
      document_id: fixtureId(kind === "quotation" ? 0x31 : 0x32, ++n),
      line_id: fixtureId(0x33, n),
      ref,
      revision: kind === "quotation" ? 1 + (n % 2) : null,
      status,
      status_label: statusLabel,
      buyer_id: buyer.id,
      buyer_name: buyer.name,
      priced_at: fromNow(-daysAgo * DAY),
      currency,
      incoterm,
      incoterm_place: place,
      quantity: qty,
      unit,
      unit_price: price,
      discount_pct: discount,
    };
  };
  return [
    e(1, 0, "quotation", "QT-26-0101", 160, "EUR", "CIF", "Hamburg", "12800", "KGM", "1.4200", "accepted", "Accepted"),
    e(1, 0, "sales_order", "SO-26-0044", 150, "EUR", "CIF", "Hamburg", "12800", "KGM", "1.4200", "shipped", "Shipped"),
    e(1, 0, "quotation", "QT-26-0188", 40, "EUR", "CIF", "Hamburg", "25600", "KGM", "1.3850", "sent", "Sent", "1.5"),
    e(1, 5, "quotation", "QT-26-0131", 95, "USD", "FOB", "Nhava Sheva", "16000", "KGM", "1.3100", "rejected", "Rejected"),
    e(1, 5, "quotation", "QT-26-0131", 90, "USD", "FOB", "Nhava Sheva", "16000", "KGM", "1.2750", "accepted", "Accepted"),
    e(1, 5, "sales_order", "SO-26-0061", 85, "USD", "FOB", "Nhava Sheva", "16000", "KGM", "1.2750", "confirmed", "Confirmed"),
    e(1, 7, "quotation", "QT-26-0172", 30, "USD", "CFR", "Callao", "9600", "KGM", "1.3600", "sent", "Sent"),
    e(2, 2, "quotation", "QT-26-0120", 120, "USD", "CFR", "Santos", "20000", "KGM", "0.8900", "accepted", "Accepted"),
    e(2, 2, "sales_order", "SO-26-0052", 110, "USD", "CFR", "Santos", "20000", "KGM", "0.8900", "shipped", "Shipped"),
    e(4, 0, "quotation", "QT-26-0109", 140, "EUR", "FOB", "Kochi", "14000", "KGM", "6.9500", "accepted", "Accepted"),
    e(4, 0, "sales_order", "SO-26-0047", 132, "EUR", "FOB", "Kochi", "14000", "KGM", "6.9500", "closed", "Closed"),
    e(4, 5, "quotation", "QT-26-0166", 45, "USD", "CIF", "New York", "16000", "KGM", "7.4000", "sent", "Sent"),
    e(5, 1, "quotation", "QT-26-0115", 100, "USD", "CIF", "Jebel Ali", "2000", "KGM", "29.5000", "accepted", "Accepted"),
    e(5, 1, "sales_order", "SO-26-0055", 95, "USD", "CIF", "Jebel Ali", "2000", "KGM", "29.5000", "partially_shipped", "Partially shipped"),
    e(6, 1, "quotation", "QT-26-0124", 70, "USD", "CFR", "Jebel Ali", "25000", "KGM", "1.1800", "accepted", "Accepted"),
    e(6, 1, "sales_order", "SO-26-0064", 66, "USD", "CFR", "Jebel Ali", "25000", "KGM", "1.1800", "confirmed", "Confirmed"),
    e(6, 1, "quotation", "QT-26-0191", 6, "USD", "CFR", "Jebel Ali", "50000", "KGM", null, "draft", "Draft"),
    e(8, 3, "quotation", "QT-26-0140", 60, "USD", "CIF", "Mombasa", "24000", "C62", "1.0500", "accepted", "Accepted"),
    e(8, 3, "sales_order", "SO-26-0068", 55, "USD", "CIF", "Mombasa", "24000", "C62", "1.0500", "confirmed", "Confirmed"),
    e(8, 6, "quotation", "QT-26-0158", 35, "EUR", "FOB", "Chennai", "12000", "C62", "0.9800", "expired", "Expired"),
    e(9, 4, "quotation", "QT-26-0149", 50, "USD", "CIF", "Ho Chi Minh City", "2880", "MTK", "6.4000", "accepted", "Accepted"),
    e(9, 4, "sales_order", "SO-26-0070", 48, "USD", "CIF", "Ho Chi Minh City", "2880", "MTK", "6.4000", "confirmed", "Confirmed"),
    e(10, 2, "quotation", "QT-26-0177", 20, "USD", "CIF", "Santos", "40", "C62", "395.0000", "sent", "Sent"),
  ];
}
