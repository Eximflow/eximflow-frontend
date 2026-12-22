/**
 * Reference data the products mock validates against. Units, package and container types are lib/api/reference's
 * datasets (F0 ui). IMDG classes have no mock there yet:
 * F0-STANDIN: replace IMDG_CLASSES and the list_imdg_classes mock with lib/api/reference once it serves them.
 * HS_ENTRIES and TARIFF_LINES are the demo workspace's slice of the schedules: the classification mock uses them for
 * formatted codes, tariff lines and "not in schedule" warnings; searching goes through lib/api/reference.
 */
import { defineMockOp, hasMockOp } from "@/lib/api/core/ops";
import { SHRIMP_TARIFF } from "./hs-review-lines";
import { normalizeHs } from "./logic";
import type { HsEntryRead, ImdgClassRead, TariffLineRead } from "./types";

/** Units, package types and container types come from lib/api/reference (the backend seed), so the mock
 * validates against exactly what the pickers offer. */
export { UNITS } from "@/lib/api/reference/data/units";
export { PACKAGE_TYPES } from "@/lib/api/reference/data/package-types";
export { CONTAINER_TYPES } from "@/lib/api/reference/data/container-types";

export const IMDG_CLASSES: ImdgClassRead[] = [
  { code: "1", class_number: 1, parent_code: null, name: "Explosives", description: "Substances and articles with a mass explosion hazard or projection hazard." },
  { code: "2.1", class_number: 2, parent_code: "2", name: "Flammable gases", description: "Gases which ignite on contact with an ignition source." },
  { code: "2.2", class_number: 2, parent_code: "2", name: "Non-flammable, non-toxic gases", description: "Asphyxiant or oxidizing gases." },
  { code: "2.3", class_number: 2, parent_code: "2", name: "Toxic gases", description: "Gases known to be toxic or corrosive to humans." },
  { code: "3", class_number: 3, parent_code: null, name: "Flammable liquids", description: "Liquids with a flash point not above 60 °C." },
  { code: "4.1", class_number: 4, parent_code: "4", name: "Flammable solids", description: "Readily combustible solids and self-reactive substances." },
  { code: "4.2", class_number: 4, parent_code: "4", name: "Substances liable to spontaneous combustion", description: "Pyrophoric and self-heating substances." },
  { code: "4.3", class_number: 4, parent_code: "4", name: "Dangerous when wet", description: "Substances which emit flammable gases in contact with water." },
  { code: "5.1", class_number: 5, parent_code: "5", name: "Oxidizing substances", description: "May cause or contribute to the combustion of other material." },
  { code: "5.2", class_number: 5, parent_code: "5", name: "Organic peroxides", description: "Thermally unstable organic substances." },
  { code: "6.1", class_number: 6, parent_code: "6", name: "Toxic substances", description: "Liable to cause death or serious injury if swallowed, inhaled or by skin contact." },
  { code: "6.2", class_number: 6, parent_code: "6", name: "Infectious substances", description: "Known or reasonably expected to contain pathogens." },
  { code: "7", class_number: 7, parent_code: null, name: "Radioactive material", description: "Material containing radionuclides." },
  { code: "8", class_number: 8, parent_code: null, name: "Corrosive substances", description: "Cause severe damage to living tissue or other goods." },
  { code: "9", class_number: 9, parent_code: null, name: "Miscellaneous dangerous substances", description: "Including environmentally hazardous substances." },
];

/** A slice of the WCO HS nomenclature (sections, chapters, headings) the fixtures' products fall in. */
export const HS_ENTRIES: HsEntryRead[] = [
  { level: "section", code: "VI", parent_code: null, description: "Products of the chemical or allied industries" },
  { level: "chapter", code: "29", parent_code: "VI", description: "Organic chemicals" },
  { level: "heading", code: "2905", parent_code: "29", description: "Acyclic alcohols and their halogenated, sulphonated, nitrated or nitrosated derivatives" },
  { level: "heading", code: "2915", parent_code: "29", description: "Saturated acyclic monocarboxylic acids and their anhydrides, halides, peroxides and peroxyacids" },
  { level: "chapter", code: "30", parent_code: "VI", description: "Pharmaceutical products" },
  { level: "heading", code: "3004", parent_code: "30", description: "Medicaments consisting of mixed or unmixed products for therapeutic or prophylactic uses, in measured doses" },
  { level: "chapter", code: "32", parent_code: "VI", description: "Tanning or dyeing extracts; dyes, pigments, paints and varnishes" },
  { level: "heading", code: "3204", parent_code: "32", description: "Synthetic organic colouring matter" },
  { level: "chapter", code: "38", parent_code: "VI", description: "Miscellaneous chemical products" },
  { level: "heading", code: "3814", parent_code: "38", description: "Organic composite solvents and thinners" },
  { level: "section", code: "II", parent_code: null, description: "Vegetable products" },
  { level: "chapter", code: "09", parent_code: "II", description: "Coffee, tea, maté and spices" },
  { level: "heading", code: "0904", parent_code: "09", description: "Pepper of the genus Piper; dried or crushed fruits of the genus Capsicum or Pimenta" },
  { level: "heading", code: "0908", parent_code: "09", description: "Nutmeg, mace and cardamoms" },
  { level: "chapter", code: "10", parent_code: "II", description: "Cereals" },
  { level: "heading", code: "1006", parent_code: "10", description: "Rice" },
  { level: "section", code: "XI", parent_code: null, description: "Textiles and textile articles" },
  { level: "chapter", code: "52", parent_code: "XI", description: "Cotton" },
  { level: "heading", code: "5208", parent_code: "52", description: "Woven fabrics of cotton, containing 85 % or more by weight of cotton, weighing not more than 200 g/m²" },
  { level: "chapter", code: "63", parent_code: "XI", description: "Other made up textile articles" },
  { level: "heading", code: "6302", parent_code: "63", description: "Bed linen, table linen, toilet linen and kitchen linen" },
  { level: "section", code: "XIII", parent_code: null, description: "Articles of stone, ceramic products, glass" },
  { level: "chapter", code: "69", parent_code: "XIII", description: "Ceramic products" },
  { level: "heading", code: "6907", parent_code: "69", description: "Ceramic flags and paving, hearth or wall tiles" },
  { level: "section", code: "XVI", parent_code: null, description: "Machinery and mechanical appliances; electrical equipment" },
  { level: "chapter", code: "84", parent_code: "XVI", description: "Nuclear reactors, boilers, machinery and mechanical appliances" },
  { level: "heading", code: "8413", parent_code: "84", description: "Pumps for liquids" },
  { level: "chapter", code: "85", parent_code: "XVI", description: "Electrical machinery and equipment" },
  { level: "heading", code: "8504", parent_code: "85", description: "Electrical transformers, static converters and inductors" },
  { level: "section", code: "XV", parent_code: null, description: "Base metals and articles of base metal" },
  { level: "chapter", code: "73", parent_code: "XV", description: "Articles of iron or steel" },
  { level: "heading", code: "7307", parent_code: "73", description: "Tube or pipe fittings of iron or steel" },
];

function tariff(country: string, schedule: string, code: string, description: string, unit: string | null, edition: string): TariffLineRead {
  const formatted = code.length > 6 ? `${code.slice(0, 4)}.${code.slice(4, 6)}.${code.slice(6)}` : `${code.slice(0, 4)}.${code.slice(4)}`;
  return { country, code, formatted, schedule, hs6: code.slice(0, 6), description, unit, edition };
}

/** National tariff lines: ITC-HS 8 (India), HTS 10 (USA), CN 8 (EU, filed under DE), and a few more. */
export const TARIFF_LINES: TariffLineRead[] = [
  ...SHRIMP_TARIFF,
  tariff("IN", "ITC-HS", "29051220", "Isopropyl alcohol", "KGM", "2026"),
  tariff("IN", "ITC-HS", "29152100", "Acetic acid", "KGM", "2026"),
  tariff("IN", "ITC-HS", "30049099", "Other medicaments in measured doses", "KGM", "2026"),
  tariff("IN", "ITC-HS", "32041610", "Reactive dyes", "KGM", "2026"),
  tariff("IN", "ITC-HS", "09041110", "Pepper, neither crushed nor ground: light black pepper", "KGM", "2026"),
  tariff("IN", "ITC-HS", "09083120", "Cardamom, large (amomum)", "KGM", "2026"),
  tariff("IN", "ITC-HS", "10063020", "Basmati rice", "KGM", "2026"),
  tariff("IN", "ITC-HS", "52083190", "Dyed plain weave cotton fabric, other", "MTR", "2026"),
  tariff("IN", "ITC-HS", "63026010", "Toilet linen and kitchen linen of terry towelling, of cotton", "KGM", "2026"),
  tariff("IN", "ITC-HS", "69072100", "Ceramic tiles, water absorption ≤ 0.5 %", "MTK", "2026"),
  tariff("IN", "ITC-HS", "84137010", "Centrifugal pumps, primarily designed for handling water", "C62", "2026"),
  tariff("IN", "ITC-HS", "73079190", "Flanges of iron or steel, other", "KGM", "2026"),
  tariff("US", "HTS", "2905122000", "Isopropyl alcohol", "KGM", "2026 Revision 1"),
  tariff("US", "HTS", "2915210000", "Acetic acid", "KGM", "2026 Revision 1"),
  tariff("US", "HTS", "3204160000", "Reactive dyes and preparations based thereon", "KGM", "2026 Revision 1"),
  tariff("US", "HTS", "0904110020", "Pepper of the genus Piper, black, neither crushed nor ground", "KGM", "2026 Revision 1"),
  tariff("US", "HTS", "1006304010", "Basmati rice, semi-milled or wholly milled", "KGM", "2026 Revision 1"),
  tariff("US", "HTS", "6302600010", "Towels of cotton terry, dish towels", "DZN", "2026 Revision 1"),
  tariff("US", "HTS", "6907210000", "Ceramic tiles, water absorption ≤ 0.5 %", "MTK", "2026 Revision 1"),
  tariff("DE", "CN", "29051200", "Propan-1-ol and propan-2-ol", "KGM", "CN 2026"),
  tariff("DE", "CN", "29152100", "Acetic acid", "KGM", "CN 2026"),
  tariff("DE", "CN", "32041600", "Reactive dyes", "KGM", "CN 2026"),
  tariff("DE", "CN", "09041100", "Pepper, neither crushed nor ground", "KGM", "CN 2026"),
  tariff("DE", "CN", "63026000", "Toilet linen and kitchen linen, of terry towelling", "KGM", "CN 2026"),
  tariff("AE", "UAE Customs Tariff", "10063010", "Basmati rice", "KGM", "2026"),
  tariff("AE", "UAE Customs Tariff", "09083100", "Cardamoms, neither crushed nor ground", "KGM", "2026"),
  tariff("BR", "NCM", "29152100", "Ácido acético", "KGM", "NCM 2026"),
  tariff("BR", "NCM", "84137010", "Bombas centrífugas submersíveis", "C62", "NCM 2026"),
  tariff("VN", "AHTN", "69072193", "Ceramic tiles, other, of a kind used for flooring", "MTK", "AHTN 2022"),
  tariff("KE", "EAC CET", "63026000", "Toilet linen and kitchen linen, of terry towelling", "KGM", "EAC CET 2022"),
];

/** HS search (`GET /reference/hs`): by code prefix or words of the description. */
export function searchHsEntries(q: string | null | undefined, level?: string | null): HsEntryRead[] {
  const needle = (q ?? "").trim().toLowerCase();
  const digits = normalizeHs(needle);
  return HS_ENTRIES.filter((e) => (!level || e.level === level) && (!needle || (/^\d+$/.test(digits) ? e.code.startsWith(digits) : e.description.toLowerCase().includes(needle))));
}

/** Tariff search (`GET /reference/tariff/{country}`): code prefix (dots and spaces fine) or words. */
export function searchTariffLines(country: string, q: string | null | undefined): TariffLineRead[] {
  const needle = (q ?? "").trim().toLowerCase();
  const digits = normalizeHs(needle);
  return TARIFF_LINES.filter((t) => t.country === country.toUpperCase() && (!needle || (/^\d+$/.test(digits) ? t.code.startsWith(digits) : t.description.toLowerCase().includes(needle))));
}

export function countryHasTariff(country: string): boolean {
  return TARIFF_LINES.some((t) => t.country === country.toUpperCase());
}

let registered = false;

/** Register the IMDG classes mock unless lib/api/reference already serves them. */
export function registerReferenceStandins(): void {
  if (registered) return;
  registered = true;
  if (!hasMockOp("list_imdg_classes")) defineMockOp("list_imdg_classes", () => IMDG_CLASSES);
}
