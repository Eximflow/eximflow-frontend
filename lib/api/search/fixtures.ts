import type { Schema } from "@/lib/api/core/typed";

export type SubjectType = Schema<"SubjectType">;
export type SearchHit = Schema<"SearchHitRead">;

/** One searchable record in the mock index: its label, type and the numbers it can be found by. */
export interface IndexedRecord {
  type: SubjectType;
  id: string;
  label: string;
  /** Extra words that should find it (customer, country, cargo). */
  text: string;
  /** Numbers a person types: [what it is, the number]. */
  refs: [string, string][];
}

export const TYPE_LABEL: Record<SubjectType, string> = {
  party: "Party",
  product: "Product",
  requirement: "Enquiry",
  quotation: "Quotation",
  sales_order: "Sales order",
  purchase_order: "Purchase order",
  shipment: "Shipment",
  document: "Document",
  letter_of_credit: "Letter of credit",
  invoice: "Invoice",
  payment: "Payment",
  message_thread: "Conversation",
  task: "Task",
  company_registration: "Registration",
  invoice_note: "Credit or debit note",
  inward_remittance: "Remittance",
  realisation_certificate: "Proceeds certificate",
  customs_declaration: "Export declaration",
  bank_submission: "Bank submission",
  price_list: "Price list",
  outgoing_payment: "Payment out",
  sample: "Sample",
  goods_receipt: "Goods receipt",
  lot: "Lot",
  commission_agreement: "Commission agreement",
  supplier_rfq: "Request for quotation",
  return: "Return",
  case: "Case",
  bank_guarantee: "Bank guarantee",
  job_work_order: "Job work order",
  vendor_bill: "Supplier bill",
  product_certificate: "Product certificate",
  inspection: "Quality check",
  fx_contract: "Forward contract",
  scrip: "Duty-credit scrip",
  claim: "Claim",
};

/** Synthetic records from many countries (global from day 1). */
export const SEARCH_INDEX: IndexedRecord[] = [
  { type: "shipment", id: "EXP-0418", label: "EXP-0418 · Demo Chemie Handel GmbH", text: "ethyl acetate drums hamburg germany hapag-lloyd northern star", refs: [["Reference", "EXP-0418"], ["Container", "HLXU 873120-4"], ["Booking", "HLCUBO1234567"], ["Export declaration", "SB 7338701"]] },
  { type: "shipment", id: "EXP-0409", label: "EXP-0409 · Demo Textile Co.", text: "cotton yarn busan korea one kota ratu", refs: [["Reference", "EXP-0409"], ["BL", "ONEYMAAE0912345"], ["Container", "ONEU 402211-7"]] },
  { type: "shipment", id: "EXP-0421", label: "EXP-0421 · Demo Auto Parts LLC", text: "forged crankshafts savannah usa maersk", refs: [["Reference", "EXP-0421"], ["Booking", "MAEU 262418890"]] },
  { type: "shipment", id: "EXP-0415", label: "EXP-0415 · Demo Hanseatic Pharma Trading", text: "paracetamol api rotterdam netherlands msc gulsun", refs: [["Reference", "EXP-0415"], ["Container", "MSCU 123456-7"]] },
  { type: "shipment", id: "EXP-0402", label: "EXP-0402 · Demo Al Safa Foodstuff", text: "whole cumin jebel ali uae maersk", refs: [["Reference", "EXP-0402"], ["BL", "MAEU 239901772"], ["Container", "MRKU 551902-3"]] },
  { type: "shipment", id: "EXP-0397", label: "EXP-0397 · Demo Porto Santos Bombas", text: "centrifugal pumps santos brazil msc aurora", refs: [["Reference", "EXP-0397"], ["BL", "MEDUBR4471020"]] },
  { type: "shipment", id: "EXP-0391", label: "EXP-0391 · Antwerp Polymers NV", text: "pvc resin antwerp belgium hapag-lloyd", refs: [["Reference", "EXP-0391"]] },
  { type: "shipment", id: "EXP-0384", label: "EXP-0384 · Jeddah Home Décor", text: "ceramic tiles jeddah saudi arabia cma cgm", refs: [["Reference", "EXP-0384"], ["Invoice", "INV-26-0384"]] },
  { type: "shipment", id: "EXP-0425", label: "EXP-0425 · Demo Nordtex GmbH", text: "cotton yarn compact hamburg germany", refs: [["Reference", "EXP-0425"]] },
  { type: "shipment", id: "EXP-0400", label: "EXP-0400 · Kobe Precision Tools KK", text: "valve bodies kobe japan one harmony", refs: [["Reference", "EXP-0400"]] },
  { type: "quotation", id: "QT-26-114", label: "QT-26-114 · Demo Nordtex GmbH", text: "cotton yarn quotation germany", refs: [["Reference", "QT-26-114"]] },
  { type: "quotation", id: "QT-26-118", label: "QT-26-118 · Nairobi Fresh Packers", text: "kraft cartons kenya mombasa", refs: [["Reference", "QT-26-118"]] },
  { type: "quotation", id: "QT-26-109", label: "QT-26-109 · Saigon Garment JSC", text: "polyester yarn vietnam ho chi minh", refs: [["Reference", "QT-26-109"]] },
  { type: "sales_order", id: "SO-26-0071", label: "SO-26-0071 · Demo Chemie Handel GmbH", text: "ethyl acetate order germany", refs: [["Reference", "SO-26-0071"], ["Buyer PO", "RCH-PO-55120"]] },
  { type: "sales_order", id: "SO-26-0068", label: "SO-26-0068 · Demo Textile Co.", text: "cotton yarn order korea", refs: [["Reference", "SO-26-0068"]] },
  { type: "purchase_order", id: "PO-26-031", label: "PO-26-031 · Demo Deccan Fine Chem", text: "paracetamol supplier purchase", refs: [["Reference", "PO-26-031"]] },
  { type: "invoice", id: "INV-26-0384", label: "INV-26-0384 · Jeddah Home Décor", text: "commercial invoice saudi arabia overdue", refs: [["Invoice", "INV-26-0384"]] },
  { type: "invoice", id: "INV-26-0418", label: "INV-26-0418 · Demo Chemie Handel GmbH", text: "commercial invoice germany", refs: [["Invoice", "INV-26-0418"]] },
  { type: "letter_of_credit", id: "LC-0415", label: "LC 0415/HBK/26 · Demo Hanseatic Pharma Trading", text: "letter of credit at sight harbour bank", refs: [["LC number", "0415/HBK/26"]] },
  { type: "document", id: "doc-bl-0409", label: "BL draft v3 · EXP-0409", text: "bill of lading draft busan", refs: [["BL", "ONEYMAAE0912345"]] },
  { type: "document", id: "doc-bk-0418", label: "Booking confirmation · EXP-0418", text: "booking hapag-lloyd", refs: [["Booking", "HLCUBO1234567"]] },
  { type: "party", id: "rhein-chemie", label: "Demo Chemie Handel GmbH", text: "buyer germany hamburg chemicals", refs: [["Tax id", "DE 811 236 450"]] },
  { type: "party", id: "busan-textile", label: "Demo Textile Co.", text: "buyer south korea busan textiles", refs: [] },
  { type: "party", id: "al-noor-foodstuff", label: "Demo Noor Foodstuff LLC", text: "buyer uae dubai spices", refs: [["TRN", "100 2345 6789 0003"]] },
  { type: "party", id: "savannah-auto-parts", label: "Demo Auto Parts LLC", text: "buyer usa georgia engineering", refs: [] },
  { type: "party", id: "nordtex", label: "Demo Nordtex GmbH", text: "buyer germany textiles", refs: [] },
  { type: "party", id: "bluewave-logistics", label: "Demo BlueWave Logistics", text: "forwarder mumbai", refs: [] },
  { type: "party", id: "nairobi-fresh", label: "Nairobi Fresh Packers", text: "buyer kenya nairobi packaging", refs: [] },
  { type: "party", id: "saigon-garment", label: "Saigon Garment JSC", text: "buyer vietnam ho chi minh city textiles", refs: [] },
  { type: "party", id: "sao-paulo-bombas", label: "Demo Porto Santos Bombas", text: "buyer brazil santos engineering", refs: [["CNPJ", "12.345.678/0001-90"]] },
  { type: "product", id: "prd-ethyl-acetate", label: "Ethyl acetate 99.9%", text: "chemical solvent un1173 class 3", refs: [["HS", "2915.31"], ["SKU", "CHEM-EA-200"]] },
  { type: "product", id: "prd-cotton-30s", label: "Combed cotton yarn 30s", text: "textile yarn", refs: [["HS", "5205.24"], ["SKU", "TX-CY-30C"]] },
  { type: "product", id: "prd-cumin", label: "Whole cumin, machine-cleaned", text: "spice seeds", refs: [["HS", "0909.31"], ["SKU", "SP-CUM-25"]] },
  { type: "price_list", id: "pl-eu-2026", label: "Europe 2026 · EUR", text: "price list europe euro", refs: [] },
  { type: "customs_declaration", id: "SB-7338701", label: "SB 7338701 · EXP-0418", text: "shipping bill export declaration nhava sheva", refs: [["Export declaration", "SB 7338701"]] },
];
