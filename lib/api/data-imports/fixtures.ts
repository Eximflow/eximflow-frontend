import { DAY, fromNow } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/setup/mock-kit";
import { parseCsv, proposeMapping, type ImportRecordOfKind } from "./logic";

/** Records that already exist in the demo workspace (duplicates on import). */
export const EXISTING = {
  parties: ["demo hanseatic chemie gmbh|DE", "demo gulf star trading llc|AE", "andes quimica ltda|BR", "nairobi agro supplies ltd|KE", "saigon pharma jsc|VN"],
  products: ["SB-FG-25", "CUM-99-25", "PEG-400-200"],
  contacts: ["katrin.vogel@hanseatic.example"],
};

/** A parties file in the shape exporters keep in Excel, with a few mistakes to fix (synthetic). */
export const SAMPLE_PARTIES_CSV = [
  "Company Name,Type,Country,GSTIN / VAT,Contact Person,Email,Mobile,City,Currency,Credit Days",
  "Demo Rhein Pharma Handel GmbH,Customer,Germany,DE811234567,Jonas Weber,jonas.weber@rheinpharma.example,+49 211 555 0101,Düsseldorf,EUR,60",
  "Demo Hanseatic Chemie GmbH,Customer,DE,DE300112233,Katrin Vogel,katrin.vogel@hanseatic.example,+49 40 555 0199,Hamburg,EUR,45",
  "Demo Noor Foodstuff Trading LLC,Customer,UAE,100223344500003,Omar Haddad,omar@alnoor.example,+971 4 555 0123,Dubai,USD,30",
  "Fazenda Verde Alimentos,Customer,Brasil,,Camila Rocha,camila.rocha@fazendaverde,+55 11 5555 0142,São Paulo,USD,abc",
  "Mekong Packaging Co.,Supplier,Vietnam,0312345678,Tran Minh,minh.tran@mekongpack.example,+84 28 5555 0177,Ho Chi Minh City,VND,30",
  ",Customer,Kenya,P051234567X,Wanjiru Kamau,wanjiru@lakeside.example,+254 20 555 0155,Nairobi,KES,30",
  "Demo Lakeside Distributors Ltd,Distributor,Atlantis,,,,,,USD,",
].join("\n");

/** An upload someone left at "match columns" (Continue reopens it). */
export const UNFINISHED_IMPORT_ID = fixtureId(53, 3);
export function unfinishedCells(): string[][] {
  return parseCsv(SAMPLE_PARTIES_CSV).slice(1);
}

export function importFixtures(): ImportRecordOfKind[] {
  const [headers, ...body] = parseCsv(SAMPLE_PARTIES_CSV);
  const at = fromNow(-2 * 3_600_000);
  return [
    { id: UNFINISHED_IMPORT_ID, kind: "parties", filename: "buyers-from-crm-nov.csv", status: "mapping_proposed", headers, mapping: null, proposal: proposeMapping(headers, "parties", body.slice(0, 5)), row_count: body.length, summary: { pending: body.length, valid: 0, invalid: 0, duplicate: 0, created: 0, skipped: 0 }, message: "", created_at: at, completed_at: null },
    { id: fixtureId(53, 1), kind: "products", filename: "products-master-2026.xlsx", status: "completed", headers: ["Item Code", "Product", "HSN", "UOM"], mapping: { "0": "sku", "1": "name", "2": "hs_code", "3": "unit" }, proposal: [], row_count: 42, summary: { created: 39, duplicate: 3, invalid: 0, pending: 0, skipped: 0, valid: 0 }, message: "39 imported, 0 to fix, 3 already exist", created_at: fromNow(-20 * DAY), completed_at: fromNow(-20 * DAY + 600_000) },
    { id: fixtureId(53, 2), kind: "parties", filename: "buyers-list.csv", status: "completed", headers: ["Company", "Country", "Email"], mapping: { "0": "legal_name", "1": "country", "2": "email" }, proposal: [], row_count: 118, summary: { created: 112, duplicate: 2, invalid: 4, pending: 0, skipped: 0, valid: 0 }, message: "112 imported, 4 to fix, 2 already exist", created_at: fromNow(-35 * DAY), completed_at: fromNow(-35 * DAY + 900_000) },
  ];
}
