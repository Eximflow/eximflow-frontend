/**
 * Synthetic letters of credit for the demo workspace (Demo Exports, India pack), issued by fictional banks for
 * buyers in the UAE, Japan, Korea, the Netherlands, Germany, Brazil, Australia and Vietnam. Most arrive as pasted
 * MT700 text and are parsed exactly like the server does, so the clauses, flags and soft clauses are real
 * output of the parser. Dates are relative to today.
 */
import { DAY } from "@/lib/api/core/mock";
import { uid } from "@/lib/api/customs/directory";
import type { LCStatus, ScrutinyDecision } from "./types";

/** "YYMMDD" `days` from today (UTC). */
export function swiftDay(days: number): string {
  const d = new Date(Date.now() + days * DAY);
  return `${String(d.getUTCFullYear() % 100).padStart(2, "0")}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
}

export const isoDay = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

export const LC_IDS = {
  alNoor: uid("lc:al-noor:1"),
  naniwa: uid("lc:naniwa:1"),
  busan: uid("lc:busan:1"),
  veldhuis: uid("lc:veldhuis:1"),
  rhein: uid("lc:rhein:1"),
  paulista: uid("lc:paulista:1"),
  alNoorOld: uid("lc:al-noor:old"),
  southernCross: uid("lc:southern-cross:1"),
  hanoi: uid("lc:hanoi:1"),
} as const;

const BENEFICIARY = "DEMO EXPORTS PRIVATE LIMITED\nPLOT 14, MIDC TTC INDUSTRIAL AREA\nNAVI MUMBAI 400705, INDIA";

interface Mt700Spec {
  number: string;
  issueDays: number;
  expiryDays: number;
  expiryPlace: string;
  issuingBank: string;
  applicant: string;
  amount: string; // SWIFT form, comma decimal
  currency: string;
  tolerance?: string;
  availableWith: string;
  drafts?: string;
  partial: string;
  tranship: string;
  pol: string;
  pod: string;
  latestDays?: number;
  goods: string;
  docs: string[];
  conditions: string[];
  charges: string;
  presentation?: string;
  confirmation: string;
  advise?: string;
}

/** An MT700 as banks send it (block 4 envelope included on some, to exercise the parser). */
export function mt700Text(s: Mt700Spec, envelope = false): string {
  const lines = [
    ":27:1/1",
    ":40A:IRREVOCABLE",
    `:20:${s.number}`,
    `:31C:${swiftDay(s.issueDays)}`,
    ":40E:UCP LATEST VERSION",
    `:31D:${swiftDay(s.expiryDays)}${s.expiryPlace}`,
    `:51A:${s.issuingBank}`,
    `:50:${s.applicant}`,
    `:59:${BENEFICIARY}`,
    `:32B:${s.currency}${s.amount}`,
    ...(s.tolerance ? [`:39A:${s.tolerance}`] : []),
    `:41D:${s.availableWith}`,
    ...(s.drafts ? [`:42C:${s.drafts}`, `:42A:${s.issuingBank.split("\n")[0]}`] : []),
    `:43P:${s.partial}`,
    `:43T:${s.tranship}`,
    `:44E:${s.pol}`,
    `:44F:${s.pod}`,
    ...(s.latestDays !== undefined ? [`:44C:${swiftDay(s.latestDays)}`] : []),
    `:45A:${s.goods}`,
    `:46A:${s.docs.map((d) => `+${d}`).join("\n")}`,
    `:47A:${s.conditions.map((c) => `+${c}`).join("\n")}`,
    `:71D:${s.charges}`,
    ...(s.presentation ? [`:48:${s.presentation}`] : []),
    `:49:${s.confirmation}`,
    ...(s.advise ? [`:57A:${s.advise}`] : []),
    ":78:DOCUMENTS TO BE SENT IN ONE LOT BY COURIER TO OUR ADDRESS.",
  ];
  const body = lines.join("\n");
  return envelope ? `{1:F01GPBKAEADXXXX0000000000}{2:O7001200${swiftDay(0)}XXXXN}{4:\n${body}\n-}` : body;
}

export interface LcSeed {
  id: string;
  status: LCStatus;
  createdDaysAgo: number;
  /** Pasted MT700, or null for terms entered by hand (`manual`). */
  mt700: string | null;
  manual?: Record<string, unknown>;
  shipmentRef?: string;
  salesOrder?: number;
  links: { type: "sales_order" | "shipment"; n: number | string; daysAgo: number }[];
  statusReason?: string;
  scrutiny?: Record<string, { decision: ScrutinyDecision; comment?: string; proposed_text?: string; daysAgo: number; stale?: boolean }>;
}

const DOCS_SIGHT = [
  "SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS AND 2 COPIES INDICATING THIS CREDIT NUMBER",
  "FULL SET OF CLEAN ON BOARD OCEAN BILLS OF LADING MADE OUT TO ORDER OF ISSUING BANK MARKED FREIGHT PREPAID NOTIFY APPLICANT",
  "PACKING LIST IN 3 COPIES",
  "CERTIFICATE OF ORIGIN ISSUED BY CHAMBER OF COMMERCE IN 1 ORIGINAL AND 1 COPY",
];

export function lcSeeds(): LcSeed[] {
  return [
    {
      id: LC_IDS.alNoor,
      status: "accepted",
      createdDaysAgo: 30,
      mt700: mt700Text(
        {
          number: "GPB/ILC/26/04417",
          issueDays: -31,
          expiryDays: 35,
          expiryPlace: "INDIA",
          issuingBank: "GPBKAEADXXX\nGULF PEARL BANK PJSC\nDUBAI, UNITED ARAB EMIRATES",
          applicant: "DEMO NOOR FOODSTUFF TRADING LLC\nP.O. BOX 41877, AL RAS, DEIRA\nDUBAI, UAE",
          amount: "180000,00",
          currency: "USD",
          tolerance: "05/05",
          availableWith: "ANY BANK IN INDIA\nBY NEGOTIATION",
          drafts: "AT SIGHT",
          partial: "ALLOWED",
          tranship: "ALLOWED",
          pol: "MUNDRA PORT, INDIA",
          pod: "JEBEL ALI PORT, UAE",
          latestDays: 14,
          goods: "60 MT INDIAN WHOLE CUMIN SEEDS, MACHINE CLEANED, 99 PCT PURITY\nAT USD 3,161.25 PER MT CFR JEBEL ALI INCOTERMS 2020",
          docs: [...DOCS_SIGHT, "PHYTOSANITARY CERTIFICATE ISSUED BY PLANT PROTECTION AUTHORITY OF INDIA"],
          conditions: ["ALL DOCUMENTS MUST SHOW THIS L/C NUMBER", "A DISCREPANCY FEE OF USD 75.00 WILL BE DEDUCTED FROM PROCEEDS FOR EACH DISCREPANT PRESENTATION", "THIRD PARTY DOCUMENTS ACCEPTABLE"],
          charges: "ALL BANKING CHARGES OUTSIDE UAE ARE FOR BENEFICIARY'S ACCOUNT",
          presentation: "21 DAYS AFTER THE DATE OF SHIPMENT BUT WITHIN THE VALIDITY OF THE CREDIT",
          confirmation: "WITHOUT",
          advise: "HRBRINBBXXX\nHARBOUR BANK LTD, FORT BRANCH, MUMBAI",
        },
        true,
      ),
      salesOrder: 2,
      links: [
        { type: "sales_order", n: 2, daysAgo: 29 },
        { type: "shipment", n: "EXP-0418", daysAgo: 20 },
        { type: "shipment", n: "EXP-0431", daysAgo: 12 },
      ],
      scrutiny: Object.fromEntries(
        ["32B", "39A", "31D", "40E", "41A", "42C", "43P", "43T", "44E", "44F", "44C", "45A", "48", "49", "71D", "46A.1", "46A.2", "46A.3", "46A.4", "46A.5", "47A.1", "47A.2", "47A.3"].map((k) => [
          k,
          k === "71D" ? { decision: "accept_risk" as const, comment: "Charges outside the UAE are normal for this buyer; priced into the CFR rate.", daysAgo: 27 } : { decision: "ok" as const, daysAgo: 27 },
        ]),
      ),
    },
    {
      id: LC_IDS.naniwa,
      status: "utilized",
      createdDaysAgo: 48,
      mt700: mt700Text({
        number: "NCB-LC-2611-0381",
        issueDays: -50,
        expiryDays: 8,
        expiryPlace: "INDIA",
        issuingBank: "NCBKJPJTXXX\nNANIWA COMMERCIAL BANK LTD\nOSAKA, JAPAN",
        applicant: "NANIWA SEIMITSU KABUSHIKI KAISHA\n3-7-12 NISHI-HONMACHI, NISHI-KU\nOSAKA 550-0005, JAPAN",
        amount: "14820000,",
        currency: "JPY",
        availableWith: "HARBOUR BANK LTD, MUMBAI\nBY ACCEPTANCE",
        drafts: "60 DAYS AFTER BILL OF LADING DATE",
        partial: "NOT ALLOWED",
        tranship: "ALLOWED",
        pol: "NHAVA SHEVA, INDIA",
        pod: "KOBE, JAPAN",
        latestDays: -30,
        goods: "MACHINED VALVE BODIES AS PER PURCHASE ORDER KK-2026-0419\n36 CRATES, CIF KOBE INCOTERMS 2020",
        docs: [
          ...DOCS_SIGHT,
          "INSURANCE POLICY OR CERTIFICATE FOR 110 PCT OF CIF VALUE COVERING INSTITUTE CARGO CLAUSES (A), BLANK ENDORSED",
          "BILL OF EXCHANGE DRAWN ON ISSUING BANK AT 60 DAYS AFTER BL DATE",
        ],
        conditions: ["DOCUMENTS DATED PRIOR TO THE ISSUANCE DATE OF THIS CREDIT ARE NOT ACCEPTABLE", "ALL DOCUMENTS MUST BE ISSUED IN ENGLISH LANGUAGE"],
        charges: "ALL CHARGES OUTSIDE JAPAN ARE FOR ACCOUNT OF BENEFICIARY",
        confirmation: "WITHOUT",
      }),
      salesOrder: 3,
      links: [
        { type: "sales_order", n: 3, daysAgo: 47 },
        { type: "shipment", n: "EXP-0402", daysAgo: 40 },
      ],
      scrutiny: { "32B": { decision: "ok", daysAgo: 45 }, "31D": { decision: "ok", daysAgo: 45 }, "42C": { decision: "ok", daysAgo: 45 }, "43P": { decision: "ok", daysAgo: 45 }, "46A.5": { decision: "ok", daysAgo: 45 }, "47A.1": { decision: "accept_risk", comment: "Our proforma predates the LC; the invoice will be dated after issuance.", daysAgo: 45 } },
    },
    {
      id: LC_IDS.busan,
      status: "under_review",
      createdDaysAgo: 3,
      mt700: mt700Text({
        number: "HTB0926LC55120",
        issueDays: -4,
        expiryDays: 24,
        expiryPlace: "KOREA",
        issuingBank: "HSTBKRSEXXX\nHANSEONG TRADE BANK\nBUSAN, REPUBLIC OF KOREA",
        applicant: "DEMO TEXTILE CO., LTD.\n88 JUNGANG-DAERO, JUNG-GU\nBUSAN 48939, KOREA",
        amount: "82500,00",
        currency: "USD",
        availableWith: "HANSEONG TRADE BANK\nBY ACCEPTANCE",
        drafts: "AT 60 DAYS SIGHT",
        partial: "NOT ALLOWED",
        tranship: "NOT ALLOWED",
        pol: "CHENNAI, INDIA",
        pod: "BUSAN, KOREA",
        latestDays: 9,
        goods: "100 PCT COMBED COTTON YARN NE 30/1, 19,000 KGS\nCFR BUSAN INCOTERMS 2020",
        docs: [
          "SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS",
          "FULL SET OF CLEAN ON BOARD OCEAN BILLS OF LADING CONSIGNED TO ORDER OF HANSEONG TRADE BANK MARKED FREIGHT PREPAID",
          "PACKING LIST IN TRIPLICATE",
          "INSPECTION CERTIFICATE ISSUED AND SIGNED BY APPLICANT OR ITS NOMINEE BEFORE SHIPMENT",
        ],
        conditions: ["SHIPMENT ON VESSEL NOT MORE THAN 15 YEARS OLD", "B/L SHOWING CHARTER PARTY NOT ACCEPTABLE", "+/- 5 PCT MORE OR LESS IN QUANTITY ACCEPTABLE"],
        charges: "ALL BANKING CHARGES OUTSIDE KOREA INCLUDING REIMBURSEMENT CHARGES ARE FOR BENEFICIARY",
        presentation: "15 DAYS AFTER SHIPMENT DATE",
        confirmation: "MAY ADD",
        advise: "CORMINBBXXX\nCOROMANDEL COMMERCIAL BANK, CHENNAI",
      }),
      salesOrder: 9,
      links: [
        { type: "sales_order", n: 9, daysAgo: 3 },
        { type: "shipment", n: "EXP-0409", daysAgo: 2 },
      ],
      scrutiny: {
        "32B": { decision: "ok", daysAgo: 2 },
        "31D": { decision: "ok", daysAgo: 2 },
        "43T": { decision: "amend", proposed_text: "TRANSHIPMENT ALLOWED", comment: "No direct sailing Chennai–Busan in the window; every service tranships at Colombo or Singapore.", daysAgo: 2 },
        "46A.4": { decision: "amend", proposed_text: "INSPECTION CERTIFICATE ISSUED BY AN INDEPENDENT INSPECTION AGENCY", comment: "Applicant-signed certificate is a soft clause: the buyer controls payment.", daysAgo: 2 },
        "48": { decision: "amend", proposed_text: "21 DAYS AFTER SHIPMENT DATE", daysAgo: 2 },
        "44C": { decision: "ok", daysAgo: 6, stale: true },
      },
    },
    {
      id: LC_IDS.veldhuis,
      status: "amendment_requested",
      createdDaysAgo: 12,
      mt700: mt700Text({
        number: "VHB-DC-26-1187",
        issueDays: -13,
        expiryDays: 20,
        expiryPlace: "NETHERLANDS",
        issuingBank: "RHHBNL2AXXX\nRIJNHAVEN HANDELSBANK N.V.\nROTTERDAM, NETHERLANDS",
        applicant: "DEMO PHARMA B.V.\nWESTERKADE 21\n3016 CM ROTTERDAM, NETHERLANDS",
        amount: "193400,00",
        currency: "EUR",
        tolerance: "10/00",
        availableWith: "ANY BANK\nBY NEGOTIATION",
        drafts: "AT SIGHT",
        partial: "NOT ALLOWED",
        tranship: "ALLOWED",
        pol: "ANY INDIAN SEAPORT",
        pod: "ROTTERDAM, NETHERLANDS",
        latestDays: 4,
        goods: "PARACETAMOL BP/EP API, 12,000 KGS IN 480 FIBRE DRUMS\nCIF ROTTERDAM INCOTERMS 2020",
        docs: [...DOCS_SIGHT, "CERTIFICATE OF ANALYSIS ISSUED BY MANUFACTURER FOR EACH BATCH", "INSURANCE CERTIFICATE FOR 110 PCT OF CIF VALUE, INSTITUTE CARGO CLAUSES (A)"],
        conditions: ["ALL DOCUMENTS MUST INDICATE THE CREDIT NUMBER AND APPLICANT'S PURCHASE ORDER NUMBER VP-4471", "SHORT FORM BILLS OF LADING NOT ACCEPTABLE"],
        charges: "ALL CHARGES OUTSIDE THE NETHERLANDS ARE FOR BENEFICIARY",
        confirmation: "WITHOUT",
      }),
      salesOrder: 10,
      links: [
        { type: "sales_order", n: 10, daysAgo: 12 },
        { type: "shipment", n: "EXP-0415", daysAgo: 11 },
      ],
      scrutiny: { "44C": { decision: "amend", proposed_text: "LATEST SHIPMENT 3 WEEKS LATER; EXPIRY EXTENDED TO MATCH", comment: "The API batch releases after QC on the 10th; the current date can't be met.", daysAgo: 9 } },
    },
    {
      id: LC_IDS.rhein,
      status: "draft_received",
      createdDaysAgo: 1,
      mt700: null,
      manual: {
        lc_number: "RHB-IMP-2026-77310",
        issue_date: isoDay(-2),
        expiry_date: isoDay(52),
        expiry_place: "GERMANY",
        currency: "EUR",
        amount: "108600.00",
        tolerance_plus_pct: "0",
        tolerance_minus_pct: "0",
        issuing_bank: "DEMO RHEINLAND HANDELSBANK AG\nDÜSSELDORF, GERMANY",
        applicant: "DEMO CHEMIE HANDELS GMBH\nHAFENSTRASSE 40\n47119 DUISBURG, GERMANY",
        beneficiary: BENEFICIARY,
        available_with_by: "DEMO RHEINLAND HANDELSBANK AG BY PAYMENT",
        draft_terms: "AT SIGHT",
        partial_shipments: "not_allowed",
        partial_shipments_text: "NOT ALLOWED",
        transhipment: "not_allowed",
        transhipment_text: "NOT ALLOWED",
        port_of_loading: "NHAVA SHEVA, INDIA",
        port_of_discharge: "HAMBURG, GERMANY",
        latest_shipment_date: isoDay(38),
        goods_description: "ETHYL ACETATE 99.9 PCT, 80 DRUMS X 200 L, UN 1173, CLASS 3\nFOB NHAVA SHEVA INCOTERMS 2020",
        documents_required_text: "1. COMMERCIAL INVOICE IN 2 ORIGINALS\n2. FULL SET CLEAN ON BOARD BILLS OF LADING MADE OUT TO ORDER, NOTIFY APPLICANT\n3. DANGEROUS GOODS DECLARATION\n4. MATERIAL SAFETY DATA SHEET\n5. EUR.1 MOVEMENT CERTIFICATE OF ORIGIN",
        additional_conditions_text: "1. DOCUMENTS MUST BE PRESENTED IN GERMAN OR ENGLISH LANGUAGE\n2. FORWARDER'S CARGO RECEIPTS NOT ACCEPTABLE",
        charges: "ALL CHARGES OUTSIDE GERMANY FOR BENEFICIARY",
        presentation_days: 21,
        confirmation: "WITHOUT",
      },
      salesOrder: 1,
      links: [
        { type: "sales_order", n: 1, daysAgo: 1 },
        { type: "shipment", n: "EXP-0425", daysAgo: 1 },
      ],
    },
    {
      id: LC_IDS.paulista,
      status: "received",
      createdDaysAgo: 40,
      mt700: mt700Text({
        number: "BPC-0047712-26",
        issueDays: -42,
        expiryDays: 6,
        expiryPlace: "BRAZIL",
        issuingBank: "BPCOBRSPXXX\nBANCO PAULISTA DE COMERCIO S.A.\nSAO PAULO, BRAZIL",
        applicant: "COMERCIAL PAULISTA DE ESPECIARIAS LTDA.\nRUA DA CANTAREIRA 312\nSAO PAULO SP 01024-000, BRAZIL",
        amount: "72300,00",
        currency: "USD",
        availableWith: "DEMO BANCO PAULISTA DE COMERCIO S.A.\nBY PAYMENT",
        drafts: "AT SIGHT",
        partial: "ALLOWED",
        tranship: "ALLOWED",
        pol: "COCHIN, INDIA",
        pod: "SANTOS, BRAZIL",
        latestDays: -1,
        goods: "12 MT BLACK PEPPER MG-1 GARBLED, 550 GL\nCFR SANTOS INCOTERMS 2020",
        docs: [...DOCS_SIGHT, "FUMIGATION CERTIFICATE", "HEALTH CERTIFICATE ISSUED BY SPICES BOARD"],
        conditions: ["DOCUMENTS MUST BE ISSUED IN PORTUGUESE OR ENGLISH LANGUAGE", "A DISCREPANCY FEE OF USD 90 APPLIES TO EACH DISCREPANT SET"],
        charges: "ALL CHARGES OUTSIDE BRAZIL FOR BENEFICIARY",
        confirmation: "WITHOUT",
      }),
      links: [{ type: "shipment", n: "EXP-0435", daysAgo: 38 }],
    },
    {
      id: LC_IDS.alNoorOld,
      status: "closed",
      createdDaysAgo: 110,
      mt700: mt700Text({
        number: "GPB/ILC/26/01962",
        issueDays: -112,
        expiryDays: -45,
        expiryPlace: "INDIA",
        issuingBank: "GPBKAEADXXX\nGULF PEARL BANK PJSC\nDUBAI, UNITED ARAB EMIRATES",
        applicant: "DEMO NOOR FOODSTUFF TRADING LLC\nP.O. BOX 41877, AL RAS, DEIRA\nDUBAI, UAE",
        amount: "94800,00",
        currency: "USD",
        availableWith: "ANY BANK IN INDIA\nBY NEGOTIATION",
        drafts: "AT SIGHT",
        partial: "NOT ALLOWED",
        tranship: "ALLOWED",
        pol: "MUNDRA PORT, INDIA",
        pod: "JEBEL ALI PORT, UAE",
        latestDays: -75,
        goods: "30 MT INDIAN FENNEL SEEDS\nCFR JEBEL ALI INCOTERMS 2020",
        docs: DOCS_SIGHT,
        conditions: ["ALL DOCUMENTS MUST SHOW THIS L/C NUMBER"],
        charges: "ALL BANKING CHARGES OUTSIDE UAE ARE FOR BENEFICIARY'S ACCOUNT",
        confirmation: "WITHOUT",
      }),
      salesOrder: 6,
      links: [
        { type: "sales_order", n: 6, daysAgo: 108 },
        { type: "shipment", n: "EXP-0377", daysAgo: 100 },
      ],
    },
    {
      id: LC_IDS.southernCross,
      status: "accepted",
      createdDaysAgo: 70,
      mt700: mt700Text({
        number: "SCB-ILC-889214",
        issueDays: -72,
        expiryDays: -5,
        expiryPlace: "AUSTRALIA",
        issuingBank: "SCBKAU3MXXX\nSOUTHERN CROSS BANKING CORPORATION\nMELBOURNE, AUSTRALIA",
        applicant: "SOUTHERN CROSS HOMEWARES PTY LTD\n18 DOCKLANDS DRIVE\nMELBOURNE VIC 3008, AUSTRALIA",
        amount: "48210,00",
        currency: "AUD",
        availableWith: "ANY BANK\nBY NEGOTIATION",
        drafts: "AT SIGHT",
        partial: "ALLOWED",
        tranship: "ALLOWED",
        pol: "NHAVA SHEVA, INDIA",
        pod: "MELBOURNE, AUSTRALIA",
        latestDays: -20,
        goods: "COTTON TERRY TOWELS, 9,000 PCS\nCIF MELBOURNE INCOTERMS 2020",
        docs: DOCS_SIGHT,
        conditions: ["ALL DOCUMENTS MUST SHOW THIS L/C NUMBER"],
        charges: "ALL CHARGES OUTSIDE AUSTRALIA FOR BENEFICIARY",
        confirmation: "WITHOUT",
      }),
      salesOrder: 8,
      links: [{ type: "sales_order", n: 8, daysAgo: 69 }],
    },
    {
      id: LC_IDS.hanoi,
      status: "cancelled",
      createdDaysAgo: 30,
      mt700: mt700Text({
        number: "HNB-LC-26-00218",
        issueDays: -31,
        expiryDays: 40,
        expiryPlace: "VIETNAM",
        issuingBank: "HNBKVNVXXXX\nHANOI NATIONAL TRADE BANK\nHANOI, VIETNAM",
        applicant: "HANOI GARMENTS COMPANY LIMITED\n25 LY THUONG KIET, HOAN KIEM\nHANOI, VIETNAM",
        amount: "25400,00",
        currency: "USD",
        availableWith: "HANOI NATIONAL TRADE BANK\nBY DEFERRED PAYMENT",
        partial: "NOT ALLOWED",
        tranship: "ALLOWED",
        pol: "CHENNAI, INDIA",
        pod: "HAIPHONG, VIETNAM",
        latestDays: 25,
        goods: "POLYESTER FILAMENT YARN 150D/48F\nCFR HAIPHONG INCOTERMS 2020",
        docs: DOCS_SIGHT,
        conditions: ["ALL DOCUMENTS MUST SHOW THIS L/C NUMBER"],
        charges: "ALL CHARGES OUTSIDE VIETNAM FOR BENEFICIARY",
        confirmation: "WITHOUT",
      }),
      statusReason: "Order cancelled by the buyer; LC released by mutual consent.",
      links: [{ type: "shipment", n: "EXP-0380", daysAgo: 29 }],
    },
  ];
}

/** Amendments as received (MT707 text). */
export function amendmentSeeds(): { id: string; lc_id: string; mt707: string; daysAgo: number; status: "pending" | "accepted" | "rejected"; note?: string }[] {
  return [
    {
      id: uid("lca:naniwa:1"),
      lc_id: LC_IDS.naniwa,
      daysAgo: 38,
      status: "accepted",
      note: "Matches the revised sailing.",
      mt707: [":20:NCB-LC-2611-0381", ":26E:1", `:30:${swiftDay(-38)}`, `:44C:${swiftDay(-20)}`, `:31E:${swiftDay(18)}`].join("\n"),
    },
    {
      id: uid("lca:veldhuis:1"),
      lc_id: LC_IDS.veldhuis,
      daysAgo: 1,
      status: "pending",
      mt707: [":20:VHB-DC-26-1187", ":26E:1", `:30:${swiftDay(-1)}`, `:44C:${swiftDay(25)}`, `:31E:${swiftDay(41)}`, ":47B:/ADD/ CERTIFICATE OF ANALYSIS MAY BE ISSUED BY AN INDEPENDENT LABORATORY"].join("\n"),
    },
    {
      id: uid("lca:al-noor:1"),
      lc_id: LC_IDS.alNoor,
      daysAgo: 22,
      status: "accepted",
      note: "Second lot of 3 MT added to the order.",
      mt707: [":20:GPB/ILC/26/04417", ":26E:1", `:30:${swiftDay(-22)}`, ":32B:USD9675,00"].join("\n"),
    },
  ];
}

