/**
 * Synthetic bills lodged with banks: under LC, D/P, D/A and direct, at every stage (draft, with the bank,
 * accepted with a maturity, overdue, settled, refused), with discrepancies and their resolution. Plus the bank
 * facilities (packing credit, PCFC, bill discounting) for BNK-05. Dates are relative to today.
 */
import { PARTY, docId, sid, uid } from "@/lib/api/customs/directory";
import { LC_IDS, isoDay } from "@/lib/api/lc/fixtures";
import type { BankRoute, BankSubmissionStatus, DiscrepancyResolution, FacilityKind } from "./types";

export interface SubmissionSeed {
  id: string;
  ref: string;
  route: BankRoute;
  status: BankSubmissionStatus;
  lc_id: string | null;
  bank: string;
  drawee: string | null;
  account: string | null;
  currency: string;
  amount: string;
  tenor_days: number;
  tenor_text: string | null;
  shipments: number[];
  documents: { shipment: number; code: string; originals?: number; copies?: number }[];
  counterparty_bank: string | null;
  bank_reference: string | null;
  createdDaysAgo: number;
  submittedDaysAgo?: number;
  forwardedDaysAgo?: number;
  acceptance?: { daysAgo: number; maturityDays: number; ref: string };
  settled?: { daysAgo: number; amount?: string };
  reason?: string;
  notes?: string;
  discrepancies?: { description: string; document_type_code: string | null; fee?: [string, string]; raisedDaysAgo: number; status: DiscrepancyResolution; resolvedDaysAgo?: number; note?: string }[];
}

export const SUBMISSION_IDS = {
  alNoor: uid("bs:al-noor:0418"),
  alNoorDraft: uid("bs:al-noor:0431"),
  naniwa: uid("bs:naniwa:0402"),
  alNoorOld: uid("bs:al-noor:0377"),
  lyon: uid("bs:lyon:0390"),
  lyonOverdue: uid("bs:lyon:0351"),
  savannah: uid("bs:savannah:0421"),
  eux: uid("bs:eux:0012"),
  refused: uid("bs:hanoi:0380"),
} as const;

const USD_ACCT = uid("acct:harbour:usd");
const EUR_ACCT = uid("acct:harbour:eur");

export function submissionSeeds(): SubmissionSeed[] {
  return [
    {
      id: SUBMISSION_IDS.alNoor,
      ref: "BS-26-0011",
      route: "lc",
      status: "forwarded",
      lc_id: LC_IDS.alNoor,
      bank: PARTY["harbour-bank"],
      drawee: null,
      account: USD_ACCT,
      currency: "USD",
      amount: "126450.00",
      tenor_days: 0,
      tenor_text: "AT SIGHT",
      shipments: [1],
      documents: [
        { shipment: 1, code: "CI", originals: 3, copies: 2 },
        { shipment: 1, code: "BL", originals: 3 },
        { shipment: 1, code: "PL", copies: 3 },
        { shipment: 1, code: "COO", originals: 1, copies: 1 },
        { shipment: 1, code: "DRAFT", originals: 2 },
      ],
      counterparty_bank: "GULF PEARL BANK PJSC, DUBAI",
      bank_reference: "FBN/MUM/26/004418",
      createdDaysAgo: 5,
      submittedDaysAgo: 4,
      forwardedDaysAgo: 3,
      discrepancies: [
        {
          description: "Bill of lading marked 'freight payable as per charter party' instead of 'freight prepaid' (46A.2).",
          document_type_code: "BL",
          fee: ["75.00", "USD"],
          raisedDaysAgo: 2,
          status: "waiver_sought",
          note: "Issuing bank asked the applicant for a waiver; Demo Noor confirmed by email they will accept.",
        },
      ],
    },
    {
      id: SUBMISSION_IDS.alNoorDraft,
      ref: "BS-26-0015",
      route: "lc",
      status: "draft",
      lc_id: LC_IDS.alNoor,
      bank: PARTY["harbour-bank"],
      drawee: null,
      account: USD_ACCT,
      currency: "USD",
      amount: "63225.00",
      tenor_days: 0,
      tenor_text: "AT SIGHT",
      shipments: [2],
      documents: [],
      counterparty_bank: "GULF PEARL BANK PJSC, DUBAI",
      bank_reference: null,
      createdDaysAgo: 0,
      notes: "Prepared ahead of the second lot; add the BL once on board.",
    },
    {
      id: SUBMISSION_IDS.naniwa,
      ref: "BS-26-0007",
      route: "lc",
      status: "accepted",
      lc_id: LC_IDS.naniwa,
      bank: PARTY["harbour-bank"],
      drawee: null,
      account: USD_ACCT,
      currency: "JPY",
      amount: "14820000",
      tenor_days: 60,
      tenor_text: "60 DAYS AFTER BILL OF LADING DATE",
      shipments: [3],
      documents: [
        { shipment: 3, code: "CI", originals: 3, copies: 2 },
        { shipment: 3, code: "BL", originals: 3 },
        { shipment: 3, code: "PL", copies: 3 },
        { shipment: 3, code: "INS", originals: 2 },
        { shipment: 3, code: "COO", originals: 1 },
      ],
      counterparty_bank: "NANIWA COMMERCIAL BANK LTD, OSAKA",
      bank_reference: "FBN/MUM/26/004402",
      createdDaysAgo: 20,
      submittedDaysAgo: 19,
      forwardedDaysAgo: 18,
      acceptance: { daysAgo: 12, maturityDays: 36, ref: "NCB/ACC/2611/0381" },
      discrepancies: [
        { description: "Insurance certificate dated after the bill of lading.", document_type_code: "INS", fee: ["9000", "JPY"], raisedDaysAgo: 16, status: "corrected", resolvedDaysAgo: 14, note: "Insurer reissued the certificate dated on the loading date." },
      ],
    },
    {
      id: SUBMISSION_IDS.alNoorOld,
      ref: "BS-26-0003",
      route: "lc",
      status: "settled",
      lc_id: LC_IDS.alNoorOld,
      bank: PARTY["harbour-bank"],
      drawee: null,
      account: USD_ACCT,
      currency: "USD",
      amount: "94800.00",
      tenor_days: 0,
      tenor_text: "AT SIGHT",
      shipments: [4],
      documents: [],
      counterparty_bank: "GULF PEARL BANK PJSC, DUBAI",
      bank_reference: "FBN/MUM/26/004377",
      createdDaysAgo: 74,
      submittedDaysAgo: 73,
      forwardedDaysAgo: 72,
      settled: { daysAgo: 60, amount: "94725.00" },
      notes: "USD 75 discrepancy fee deducted by the issuing bank.",
    },
    {
      id: SUBMISSION_IDS.lyon,
      ref: "BS-26-0012",
      route: "da",
      status: "submitted",
      lc_id: null,
      bank: PARTY["harbour-bank"],
      drawee: PARTY.lyon,
      account: EUR_ACCT,
      currency: "EUR",
      amount: "85600.00",
      tenor_days: 60,
      tenor_text: "60 DAYS FROM BILL OF LADING DATE",
      shipments: [9],
      documents: [
        { shipment: 9, code: "CI", originals: 2 },
        { shipment: 9, code: "PL", originals: 1 },
        { shipment: 9, code: "BL", originals: 3 },
        { shipment: 9, code: "DRAFT", originals: 1 },
      ],
      counterparty_bank: "BANQUE DU RHÔNE SA, LYON",
      bank_reference: "FBC/MUM/26/001290",
      createdDaysAgo: 7,
      submittedDaysAgo: 6,
    },
    {
      id: SUBMISSION_IDS.lyonOverdue,
      ref: "BS-26-0004",
      route: "da",
      status: "accepted",
      lc_id: null,
      bank: PARTY["harbour-bank"],
      drawee: PARTY.lyon,
      account: EUR_ACCT,
      currency: "EUR",
      amount: "64250.00",
      tenor_days: 60,
      tenor_text: "60 DAYS FROM BILL OF LADING DATE",
      shipments: [17],
      documents: [
        { shipment: 17, code: "CI", originals: 2 },
        { shipment: 17, code: "BL", originals: 3 },
        { shipment: 17, code: "DRAFT", originals: 1 },
      ],
      counterparty_bank: "BANQUE DU RHÔNE SA, LYON",
      bank_reference: "FBC/MUM/26/001214",
      createdDaysAgo: 70,
      submittedDaysAgo: 69,
      forwardedDaysAgo: 68,
      acceptance: { daysAgo: 60, maturityDays: -12, ref: "BDR-ACC-55102" },
    },
    {
      id: SUBMISSION_IDS.savannah,
      ref: "BS-26-0013",
      route: "dp",
      status: "submitted",
      lc_id: null,
      bank: PARTY["coromandel-bank"],
      drawee: PARTY.savannah,
      account: USD_ACCT,
      currency: "USD",
      amount: "148000.00",
      tenor_days: 0,
      tenor_text: "AT SIGHT",
      shipments: [10],
      documents: [
        { shipment: 10, code: "CI", originals: 3 },
        { shipment: 10, code: "PL", originals: 1 },
        { shipment: 10, code: "BL", originals: 3 },
      ],
      counterparty_bank: "SAVANNAH TRUST BANK, SAVANNAH GA",
      bank_reference: "FBC/MAA/26/000877",
      createdDaysAgo: 2,
      submittedDaysAgo: 1,
    },
    {
      id: SUBMISSION_IDS.eux,
      ref: "BS-26-0016",
      route: "direct",
      status: "draft",
      lc_id: null,
      bank: PARTY["hansa-bank"],
      drawee: null,
      account: EUR_ACCT,
      currency: "EUR",
      amount: "39850.00",
      tenor_days: 30,
      tenor_text: "30 DAYS FROM INVOICE DATE",
      shipments: [14],
      documents: [
        { shipment: 14, code: "CI", originals: 1 },
        { shipment: 14, code: "PL", originals: 1 },
      ],
      counterparty_bank: null,
      bank_reference: null,
      createdDaysAgo: 0,
    },
    {
      id: SUBMISSION_IDS.refused,
      ref: "BS-26-0009",
      route: "dp",
      status: "refused",
      lc_id: null,
      bank: PARTY["coromandel-bank"],
      drawee: null,
      account: USD_ACCT,
      currency: "USD",
      amount: "25400.00",
      tenor_days: 0,
      tenor_text: "AT SIGHT",
      shipments: [16],
      documents: [{ shipment: 16, code: "CI", originals: 2 }],
      counterparty_bank: "HANOI NATIONAL TRADE BANK",
      bank_reference: "FBC/MAA/26/000731",
      createdDaysAgo: 40,
      submittedDaysAgo: 39,
      forwardedDaysAgo: 38,
      reason: "Documents returned unpaid: the buyer cancelled the order before shipment.",
    },
  ];
}

export interface FacilitySeed {
  id: string;
  bank: string;
  kind: FacilityKind;
  name: string;
  currency: string;
  limit: string;
  tenor_days: number | null;
  rate: string | null;
  sanctionedDaysAgo: number;
  reviewInDays: number;
  drawdowns: { id: string; amount: string; drawnDaysAgo: number; dueInDays: number | null; repaidDaysAgo?: number; reference: string; shipment?: number; submission?: string }[];
}

export function facilitySeeds(): FacilitySeed[] {
  return [
    {
      id: uid("fac:harbour:pcfc"),
      bank: PARTY["harbour-bank"],
      kind: "pre_shipment_fc",
      name: "PCFC – USD",
      currency: "USD",
      limit: "500000.00",
      tenor_days: 180,
      rate: "6.10",
      sanctionedDaysAgo: 240,
      reviewInDays: 125,
      drawdowns: [
        { id: uid("dd:pcfc:1"), amount: "120000.00", drawnDaysAgo: 40, dueInDays: 140, reference: "SO-26-0038 Demo Noor cumin", shipment: 1 },
        { id: uid("dd:pcfc:2"), amount: "60000.00", drawnDaysAgo: 175, dueInDays: 5, reference: "SO-26-0031 Naniwa valve bodies", shipment: 3 },
        { id: uid("dd:pcfc:3"), amount: "75000.00", drawnDaysAgo: 190, dueInDays: -10, reference: "SO-26-0019 Paulista pepper" },
        { id: uid("dd:pcfc:4"), amount: "90000.00", drawnDaysAgo: 120, dueInDays: 60, repaidDaysAgo: 58, reference: "SO-26-0029 Demo Noor fennel", shipment: 4 },
      ],
    },
    {
      id: uid("fac:harbour:pc"),
      bank: PARTY["harbour-bank"],
      kind: "pre_shipment",
      name: "Export packing credit – INR",
      currency: "INR",
      limit: "30000000.00",
      tenor_days: 180,
      rate: "8.75",
      sanctionedDaysAgo: 240,
      reviewInDays: 125,
      drawdowns: [{ id: uid("dd:pc:1"), amount: "8500000.00", drawnDaysAgo: 22, dueInDays: 158, reference: "SO-26-0042 Demo Chemie ethyl acetate", shipment: 11 }],
    },
    {
      id: uid("fac:coromandel:fbd"),
      bank: PARTY["coromandel-bank"],
      kind: "bill_discounting",
      name: "Foreign bill discounting – USD",
      currency: "USD",
      limit: "300000.00",
      tenor_days: 120,
      rate: "6.45",
      sanctionedDaysAgo: 400,
      reviewInDays: -35,
      drawdowns: [{ id: uid("dd:fbd:1"), amount: "148000.00", drawnDaysAgo: 1, dueInDays: 60, reference: "BS-26-0013 Savannah D/P", shipment: 10, submission: SUBMISSION_IDS.savannah }],
    },
  ];
}

export { isoDay, docId, sid };
