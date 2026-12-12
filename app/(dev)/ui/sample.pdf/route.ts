/**
 * A synthetic two-page commercial invoice PDF for the catalogue's PdfViewer and evidence boxes.
 * Built by hand (no dependency): Helvetica text and rules, US Letter. Synthetic data only.
 */
import { notFound } from "next/navigation";
import { isProductionDeploy } from "@/lib/deploy";

const PAGE_W = 612;
const PAGE_H = 792;

type Op = string;

function esc(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}
function text(x: number, y: number, s: string, size = 10, bold = false): Op {
  return `BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${PAGE_H - y} Td (${esc(s)}) Tj ET`;
}
function rule(x0: number, y: number, x1: number, gray = 0.85): Op {
  return `${gray} G 0.6 w ${x0} ${PAGE_H - y} m ${x1} ${PAGE_H - y} l S 0 G`;
}

function page1(): Op[] {
  const o: Op[] = [];
  o.push(text(54, 64, "COMMERCIAL INVOICE", 18, true));
  o.push(text(54, 84, "Invoice no. INV-26-0091     Date 28 Nov 2026", 10));
  o.push(text(400, 64, "Demo Exports Pvt Ltd", 11, true));
  o.push(text(400, 80, "Plot 14, Sector 5, Navi Mumbai", 9));
  o.push(text(400, 93, "Maharashtra 400703, India", 9));
  o.push(rule(54, 110, 558));
  o.push(text(54, 132, "BILL TO", 8, true));
  o.push(text(54, 148, "Demo Rheinfeld Chemie GmbH", 11, true));
  o.push(text(54, 163, "Industriestrasse 22, 68169 Mannheim, Germany", 9));
  o.push(text(54, 176, "VAT DE 811 204 337", 9));
  o.push(text(340, 132, "TERMS", 8, true));
  o.push(text(340, 148, "Incoterm: CIF Hamburg (Incoterms 2020)", 9));
  o.push(text(340, 162, "Port of loading: Nhava Sheva (INNSA)", 9));
  o.push(text(340, 176, "Port of discharge: Hamburg (DEHAM)", 9));
  o.push(text(340, 190, "Payment: 30% advance, 70% against BL", 9));
  o.push(rule(54, 214, 558, 0.6));
  const head = ["Description", "HS code", "Quantity", "Unit price", "Amount EUR"];
  const xs = [54, 270, 350, 430, 500];
  head.forEach((h, i) => o.push(text(xs[i], 230, h, 8, true)));
  o.push(rule(54, 238, 558, 0.6));
  const rows = [
    ["Titanium dioxide rutile, 25 kg bags", "3206.11", "18.400 MT", "2,310.00", "42,504.00"],
    ["Ocean freight and insurance", "", "1 lot", "1,850.00", "1,850.00"],
  ];
  rows.forEach((r, ri) => r.forEach((c, i) => o.push(text(xs[i], 256 + ri * 20, c, 9.5))));
  o.push(rule(54, 290, 558));
  o.push(text(400, 312, "Subtotal", 9.5));
  o.push(text(500, 312, "44,354.00", 9.5));
  o.push(text(400, 330, "Total EUR", 11, true));
  o.push(text(500, 330, "44,354.00", 11, true));
  o.push(text(54, 380, "Container MSCU 123456-7, seal 0042117, 1 x 20' FCL, net 18,400 kg, gross 18,720 kg.", 9));
  o.push(text(54, 396, "We certify that this invoice is true and correct and that the goods are of Indian origin.", 9));
  o.push(text(54, 700, "Synthetic sample for the EximFlow component catalogue. Page 1 of 2", 7.5));
  return o;
}

function page2(): Op[] {
  const o: Op[] = [];
  o.push(text(54, 64, "PACKING DETAILS", 16, true));
  o.push(text(54, 84, "Invoice INV-26-0091 - continued", 10));
  o.push(rule(54, 100, 558));
  const xs = [54, 200, 320, 440];
  ["Marks", "Packages", "Net weight", "Gross weight"].forEach((h, i) => o.push(text(xs[i], 122, h, 8, true)));
  for (let i = 0; i < 8; i++) {
    const row = [`RC/MUM/${String(i + 1).padStart(2, "0")}`, "92 bags", "2,300 kg", "2,340 kg"];
    row.forEach((c, j) => o.push(text(xs[j], 142 + i * 18, c, 9.5)));
  }
  o.push(rule(54, 292, 558, 0.6));
  o.push(text(54, 312, "Total: 736 bags, net 18,400 kg, gross 18,720 kg", 10, true));
  o.push(text(54, 700, "Synthetic sample for the EximFlow component catalogue. Page 2 of 2", 7.5));
  return o;
}

function buildPdf(): Uint8Array {
  const pages = [page1(), page2()];
  const objs: string[] = [];
  // 1 catalog, 2 pages, 3 F1, 4 F2, then per page: page obj + content obj
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pages.forEach((ops, i) => {
    const pageId = 5 + i * 2;
    const contentId = pageId + 1;
    const stream = ops.join("\n");
    objs[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    objs[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let i = 1; i < objs.length; i++) {
    offsets[i] = out.length;
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

export function GET() {
  if (isProductionDeploy) notFound();
  if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_SHOW_CATALOGUE !== "1" && process.env.NEXT_PUBLIC_DEV_CATALOGUE !== "1") notFound();
  return new Response(buildPdf() as BodyInit, { headers: { "Content-Type": "application/pdf", "Cache-Control": "public, max-age=3600" } });
}
