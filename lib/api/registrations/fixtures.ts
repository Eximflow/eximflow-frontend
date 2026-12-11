import { dayFromNow, fromNow, DAY } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/setup/mock-kit";
import type { Registration, RegistrationType } from "./logic";

const OTHER: RegistrationType = { code: "OTHER", name: "Other registration", hint: "as issued", expires: true, multiple: false, on_trade_documents: false };
const t = (code: string, name: string, hint: string, o: Partial<RegistrationType> = {}): RegistrationType => ({ code, name, hint, expires: false, multiple: false, on_trade_documents: false, ...o });

/** Registration types per pack (`GET /registration-types?country=`), mirrored from the backend packs. */
export const REGISTRATION_TYPES: Record<string, RegistrationType[]> = {
  IN: [
    t("AD_CODE", "AD code (authorised dealer bank code)", "14 digits, one per port of export", { multiple: true }),
    t("LUT", "Letter of Undertaking (GST, export without IGST)", "the ARN of the filed LUT; renew every financial year", { expires: true }),
    t("RCMC", "Registration-cum-Membership Certificate", "as issued by the export promotion council; valid 5 years", { expires: true, multiple: true }),
    t("AEO", "Authorised Economic Operator certificate", "certificate number as issued by CBIC", { expires: true }),
    t("GSTIN", "GST identification number", "2-digit state code, PAN, entity number, Z, check character", { on_trade_documents: true }),
    t("IEC", "Importer-Exporter Code", "the firm's PAN", { on_trade_documents: true }),
    t("PAN", "Permanent Account Number", "5 letters, 4 digits, 1 letter"),
    OTHER,
  ],
  US: [t("EIN", "Employer Identification Number", "9 digits", { on_trade_documents: true }), OTHER],
  AE: [t("TRN", "Tax Registration Number", "15 digits", { on_trade_documents: true }), OTHER],
  KE: [t("PIN", "KRA Personal Identification Number", "A or P + 9 digits + 1 letter", { on_trade_documents: true }), OTHER],
  VN: [t("MST", "Tax code (Mã số thuế)", "10 or 13 digits; 12 for individuals", { on_trade_documents: true }), OTHER],
  CN: [t("USCC", "Unified Social Credit Code", "18 characters", { on_trade_documents: true }), OTHER],
  JP: [t("CORPORATE_NUMBER", "Corporate Number (法人番号)", "13 digits", { on_trade_documents: true }), OTHER],
  ZA: [t("VAT", "VAT registration number", "10 digits starting with 4", { on_trade_documents: true }), OTHER],
  EU: [t("VAT", "VAT identification number", "country prefix + national number", { on_trade_documents: true }), t("EORI", "EORI number", "EU country code + up to 15 letters or digits", { on_trade_documents: true }), OTHER],
  _global: [OTHER],
};

const base = { archived_at: null, document_id: null, issuer: null, notes: null, scope: null, valid_from: null, valid_to: null, warning: null } as const;

/** Meridian Exports' registrations (synthetic numbers that pass the pack checks). */
export function registrationFixtures(): Omit<Registration, "status" | "days_to_expiry">[] {
  const at = (n: number) => fromNow(-n * DAY);
  return [
    { ...base, id: fixtureId(41, 1), country: "IN", type_code: "IEC", type_name: "Importer-Exporter Code", number: "AAACM1234C", issuer: "DGFT", print_on_documents: true, is_primary: false, created_at: at(420), updated_at: at(420), version: 1 },
    { ...base, id: fixtureId(41, 2), country: "IN", type_code: "GSTIN", type_name: "GST identification number", number: "27AAACM1234C1Z4", scope: "Maharashtra", print_on_documents: true, is_primary: false, created_at: at(420), updated_at: at(60), version: 2 },
    { ...base, id: fixtureId(41, 3), country: "IN", type_code: "AD_CODE", type_name: "AD code (authorised dealer bank code)", number: "05100050000017", issuer: "HDFC Bank", scope: "Nhava Sheva (INNSA1)", print_on_documents: false, is_primary: false, created_at: at(400), updated_at: at(400), version: 1 },
    { ...base, id: fixtureId(41, 4), country: "IN", type_code: "AD_CODE", type_name: "AD code (authorised dealer bank code)", number: "05100050000024", issuer: "HDFC Bank", scope: "Mundra (INMUN1)", print_on_documents: false, is_primary: false, created_at: at(300), updated_at: at(300), version: 1 },
    { ...base, id: fixtureId(41, 5), country: "IN", type_code: "LUT", type_name: "Letter of Undertaking (GST, export without IGST)", number: "AD2704250123456", valid_from: dayFromNow(-345), valid_to: dayFromNow(20), print_on_documents: true, is_primary: false, notes: "Renew before the financial year ends.", created_at: at(345), updated_at: at(345), version: 1 },
    { ...base, id: fixtureId(41, 6), country: "IN", type_code: "RCMC", type_name: "Registration-cum-Membership Certificate", number: "CHEMEXCIL/RCMC/2024/1187", issuer: "CHEMEXCIL", valid_from: dayFromNow(-600), valid_to: dayFromNow(1225), print_on_documents: false, is_primary: false, created_at: at(600), updated_at: at(600), version: 1 },
    { ...base, id: fixtureId(41, 7), country: "IN", type_code: "AEO", type_name: "Authorised Economic Operator certificate", number: "INAAACM1234C1F201", issuer: "CBIC", scope: "AEO-T1", valid_from: dayFromNow(-1100), valid_to: dayFromNow(-10), print_on_documents: false, is_primary: false, created_at: at(1100), updated_at: at(1100), version: 1 },
    { ...base, id: fixtureId(41, 8), country: "DE", type_code: "EORI", type_name: "EORI number", number: "DE123456789012345", issuer: "Zoll (German customs)", scope: "EU warehouse, Hamburg", print_on_documents: true, is_primary: false, created_at: at(200), updated_at: at(200), version: 1 },
    { ...base, id: fixtureId(41, 9), country: "AE", type_code: "TRN", type_name: "Tax Registration Number", number: "100123456700003", issuer: "Federal Tax Authority", scope: "Meridian Exports FZE", print_on_documents: true, is_primary: false, created_at: at(120), updated_at: at(120), version: 1 },
    { ...base, id: fixtureId(41, 10), country: "IN", type_code: "OTHER", type_name: "Other registration", number: "APEDA/RC/2019/0456", issuer: "APEDA", valid_from: dayFromNow(-2000), valid_to: dayFromNow(-200), print_on_documents: false, is_primary: false, archived_at: at(150), created_at: at(2000), updated_at: at(150), version: 3 },
  ];
}
