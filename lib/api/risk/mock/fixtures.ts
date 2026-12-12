/**
 * Synthetic risk fixtures: the seven official screening lists with current versions, invented listed entries
 * (no real sanctioned party appears here), screenings across Demo's counterparties with pending, cleared and
 * confirmed matches, insurance policies (marine open cover, single voyage, credit) and declarations. Times are
 * relative to now.
 */
import { DAY, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { declarationFigures, policyStatus } from "../logic/insurance";
import type {
  AliasStrength,
  InsuranceDeclaration,
  InsurancePolicy,
  ListEntityType,
  ListNameKind,
  ScreenedList,
  ScreeningList,
  ScreeningListCode,
  ScreeningMatch,
  Screening,
  ScreeningTrigger,
} from "../types";
import { PARTIES, SHIPMENTS, type PartyKey } from "./world";

const owner = DEMO_IDENTITIES.demo_owner;
const finance = DEMO_IDENTITIES.demo_finance;
const ops = DEMO_IDENTITIES.demo_ops;

/* ---------------- lists ---------------- */

type Code = Exclude<ScreeningListCode, "fake">;

const LIST_META: Record<Code, Omit<ScreeningList, "list_code" | "current"> & { entries: number; label: string; ageDays: number }> = {
  us_csl: { name: "US Consolidated Screening List", publisher: "US International Trade Administration", source_url: "https://data.trade.gov/downloadable_consolidated_screening_list/v1/consolidated.json", licence: "US public domain (ITA data catalogue)", licence_verified: true, enabled: true, entries: 13_412, label: "2026-12-01", ageDays: 1 },
  uk_sl: { name: "UK Sanctions List", publisher: "Foreign, Commonwealth & Development Office", source_url: "https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.xml", licence: "Open Government Licence v3.0", licence_verified: true, enabled: true, entries: 4_871, label: "2026-11-28", ageDays: 4 },
  un_sc: { name: "UN Security Council Consolidated List", publisher: "United Nations Security Council", source_url: "https://scsanctions.un.org/resources/xml/en/consolidated.xml", licence: "UN terms of use (permission needed)", licence_verified: false, enabled: true, entries: 1_006, label: "2026-11-21", ageDays: 11 },
  eu_fsf: { name: "EU Financial Sanctions Files", publisher: "European Commission (DG FISMA)", source_url: "https://webgate.ec.europa.eu/fsd/fsf/public/files/xmlFullSanctionsList_1_1/content", licence: "Commission reuse decision 2011/833/EU (CC BY 4.0)", licence_verified: true, enabled: true, entries: 5_633, label: "2026-12-02", ageDays: 0 },
  ca_sema: { name: "Consolidated Canadian Autonomous Sanctions List", publisher: "Global Affairs Canada", source_url: "https://www.international.gc.ca/world-monde/assets/office_docs/international_relations-relations_internationales/sanctions/sema-lmes.xml", licence: "Open Government Licence - Canada 2.0", licence_verified: true, enabled: true, entries: 3_920, label: "2026-11-26", ageDays: 6 },
  au_dfat: { name: "Australian Sanctions Consolidated List", publisher: "Department of Foreign Affairs and Trade", source_url: "https://www.dfat.gov.au/sites/default/files/Australian_Sanctions_Consolidated_List.xlsx", licence: "Creative Commons Attribution 4.0", licence_verified: true, enabled: true, entries: 2_417, label: "2026-11-30", ageDays: 2 },
  // Off by default: the licence needs the publisher's written consent (the notice says so).
  ch_seco: { name: "Swiss sanctions list", publisher: "State Secretariat for Economic Affairs (SECO)", source_url: "https://www.sesam.search.admin.ch/sesam-search-web/pages/downloadXmlGesamtliste.xhtml", licence: "admin.ch terms (reproduction needs written consent)", licence_verified: false, enabled: false, entries: 4_102, label: "2026-11-29", ageDays: 3 },
};

const CODES = Object.keys(LIST_META) as Code[];

/** The backend's `copy.SCREENING["check_official"]`. */
export const LISTS_NOTICE = "Lists are copies of the publishers' files. Check the official publication before acting on a match.";

/** The version label each list had before its latest update (older screenings used it). */
export const PREVIOUS_LABEL: Record<Code, string> = { us_csl: "2026-11-24", uk_sl: "2026-11-14", un_sc: "2026-10-30", eu_fsf: "2026-11-25", ca_sema: "2026-11-12", au_dfat: "2026-11-16", ch_seco: "2026-11-15" };

export const versionId = (code: string, label: string) => `lv_${code}_${label}`;

export function listsSeed(): ScreeningList[] {
  return CODES.map((code) => {
    const { entries, label, ageDays, ...m } = LIST_META[code];
    return {
      list_code: code,
      ...m,
      current: {
        id: versionId(code, label),
        list_code: code,
        version_label: label,
        published_at: fromNow(-ageDays * DAY - 6 * 3_600_000),
        fetched_at: fromNow(-ageDays * DAY),
        last_checked_at: fromNow(-3_600_000),
        entry_count: entries,
        name_count: Math.round(entries * 2.4),
        status: "current",
      },
    };
  });
}

/** The lists a screening uses: the enabled ones, at their current (or previous) version. */
export function screenedLists(lists: readonly ScreeningList[], labels: "current" | "previous" = "current"): ScreenedList[] {
  return lists
    .filter((l) => l.enabled && l.current)
    .map((l) => {
      const label = labels === "current" ? l.current!.version_label : PREVIOUS_LABEL[l.list_code as Code];
      return { list_code: l.list_code, list_name: l.name, version_id: versionId(l.list_code, label), version_label: label, published_at: labels === "current" ? l.current!.published_at : null };
    });
}

/* ---------------- listed entries (synthetic) ---------------- */

export interface EntrySeed {
  entry_ref: string;
  list_code: Code;
  primary_name: string;
  names: { name: string; kind: ListNameKind; strength?: AliasStrength }[];
  entity_type: ListEntityType;
  sub_list: string | null;
  programmes: string[];
  countries: string[];
  listed_on: string | null;
}

/** Invented listed parties for the demo matcher. None is a real listing. */
export const ENTRIES: EntrySeed[] = [
  { entry_ref: "SYN-40117", list_code: "us_csl", primary_name: "Kaspian Petroleum Shipping Holding", names: [{ name: "Kaspian Petroleum Shipping Holding", kind: "primary" }, { name: "Demo KPS Holding", kind: "alias", strength: "weak" }], entity_type: "entity", sub_list: "Entity List (synthetic)", programmes: ["Synthetic programme A (demo)"], countries: ["AZ", "AE"], listed_on: dayFromNow(-420) },
  { entry_ref: "SYN-RUS0981", list_code: "uk_sl", primary_name: "Baltic Petro Logistics", names: [{ name: "Baltic Petro Logistics", kind: "primary" }, { name: "Petrotrade Baltic OU", kind: "former" }], entity_type: "entity", sub_list: null, programmes: ["Synthetic regime B (demo)"], countries: ["EE", "LV"], listed_on: dayFromNow(-160) },
  { entry_ref: "SYN-EU-22841", list_code: "eu_fsf", primary_name: "Al-Noor Polymer Trading Company", names: [{ name: "Al-Noor Polymer Trading Company", kind: "primary" }], entity_type: "entity", sub_list: null, programmes: ["Synthetic regime C (demo)"], countries: ["SY"], listed_on: dayFromNow(-900) },
  { entry_ref: "SYN-QDe.311", list_code: "un_sc", primary_name: "Demo Savanna Agro Supplies Network", names: [{ name: "Demo Savanna Agro Supplies Network", kind: "primary" }], entity_type: "entity", sub_list: null, programmes: ["Synthetic committee D (demo)"], countries: ["SO"], listed_on: dayFromNow(-2100) },
  { entry_ref: "SYN-7731", list_code: "ca_sema", primary_name: "Anadolu Kimya Sanayi Holding", names: [{ name: "Anadolu Kimya Sanayi Holding", kind: "primary" }], entity_type: "entity", sub_list: null, programmes: ["Synthetic measure E (demo)"], countries: ["TR"], listed_on: dayFromNow(-75) },
  { entry_ref: "SYN-1290", list_code: "au_dfat", primary_name: "Demo Mekong Strategic Materials Corporation", names: [{ name: "Demo Mekong Strategic Materials Corporation", kind: "primary" }], entity_type: "entity", sub_list: null, programmes: ["Synthetic regime F (demo)"], countries: ["KP"], listed_on: dayFromNow(-1300) },
  { entry_ref: "SYN-55102", list_code: "ch_seco", primary_name: "Viktor Andrejevich Stolnik", names: [{ name: "Viktor Andrejevich Stolnik", kind: "primary" }, { name: "Виктор Андреевич Стольник", kind: "original_script" }], entity_type: "individual", sub_list: null, programmes: ["Synthetic ordinance G (demo)"], countries: ["BY"], listed_on: dayFromNow(-500) },
];

/** The listed entry's part of a match, as the API copies it onto the match. */
export function entryFields(seed: EntrySeed, nameIndex: number, list: Pick<ScreenedList, "list_name" | "version_id" | "version_label">) {
  const n = seed.names[nameIndex] ?? seed.names[0];
  return {
    list_code: seed.list_code,
    list_name: list.list_name,
    list_version_id: list.version_id,
    version_label: list.version_label,
    entry_ref: seed.entry_ref,
    entity_type: seed.entity_type,
    listed_name: seed.primary_name,
    matched_name: n.name,
    matched_name_kind: n.kind,
    sub_list: seed.sub_list,
    programmes: seed.programmes,
    countries: seed.countries,
    listed_on: seed.listed_on,
  } satisfies Partial<ScreeningMatch>;
}

/* ---------------- screenings ---------------- */

const scrId = (n: number) => `0190f0d4-3000-7000-9000-${String(n).padStart(12, "0")}`;
const matchId = (n: number) => `0190f0d4-3100-7000-9000-${String(n).padStart(12, "0")}`;

export interface ScreeningsSeed {
  screenings: Screening[];
  matches: ScreeningMatch[];
}

type Hit = { entry: number; nameIndex?: number; score: string; type: ScreeningMatch["match_type"]; status: ScreeningMatch["status"]; reason?: string; reference?: string; by?: typeof owner; decidedAgo?: number; carried?: boolean };

export function screeningsSeed(lists: readonly ScreeningList[] = listsSeed()): ScreeningsSeed {
  const screenings: Screening[] = [];
  const matches: ScreeningMatch[] = [];
  let n = 0;
  let m = 0;

  function add(key: PartyKey, trigger: ScreeningTrigger, agoDays: number, opts: { previous?: boolean; by?: typeof owner | null; context?: { type: string; id: string }; hits?: Hit[] } = {}) {
    n += 1;
    const p = PARTIES[key];
    const id = scrId(n);
    const hits = opts.hits ?? [];
    const used = screenedLists(lists, opts.previous ? "previous" : "current");
    for (const h of hits) {
      m += 1;
      const seed = ENTRIES[h.entry];
      const list = used.find((l) => l.list_code === seed.list_code) ?? screenedLists(lists.map((l) => ({ ...l, enabled: true })), opts.previous ? "previous" : "current").find((l) => l.list_code === seed.list_code)!;
      const pending = h.status === "pending";
      // An earlier decision on the same entry carried to this run points at the match it came from.
      const carriedFrom = h.carried ? matches.find((x) => x.party_id === p.id && x.entry_ref === seed.entry_ref && x.status === h.status) : undefined;
      matches.push({
        id: matchId(m),
        screening_id: id,
        party_id: p.id,
        screened_name: h.nameIndex === 1 && "former_names" in p ? (p.former_names?.[0] ?? p.name) : p.name,
        ...entryFields(seed, h.nameIndex ?? 0, list),
        score: h.score,
        match_type: h.type,
        status: h.status,
        decided_by: pending ? null : (h.by ?? owner).userId,
        decided_at: pending ? null : fromNow(-(h.decidedAgo ?? agoDays - 0.2) * DAY),
        decision_reason: pending ? null : (h.reason ?? null),
        authorisation_reference: h.status === "authorised" ? (h.reference ?? null) : null,
        carried_from_id: carriedFrom?.id ?? null,
        version: pending ? 1 : 2,
      });
    }
    const by = opts.by === undefined ? null : opts.by;
    screenings.push({
      id,
      party_id: p.id,
      trigger,
      context_type: opts.context?.type ?? null,
      context_id: opts.context?.id ?? null,
      screened_names: [p.name, ...("former_names" in p ? (p.former_names ?? []) : [])],
      screened_country: p.country,
      lists: used,
      status: hits.length ? "potential_match" : "clear",
      match_count: hits.length,
      pending_count: hits.filter((h) => h.status === "pending").length,
      confirmed_count: hits.filter((h) => h.status === "confirmed").length,
      is_latest: false,
      screened_at: fromNow(-agoDays * DAY),
      screened_by: by?.userId ?? null,
    });
  }

  const s1 = SHIPMENTS[0];
  // First screenings when the parties were created (older list versions).
  add("rhein", "party_created", 210, { previous: true });
  add("verde", "party_created", 190, { previous: true });
  add("savanna", "party_created", 160, {
    previous: true,
    hits: [{ entry: 3, score: "0.90", type: "possible", status: "cleared", by: finance, reason: "Different company: listed entity is in Somalia, ours is registered in Nairobi (KE company no. PVT-2019-88412) with a different address and directors." }],
  });
  add("mekong", "party_created", 150, { previous: true });
  add("lakeshore", "party_created", 140, { previous: true });
  add("gujarat", "party_created", 300, { previous: true });
  add("jiangsu", "party_created", 280, { previous: true });
  add("andes", "party_created", 120, { previous: true });
  add("blueharbour", "party_created", 330, { previous: true });
  add("northsea", "party_created", 260, { previous: true });
  add("portline", "party_created", 340, { previous: true });
  add("dubaicb", "party_created", 95, { previous: true });
  add("sunda", "party_created", 60, { previous: true });
  // A party change and manual re-checks.
  add("noor", "party_changed", 44, {
    previous: true,
    by: ops,
    hits: [{ entry: 2, score: "0.95", type: "strong", status: "cleared", by: owner, reason: "Not the listed company: the listed entity is registered in Syria; Demo Noor Polymers is a Dubai free-zone company (licence 4471029) we have traded with since 2023." }],
  });
  add("rhein", "manual", 30, { by: owner });
  // List updates re-screen every live party against the current versions.
  add("rhein", "list_update", 1);
  add("verde", "list_update", 1);
  add("savanna", "list_update", 1, {
    hits: [{ entry: 3, score: "0.90", type: "possible", status: "cleared", by: finance, decidedAgo: 0.8, carried: true, reason: "Different company: listed entity is in Somalia, ours is registered in Nairobi (KE company no. PVT-2019-88412) with a different address and directors." }],
  });
  add("mekong", "list_update", 2, {
    hits: [{ entry: 5, score: "0.87", type: "possible", status: "pending" }],
  });
  add("lakeshore", "list_update", 1);
  add("noor", "list_update", 0.5, {
    hits: [{ entry: 2, score: "0.95", type: "strong", status: "pending" }],
  });
  add("anatolia", "party_created", 6, {
    by: ops,
    hits: [{ entry: 4, score: "0.88", type: "possible", status: "confirmed", by: owner, decidedAgo: 5, reason: "Confirmed with the buyer's registry extract: Anadolu Kimya Dış Ticaret is a subsidiary of the listed holding. No new orders until legal advises." }],
  });
  add("baltic", "party_created", 3, {
    by: ops,
    hits: [{ entry: 1, nameIndex: 1, score: "1.00", type: "exact", status: "pending" }],
  });
  add("caspian", "order_confirmation", 0.2, {
    by: owner,
    context: { type: "sales_order", id: "0190f0d4-5000-7000-9000-000000000331" },
    hits: [{ entry: 0, score: "0.89", type: "possible", status: "pending" }],
  });
  add("rhein", "document_finalization", 11, { context: { type: "document", id: s1.id } });
  add("blueharbour", "list_update", 1);
  add("gujarat", "list_update", 1);
  // The newest run of each party is its latest (only its matches can be decided).
  const latest = new Map<string, Screening>();
  for (const s of screenings) if ((latest.get(s.party_id)?.screened_at ?? "") < s.screened_at) latest.set(s.party_id, s);
  for (const s of latest.values()) s.is_latest = true;
  return { screenings, matches };
}

/* ---------------- insurance ---------------- */

const polId = (n: number) => `0190f0d4-4000-7000-9000-${String(n).padStart(12, "0")}`;
const decId = (n: number) => `0190f0d4-4100-7000-9000-${String(n).padStart(12, "0")}`;

export const POLICY_IDS = { open: polId(1), single: polId(2), credit: polId(3), lapsed: polId(4) };

export function policiesSeed(): InsurancePolicy[] {
  const base = { declared_total: { amount: "0.00", currency: "USD" }, declarations_count: 0, open_claims_count: 0, archived_at: null, version: 3, created_at: fromNow(-210 * DAY), updated_at: fromNow(-12 * DAY) };
  const rows: InsurancePolicy[] = [
    {
      ...base,
      id: POLICY_IDS.open, kind: "marine_open", policy_no: "HMI/MOC/26/00417", insurer_party_id: PARTIES.harbourline.id, insurer_name: PARTIES.harbourline.name, broker_name: "Calder & Finch Brokers", currency: "USD",
      valid_from: dayFromNow(-200), valid_to: dayFromNow(165), status: "active",
      marine: {
        clauses: ["icc_a", "war", "strikes"], modes: ["sea", "air", "road"],
        per_shipment_limit: { amount: "750000.00", currency: "USD" }, annual_limit: { amount: "12000000.00", currency: "USD" },
        rate_pct: "0.0750", min_premium: { amount: "25.00", currency: "USD" }, deductible: { kind: "amount", amount: "500.00", percent: null },
        uplift_pct: "10", declare_within_days: 2, notice_days: 30,
      },
      credit: null, notes: "Open cover, warehouse to warehouse. Declarations by the 5th of the following month for road.",
    },
    {
      ...base,
      id: POLICY_IDS.single, kind: "marine_single", policy_no: "HMI/SV/26/01192", insurer_party_id: PARTIES.harbourline.id, insurer_name: PARTIES.harbourline.name, broker_name: null, currency: "EUR",
      valid_from: dayFromNow(-12), valid_to: dayFromNow(20), status: "active", declared_total: { amount: "0.00", currency: "EUR" },
      marine: {
        clauses: ["icc_a", "war"], modes: ["sea"],
        per_shipment_limit: { amount: "220000.00", currency: "EUR" }, annual_limit: null,
        rate_pct: "0.1100", min_premium: { amount: "75.00", currency: "EUR" }, deductible: { kind: "percent", amount: null, percent: "0.5" },
        uplift_pct: "10", declare_within_days: 0, notice_days: 14,
      },
      credit: null, notes: "Single voyage for the Hamburg project cargo (buyer asked for EUR cover).",
    },
    {
      ...base,
      id: POLICY_IDS.credit, kind: "credit", policy_no: "NCA-CR-2026-3381", insurer_party_id: PARTIES.northstar.id, insurer_name: PARTIES.northstar.name, broker_name: "Calder & Finch Brokers", currency: "USD",
      valid_from: dayFromNow(-120), valid_to: dayFromNow(245), status: "active",
      marine: null,
      credit: {
        insured_pct: "90", max_credit_days: 120, notification_days: 60, waiting_days: 150,
        discretionary_limit: { amount: "50000.00", currency: "USD" },
        buyer_limits: [
          { id: "bl_01", party_id: PARTIES.rhein.id, party_name: PARTIES.rhein.name, country: "DE", limit: { amount: "400000.00", currency: "USD" }, status: "approved", valid_to: dayFromNow(245) },
          { id: "bl_02", party_id: PARTIES.noor.id, party_name: PARTIES.noor.name, country: "AE", limit: { amount: "250000.00", currency: "USD" }, status: "approved", valid_to: dayFromNow(245) },
          { id: "bl_03", party_id: PARTIES.verde.id, party_name: PARTIES.verde.name, country: "BR", limit: { amount: "150000.00", currency: "USD" }, status: "pending", valid_to: null },
          { id: "bl_04", party_id: PARTIES.savanna.id, party_name: PARTIES.savanna.name, country: "KE", limit: { amount: "60000.00", currency: "USD" }, status: "approved", valid_to: dayFromNow(90) },
          { id: "bl_05", party_id: PARTIES.mekong.id, party_name: PARTIES.mekong.name, country: "VN", limit: { amount: "120000.00", currency: "USD" }, status: "refused", valid_to: null },
          { id: "bl_06", party_id: PARTIES.lakeshore.id, party_name: PARTIES.lakeshore.name, country: "US", limit: { amount: "300000.00", currency: "USD" }, status: "approved", valid_to: dayFromNow(245) },
        ],
      },
      notes: null,
    },
    {
      ...base,
      id: POLICY_IDS.lapsed, kind: "marine_open", policy_no: "HMI/MOC/25/00233", insurer_party_id: PARTIES.harbourline.id, insurer_name: PARTIES.harbourline.name, broker_name: "Calder & Finch Brokers", currency: "USD",
      valid_from: dayFromNow(-565), valid_to: dayFromNow(-201), status: "expired",
      marine: {
        clauses: ["icc_a", "war", "strikes"], modes: ["sea", "air"],
        per_shipment_limit: { amount: "600000.00", currency: "USD" }, annual_limit: { amount: "9000000.00", currency: "USD" },
        rate_pct: "0.0800", min_premium: { amount: "25.00", currency: "USD" }, deductible: { kind: "amount", amount: "500.00", percent: null },
        uplift_pct: "10", declare_within_days: 2, notice_days: 30,
      },
      credit: null, notes: "Renewed as HMI/MOC/26/00417.",
    },
  ];
  return rows.map((p) => ({ ...p, status: policyStatus(p) }));
}

export function declarationsSeed(policies: readonly InsurancePolicy[]): InsuranceDeclaration[] {
  const open = policies.find((p) => p.id === POLICY_IDS.open)!;
  const single = policies.find((p) => p.id === POLICY_IDS.single)!;
  const rows: [number, typeof SHIPMENTS[number], InsurancePolicy, string, string | null, InsuranceDeclaration["status"], string | null, boolean][] = [
    [1, SHIPMENTS[0], single, "168400.00", null, "certified", "HMI-SV-C-26-07781", false],
    [2, SHIPMENTS[1], open, "92750.00", null, "declared", null, false],
    [3, SHIPMENTS[2], open, "64300.00", "3850.00", "certified", "HMI-C-26-118842", false],
    [4, SHIPMENTS[3], open, "41980.00", null, "draft", null, false],
    [5, SHIPMENTS[4], open, "77210.00", null, "certified", "HMI-C-26-117305", false],
    [6, SHIPMENTS[5], open, "18600.00", "2940.00", "certified", "HMI-C-26-118990", true],
  ];
  return rows.map(([n, s, policy, invoice, freight, status, cert, late]) => {
    const cur = policy.currency;
    const fig = declarationFigures(policy, { incoterm: s.incoterm, invoice_value: { amount: invoice, currency: cur }, freight: freight ? { amount: freight, currency: cur } : null, uplift_pct: null });
    const declared = status !== "draft";
    return {
      id: decId(n),
      ref: `DEC-2026-${String(300 + n).padStart(4, "0")}`,
      policy_id: policy.id,
      policy_no: policy.policy_no,
      shipment_id: s.id,
      shipment_ref: s.ref,
      buyer_name: PARTIES[s.buyer].name,
      origin: `${s.origin.name}, ${s.origin.country}`,
      destination: `${s.destination.name}, ${s.destination.country}`,
      mode: s.mode,
      departure_date: s.etd,
      goods_description: s.goods,
      incoterm: s.incoterm,
      invoice_value: { amount: invoice, currency: cur },
      freight: freight ? { amount: freight, currency: cur } : null,
      ...fig,
      status,
      certificate_no: cert,
      declared_at: declared ? fromNow(-(late ? 1 : 14) * DAY) : null,
      declared_by_name: declared ? ops.name : null,
      late,
      over_limit: false,
      over_limit_kind: null,
      cancel_reason: null,
      version: declared ? 3 : 1,
      archived_at: null,
      created_at: fromNow(-20 * DAY),
      updated_at: fromNow(-2 * DAY),
    };
  });
}
