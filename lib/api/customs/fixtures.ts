/**
 * Synthetic customs records for the demo: Indian shipping bills at every stage (draft, filed, LEO granted, EGM
 * filed, cancelled), a bill of entry with its out-of-charge, a US EEI and an EU export declaration from the
 * group's overseas warehouses, and customs broker jobs with documents sent, charges and checklist versions
 * (returned with corrections, then approved). Dates are relative to today.
 */
import { DAY } from "@/lib/api/core/mock";
import { PARTY, uid } from "./directory";
import type { FieldValue } from "./logic";
import { gstinCheckChar } from "./packs";
import type { ChecklistStatus, CustomsEffect, DeclarationStatus, DocumentSentVia } from "./types";

export const isoDay = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
export const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

export interface DeclarationSeed {
  id: string;
  shipment: number;
  country: string;
  type_code: string;
  status: DeclarationStatus;
  number: string | null;
  dateDays: number | null;
  office: string | null;
  currency: string;
  value: string;
  rate: string | null;
  base_value?: string | null;
  data: Record<string, FieldValue>;
  lines: { description: string; tariff_code: string; quantity: string; unit: string; value: string; data?: Record<string, FieldValue> }[];
  events: { kind: string; effect: CustomsEffect; days: number; ref?: string; note?: string }[];
  createdDaysAgo: number;
  cancel_reason?: string;
  notes?: string;
}

const GSTIN = `27AAACM4471K1Z${gstinCheckChar("27AAACM4471K1Z")}`;
const SB_DATA_LUT = { sb_type: "drawback", igst_status: "lut", lut_arn: "AD270326001234X", ad_code: "02700951000009", iec: "AAACM4471K", gstin: GSTIN } as const;

export const DECLARATION_IDS = {
  sb0418: uid("cd:sb:0418"),
  sb0402: uid("cd:sb:0402"),
  sb0409: uid("cd:sb:0409"),
  sb0412: uid("cd:sb:0412"),
  sb0421: uid("cd:sb:0421"),
  sb0390: uid("cd:sb:0390"),
  sb0351: uid("cd:sb:0351"),
  boe0031: uid("cd:boe:0031"),
  eei0007: uid("cd:eei:0007"),
  mrn0012: uid("cd:mrn:0012"),
  sb0380: uid("cd:sb:0380"),
} as const;

export function declarationSeeds(): DeclarationSeed[] {
  return [
    {
      id: DECLARATION_IDS.sb0418,
      shipment: 1,
      country: "IN",
      type_code: "SHIPPING_BILL",
      status: "completed",
      number: "4417823",
      dateDays: -10,
      office: "INMUN1",
      currency: "USD",
      value: "121800.00",
      rate: "83.42",
      data: { ...SB_DATA_LUT },
      lines: [
        { description: "Cumin seeds, whole, machine cleaned, 99% purity", tariff_code: "09093129", quantity: "40000", unit: "KGS", value: "121800.00", data: { scheme_code: "19", rodtep: true, drawback: true, drawback_serial_no: "090901B" } },
      ],
      events: [
        { kind: "leo", effect: "cleared", days: -8 },
        { kind: "egm", effect: "exited", days: -6, ref: "2261847" },
      ],
      createdDaysAgo: 11,
    },
    {
      id: DECLARATION_IDS.sb0402,
      shipment: 3,
      country: "IN",
      type_code: "SHIPPING_BILL",
      status: "completed",
      number: "3982164",
      dateDays: -27,
      office: "INNSA1",
      currency: "JPY",
      value: "14120000",
      rate: "0.5561",
      data: { ...SB_DATA_LUT, sb_type: "free" },
      lines: [
        { description: "Machined valve bodies, carbon steel, ASTM A216 WCB", tariff_code: "84819090", quantity: "1440", unit: "NOS", value: "9884000", data: { scheme_code: "00", rodtep: true } },
        { description: "Valve bonnets, machined", tariff_code: "84819090", quantity: "720", unit: "NOS", value: "4236000", data: { scheme_code: "00", rodtep: true } },
      ],
      events: [
        { kind: "leo", effect: "cleared", days: -25 },
        { kind: "egm", effect: "exited", days: -23, ref: "2259410" },
      ],
      createdDaysAgo: 28,
    },
    {
      id: DECLARATION_IDS.sb0409,
      shipment: 6,
      country: "IN",
      type_code: "SHIPPING_BILL",
      status: "filed",
      number: "4502917",
      dateDays: -4,
      office: "INMAA1",
      currency: "USD",
      value: "79800.00",
      rate: "83.55",
      data: { ...SB_DATA_LUT },
      lines: [{ description: "Combed cotton yarn Ne 30/1, single, for knitting", tariff_code: "52052410", quantity: "19000", unit: "KGS", value: "79800.00", data: { scheme_code: "19", rodtep: true, drawback: true, drawback_serial_no: "5205B" } }],
      events: [],
      createdDaysAgo: 4,
      notes: "LEO held: customs asked for the yarn count test report.",
    },
    {
      id: DECLARATION_IDS.sb0412,
      shipment: 7,
      country: "IN",
      type_code: "SHIPPING_BILL",
      status: "draft",
      number: null,
      dateDays: null,
      office: "INMUN1",
      currency: "USD",
      value: "45200.00",
      rate: "83.48",
      data: { sb_type: "drawback", igst_status: "lut", lut_arn: "AD270326001234X" },
      lines: [{ description: "Cumin seeds, machine cleaned", tariff_code: "09093129", quantity: "15000", unit: "KGS", value: "45200.00", data: { scheme_code: "19", rodtep: true, drawback: true, drawback_serial_no: "090901B" } }],
      events: [],
      createdDaysAgo: 1,
    },
    {
      id: DECLARATION_IDS.sb0421,
      shipment: 10,
      country: "IN",
      type_code: "SHIPPING_BILL",
      status: "cleared",
      number: "812233",
      dateDays: -6,
      office: "INMUN1",
      currency: "USD",
      value: "148000.00",
      rate: "83.38",
      data: { sb_type: "dutiable", igst_status: "igst_paid", igst_amount: "2220396.00", ad_code: "02700951000009", iec: "AAACM4471K" },
      lines: [{ description: "Forged steel crankshafts for diesel engines", tariff_code: "84831010", quantity: "640", unit: "NOS", value: "148000.00", data: { rodtep: true } }],
      events: [{ kind: "leo", effect: "cleared", days: -4 }],
      createdDaysAgo: 7,
    },
    {
      id: DECLARATION_IDS.sb0390,
      shipment: 9,
      country: "IN",
      type_code: "SHIPPING_BILL",
      status: "completed",
      number: "4388102",
      dateDays: -12,
      office: "INNSA1",
      currency: "EUR",
      value: "81200.00",
      rate: "90.12",
      data: { ...SB_DATA_LUT },
      lines: [{ description: "Woven cotton twill fabric, dyed, 240 gsm", tariff_code: "52083290", quantity: "46500", unit: "MTR", value: "81200.00", data: { scheme_code: "60", rodtep: true, drawback_serial_no: "5208A" } }],
      events: [
        { kind: "leo", effect: "cleared", days: -10 },
        { kind: "egm", effect: "exited", days: -8, ref: "2263114" },
        { kind: "amendment", effect: "amended", days: -7, ref: "AMD/26/1180", note: "Net weight corrected from 9,460 kg to 9,640 kg." },
      ],
      createdDaysAgo: 13,
    },
    {
      id: DECLARATION_IDS.sb0351,
      shipment: 17,
      country: "IN",
      type_code: "SHIPPING_BILL",
      status: "completed",
      number: "3711980",
      dateDays: -75,
      office: "INNSA1",
      currency: "EUR",
      value: "61900.00",
      rate: "89.70",
      data: { ...SB_DATA_LUT },
      lines: [{ description: "Reactive dyes, Reactive Red 195", tariff_code: "32041610", quantity: "9600", unit: "KGS", value: "61900.00", data: { scheme_code: "19", rodtep: true, drawback: true, drawback_serial_no: "3204A" } }],
      events: [
        { kind: "leo", effect: "cleared", days: -73 },
        { kind: "egm", effect: "exited", days: -71, ref: "2238877" },
      ],
      createdDaysAgo: 76,
    },
    {
      id: DECLARATION_IDS.boe0031,
      shipment: 12,
      country: "IN",
      type_code: "BILL_OF_ENTRY",
      status: "cleared",
      number: "6120455",
      dateDays: -5,
      office: "INNSA1",
      currency: "USD",
      value: "19240.00",
      rate: "83.51",
      data: { boe_type: "home_consumption", iec: "AAACM4471K" },
      lines: [{ description: "HDPE drums 200 L with closures", tariff_code: "39231090", quantity: "2400", unit: "NOS", value: "19240.00" }],
      events: [{ kind: "ooc", effect: "cleared", days: -3, ref: "OOC/NSA/26/88412" }],
      createdDaysAgo: 6,
    },
    {
      id: DECLARATION_IDS.eei0007,
      shipment: 13,
      country: "US",
      type_code: "EEI",
      status: "cleared",
      number: "X20261128004417",
      dateDays: -3,
      office: "5301",
      currency: "USD",
      value: "59800.00",
      rate: null,
      data: {},
      lines: [{ description: "Isopropyl alcohol, 64 drums (UN 1219)", tariff_code: "2905120000", quantity: "12800", unit: "KG", value: "59800.00" }],
      events: [{ kind: "release", effect: "cleared", days: -2, ref: "ITN X20261128004417" }],
      createdDaysAgo: 3,
      notes: "Filed by Demo Gulfport Customs Brokerage through AESDirect.",
    },
    {
      id: DECLARATION_IDS.mrn0012,
      shipment: 14,
      country: "DE",
      type_code: "EXPORT_DECLARATION",
      status: "filed",
      number: "26DE852100004417E3",
      dateDays: -1,
      office: "DE004851",
      currency: "EUR",
      value: "38900.00",
      rate: null,
      data: {},
      lines: [{ description: "Cold-chain packaging film, LDPE, 18 pallets", tariff_code: "39201025", quantity: "7200", unit: "KG", value: "38900.00" }],
      events: [],
      createdDaysAgo: 1,
    },
    {
      id: DECLARATION_IDS.sb0380,
      shipment: 16,
      country: "IN",
      type_code: "SHIPPING_BILL",
      status: "cancelled",
      number: "4120558",
      dateDays: -36,
      office: "INMAA1",
      currency: "USD",
      value: "24800.00",
      rate: "83.30",
      data: { ...SB_DATA_LUT, sb_type: "free" },
      lines: [{ description: "Polyester filament yarn 150D/48F", tariff_code: "54024700", quantity: "8000", unit: "KGS", value: "24800.00", data: { scheme_code: "00", rodtep: true } }],
      events: [],
      createdDaysAgo: 37,
      cancel_reason: "Order cancelled by the buyer before LEO; shipping bill withdrawn on ICEGATE.",
    },
  ];
}

export interface JobSeed {
  id: string;
  shipment: number;
  broker: string | null;
  broker_job_ref: string | null;
  notes: string | null;
  createdDaysAgo: number;
  documents_sent: { shipment: number; code: string; daysAgo: number; via: DocumentSentVia; note?: string }[];
  charges: { description: string; currency: string; amount: string; tax_amount?: string; invoice_ref?: string }[];
  checklists: { shipment: number; code: string; nth: number; daysAgo: number; status: ChecklistStatus; decidedDaysAgo?: number; note?: string; decision_note?: string; corrections?: { field: string; expected: string; found: string; note?: string }[] }[];
}

export function jobSeeds(): JobSeed[] {
  return [
    {
      id: uid("cj:0418"),
      shipment: 1,
      broker: PARTY["mundra-cha"],
      broker_job_ref: "KCC/MUN/26/7731",
      notes: "Stuffing at the factory; examination waived (AEO T1).",
      createdDaysAgo: 14,
      documents_sent: [
        { shipment: 1, code: "CI", daysAgo: 13, via: "email" },
        { shipment: 1, code: "PL", daysAgo: 13, via: "email" },
      ],
      charges: [
        { description: "Agency charges", currency: "INR", amount: "4500.00", tax_amount: "810.00", invoice_ref: "KCC/INV/26/2210" },
        { description: "Documentation and EDI filing", currency: "INR", amount: "1200.00", tax_amount: "216.00", invoice_ref: "KCC/INV/26/2210" },
        { description: "Transport to CFS", currency: "INR", amount: "8500.00", tax_amount: "425.00", invoice_ref: "KCC/INV/26/2211" },
      ],
      checklists: [
        {
          shipment: 1,
          code: "CUSTOMS_CHECKLIST",
          nth: 0,
          daysAgo: 12,
          status: "returned",
          decidedDaysAgo: 12,
          decision_note: "Two fields don't match the invoice; please correct and resend.",
          corrections: [
            { field: "FOB value (USD)", expected: "121,800.00", found: "126,450.00", note: "The CFR value was entered; deduct freight." },
            { field: "Drawback serial number", expected: "090901B", found: "090901" },
          ],
        },
        { shipment: 1, code: "CUSTOMS_CHECKLIST", nth: 1, daysAgo: 11, status: "approved", decidedDaysAgo: 11 },
      ],
    },
    {
      id: uid("cj:0409"),
      shipment: 6,
      broker: PARTY["shah-cha"],
      broker_job_ref: "SHAH/MAA/1184",
      notes: null,
      createdDaysAgo: 5,
      documents_sent: [
        { shipment: 6, code: "CI", daysAgo: 5, via: "email" },
        { shipment: 6, code: "PL", daysAgo: 5, via: "email" },
      ],
      charges: [{ description: "Agency charges", currency: "INR", amount: "4000.00", tax_amount: "720.00" }],
      checklists: [{ shipment: 6, code: "CUSTOMS_CHECKLIST", nth: 0, daysAgo: 4, status: "approved", decidedDaysAgo: 4 }],
    },
    {
      id: uid("cj:0412"),
      shipment: 7,
      broker: PARTY["shah-cha"],
      broker_job_ref: "SHAH/MUN/1201",
      notes: null,
      createdDaysAgo: 3,
      documents_sent: [
        { shipment: 7, code: "CI", daysAgo: 3, via: "email" },
        { shipment: 7, code: "PL", daysAgo: 3, via: "courier", note: "Originals by courier for the phytosanitary application." },
      ],
      charges: [],
      checklists: [{ shipment: 7, code: "CUSTOMS_CHECKLIST", nth: 0, daysAgo: 0, status: "pending", note: "Received by email from Shah & Co." }],
    },
    {
      id: uid("cj:0415"),
      shipment: 8,
      broker: PARTY["mundra-cha"],
      broker_job_ref: null,
      notes: "Waiting for the COA before filing.",
      createdDaysAgo: 1,
      documents_sent: [{ shipment: 8, code: "CI", daysAgo: 1, via: "email" }],
      charges: [],
      checklists: [],
    },
    {
      id: uid("cj:usx0007"),
      shipment: 13,
      broker: PARTY["gulfport-broker"],
      broker_job_ref: "GCB-HOU-55812",
      notes: null,
      createdDaysAgo: 4,
      documents_sent: [{ shipment: 13, code: "CI", daysAgo: 4, via: "portal" }],
      charges: [
        { description: "EEI filing (AESDirect)", currency: "USD", amount: "45.00" },
        { description: "Hazmat documentation", currency: "USD", amount: "120.00" },
      ],
      checklists: [],
    },
    {
      id: uid("cj:eux0012"),
      shipment: 14,
      broker: PARTY["elbe-forwarding"],
      broker_job_ref: "ELF-HAM-26-30917",
      notes: null,
      createdDaysAgo: 2,
      documents_sent: [
        { shipment: 14, code: "CI", daysAgo: 2, via: "email" },
        { shipment: 14, code: "PL", daysAgo: 2, via: "email" },
      ],
      charges: [{ description: "Export declaration (ATLAS/AES)", currency: "EUR", amount: "65.00", tax_amount: "12.35" }],
      checklists: [],
    },
  ];
}

