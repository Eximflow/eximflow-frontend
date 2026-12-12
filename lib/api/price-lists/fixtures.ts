/**
 * Synthetic price lists: buyer, country and general lists in EUR and USD, a draft, an expired inactive one and
 * an archived one, with MOQs, packings and quantity breaks. Dates are relative to today.
 */
import { DAY, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/products/mock-kit";
import { packId, pid } from "@/lib/api/products/fixtures";
import { BUYERS } from "@/lib/api/products/parties";
import type { PriceListStatus } from "./types";

export const PL = { list: 0x21, line: 0x22 } as const;
export const plId = (n: number) => fixtureId(PL.list, n);

export interface StoredLine {
  id: string;
  product_id: string;
  packing_id: string | null;
  unit: string;
  moq: string | null;
  unit_price: string;
  breaks: { min_quantity: string; unit_price: string }[];
  position: number;
  notes: string | null;
}

export interface StoredList {
  id: string;
  ref: string;
  name: string;
  status: PriceListStatus;
  currency: string;
  incoterm: string | null;
  incoterm_place: string | null;
  valid_from: string | null;
  valid_to: string | null;
  buyer_ids: string[];
  countries: string[];
  notes: string | null;
  cloned_from_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  lines: StoredLine[];
}

let lineSeq = 0;
function line(productN: number, unitPrice: string, o: Partial<StoredLine> = {}): StoredLine {
  lineSeq += 1;
  return { id: fixtureId(PL.line, lineSeq), product_id: pid(productN), packing_id: null, unit: "KGM", moq: null, unit_price: unitPrice, breaks: [], position: 0, notes: null, ...o };
}

function list(n: number, s: Omit<StoredList, "id" | "ref" | "version" | "created_at" | "updated_at" | "archived_at" | "cloned_from_id" | "notes" | "lines"> & Partial<StoredList>, lines: StoredLine[], ageDays: number): StoredList {
  return {
    id: plId(n),
    ref: `PL-26-${String(n).padStart(4, "0")}`,
    notes: null,
    cloned_from_id: null,
    version: 1 + (n % 3),
    created_at: fromNow(-ageDays * DAY),
    updated_at: fromNow(-Math.max(1, Math.floor(ageDays / 4)) * DAY),
    archived_at: null,
    ...s,
    lines: lines.map((l, i) => ({ ...l, position: i })),
  };
}

export function priceListFixtures(): StoredList[] {
  lineSeq = 0;
  const [rheinwerk, alNoor, , savanna, , bluewater, lumiere] = BUYERS;
  return [
    list(
      1,
      { name: "Solvents — Europe 2026", status: "active", currency: "EUR", incoterm: "CIF", incoterm_place: "Hamburg", valid_from: dayFromNow(-60), valid_to: dayFromNow(120), buyer_ids: [], countries: ["DE", "FR", "NL", "BE"] },
      [
        line(1, "1.4500", { packing_id: packId(1), moq: "3200", breaks: [{ min_quantity: "12800", unit_price: "1.4200" }, { min_quantity: "25600", unit_price: "1.3900" }] }),
        line(1, "1.3600", { packing_id: packId(2), moq: "16000", notes: "IBC on request, 3 weeks lead time." }),
        line(2, "0.9400", { packing_id: packId(3), moq: "18000", breaks: [{ min_quantity: "36000", unit_price: "0.9150" }] }),
        line(12, "2.1000", { unit: "LTR", moq: "2000" }),
      ],
      90,
    ),
    list(
      2,
      { name: "Rheinwerk contract prices", status: "active", currency: "EUR", incoterm: "CIF", incoterm_place: "Hamburg", valid_from: dayFromNow(-30), valid_to: dayFromNow(60), buyer_ids: [rheinwerk.id], countries: [], notes: "Agreed in the annual review; prices hold for 25.6 t per call-off." },
      [line(1, "1.3850", { packing_id: packId(1), moq: "12800" }), line(4, "6.9000", { packing_id: packId(5), moq: "14000" })],
      40,
    ),
    list(
      3,
      { name: "Spices and rice — GCC", status: "active", currency: "USD", incoterm: "CFR", incoterm_place: "Jebel Ali", valid_from: dayFromNow(-45), valid_to: dayFromNow(45), buyer_ids: [], countries: ["AE", "SA", "OM", "QA", "KW", "BH"] },
      [
        line(4, "7.2500", { packing_id: packId(5), moq: "5000", breaks: [{ min_quantity: "16000", unit_price: "7.1000" }] }),
        line(5, "29.9000", { packing_id: packId(7), moq: "500", breaks: [{ min_quantity: "2000", unit_price: "29.5000" }] }),
        line(6, "1.2100", { packing_id: packId(8), moq: "25000", breaks: [{ min_quantity: "50000", unit_price: "1.1800" }, { min_quantity: "100000", unit_price: "1.1500" }] }),
        line(6, "1.3400", { packing_id: packId(9), moq: "20000", notes: "Private label pouches." }),
      ],
      70,
    ),
    list(
      4,
      { name: "General export list FOB", status: "active", currency: "USD", incoterm: "FOB", incoterm_place: "Nhava Sheva", valid_from: dayFromNow(-120), valid_to: null, buyer_ids: [], countries: [] },
      [
        line(1, "1.3500", { moq: "3200" }),
        line(2, "0.8900", { moq: "18000" }),
        line(3, "8.4000", { moq: "1000" }),
        line(4, "7.0000", { moq: "5000" }),
        line(7, "1.8500", { unit: "MTR", moq: "5000", breaks: [{ min_quantity: "20000", unit_price: "1.7900" }] }),
        line(8, "1.0800", { unit: "C62", packing_id: packId(11), moq: "6000", breaks: [{ min_quantity: "24000", unit_price: "1.0500" }] }),
        line(9, "6.6000", { unit: "MTK", packing_id: packId(12), moq: "1440" }),
        line(10, "395.0000", { unit: "C62", moq: "10" }),
        line(11, "18.7500", { unit: "C62", moq: "200", breaks: [{ min_quantity: "1000", unit_price: "17.9000" }] }),
      ],
      150,
    ),
    list(
      5,
      { name: "Home textiles 2027", status: "draft", currency: "USD", incoterm: "CIF", incoterm_place: "Mombasa", valid_from: dayFromNow(30), valid_to: dayFromNow(395), buyer_ids: [savanna.id], countries: ["KE", "TZ", "UG"] },
      [line(8, "1.0900", { unit: "C62", packing_id: packId(11), moq: "12000" })],
      5,
    ),
    list(
      6,
      { name: "Spices 2025 (USA)", status: "inactive", currency: "USD", incoterm: "CIF", incoterm_place: "New York", valid_from: dayFromNow(-400), valid_to: dayFromNow(-35), buyer_ids: [bluewater.id], countries: ["US"] },
      [line(4, "7.6500", { moq: "8000" })],
      420,
    ),
    list(
      7,
      { name: "Textiles France (superseded)", status: "inactive", currency: "EUR", incoterm: "FOB", incoterm_place: "Chennai", valid_from: dayFromNow(-300), valid_to: dayFromNow(-100), buyer_ids: [lumiere.id], countries: [], archived_at: fromNow(-90 * DAY) },
      [line(7, "1.7000", { unit: "MTR", moq: "3000" })],
      320,
    ),
    list(
      8,
      { name: "Demo Noor rice programme", status: "active", currency: "USD", incoterm: "CFR", incoterm_place: "Jebel Ali", valid_from: dayFromNow(-10), valid_to: dayFromNow(80), buyer_ids: [alNoor.id], countries: [] },
      [line(6, "1.1700", { packing_id: packId(8), moq: "50000" })],
      12,
    ),
  ];
}
