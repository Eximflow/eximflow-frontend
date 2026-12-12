/**
 * A synthetic received document for the demos and mock mode: a one-page commercial invoice built as a real PDF
 * (no binary assets in the repo), plus the fields "read" from it with evidence boxes that line up with the text.
 * Synthetic data only.
 */
import type { Schema } from "@/lib/api/core/typed";

const W = 595;
const H = 842;

interface Text {
  x: number;
  y: number; // from the top
  size: number;
  text: string;
  bold?: boolean;
}

export interface SampleField {
  key: string;
  label: string;
  group: Schema<"FieldGroup">;
  value: string;
  confidence: number;
  status: Schema<"app__core__document_constants__FieldStatus">;
  /** The text line (index in TEXT) the value was read from. */
  line: number;
  type?: Schema<"FieldDataType">;
}

const TEXT: Text[] = [
  { x: 48, y: 64, size: 20, text: "COMMERCIAL INVOICE", bold: true },
  { x: 48, y: 104, size: 9, text: "Seller" },
  { x: 48, y: 120, size: 11, text: "Demo Chemie GmbH", bold: true },
  { x: 48, y: 136, size: 10, text: "Am Sandtorkai 7, 20457 Hamburg, Germany" },
  { x: 330, y: 104, size: 9, text: "Invoice number" },
  { x: 330, y: 120, size: 11, text: "RC-INV-2026-4471", bold: true },
  { x: 460, y: 104, size: 9, text: "Date" },
  { x: 460, y: 120, size: 11, text: "28 Nov 2026" },
  { x: 48, y: 176, size: 9, text: "Buyer" },
  { x: 48, y: 192, size: 11, text: "Demo Exports Pvt Ltd", bold: true },
  { x: 48, y: 208, size: 10, text: "Plot 14, MIDC, Navi Mumbai 400710, India" },
  { x: 330, y: 176, size: 9, text: "Incoterms" },
  { x: 330, y: 192, size: 11, text: "CIF Nhava Sheva" },
  { x: 330, y: 224, size: 9, text: "Port of loading / discharge" },
  { x: 330, y: 240, size: 11, text: "DEHAM  ->  INNSA" },
  { x: 48, y: 288, size: 9, text: "Description                                   HS code     Quantity        Unit price       Amount" },
  { x: 48, y: 312, size: 10, text: "Titanium dioxide rutile R-902               320611        4.000 MT        2,875.50          11,502.00" },
  { x: 48, y: 332, size: 10, text: "Calcium stearate, powder                     291570    2,500 KG             1.92            4,800.00" },
  { x: 330, y: 392, size: 10, text: "Total (EUR)" },
  { x: 460, y: 392, size: 12, text: "16,302.00", bold: true },
  { x: 48, y: 440, size: 9, text: "Payment terms" },
  { x: 48, y: 456, size: 10, text: "60 days from bill of lading date" },
  { x: 48, y: 496, size: 9, text: "Vessel / voyage" },
  { x: 48, y: 512, size: 10, text: "MSC AURORA  /  FA648W" },
];

export const SAMPLE_FIELDS: SampleField[] = [
  { key: "seller_name", label: "Seller", group: "parties", value: "Demo Chemie GmbH", confidence: 0.99, status: "auto_accepted", line: 2 },
  { key: "buyer_name", label: "Buyer", group: "parties", value: "Demo Exports Pvt Ltd", confidence: 0.98, status: "auto_accepted", line: 9 },
  { key: "invoice_number", label: "Invoice number", group: "references", value: "RC-INV-2026-4471", confidence: 0.97, status: "auto_accepted", line: 5, type: "code" },
  { key: "invoice_date", label: "Invoice date", group: "references", value: "2026-11-28", confidence: 0.95, status: "auto_accepted", line: 7, type: "date" },
  { key: "incoterm", label: "Incoterms", group: "commercial", value: "CIF Nhava Sheva", confidence: 0.91, status: "needs_review", line: 12 },
  { key: "port_of_discharge", label: "Port of discharge", group: "transport", value: "INNSA", confidence: 0.71, status: "needs_review", line: 14, type: "code" },
  { key: "total_amount", label: "Total", group: "commercial", value: "16302.00 EUR", confidence: 0.96, status: "auto_accepted", line: 19, type: "money" },
  { key: "payment_terms", label: "Payment terms", group: "payment", value: "60 days from B/L date", confidence: 0.84, status: "needs_review", line: 21 },
  { key: "vessel", label: "Vessel / voyage", group: "transport", value: "MSC AURORA / FA648W", confidence: 0.93, status: "auto_accepted", line: 23 },
];

/** Normalised (0–1) box around a text line, the way the reader reports evidence. */
export function boxOf(line: number): Schema<"BoxRead"> {
  const tx = TEXT[line];
  const width = tx.text.length * tx.size * (tx.bold ? 0.62 : 0.56);
  return { x0: (tx.x - 3) / W, y0: (tx.y - tx.size - 2) / H, x1: Math.min(W - 20, tx.x + width + 3) / W, y1: (tx.y + 4) / H };
}

export function quoteOf(line: number): string {
  return TEXT[line].text;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

/** A valid single-page PDF (Helvetica), built in memory. */
export function buildSamplePdf(): Uint8Array {
  const content = [
    "0.92 0.92 0.90 RG 0.6 w",
    `48 ${H - 84} m ${W - 48} ${H - 84} l S`,
    `48 ${H - 296} m ${W - 48} ${H - 296} l S`,
    `48 ${H - 348} m ${W - 48} ${H - 348} l S`,
    "0.12 0.16 0.23 rg",
    ...TEXT.map((t) => `BT /${t.bold ? "F2" : "F1"} ${t.size} Tf ${t.x} ${H - t.y} Td (${esc(t.text)}) Tj ET`),
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}
