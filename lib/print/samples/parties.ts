/**
 * Synthetic companies for print samples — issuers under seven country packs and buyers, consignees, banks and
 * brokers worldwide. Every name, number and address is invented (CLAUDE.md rule 5).
 */
import type { BankDetails, Issuer, PrintParty, Signatory } from "../types";

/** YYYY-MM-DD `days` from today (UTC). Sample documents stay current. */
export function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- issuers (one per pack)

export const MERIDIAN: Issuer = {
  name: "Demo Exports Pvt Ltd",
  monogram: "ME",
  pack: "IN",
  address: { lines: ["4th Floor, Sapphire Trade Centre", "Ashram Road"], city: "Ahmedabad", postcode: "380009", region: "Gujarat", country: "IN" },
  taxIds: [
    { scheme: "IEC", value: "0816012345" },
    { scheme: "GSTIN", value: "24AAMCM4821K1Z7" },
    { scheme: "PAN", value: "AAMCM4821K" },
  ],
  contact: { phone: "+91 79 4890 2210", email: "exports@demo-exports.example" },
  website: "demo-exports.example",
};

export const HANSEATIC: Issuer = {
  name: "Demo Hanseatic Trade Supplies GmbH",
  monogram: "HT",
  pack: "EU",
  address: { lines: ["Am Sandtorkai 41"], city: "Hamburg", postcode: "20457", country: "DE" },
  taxIds: [
    { scheme: "EORI", value: "DE318274651000" },
    { scheme: "VAT", value: "DE318274651" },
  ],
  contact: { phone: "+49 40 3008 1170", email: "export@hanseatic-supplies.example" },
};

export const SAIGON_DELTA: Issuer = {
  name: "Saigon Delta Foods JSC",
  monogram: "SD",
  pack: "VN",
  address: { lines: ["128 Nguyen Tat Thanh Street", "Ward 13, District 4"], city: "Ho Chi Minh City", country: "VN" },
  taxIds: [{ scheme: "MST", value: "0312345678" }],
  contact: { phone: "+84 28 3940 5521", email: "sales@saigondelta.example" },
};

export const LONE_STAR: Issuer = {
  name: "Demo Lone Star Industrial Exports LLC",
  monogram: "LS",
  pack: "US",
  address: { lines: ["2200 Clinton Drive, Suite 410"], city: "Houston", region: "TX", postcode: "77020", country: "US" },
  taxIds: [{ scheme: "EIN", value: "76-4821937" }],
  contact: { phone: "+1 713 555 0148", email: "orders@lonestar-ix.example" },
};

export const GULF_CRESCENT: Issuer = {
  name: "Demo Gulf Crescent Trading FZE",
  monogram: "GC",
  pack: "AE",
  address: { lines: ["Warehouse LB07, South Zone", "Jebel Ali Free Zone"], city: "Dubai", country: "AE" },
  taxIds: [
    { scheme: "TRN", value: "100482193700003" },
    { scheme: "Trade licence", value: "JAFZA-18842" },
  ],
  contact: { phone: "+971 4 880 4410", email: "trade@gulfcrescent.example" },
};

export const SERRA_VERDE: Issuer = {
  name: "Demo Serra Verde Agroexport Ltda",
  monogram: "SV",
  pack: "BR",
  address: { lines: ["Av. Conselheiro Nébias, 754, 9º andar"], city: "Santos", region: "SP", postcode: "11045-002", country: "BR" },
  taxIds: [
    { scheme: "CNPJ", value: "12.345.678/0001-90" },
    { scheme: "IE", value: "633.112.448.117" },
  ],
  contact: { phone: "+55 13 3211 4870", email: "exportacao@serraverde.example" },
};

export const RIFT_VALLEY: Issuer = {
  name: "Demo Rift Valley Horticulture Ltd",
  monogram: "RV",
  pack: "KE",
  address: { lines: ["Plot 22, Enterprise Road", "Industrial Area"], city: "Nairobi", country: "KE" },
  taxIds: [{ scheme: "KRA PIN", value: "P051234567X" }],
  contact: { phone: "+254 20 555 0190", email: "export@riftvalley-hort.example" },
};

// ---------------------------------------------------------------- buyers, consignees, notify parties

export const NORDHAFEN: PrintParty = {
  name: "Demo Nordhafen Chemie GmbH",
  address: { lines: ["Hafenstraße 118"], city: "Bremen", postcode: "28217", country: "DE" },
  taxIds: [{ scheme: "VAT", value: "DE291847366" }, { scheme: "EORI", value: "DE291847366000" }],
  contact: { name: "Katrin Vogel", phone: "+49 421 555 2201", email: "einkauf@nordhafen.example" },
};

export const AL_NOOR: PrintParty = {
  name: "Demo Noor Industrial Supplies LLC",
  address: { lines: ["Office 1406, Al Khaleej Tower", "Port Saeed, Deira"], city: "Dubai", country: "AE" },
  taxIds: [{ scheme: "TRN", value: "100318774200003" }],
  contact: { name: "Omar Haddad", phone: "+971 4 555 7730" },
};

export const RIYADH_POLY: PrintParty = {
  name: "Riyadh Polymer Trading Est.",
  address: { lines: ["King Fahd Road, Al Olaya"], city: "Riyadh", postcode: "12214", country: "SA" },
  taxIds: [{ scheme: "VAT", value: "310228846600003" }],
  contact: { name: "Faisal Al-Qahtani" },
};

export const ANDINA: PrintParty = {
  name: "Demo Distribuidora Andina S.A.C.",
  address: { lines: ["Av. Néstor Gambetta 6815", "Callao"], city: "Lima", postcode: "07001", country: "PE" },
  taxIds: [{ scheme: "RUC", value: "20548811234" }],
  contact: { name: "Lucía Paredes", email: "compras@andina.example" },
};

export const PAMPA: PrintParty = {
  name: "Demo Pampa Alimentos S.A.",
  address: { lines: ["Av. Pedro de Mendoza 2163"], city: "Buenos Aires", postcode: "C1169", country: "AR" },
  taxIds: [{ scheme: "CUIT", value: "30-71234567-8" }],
};

export const LYON_INGREDIENTS: PrintParty = {
  name: "Lyon Ingrédients SARL",
  address: { lines: ["17 rue de Gerland"], city: "Lyon", postcode: "69007", country: "FR" },
  taxIds: [{ scheme: "TVA", value: "FR42839201744" }, { scheme: "EORI", value: "FR83920174400018" }],
  contact: { name: "Camille Bernard", email: "achats@lyon-ingredients.example" },
};

export const PORTO_ATLANTICO: PrintParty = {
  name: "Demo Porto Atlântico Importadora Ltda",
  address: { lines: ["Rua do Porto, 410, Sala 12"], city: "Itajaí", region: "SC", postcode: "88301-450", country: "BR" },
  taxIds: [{ scheme: "CNPJ", value: "98.765.432/0001-10" }],
  contact: { name: "Rafael Souza" },
};

export const HUAXIN: PrintParty = {
  name: "深圳华信新材料有限公司 (Demo Shenzhen Huaxin New Materials Co., Ltd.)",
  address: { lines: ["南山区科技园南路 88 号"], city: "Shenzhen", region: "Guangdong", postcode: "518057", country: "CN" },
  taxIds: [{ scheme: "USCC", value: "91440300MA5F8X2K7Q" }],
  contact: { name: "Chen Li" },
};

export const PACIFIC_COAST: PrintParty = {
  name: "Demo Pacific Coast Distributors Inc.",
  address: { lines: ["1450 Harbor Way South"], city: "Richmond", region: "CA", postcode: "94804", country: "US" },
  taxIds: [{ scheme: "EIN", value: "94-3381270" }],
  contact: { name: "Dana Whitfield", email: "imports@pacificcoast.example" },
};

export const MAPLE_RIDGE: PrintParty = {
  name: "Demo Maple Ridge Foods Inc.",
  address: { lines: ["3300 Boulevard Industriel"], city: "Laval", region: "QC", postcode: "H7L 4R9", country: "CA" },
  taxIds: [{ scheme: "BN", value: "872341987RM0001" }],
  contact: { name: "Julien Tremblay" },
};

export const NAIROBI_AGRO: PrintParty = {
  name: "Demo Savanna Agro Inputs Ltd",
  address: { lines: ["Mombasa Road, Godown 14"], city: "Nairobi", country: "KE" },
  taxIds: [{ scheme: "KRA PIN", value: "P052233441Q" }],
};

export const ROTTERDAM_FLOWERS: PrintParty = {
  name: "Demo Westland Bloemen Import B.V.",
  address: { lines: ["Middel Broekweg 29"], city: "Honselersdijk", postcode: "2675 KB", country: "NL" },
  taxIds: [{ scheme: "EORI", value: "NL862211459" }],
};

export const JAKARTA_FOODS: PrintParty = {
  name: "PT Nusantara Pangan Sejahtera",
  address: { lines: ["Jl. Yos Sudarso Kav. 89"], city: "Jakarta Utara", postcode: "14350", country: "ID" },
  taxIds: [{ scheme: "NPWP", value: "01.234.567.8-091.000" }],
};

export const GUJARAT_SUPPLIER: PrintParty = {
  name: "Saurashtra Castor Industries",
  address: { lines: ["Survey No. 214, GIDC Estate"], city: "Rajkot", postcode: "360003", region: "Gujarat", country: "IN" },
  taxIds: [{ scheme: "GSTIN", value: "24ABCFS1234L1Z2" }],
  contact: { name: "Hitesh Patel", phone: "+91 281 555 0142" },
};

export const MERIDIAN_WAREHOUSE: PrintParty = {
  name: "Demo Exports Pvt Ltd — Mundra warehouse",
  address: { lines: ["Plot 7, SEZ Logistics Park", "Mundra Port Road"], city: "Mundra", postcode: "370421", region: "Gujarat", country: "IN" },
  contact: { name: "Stores desk", phone: "+91 2838 555 018" },
};

export const NORDIC_TOOLS: PrintParty = {
  name: "Göteborg Verktyg AB",
  address: { lines: ["Lindholmsallén 10"], city: "Göteborg", postcode: "417 55", country: "SE" },
  taxIds: [{ scheme: "VAT", value: "SE556677889901" }],
};

// ---------------------------------------------------------------- banks and service providers

export const BANK_IN: BankDetails = {
  beneficiary: "Demo Exports Pvt Ltd",
  bankName: "Demo Western Demo Harbour Bank Ltd",
  bankAddress: "Navrangpura Branch, Ahmedabad 380009, India",
  account: "50200018427713",
  swift: "WHBKINBBAHD",
  routing: { scheme: "IFSC", value: "WHBK0001842" },
  intermediary: { bankName: "Atlantic Clearing Bank, New York", swift: "ATCBUS33XXX", account: "04-118-772" },
};

export const BANK_DE: BankDetails = {
  beneficiary: "Demo Hanseatic Trade Supplies GmbH",
  bankName: "Demo Elbufer Handelsbank AG",
  bankAddress: "Ballindamm 12, 20095 Hamburg, Germany",
  account: "0418827701",
  iban: "DE44 2003 0000 0418 8277 01",
  swift: "ELBHDEHHXXX",
};

export const BANK_VN: BankDetails = {
  beneficiary: "Saigon Delta Foods JSC",
  bankName: "Mekong Commercial Joint Stock Bank",
  bankAddress: "District 1 Branch, Ho Chi Minh City, Vietnam",
  account: "0071 0004 18823",
  swift: "MKCBVNVXXXX",
  intermediary: { bankName: "Pacific Rim Bank, San Francisco", swift: "PRIMUS6SXXX" },
};

export const BANK_BR: BankDetails = {
  beneficiary: "Demo Serra Verde Agroexport Ltda",
  bankName: "Demo Banco Litoral Paulista S.A.",
  bankAddress: "Agência 0418, Santos – SP, Brasil",
  account: "18827-4",
  swift: "BLPABRSPXXX",
  routing: { scheme: "Agência", value: "0418" },
};

export const BANK_AE: BankDetails = {
  beneficiary: "Demo Gulf Crescent Trading FZE",
  bankName: "Creekside Bank PJSC",
  bankAddress: "Jebel Ali Branch, Dubai, UAE",
  account: "1018 4422 7710 01",
  iban: "AE07 0330 0000 1018 4422 771",
  swift: "CRKBAEADXXX",
};

export const BANK_US: BankDetails = {
  beneficiary: "Demo Lone Star Industrial Exports LLC",
  bankName: "Bayou Commerce Bank, N.A.",
  bankAddress: "910 Travis Street, Houston, TX 77002, USA",
  account: "4471 0028 1934",
  swift: "BAYCUS44XXX",
  routing: { scheme: "ABA", value: "113000609" },
};

export const BANK_KE: BankDetails = {
  beneficiary: "Demo Rift Valley Horticulture Ltd",
  bankName: "Demo Highlands Commercial Bank Ltd",
  bankAddress: "Upper Hill Branch, Nairobi, Kenya",
  account: "0102 8841 7720",
  swift: "HCBLKENXXXX",
};

export const BANK_PARTY_IN: PrintParty = {
  name: "Demo Western Demo Harbour Bank Ltd — Trade Finance Centre",
  address: { lines: ["2nd Floor, Commerce House", "C.G. Road, Navrangpura"], city: "Ahmedabad", postcode: "380009", country: "IN" },
};

export const BANK_PARTY_VN: PrintParty = {
  name: "Mekong Commercial Joint Stock Bank — Trade Services",
  address: { lines: ["45 Le Duan Boulevard, District 1"], city: "Ho Chi Minh City", country: "VN" },
};

export const BANK_PARTY_DE: PrintParty = {
  name: "Demo Elbufer Handelsbank AG — Dokumentengeschäft",
  address: { lines: ["Ballindamm 12"], city: "Hamburg", postcode: "20095", country: "DE" },
};

// ---------------------------------------------------------------- signatories

export function signer(name: string, title: string, place: string, date: string): Signatory {
  return { name, title, place, date, seal: true };
}
