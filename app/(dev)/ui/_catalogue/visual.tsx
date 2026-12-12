"use client";

import { useState } from "react";
import { AreaChart, BarChart, DonutChart, LineChart, Sparkline } from "@/components/ui/chart";
import { WorldMap } from "@/components/ui/map";
import { DocumentPaper, FieldList, PdfViewer, Uploader, type EvidenceBox, type ExtractedField } from "@/components/ui/documents";
import { useUiT } from "@/components/ui/i18n";
import { useToast } from "@/components/ui/toast";
import { Section, Specimen } from "./frame";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const usd = (v: number) => new Intl.NumberFormat("en", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);

export function ChartsSection() {
  const t = useUiT();
  return (
    <Section id="charts" title={t("catalogue.groups.charts")} description={t("catalogue.desc.charts")}>
      <Specimen title="BarChart · grouped" note={t("catalogue.notes.chartTable")}>
        <BarChart
          title="Export value by month, 2026"
          categories={MONTHS.slice(6)}
          series={[
            { key: "eu", label: "Europe", values: [182000, 214000, 198000, 236000, 251000, 228000] },
            { key: "me", label: "Middle East", values: [96000, 88000, 121000, 134000, 118000, 142000] },
          ]}
          format={usd}
        />
      </Specimen>
      <Specimen title="BarChart · stacked">
        <BarChart
          title="Shipments by phase"
          stacked
          categories={["W45", "W46", "W47", "W48", "W49"]}
          series={[
            { key: "pre", label: "Pre-shipment", values: [12, 14, 11, 16, 15] },
            { key: "transit", label: "In transit", values: [20, 22, 25, 24, 27] },
            { key: "post", label: "Post-shipment", values: [8, 7, 9, 11, 10] },
          ]}
        />
      </Specimen>
      <Specimen title="LineChart">
        <LineChart
          title="Days sales outstanding"
          categories={MONTHS}
          series={[
            { key: "dso", label: "DSO", values: [48, 51, 47, 45, 44, 46, 43, 41, 42, 40, 38, 37] },
            { key: "target", label: "Target", values: [45, 45, 45, 45, 42, 42, 42, 42, 40, 40, 40, 40] },
          ]}
          format={(v) => `${v} d`}
        />
      </Specimen>
      <Specimen title="AreaChart">
        <AreaChart title="Collections (USD)" categories={MONTHS} series={[{ key: "c", label: "Collected", values: [120, 132, 128, 150, 162, 158, 171, 180, 176, 192, 205, 214].map((v) => v * 1000) }]} format={usd} />
      </Specimen>
      <Specimen title="DonutChart · Sparkline">
        <DonutChart
          title="Receivables by currency"
          items={[
            { key: "usd", label: "USD", value: 1_240_000 },
            { key: "eur", label: "EUR", value: 612_000 },
            { key: "aed", label: "AED", value: 184_000 },
            { key: "other", label: "Other", value: 96_000 },
          ]}
          format={(v) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v)}
        />
        <div className="flex items-center gap-3 text-[13px] text-ink-3">
          Weekly approvals <Sparkline data={[4, 6, 5, 8, 7, 9, 12, 10, 11, 13, 12, 15]} label="Weekly approvals" />
        </div>
      </Specimen>
    </Section>
  );
}

const PORTS = [
  { code: "INNSA", name: "Nhava Sheva", lat: 18.95, lon: 72.95 },
  { code: "INMUN", name: "Mundra", lat: 22.74, lon: 69.7, tone: "warn" as const },
  { code: "DEHAM", name: "Hamburg", lat: 53.55, lon: 9.99 },
  { code: "AEJEA", name: "Jebel Ali", lat: 25.01, lon: 55.06 },
  { code: "SGSIN", name: "Singapore", lat: 1.26, lon: 103.84 },
  { code: "USLGB", name: "Long Beach", lat: 33.75, lon: -118.2, tone: "block" as const },
  { code: "BRSSZ", name: "Santos", lat: -23.96, lon: -46.33 },
  { code: "KEMBA", name: "Mombasa", lat: -4.04, lon: 39.67 },
];

export function MapSection() {
  const t = useUiT();
  const toast = useToast();
  const [sel, setSel] = useState<string | undefined>();
  return (
    <Section id="map" title={t("catalogue.groups.map")} description={t("catalogue.desc.map")}>
      <Specimen title="WorldMap" note={t("catalogue.notes.map")} wide>
        <WorldMap
          title="Vessels and ports this week"
          ports={PORTS}
          vessels={[
            { id: "v1", name: "Azure Demo", from: "INNSA", to: "DEHAM", progress: 0.42, label: "EXP-0418" },
            { id: "v2", name: "Kestrel Bay", from: "INMUN", to: "AEJEA", progress: 0.8, label: "EXP-0421" },
            { id: "v3", name: "Santos Star", from: "BRSSZ", to: "USLGB", progress: 0.3, label: "IMP-0433", tone: "block" },
            { id: "v4", name: "Coral Wind", from: "SGSIN", to: "KEMBA", progress: 0.6, label: "EXP-0440" },
          ]}
          selected={sel}
          onSelectPort={(c) => {
            setSel(c);
            toast(`Port ${c}`, { tone: "info" });
          }}
          height={420}
          onSelectVessel={(id) => {
            setSel(id);
            toast(`Vessel ${id}`, { tone: "info" });
          }}
        />
      </Specimen>
    </Section>
  );
}

const BOXES: EvidenceBox[] = [
  { id: "number", page: 1, bbox: [0.085, 0.093, 0.49, 0.112], label: "Invoice number", tone: "ai" },
  { id: "buyer", page: 1, bbox: [0.085, 0.172, 0.42, 0.193], label: "Buyer", tone: "ai" },
  { id: "incoterm", page: 1, bbox: [0.55, 0.174, 0.92, 0.193], label: "Incoterm", tone: "ai" },
  { id: "qty", page: 1, bbox: [0.565, 0.31, 0.69, 0.33], label: "Quantity", tone: "warn" },
  { id: "total", page: 1, bbox: [0.645, 0.4, 0.92, 0.425], label: "Total", tone: "block" },
  { id: "container", page: 1, bbox: [0.085, 0.468, 0.75, 0.486], label: "Container", tone: "ai" },
];

export function DocumentsSection() {
  const t = useUiT();
  const [active, setActive] = useState<string | null>("incoterm");
  const [fields, setFields] = useState<ExtractedField[]>([
    { key: "number", label: "Invoice number", value: "INV-26-0091", confidence: 0.99, status: "ok", boxId: "number", mono: true },
    { key: "buyer", label: "Buyer", value: "Demo Rheinfeld Chemie GmbH", confidence: 0.98, status: "ok", boxId: "buyer" },
    { key: "incoterm", label: "Incoterm", value: "CIF Hamburg", confidence: 0.95, status: "ok", boxId: "incoterm" },
    { key: "qty", label: "Net quantity", value: "18.400 MT", confidence: 0.82, boxId: "qty" },
    { key: "total", label: "Total", value: "44,354.00 EUR", confidence: 0.97, status: "mismatch", expected: "42,504.00 EUR (order SO-26-0112)", boxId: "total" },
    { key: "container", label: "Container", value: "MSCU 123456-7", confidence: 0.93, status: "ok", boxId: "container", mono: true },
    { key: "lc", label: "LC number", value: null, status: "missing" },
  ]);
  return (
    <Section id="documents" title={t("catalogue.groups.documents")} description={t("catalogue.desc.documents")}>
      <Specimen title="PdfViewer · FieldList" note={t("catalogue.notes.pdf")} wide className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <PdfViewer src="/ui/sample.pdf" title="Commercial invoice INV-26-0091" boxes={BOXES} activeBox={active} onBoxClick={setActive} height={560} />
        <FieldList fields={fields} active={active} onSelect={(f) => f.boxId && setActive(f.boxId)} onEdit={(k, v) => setFields((list) => list.map((f) => (f.key === k ? { ...f, value: v, confidence: undefined, status: "ok" } : f)))} />
      </Specimen>
      <Specimen title="DocumentPaper" note={t("catalogue.notes.paper")}>
        <DocumentPaper
          title="Commercial invoice"
          number="INV-26-0091"
          date="28 Nov 2026"
          draft
          from={{ name: "Demo Exports Pvt Ltd", lines: ["Plot 14, Sector 5", "Navi Mumbai 400703"], country: "IN" }}
          to={{ name: "Demo Rheinfeld Chemie GmbH", lines: ["Industriestrasse 22", "68169 Mannheim"], country: "DE" }}
          meta={[
            { label: "Incoterm", value: "CIF Hamburg" },
            { label: "Ports", value: "INNSA → DEHAM" },
            { label: "Payment", value: "30% advance" },
          ]}
          currency="EUR"
          lines={[
            { key: "l1", description: "Titanium dioxide rutile", detail: "25 kg bags, 736 bags", hs: "3206.11", quantity: "18.4", unit: "TNE", price: "2310", amount: "42504" },
            { key: "l2", description: "Ocean freight and insurance", quantity: "1", unit: "C62", price: "1850", amount: "1850" },
          ]}
          totals={[
            { label: "Subtotal", amount: "44354" },
            { label: "Total", amount: "44354", strong: true },
          ]}
          notes="We certify that this invoice is true and correct. Goods of Indian origin."
        />
      </Specimen>
      <Specimen title="Uploader" note={t("catalogue.notes.uploader")}>
        <Uploader />
      </Specimen>
    </Section>
  );
}
