/**
 * The required-documents engine, ported from the backend (`app/rules/requirements.py`, `regions.py`) so the
 * rule editor can test a draft live ("Which documents would EXP-0418 need?") before publishing. The server's
 * `POST /required-documents/preview` stays the authority for published packs.
 */
import type { Schema } from "@/lib/api/core/typed";
import type { Defaulted } from "@/lib/api/setup/adapter";

/** A rule as written (server defaults: active, mandatory, priority 100, either side). */
export type RuleSpec = Defaulted<Schema<"RuleSpec-Input">, "is_active" | "level" | "priority" | "side" | "requirement_kind" | "status">;
export type RuleConditions = Schema<"RuleConditions-Output">;
export type DependencySpec = Defaulted<Schema<"DependencySpec">, "kind">;
export type ShipmentFacts = Defaulted<Schema<"ShipmentFacts">, "preference_claimed" | "trade_direction" | "transport_mode">;
export type RequiredDocument = Schema<"RequiredDocument">;
/** A rule / dependency as the API returns it (defaults filled in). */
export type StoredRule = Schema<"RuleSpec-Output">;
export type StoredDependency = Schema<"DependencySpec">;

/** Fill the server's defaults (what a saved rule looks like when read back). */
export function withRuleDefaults(r: RuleSpec): StoredRule {
  return { conditions: {}, lead_time_days: null, note: null, source_citation: null, ...r, requirement_kind: r.requirement_kind ?? "document", status: r.status ?? "to_verify", is_active: r.is_active ?? true, level: r.level ?? "mandatory", priority: r.priority ?? 100, side: r.side ?? "any" };
}

export function withDependencyDefaults(d: DependencySpec): StoredDependency {
  return { ...d, kind: d.kind ?? "needs_data" };
}
export type RequirementStage = Schema<"RequirementStage">;

export const GLOBAL = "_global";
export const EU_MEMBERS = ["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"] as const;
export const REGIONS: Record<string, readonly string[]> = {
  EU: EU_MEMBERS,
  GCC: ["AE", "SA", "KW", "QA", "BH", "OM"],
  ASEAN: ["BN", "KH", "ID", "LA", "MY", "MM", "PH", "SG", "TH", "VN"],
  USMCA: ["US", "CA", "MX"],
};
export const STAGE_ORDER: readonly RequirementStage[] = ["planning", "booking", "docs", "customs", "at_sea", "arrived", "payment"];

export const DOCUMENT_TYPE_NAMES: Record<string, string> = {
  PI: "Proforma invoice",
  CI: "Commercial invoice",
  PL: "Packing list",
  SI: "Shipping instructions",
  BL: "Bill of lading",
  AWB: "Air waybill",
  VGM: "VGM declaration",
  COO: "Certificate of origin",
  EUR1: "EUR.1 movement certificate",
  REX: "REX statement on origin",
  INS: "Insurance certificate",
  DGD: "Dangerous goods declaration",
  MSDS: "Safety data sheet",
  SB: "Shipping bill",
  EEI: "Electronic export information",
  ISF: "Importer security filing (10+2)",
  ENS: "Entry summary declaration (ICS2)",
  PHYTO: "Phytosanitary certificate",
  FUMIGATION: "Fumigation certificate",
  ISPM15: "ISPM 15 wood packaging mark",
  HEALTH: "Health certificate",
  LC_DOCS: "LC presentation documents",
  BOE: "Bill of exchange",
  ARE1: "ARE-1 / LUT export declaration",
  TSCA: "TSCA certification",
  REACH: "REACH registration evidence",
  COA: "Certificate of analysis",
};

export function inJurisdiction(country: string, jurisdiction: string): boolean {
  if (jurisdiction === GLOBAL) return true;
  if (REGIONS[jurisdiction]) return REGIONS[jurisdiction].includes(country);
  return country === jurisdiction;
}

export function isValidJurisdiction(code: string): boolean {
  return code === GLOBAL || code in REGIONS || /^[A-Z]{2}$/.test(code);
}

/** "29" matches "291631"; "2901-2942" matches any code whose head falls in the range. */
export function hsMatches(code: string, prefix: string): boolean {
  const [lo, hi] = prefix.split("-");
  const head = code.slice(0, lo.length);
  if (head.length < lo.length) return false;
  return hi ? lo <= head && head <= hi : head === lo;
}

const hasLc = (f: ShipmentFacts) => f.lc_present ?? (f.payment_method === "lc_sight" || f.payment_method === "lc_usance");

/** Reasons when every condition holds, otherwise null (backend `match_conditions`). */
export function matchConditions(c: RuleConditions | undefined, f: ShipmentFacts): string[] | null {
  const why: string[] = [];
  if (!c) return ["Always"];
  const dir = f.trade_direction ?? "export";
  if (c.trade_directions?.length) {
    if (!c.trade_directions.includes(dir)) return null;
    why.push(`${dir === "export" ? "Export" : "Import"} shipment`);
  }
  if (c.origin_countries?.length) {
    if (!c.origin_countries.includes(f.origin_country)) return null;
    why.push(`Origin ${f.origin_country}`);
  }
  if (c.origin_regions?.length) {
    const hit = c.origin_regions.find((r) => REGIONS[r]?.includes(f.origin_country));
    if (!hit) return null;
    why.push(`Origin ${f.origin_country} is in ${hit}`);
  }
  if (c.destination_countries?.length) {
    if (!c.destination_countries.includes(f.destination_country)) return null;
    why.push(`Destination ${f.destination_country}`);
  }
  if (c.destination_regions?.length) {
    const hit = c.destination_regions.find((r) => REGIONS[r]?.includes(f.destination_country));
    if (!hit) return null;
    why.push(`Destination ${f.destination_country} is in ${hit}`);
  }
  if (c.hs_prefixes?.length) {
    let pair: [string, string] | undefined;
    for (const code of f.hs_codes ?? []) {
      const p = c.hs_prefixes.find((x) => hsMatches(code, x));
      if (p) {
        pair = [code, p];
        break;
      }
    }
    if (!pair) return null;
    why.push(`HS ${pair[0]} is under ${pair[1]}`);
  }
  if (c.product_categories?.length) {
    const hit = c.product_categories.find((x) => f.product_categories?.includes(x));
    if (!hit) return null;
    why.push(`Product category ${hit}`);
  }
  if (c.product_flags_any?.length) {
    const hit = c.product_flags_any.find((x) => f.product_flags?.includes(x));
    if (!hit) return null;
    why.push(`Product is ${hit.replace(/_/g, " ")}`);
  }
  if (c.product_flags_none?.length) {
    if (c.product_flags_none.some((x) => f.product_flags?.includes(x))) return null;
    why.push(`Product is not ${c.product_flags_none.map((x) => x.replace(/_/g, " ")).join(", ")}`);
  }
  if (c.packing_materials?.length) {
    const hit = c.packing_materials.find((x) => f.packing_materials?.includes(x));
    if (!hit) return null;
    why.push(`Packed in ${hit.replace(/_/g, "-")} material`);
  }
  if (c.payment_methods?.length) {
    if (!f.payment_method || !c.payment_methods.includes(f.payment_method)) return null;
    why.push(`Paid by ${f.payment_method.replace(/_/g, " ")}`);
  }
  if (c.incoterms?.length) {
    if (!f.incoterm || !c.incoterms.includes(f.incoterm)) return null;
    why.push(`Incoterm ${f.incoterm}`);
  }
  if (c.transport_modes?.length) {
    const mode = f.transport_mode ?? "sea";
    if (!c.transport_modes.includes(mode)) return null;
    why.push(`By ${mode}`);
  }
  if (c.lc_present !== undefined && c.lc_present !== null) {
    if (hasLc(f) !== c.lc_present) return null;
    why.push(c.lc_present ? "Under a letter of credit" : "No letter of credit");
  }
  if (c.preference_claimed !== undefined && c.preference_claimed !== null) {
    if (!!f.preference_claimed !== c.preference_claimed) return null;
    why.push(c.preference_claimed ? "Preferential duty claimed" : "No preference claimed");
  }
  return why.length ? why : ["Always"];
}

export interface PackSnapshot {
  pack_code: string;
  jurisdiction: string;
  version_no: number;
  rules: RuleSpec[];
  dependencies: DependencySpec[];
}

export function ruleAppliesToLane(pack: PackSnapshot, rule: RuleSpec, f: ShipmentFacts): boolean {
  if (pack.jurisdiction === GLOBAL) return true;
  const atOrigin = inJurisdiction(f.origin_country, pack.jurisdiction);
  const atDest = inJurisdiction(f.destination_country, pack.jurisdiction);
  if (rule.side === "origin") return atOrigin;
  if (rule.side === "destination") return atDest;
  return atOrigin || atDest;
}

function laneReasons(pack: PackSnapshot, rule: RuleSpec, f: ShipmentFacts): string[] {
  if (pack.jurisdiction === GLOBAL) return [];
  const out: string[] = [];
  for (const [end, country] of [["origin", f.origin_country], ["destination", f.destination_country]] as const) {
    const wanted = rule.side === "origin" ? "origin" : rule.side === "destination" ? "destination" : null;
    if ((wanted && wanted !== end) || !inJurisdiction(country, pack.jurisdiction)) continue;
    const End = end === "origin" ? "Origin" : "Destination";
    out.push(REGIONS[pack.jurisdiction] ? `${End} ${country} is in ${pack.jurisdiction}` : `${End} ${country}`);
  }
  return out;
}

export function resolveProvider(provider: RuleSpec["provider"], direction: "export" | "import"): RequiredDocument["provider"] {
  if (provider === "seller") return direction === "export" ? "us" : "supplier";
  if (provider === "buyer") return direction === "export" ? "buyer" : "us";
  return provider;
}

const specificity = (pack: PackSnapshot, rule: RuleSpec) => (pack.jurisdiction === GLOBAL ? 2 : rule.side === "origin" ? 1 : 0);
const stageIndex = (s: RequirementStage) => STAGE_ORDER.indexOf(s);
const unique = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/** The documents a shipment needs, with the rules that fired and prerequisites (backend `required_documents`). */
export function requiredDocuments(facts: ShipmentFacts, packs: readonly PackSnapshot[]): RequiredDocument[] {
  const dir = facts.trade_direction ?? "export";
  const sorted = [...packs].sort((a, b) => a.pack_code.localeCompare(b.pack_code) || a.version_no - b.version_no);
  const hits = new Map<string, { key: [number, number, string, string]; pack: PackSnapshot; rule: RuleSpec; matched: string[] }[]>();
  for (const pack of sorted) {
    for (const rule of pack.rules) {
      if (!rule.document_type_code) continue; // TODO(sync): reference / registration / statement requirements are not modelled by the mock engine yet
      if (rule.is_active === false || !ruleAppliesToLane(pack, rule, facts)) continue;
      const m = matchConditions(rule.conditions, facts);
      if (!m) continue;
      const list = hits.get(rule.document_type_code) ?? [];
      list.push({ key: [rule.priority ?? 100, specificity(pack, rule), pack.pack_code, rule.rule_key], pack, rule, matched: [...laneReasons(pack, rule, facts), ...m] });
      hits.set(rule.document_type_code, list);
    }
  }
  const deps = new Map<string, Map<string, DependencySpec["kind"]>>();
  for (const pack of sorted) {
    for (const d of pack.dependencies) {
      const m = deps.get(d.document_type_code) ?? new Map();
      if (!m.has(d.depends_on_type_code)) m.set(d.depends_on_type_code, d.kind ?? "needs_data");
      deps.set(d.document_type_code, m);
    }
  }
  const cmpKey = (a: [number, number, string, string], b: [number, number, string, string]) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]) || a[3].localeCompare(b[3]);
  const docs = new Map<string, RequiredDocument>();
  for (const [code, found] of hits) {
    found.sort((a, b) => cmpKey(a.key, b.key));
    const lead = found[0].rule;
    const leads = found.map((h) => h.rule.lead_time_days).filter((x): x is number => x !== null && x !== undefined);
    docs.set(code, {
      document_type_code: code,
      name: DOCUMENT_TYPE_NAMES[code] ?? code,
      requirement_kind: "document",
      provider: resolveProvider(lead.provider, dir),
      needed_by_stage: found.map((h) => h.rule.needed_by_stage).sort((a, b) => stageIndex(a) - stageIndex(b))[0],
      level: found.some((h) => (h.rule.level ?? "mandatory") === "mandatory") ? "mandatory" : "conditional",
      lead_time_days: leads.length ? Math.max(...leads) : null,
      notes: unique(found.map((h) => h.rule.note)),
      sources: unique(found.map((h) => h.rule.source_citation)),
      reasons: found.map((h) => ({ pack_code: h.pack.pack_code, pack_version: h.pack.version_no, rule_key: h.rule.rule_key, rule_name: h.rule.name, side: h.rule.side ?? "any", level: h.rule.level ?? "mandatory", matched: h.matched })),
      depends_on: [...(deps.get(code) ?? new Map()).entries()].sort(([a], [b]) => a.localeCompare(b)).map(([pre, kind]) => ({ document_type_code: pre, kind: kind ?? "needs_data", required: hits.has(pre) })),
    });
  }
  return ordered(docs);
}

function ordered(docs: Map<string, RequiredDocument>): RequiredDocument[] {
  const rank = (c: string) => [stageIndex(docs.get(c)!.needed_by_stage), c] as const;
  const cmp = (a: string, b: string) => rank(a)[0] - rank(b)[0] || a.localeCompare(b);
  const blockers = new Map([...docs].map(([c, d]) => [c, new Set(d.depends_on.map((x) => x.document_type_code).filter((x) => docs.has(x)))]));
  const out: RequiredDocument[] = [];
  const done = new Set<string>();
  let ready = [...blockers].filter(([, b]) => !b.size).map(([c]) => c).sort(cmp);
  while (ready.length) {
    const code = ready.shift()!;
    out.push(docs.get(code)!);
    done.add(code);
    for (const [c, b] of blockers) {
      if (b.delete(code) && !b.size && !done.has(c)) ready = [...ready, c].sort(cmp);
    }
  }
  out.push(...[...docs.keys()].filter((c) => !done.has(c)).sort(cmp).map((c) => docs.get(c)!));
  return out;
}

/** What stops a pack version from being published (backend `pack_problems`). */
export function packProblems(rules: readonly RuleSpec[], dependencies: readonly DependencySpec[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const r of rules) {
    if (seen.has(r.rule_key)) problems.push(`Two rules use the same key: ${r.rule_key}.`);
    seen.add(r.rule_key);
  }
  for (const d of dependencies) if (d.document_type_code === d.depends_on_type_code) problems.push(`A document can't depend on itself: ${d.document_type_code}.`);
  const cycle = findDependencyCycle(dependencies.filter((d) => d.document_type_code !== d.depends_on_type_code));
  if (cycle) problems.push(`Document dependencies form a loop: ${cycle.join(" -> ")}.`);
  return problems;
}

export function findDependencyCycle(dependencies: readonly DependencySpec[]): string[] | null {
  const graph = new Map<string, string[]>();
  for (const d of dependencies) graph.set(d.document_type_code, [...(graph.get(d.document_type_code) ?? []), d.depends_on_type_code].sort());
  const color = new Map<string, number>();
  const path: string[] = [];
  const visit = (node: string): string[] | null => {
    color.set(node, 1);
    path.push(node);
    for (const nxt of graph.get(node) ?? []) {
      const s = color.get(nxt) ?? 0;
      if (s === 1) return [...path.slice(path.indexOf(nxt)), nxt];
      if (s === 0) {
        const f = visit(nxt);
        if (f) return f;
      }
    }
    path.pop();
    color.set(node, 2);
    return null;
  };
  for (const node of [...graph.keys()].sort()) if (!color.get(node)) {
    const f = visit(node);
    if (f) return f;
  }
  return null;
}
