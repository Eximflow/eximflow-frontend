/**
 * Synthetic master data the sales mocks need: buyers in many countries, suppliers and products of
 * the demo company (Demo Exports). All names are invented.
 *
 * The sales mocks resolve names, currencies and credit limits from here, and the sales pickers
 * (`useSalesCustomers`, `useSalesProducts`) list them in mock mode so every id a screen picks is one
 * the sales mocks know. In http mode the pickers call `list_parties` / `list_products`.
 */

/** Stable synthetic UUIDs: `sid("c", 3)` → "c0000000-0000-4000-8000-000000000003". */
export function sid(kind: string, n: number): string {
  const head = (kind + "0000000").slice(0, 8);
  return `${head}-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

export interface MockCustomer {
  id: string;
  name: string;
  country: string;
  city: string;
  port: string;
  currency: string;
  /** Credit limit in `currency`; null when none is set (a prospect). */
  credit_limit: string | null;
  payment_terms: string;
  contact: { id: string; name: string; email: string };
}

export interface MockSupplier {
  id: string;
  name: string;
  country: string;
}

export interface MockProduct {
  id: string;
  sku: string;
  name: string;
  unit: string;
  hs_code: string;
  packing: string;
  /** Latest supplier cost per unit, in USD, and who supplies it. */
  cost_usd: string;
  supplier_id: string;
  /** List price per unit, USD FOB. */
  price_usd: string;
}

const c = (n: number, name: string, country: string, city: string, port: string, currency: string, credit: string | null, terms: string, contact: string): MockCustomer => ({
  id: sid("c", n),
  name,
  country,
  city,
  port,
  currency,
  credit_limit: credit,
  payment_terms: terms,
  contact: { id: sid("cc", n), name: contact, email: `${contact.split(" ")[0].toLowerCase()}@example.${country.toLowerCase()}` },
});

export const CUSTOMERS: readonly MockCustomer[] = [
  c(1, "Demo Rheinland Haustechnik GmbH", "DE", "Cologne", "DEHAM", "EUR", "250000", "30% advance, balance against documents", "Jonas Becker"),
  c(2, "Demo Noor Trading LLC", "AE", "Dubai", "AEJEA", "USD", "180000", "LC at sight", "Fatima Al Suwaidi"),
  c(3, "Demo Casa Verde Distribuidora Ltda", "BR", "Santos", "BRSSZ", "USD", "120000", "CAD, documents through bank", "Mariana Souza"),
  c(4, "Demo Savanna Fresh Foods Ltd", "KE", "Nairobi", "KEMBA", "USD", "150000", "50% advance, 50% before shipment", "Peter Otieno"),
  c(5, "Saigon Pacific Import JSC", "VN", "Ho Chi Minh City", "VNSGN", "USD", "90000", "LC 60 days from BL", "Nguyen Thi Lan"),
  c(6, "Demo Great Lakes Industrial Supply Inc", "US", "Chicago", "USNYC", "USD", "300000", "Net 45 from invoice", "Megan Walsh"),
  c(7, "Thames & Demo Harbour Interiors Ltd", "GB", "London", "GBFXT", "GBP", "150000", "30 days from BL date", "Oliver Hughes"),
  c(8, "Kansai Kitchenware KK", "JP", "Osaka", "JPUKB", "JPY", "25000000", "TT 30 days after arrival", "Haruto Sato"),
  c(9, "Gulf Pearl General Trading Co", "KW", "Kuwait City", "KWSWK", "KWD", "40000", "LC at sight", "Yousef Al Mutairi"),
  c(10, "Lowlands Garden Centre BV", "NL", "Rotterdam", "NLRTM", "EUR", "80000", "100% advance", "Sanne de Vries"),
  c(11, "Pacífico Hogar SA de CV", "MX", "Manzanillo", "MXZLO", "USD", "70000", "50% advance, 50% CAD", "Diego Hernández"),
  c(12, "Demo Southern Cross Homewares Pty Ltd", "AU", "Melbourne", "AUMEL", "AUD", "110000", "Net 30 from BL", "Chloe Nguyen"),
  c(13, "Demo Lagos Prime Merchants Ltd", "NG", "Lagos", "NGAPP", "USD", null, "100% advance", "Chinedu Okafor"),
];

export const SUPPLIERS: readonly MockSupplier[] = [
  { id: sid("s", 1), name: "Deccan Steelcraft Works", country: "IN" },
  { id: sid("s", 2), name: "Konkan Brass Components", country: "IN" },
  { id: sid("s", 3), name: "Coromandel Cotton Mills", country: "IN" },
  { id: sid("s", 4), name: "Malabar Spice Collective", country: "IN" },
  { id: sid("s", 5), name: "Anatolia Cast Iron AŞ", country: "TR" },
];

const p = (n: number, sku: string, name: string, unit: string, hs: string, packing: string, cost: string, supplier: number, price: string): MockProduct => ({
  id: sid("p", n),
  sku,
  name,
  unit,
  hs_code: hs,
  packing,
  cost_usd: cost,
  supplier_id: sid("s", supplier),
  price_usd: price,
});

export const PRODUCTS: readonly MockProduct[] = [
  p(1, "SS-BWL-24", "Stainless steel mixing bowl 24 cm", "pcs", "732393", "Cartons of 24", "2.4100", 1, "2.9800"),
  p(2, "BR-VLV-15", "Brass ball valve 15 mm", "pcs", "848180", "Cartons of 100", "1.8600", 2, "2.3500"),
  p(3, "CT-TWL-500", "Cotton bath towel 500 gsm", "pcs", "630260", "Bales of 50", "3.1000", 3, "3.9500"),
  p(4, "SP-TUR-25", "Turmeric powder, 25 kg bag", "kg", "091030", "25 kg PP bags", "1.9500", 4, "2.6000"),
  p(5, "SP-CUM-SD", "Cumin seed, machine cleaned", "kg", "090931", "50 kg jute bags", "3.4000", 4, "4.2500"),
  p(6, "CI-SKL-26", "Cast iron skillet 26 cm", "pcs", "732391", "Cartons of 6", "6.2000", 5, "7.9000"),
  p(7, "JT-BAG-L", "Jute shopping bag, large", "pcs", "420222", "Bales of 200", "0.8200", 3, "1.1500"),
  p(8, "SS-PAN-28", "Stainless steel sauté pan 28 cm", "pcs", "732393", "Cartons of 12", "5.6000", 1, "7.1000"),
  // The same product the stock and products mocks hold (their fixture id and unit), so a lot of it can be reserved to SO-26-0061 in mock mode.
  { ...p(9, "CHM-IPA-99", "Isopropyl alcohol 99.9%", "KGM", "290512", "160 kg HDPE drums", "0.9800", 1, "1.2500"), id: "00000011-0000-7000-8000-000000000001" },
];

export function customerById(id: string | null | undefined): MockCustomer | undefined {
  return CUSTOMERS.find((x) => x.id === id);
}

export function supplierById(id: string | null | undefined): MockSupplier | undefined {
  return SUPPLIERS.find((x) => x.id === id);
}

export function productById(id: string | null | undefined): MockProduct | undefined {
  return PRODUCTS.find((x) => x.id === id);
}

/** USD per 1 unit of currency (the mock FX table, base USD). */
export const USD_PER: Readonly<Record<string, string>> = {
  USD: "1",
  EUR: "1.0850",
  GBP: "1.2700",
  AUD: "0.6600",
  JPY: "0.006700",
  KWD: "3.2500",
  INR: "0.011900",
  AED: "0.2723",
};

/** The demo workspace (Demo Exports). Its base currency comes from the session (USD). */
export const MOCK_WORKSPACE = {
  base_currency: "USD",
  /** Margin floor from the approval-limit settings (SET-08), %. */
  margin_floor_pct: "12",
  /** Approval limit of the signed-in person (owner in the demo), base currency. */
  approval_limit: { amount: "500000", currency: "USD" },
  me: sid("u", 1),
  colleague: sid("u", 2),
};
