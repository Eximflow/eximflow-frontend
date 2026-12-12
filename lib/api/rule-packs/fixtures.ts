import { DAY, fromNow } from "@/lib/api/core/mock";
import { fixtureId, memberUserId } from "@/lib/api/setup/mock-kit";
import type { CheckRule, RulePackVersion, RuleSuggestion, StoredDependency as DependencySpec, StoredRule as RuleSpec } from "./logic";

const rule = (rule_key: string, name: string, document_type_code: string, needed_by_stage: RuleSpec["needed_by_stage"], provider: RuleSpec["provider"], o: Partial<RuleSpec> = {}): RuleSpec => ({ rule_key, name, document_type_code, needed_by_stage, provider, conditions: {}, is_active: true, level: "mandatory", priority: 100, side: "any", requirement_kind: "document", status: "to_verify", lead_time_days: null, note: null, source_citation: null, ...o });
const dep = (document_type_code: string, depends_on_type_code: string, kind: DependencySpec["kind"] = "needs_data"): DependencySpec => ({ document_type_code, depends_on_type_code, kind });

export interface PackSeed {
  id: string;
  code: string;
  name: string;
  description: string;
  jurisdiction: string;
  origin: "starter" | "custom";
  versions: Omit<RulePackVersion, "id" | "created_at" | "published_by">[];
  archived?: boolean;
}

const v = (version_no: number, status: "draft" | "published", rules: RuleSpec[], dependencies: DependencySpec[] = [], notes: string | null = null) => ({ version_no, status, rules, dependencies, notes, published_at: status === "published" ? fromNow(-(40 - version_no * 5) * DAY) : null });

const GLOBAL_RULES = [
  rule("ci_always", "Commercial invoice", "CI", "docs", "seller"),
  rule("pl_always", "Packing list", "PL", "docs", "seller"),
  rule("si_sea", "Shipping instructions to the carrier", "SI", "booking", "seller", { conditions: { transport_modes: ["sea"] }, lead_time_days: 2 }),
  rule("bl_sea", "Bill of lading", "BL", "at_sea", "carrier", { conditions: { transport_modes: ["sea"] } }),
  rule("vgm_container", "VGM before gate-in", "VGM", "booking", "seller", { conditions: { transport_modes: ["sea"] }, source_citation: "SOLAS VI/2" }),
  rule("dgd_dangerous", "Dangerous goods declaration", "DGD", "booking", "seller", { conditions: { product_flags_any: ["dangerous_goods"] }, lead_time_days: 3 }),
  rule("msds_dangerous", "Safety data sheet", "MSDS", "booking", "seller", { conditions: { product_flags_any: ["dangerous_goods"] } }),
  rule("ins_cif", "Insurance certificate for CIF/CIP", "INS", "docs", "seller", { conditions: { incoterms: ["CIF", "CIP"] } }),
  rule("lc_docs", "LC presentation", "LC_DOCS", "payment", "seller", { conditions: { lc_present: true } }),
  rule("boe_collection", "Bill of exchange for collections", "BOE", "payment", "seller", { conditions: { payment_methods: ["dp", "da", "lc_usance"] } }),
  rule("ispm15_wood", "ISPM 15 mark on wood packaging", "ISPM15", "booking", "seller", { conditions: { packing_materials: ["wood", "mixed"] } }),
];
const GLOBAL_DEPS = [dep("BL", "SI"), dep("CI", "PI", "needs_data"), dep("LC_DOCS", "BL", "needs_copy_attached"), dep("LC_DOCS", "CI", "needs_issued")];

export function packSeeds(): PackSeed[] {
  return [
    { id: fixtureId(47, 1), code: "global.core", name: "Core trade documents", description: "Documents almost every international shipment needs.", jurisdiction: "_global", origin: "starter", versions: [v(1, "published", GLOBAL_RULES, GLOBAL_DEPS, "Starter pack: verify against your lanes")] },
    {
      id: fixtureId(47, 2),
      code: "in.export",
      name: "India exports",
      description: "Shipping bill, LUT and origin documents for exports from India.",
      jurisdiction: "IN",
      origin: "starter",
      versions: [
        v(1, "published", [
          rule("in_sb", "Shipping bill (ICEGATE)", "SB", "customs", "broker", { side: "origin", conditions: { trade_directions: ["export"] }, source_citation: "Customs Act 1962, s.50" }),
          rule("in_lut", "LUT for export without IGST", "ARE1", "customs", "seller", { side: "origin", level: "conditional", conditions: { trade_directions: ["export"] }, note: "Only when exporting under LUT." }),
          rule("in_coo_pref", "Certificate of origin when preference is claimed", "COO", "docs", "seller", { side: "origin", conditions: { preference_claimed: true }, lead_time_days: 3 }),
        ], [dep("SB", "CI"), dep("SB", "PL")]),
      ],
    },
    {
      id: fixtureId(47, 3),
      code: "eu.import",
      name: "EU import requirements",
      description: "ICS2 entry summary, REACH evidence for chemicals, EUR.1/REX for preference.",
      jurisdiction: "EU",
      origin: "starter",
      versions: [
        v(1, "published", [
          rule("eu_ens", "ENS filed before loading (ICS2)", "ENS", "booking", "carrier", { side: "destination", conditions: { transport_modes: ["sea"] }, lead_time_days: 1, source_citation: "ICS2 release 3" }),
          rule("eu_reach", "REACH registration evidence for chemicals", "REACH", "docs", "seller", { side: "destination", conditions: { product_categories: ["chemicals"] }, source_citation: "Regulation (EC) No 1907/2006" }),
          rule("eu_rex", "REX statement on origin", "REX", "docs", "seller", { side: "destination", conditions: { preference_claimed: true } }),
        ]),
      ],
    },
    {
      id: fixtureId(47, 4),
      code: "us.import",
      name: "US import requirements",
      description: "ISF 10+2, TSCA certification for chemicals.",
      jurisdiction: "US",
      origin: "starter",
      versions: [
        v(1, "published", [
          rule("us_isf", "ISF 10+2 filed 24 h before loading", "ISF", "booking", "buyer", { side: "destination", conditions: { transport_modes: ["sea"] }, lead_time_days: 2, source_citation: "19 CFR 149" }),
          rule("us_tsca", "TSCA certification", "TSCA", "docs", "seller", { side: "destination", conditions: { product_categories: ["chemicals"] }, source_citation: "40 CFR 707.20" }),
        ]),
      ],
    },
    {
      id: fixtureId(47, 5),
      code: "meridian.chem-eu",
      name: "Meridian: chemicals to Europe",
      description: "Our buyers in Germany and the Netherlands ask for a CoA with every lot.",
      jurisdiction: "EU",
      origin: "custom",
      versions: [
        v(1, "published", [rule("coa_eu", "Certificate of analysis per lot", "COA", "docs", "seller", { side: "destination", conditions: { product_categories: ["chemicals"] }, note: "Batch numbers must match the packing list." })], [dep("COA", "PL")]),
        v(2, "draft", [
          rule("coa_eu", "Certificate of analysis per lot", "COA", "docs", "seller", { side: "destination", conditions: { product_categories: ["chemicals"] }, lead_time_days: 2, note: "Batch numbers must match the packing list." }),
          rule("health_food_grade", "Health certificate for food-grade lots", "HEALTH", "docs", "authority", { side: "destination", level: "conditional", conditions: { product_flags_any: ["food"] } }),
        ], [dep("COA", "PL")], "Add food-grade health certificate"),
      ],
    },
    { id: fixtureId(47, 6), code: "meridian.gcc-old", name: "GCC (old)", description: "Replaced by the starter GCC rules.", jurisdiction: "GCC", origin: "custom", archived: true, versions: [v(1, "published", [rule("gcc_coo", "Legalised certificate of origin", "COO", "docs", "seller", { side: "destination" })])] },
  ];
}

/** The starter packs `install-starter` copies (the global, India, EU and US ones above). */
export const STARTER_CODES = ["global.core", "in.export", "eu.import", "us.import"];

export function suggestionFixtures(): RuleSuggestion[] {
  const base = { accepted_version_id: null, decided_at: null, decided_by: null, decision_note: null, version: 1 };
  return [
    {
      ...base,
      id: fixtureId(48, 1),
      title: "Phytosanitary certificate for wooden pallets to Vietnam",
      source: "ai",
      status: "proposed",
      confidence: "0.87",
      rule_pack_id: fixtureId(47, 1),
      proposed_rule: rule("vn_phyto_wood", "Phytosanitary certificate for wood packaging to Vietnam", "PHYTO", "customs", "authority", { side: "destination", conditions: { destination_countries: ["VN"], packing_materials: ["wood", "mixed"] }, lead_time_days: 4 }),
      evidence: [
        { kind: "shipment", ref: "EXP-0391", summary: "Ho Chi Minh customs held the container 3 days for a missing phytosanitary certificate." },
        { kind: "message", ref: "INB-2281", summary: "Forwarder (Saigon Logistics) asked for the certificate after arrival." },
      ],
      created_at: fromNow(-2 * DAY),
    },
    {
      ...base,
      id: fixtureId(48, 2),
      title: "Brazilian buyers need a legalised commercial invoice",
      source: "feedback",
      status: "proposed",
      confidence: "0.72",
      rule_pack_id: null,
      proposed_rule: rule("br_ci_legalised", "Legalised commercial invoice for Brazil", "CI", "docs", "seller", { side: "any", conditions: { destination_countries: ["BR"] }, note: "Consulate legalisation; allow 5 working days.", lead_time_days: 7 }),
      evidence: [{ kind: "feedback", ref: "Sofia Almeida", summary: "Two Santos shipments needed legalisation at the last minute." }],
      created_at: fromNow(-5 * DAY),
    },
    {
      ...base,
      id: fixtureId(48, 3),
      title: "Kenya: KEBS certificate of conformity",
      source: "ai",
      status: "rejected",
      confidence: "0.41",
      rule_pack_id: null,
      proposed_rule: rule("ke_pvoc", "PVoC certificate of conformity", "COC", "customs", "inspection_agency", { conditions: { destination_countries: ["KE"] } }),
      evidence: [{ kind: "document", ref: "DOC-7781", summary: "Mentioned in a Mombasa buyer's PO terms." }],
      decided_at: fromNow(-10 * DAY),
      decided_by: memberUserId(1),
      decision_note: "Our products are exempt; the buyer confirmed.",
      version: 2,
      created_at: fromNow(-12 * DAY),
    },
  ];
}

export function checkRuleFixtures(): CheckRule[] {
  const c = (n: number, rule_key: string, name: string, field_key: string, operator: CheckRule["operator"], severity: CheckRule["severity"], o: Partial<CheckRule> = {}): CheckRule => ({ id: fixtureId(49, n), rule_key, name, field_key, operator, severity, is_active: true, only_when_lc: false, origin: "starter", params: {}, reference: null, sources: [], version: 1, ...o });
  return [
    c(1, "consignee_match", "Consignee matches across BL, invoice and packing list", "consignee_name", "normalized_text", "blocking"),
    c(2, "gross_weight_tolerance", "Gross weight agrees within 0.5%", "gross_weight", "numeric_tolerance", "warning", { params: { tolerance_pct: "0.5" } }),
    c(3, "lc_description", "Goods description matches the LC", "goods_description", "lc_term", "blocking", { only_when_lc: true, reference: "UCP 600 art. 14(e)" }),
    c(4, "bl_date_order", "BL date is on or before the LC's latest shipment date", "bl_date", "date_order", "blocking", { only_when_lc: true, reference: "UCP 600 art. 14(c)" }),
    c(5, "hs_presence", "HS code is stated on the invoice", "hs_code", "presence", "info", { is_active: false }),
  ];
}
