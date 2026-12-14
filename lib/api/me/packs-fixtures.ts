/**
 * Synthetic country-pack metadata for mock mode, shaped like `GET /country-packs`, `GET /country-packs/{code}`
 * and `GET /registration-types`. Names follow each jurisdiction's own vocabulary; nothing here is customer data.
 */
import type { Schema } from "@/lib/api/core/typed";
import { currentDemo, DEMO_WORKSPACES } from "@/lib/auth/demo";

type Detail = Schema<"CountryPackDetail">;
type RegType = Schema<"RegistrationTypeRead">;
type Relief = Schema<"ReliefInfo">;

interface PackSeed {
  code: string;
  name: string;
  currency: string;
  fy: number;
  tariff: string;
  taxIds: [string, string][];
  declarations: [string, string][];
  registrations?: RegType[];
  customs?: string[];
  realises?: boolean;
  /** [code, name, declaration fields, relief terms]: a programme with relief terms is a duty-relief scheme (`kind: relief`), e.g. LIC-01. */
  programmes?: [string, string, string[], Relief?][];
  remittance?: Detail["remittance"];
  realisation?: Detail["realisation"];
}

const reg = (code: string, name: string, hint: string, o: Partial<RegType> = {}): RegType => ({ code, name, hint, expires: false, multiple: false, on_trade_documents: false, ...o });

const SEEDS: PackSeed[] = [
  {
    code: "IN",
    name: "India",
    currency: "INR",
    fy: 4,
    tariff: "ITC-HS",
    taxIds: [["GSTIN", "GSTIN"], ["PAN", "PAN"]],
    declarations: [["SB", "Shipping bill"], ["BE", "Bill of entry"]],
    registrations: [
      reg("IEC", "Importer-exporter code (IEC)", "10 characters, as issued by DGFT", { on_trade_documents: true }),
      reg("GSTIN", "GSTIN", "15 characters, e.g. 27AAACM1234A1Z5", { on_trade_documents: true }),
      reg("AD_CODE", "AD code", "14 digits, one per port", { multiple: true }),
      reg("LUT", "Letter of undertaking (LUT)", "ARN as issued", { expires: true }),
      reg("RCMC", "RCMC", "as issued by the export promotion council", { expires: true }),
    ],
    customs: ["ICEGATE"],
    realises: true,
    programmes: [
      ["RODTEP", "RoDTEP", ["rodtep_claimed"]],
      ["DBK", "Duty drawback", ["drawback_sr_no"]],
      ["IGST_REFUND", "IGST refund on exports", []],
      ["ADVANCE_AUTHORISATION", "Advance Authorisation", [], { authorisation_label: "Advance Authorisation number", authorisation_fact: "authorisation_no", debit: "Bill of entry lines debit the item they import.", discharge: "Shipping bill lines discharge the export obligation.", closing: "Export obligation discharge certificate (EODC)", sources: [] }],
      ["EPCG", "EPCG (capital goods)", [], { authorisation_label: "EPCG authorisation", authorisation_fact: "authorisation_no", debit: "Bill of entry lines debit the capital goods they import.", discharge: "Shipping bill lines discharge the export obligation.", closing: "Export obligation discharge certificate (EODC)", sources: [] }],
    ],
    remittance: { name: "Inward remittance", short_name: "IRM", reference_label: "IRM number", bank_code_label: "IFSC", branch_code_label: "AD code", purpose_codes: [{ code: "P0102", name: "Export of goods", certificate_eligible: true }], sources: [], notes: [] },
    realisation: {
      name: "Export proceeds realisation",
      stages: [
        { code: "shipped", name: "Shipped", recorded_by: "customs", reference_label: "Shipping bill" },
        { code: "realised", name: "Realised", recorded_by: "bank", reference_label: "IRM number" },
        { code: "certified", name: "e-BRC issued", recorded_by: "dgft", reference_label: "e-BRC number" },
      ],
      filing_name: "EDPMS",
      default_months: 15,
      certificate: { name: "e-BRC", completes_stage: "certified", sources: [], notes: [] },
      notes: [],
      requests: [
        {
          kind: "extension",
          authority: "Authorised dealer bank",
          letter_template: "bank_letter",
          required_documents: [],
          limits: [{ key: "extension_months", label: "Extension the bank can grant without RBI", measure: "months", unit: "months", value: "12", currency: null, effective_from: null, effective_to: null, sources: [], verified: true, verify: null, accessed_on: "2026-12-01" }],
          sources: ["https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=11264"],
          notes: [],
          verified: true,
          verify: null,
          accessed_on: "2026-12-01",
        },
        {
          kind: "write_off",
          authority: "Authorised dealer bank",
          letter_template: "bank_letter",
          required_documents: [],
          limits: [],
          sources: ["https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=11264"],
          notes: [],
          verified: true,
          verify: null,
          accessed_on: "2026-12-01",
        },
        {
          kind: "reduction",
          authority: "Authorised dealer bank",
          letter_template: "bank_letter",
          required_documents: [],
          limits: [],
          sources: ["https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=11264"],
          notes: [],
          verified: true,
          verify: null,
          accessed_on: "2026-12-01",
        },
      ],
    },
  },
  {
    code: "US",
    name: "United States",
    currency: "USD",
    fy: 1,
    tariff: "HTSUS",
    taxIds: [["EIN", "EIN"]],
    declarations: [["EEI", "Electronic Export Information (AESDirect)"], ["CBP_7501", "Entry summary (CBP Form 7501)"], ["ISF", "Importer Security Filing (10+2)"]],
    registrations: [
      reg("EIN", "Employer identification number (EIN)", "9 digits, e.g. 12-3456789", { on_trade_documents: true }),
      reg("CBP_BOND", "CBP continuous bond", "bond number as issued by the surety", { expires: true }),
      reg("FDA_FFR", "FDA food facility registration", "11 digits; renewed every two years", { expires: true }),
    ],
    customs: ["ACE"],
    programmes: [["DRAWBACK", "Duty drawback (19 USC 1313)", []], ["FTZ", "Foreign-Trade Zones", []], ["BONDED_WAREHOUSE", "Bonded warehouses", []]],
  },
  {
    code: "EU",
    name: "European Union",
    currency: "EUR",
    fy: 1,
    tariff: "Combined Nomenclature (TARIC)",
    taxIds: [["EORI", "EORI"], ["VAT", "VAT number"]],
    declarations: [["EX", "Export declaration (MRN)"], ["IM", "Import declaration"], ["ENS", "Entry summary declaration (ICS2)"]],
    registrations: [
      reg("EORI", "EORI number", "country code + up to 15 characters, e.g. DE123456789012345", { on_trade_documents: true }),
      reg("VAT", "VAT number", "country code + national number, e.g. DE123456789", { on_trade_documents: true }),
      reg("AEO", "AEO certificate", "as issued", { expires: true }),
      reg("REX", "Registered exporter (REX) number", "country code + REX + number", { on_trade_documents: true }),
    ],
    customs: ["AES", "ATLAS", "NCTS"],
    programmes: [
      ["INWARD_PROCESSING", "Inward processing", [], { authorisation_label: "Inward processing authorisation", authorisation_fact: "authorisation_no", debit: "Import declaration lines debit the goods placed under the procedure.", discharge: "Export declaration lines discharge the procedure.", closing: "Bill of discharge", sources: [] }],
      ["OUTWARD_PROCESSING", "Outward processing", []], ["CUSTOMS_WAREHOUSING", "Customs warehousing", []],
    ],
  },
  {
    code: "GB",
    name: "United Kingdom",
    currency: "GBP",
    fy: 4,
    tariff: "UK Global Tariff",
    taxIds: [["VAT", "VAT registration number"], ["EORI", "EORI number"]],
    declarations: [["EX", "Export declaration (CDS)"], ["IM", "Import declaration (CDS)"], ["ENS", "Entry summary declaration (S&S GB)"]],
    registrations: [
      reg("EORI", "EORI number", "GB + 12 digits, e.g. GB123456789000", { on_trade_documents: true }),
      reg("VAT", "VAT registration number", "GB + 9 digits, e.g. GB123456789", { on_trade_documents: true }),
      reg("DDA", "Duty deferment account", "7 digits", { expires: false }),
      reg("AEO", "AEO certificate", "as issued by HMRC", { expires: true }),
    ],
    customs: ["CDS", "NCTS"],
    programmes: [["INWARD_PROCESSING", "Inward processing", []], ["DUTY_DEFERMENT", "Duty deferment", []], ["FREEPORTS", "Freeports", []]],
  },
  {
    code: "AE",
    name: "United Arab Emirates",
    currency: "AED",
    fy: 1,
    tariff: "GCC Common Customs Tariff",
    taxIds: [["TRN", "Tax registration number (TRN)"]],
    declarations: [["EXP", "Export declaration"], ["IMP", "Import declaration"], ["TRS", "Transit declaration"]],
    registrations: [
      reg("TRN", "Tax registration number (TRN)", "15 digits", { on_trade_documents: true }),
      reg("CUSTOMS_CODE", "Customs client code", "as issued by the emirate's customs"),
      reg("TRADE_LICENCE", "Trade licence", "as issued by the economic department or free zone", { expires: true, on_trade_documents: true }),
    ],
    customs: ["Mirsal 2", "ATLP"],
    programmes: [["FREE_ZONE", "Free zones (e.g. JAFZA)", []], ["DUTY_SUSPENSION", "Customs duty suspension / bonded warehouses", []], ["REEXPORT_REFUND", "GCC duty refund on re-export", []]],
  },
  {
    code: "BR",
    name: "Brazil",
    currency: "BRL",
    fy: 1,
    tariff: "Mercosur Common Nomenclature (NCM)",
    taxIds: [["CNPJ", "CNPJ"], ["CPF", "CPF"]],
    declarations: [["DUE", "Declaração Única de Exportação (DU-E)"], ["DUIMP", "Declaração Única de Importação (DUIMP)"]],
    registrations: [
      reg("CNPJ", "CNPJ", "14 digits, e.g. 11.222.333/0001-81", { on_trade_documents: true }),
      reg("RADAR", "RADAR (Siscomex enablement)", "modality as granted by Receita Federal"),
      reg("IE", "State registration (inscrição estadual)", "as issued by the state"),
    ],
    customs: ["Portal Único Siscomex"],
    programmes: [["DRAWBACK", "Drawback (suspension or exemption)", []], ["REINTEGRA", "Reintegra", []], ["RECOF", "RECOF bonded processing", []]],
  },
  {
    code: "CN",
    name: "China",
    currency: "CNY",
    fy: 1,
    tariff: "China Customs Tariff",
    taxIds: [["USCC", "Unified social credit code"]],
    declarations: [["EXP", "Export goods declaration (出口货物报关单)"], ["IMP", "Import goods declaration (进口货物报关单)"]],
    registrations: [
      reg("USCC", "Unified social credit code", "18 characters", { on_trade_documents: true }),
      reg("CUSTOMS_CODE", "Customs registration code", "10 characters, as filed with GACC"),
      reg("FOREIGN_TRADE", "Foreign trade operator filing", "as filed with MOFCOM"),
    ],
    customs: ["China International Trade Single Window"],
    programmes: [["VAT_REBATE", "Export VAT rebate (出口退税)", []], ["PROCESSING_TRADE", "Processing trade (bonded materials)", []], ["BONDED_ZONE", "Comprehensive bonded zones", []]],
  },
  {
    code: "VN",
    name: "Vietnam",
    currency: "VND",
    fy: 1,
    tariff: "Vietnam Customs Tariff",
    taxIds: [["MST", "Tax code (MST)"]],
    declarations: [["EXP", "Export declaration (tờ khai xuất khẩu)"], ["IMP", "Import declaration (tờ khai nhập khẩu)"]],
    registrations: [
      reg("MST", "Tax code (MST)", "10 or 13 digits", { on_trade_documents: true }),
      reg("ERC", "Enterprise registration certificate", "as issued by the provincial planning department"),
    ],
    customs: ["VNACCS/VCIS"],
    programmes: [["PROCESSING", "Processing / export production duty exemption", []], ["DUTY_REFUND", "Import duty refund on re-export", []], ["EPE", "Export processing enterprises and zones", []]],
  },
  {
    code: "KE",
    name: "Kenya",
    currency: "KES",
    fy: 7,
    tariff: "EAC Common External Tariff",
    taxIds: [["PIN", "KRA PIN"]],
    declarations: [["EXP", "Export entry"], ["IMP", "Import entry"]],
    registrations: [
      reg("PIN", "KRA PIN", "A or P, 9 digits, 1 letter, e.g. P051234567Q", { on_trade_documents: true }),
      reg("KENTRADE", "KenTrade single window account", "as issued"),
      reg("EXPORT_LICENCE", "Export licence (KEPHIS / AFA)", "for regulated produce", { expires: true }),
    ],
    customs: ["iCMS", "KenTrade"],
    programmes: [["EPZ", "Export processing zones", []], ["MUB", "Manufacturing under bond", []], ["DUTY_REMISSION", "Duty remission scheme", []]],
  },
  {
    code: "TR",
    name: "Türkiye",
    currency: "TRY",
    fy: 1,
    tariff: "Turkish Customs Tariff (GTİP)",
    taxIds: [["VKN", "Tax identification number (VKN)"]],
    declarations: [["EX", "Export declaration (ihracat beyannamesi)"], ["IM", "Import declaration (ithalat beyannamesi)"]],
    registrations: [
      reg("VKN", "Tax identification number (VKN)", "10 digits", { on_trade_documents: true }),
      reg("EXPORTER_UNION", "Exporters' association membership", "as registered with TİM"),
      reg("AEO", "Authorised economic operator (YYS)", "as issued", { expires: true }),
    ],
    customs: ["BILGE"],
    programmes: [["DIIB", "Inward processing authorisation (DİİB)", []], ["FREE_ZONE", "Free zones", []]],
  },
  {
    code: "MX",
    name: "Mexico",
    currency: "MXN",
    fy: 1,
    tariff: "TIGIE",
    taxIds: [["RFC", "RFC"]],
    declarations: [["PED", "Pedimento"]],
    customs: ["VUCEM"],
    programmes: [["IMMEX", "IMMEX (temporary imports for export)", [], { authorisation_label: "IMMEX programme authorisation", authorisation_fact: "authorisation_no", debit: "Import pedimento lines debit the goods imported temporarily.", discharge: "Export pedimento lines discharge the temporary imports.", closing: "Annual IMMEX report", sources: [] }]],
  },
  {
    code: "JP",
    name: "Japan",
    currency: "JPY",
    fy: 4,
    tariff: "Japan Customs Tariff",
    taxIds: [["CORP_NO", "Corporate number"]],
    declarations: [["EXP", "Export declaration"], ["IMP", "Import declaration"]],
    customs: ["NACCS"],
  },
  {
    code: "ZA",
    name: "South Africa",
    currency: "ZAR",
    fy: 3,
    tariff: "SACU Tariff",
    taxIds: [["VAT", "VAT number"]],
    declarations: [["SAD500", "Customs clearance declaration (SAD 500)"]],
    customs: ["SARS eFiling"],
  },
];

export const MOCK_HOME_PACK = "IN";
export const MOCK_ENABLED_PACKS = ["IN", "US", "EU", "GB", "AE"];

/** Packs each demo workspace starts with: its home pack plus the markets it trades with. */
const DEFAULT_ENABLED: Record<string, readonly string[]> = { IN: MOCK_ENABLED_PACKS, EU: ["EU", "GB", "US", "TR", "CN"] };

/** The signed-in demo workspace's home pack (Meridian Exports → IN, Nordhafen Handel → EU). */
export function mockHomePack(): string {
  const org = currentDemo()?.org;
  const ws = DEMO_WORKSPACES.find((w) => w.org === org) ?? DEMO_WORKSPACES[0];
  return EU_MEMBERS.has(ws.country) ? "EU" : ws.country;
}

/** The packs a workspace with this home pack has on before anyone changes them. */
export function mockDefaultEnabled(home: string): string[] {
  return [...(DEFAULT_ENABLED[home] ?? [home, "US", "EU"])];
}

/**
 * Pack tiers (backend `app/packs/coverage.py`, ADR 0300): India is the demo's Deep pack; the others are Basic.
 * Synthetic bases and gaps, one per tier row, in the backend's row order.
 */
const TIER_ROWS: readonly [Detail["tier_rows"][number]["row"], string, string][] = [
  ["tax_ids", "Published check digit: GSTIN, PAN, IEC.", "A tax id with a validator and a check digit, or a fact that it has none."],
  ["registrations", "Registrations with validators: IEC, AD code.", "The registrations a trader needs, with their formats."],
  ["invoice_tax", "Zero-rated exports under bond or LUT, IGST on payment.", "The tax treatment of exports and imports on invoices."],
  ["destination", "Destination rules for exports to every region.", "What the destination asks for, by country."],
  ["export_declaration", "Shipping bill fields and filing on ICEGATE.", "The export declaration's fields and where it is filed."],
  ["import_declaration", "Bill of entry fields and filing on ICEGATE.", "The import declaration's fields and where it is filed."],
  ["proceeds", "Export proceeds realised within 15 months (FEMA).", "The rule for bringing export proceeds home, or a fact that there is none."],
  ["incentives", "RoDTEP, duty drawback and IGST refund with dated rates.", "The incentive programmes with their rates, or a fact that there are none."],
  ["fiscal_year_numbering", "April–March year; invoice numbers up to 16 characters.", "The fiscal year and invoice numbering rules."],
  ["retention", "Records kept 72 months after the annual return is due (CGST Act).", "How long trade records must be kept."],
  ["residency", "Data may be held outside India.", "Where the workspace's data may be held."],
];

function tierOf(code: string): Pick<Detail, "tier" | "tier_label" | "facts_verified" | "facts_to_verify" | "tier_rows"> {
  const deep = code === "IN";
  return {
    tier: deep ? "deep" : "basic",
    tier_label: deep ? "Deep" : "Basic",
    facts_verified: deep ? 46 : 6,
    facts_to_verify: deep ? 2 : 9,
    tier_rows: TIER_ROWS.map(([row, basis, missing]) => (deep ? { row, depth: "deep", basis, missing: null } : { row, depth: "basic", basis: "Not described in the demo data yet.", missing })),
  };
}

function detail(s: PackSeed, enabled: readonly string[], home: string): Detail {
  return {
    code: s.code,
    name: s.name,
    default_currency: s.currency,
    home: s.code === home,
    enabled: enabled.includes(s.code),
    realises_proceeds: !!s.realises,
    incentive_programmes: s.programmes?.length ?? 0,
    parameters: 0,
    fiscal_year_start_month: s.fy,
    tariff: s.tariff,
    tax_ids: s.taxIds.map(([code, name]) => ({ code, name })),
    declarations: s.declarations.map(([code, name]) => ({ code, name })),
    registrations: (s.registrations ?? []).map(({ code, name }) => ({ code, name })),
    customs_systems: s.customs ?? [],
    // The mock describes each programme by name only: no claim windows or steps; only duty-relief schemes carry relief terms (kind "relief"), the rest are "incentive".
    programmes: (s.programmes ?? []).map(([code, name, declaration_fields, relief]) => ({ code, name, declaration_fields, kind: relief ? "relief" : "incentive", direction: relief ? "both" : "export", effective_from: null, effective_to: null, in_force: true, windows: [], claim_types: [], steps: [], records: [], relief: relief ?? null, notes: [], sources: [], verified: true, verify: null })),
    realisation: s.realisation ?? null,
    remittance: s.remittance ?? null,
    parameters_list: [],
    notes: [],
    sources: [],
    // Pack depth, calendars, numbering and the rest are computed by the backend from pack data the mock doesn't carry.
    capabilities: [],
    ...tierOf(s.code),
    advance_filings: [],
    export_control_regimes: [],
    calendar: [],
    customs_value: [],
    document_languages: [],
    e_invoice: [],
    numbering: [],
    residency: null,
    retention: [],
    tax_treatments: [],
  };
}

export function mockPackDetails(enabled: readonly string[], home: string): Detail[] {
  return SEEDS.map((s) => detail(s, enabled, home));
}

export function mockRegistrationTypes(country: string): RegType[] {
  const seed = SEEDS.find((s) => s.code === country) ?? SEEDS.find((s) => s.code === "EU" && EU_MEMBERS.has(country));
  const own = seed?.registrations ?? seed?.taxIds.map(([code, name]) => reg(code, name, "as issued", { on_trade_documents: true })) ?? [];
  return [...own, reg("OTHER", "Other registration", "as issued", { expires: true })];
}

export const EU_MEMBERS = new Set(["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"]);

/** The duty-relief programme (with its relief terms) of a pack, as the mock describes it; null when the pack has none by that code. */
export function mockReliefProgramme(packCode: string, programmeCode: string): { name: string; relief: Relief } | null {
  const row = SEEDS.find((x) => x.code === packCode)?.programmes?.find(([code, , , relief]) => code === programmeCode && relief);
  return row?.[3] ? { name: row[1], relief: row[3] } : null;
}
