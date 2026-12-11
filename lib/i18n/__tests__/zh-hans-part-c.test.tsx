/**
 * #82 AC1/AC2/AC3: the eight Simplified Chinese part C catalogues (shipments, shipment-ops, documents, reports, ai,
 * purser, portals, print) mirror the English keys in English order, resolve through the real provider and useT with
 * Simplified text (no "[i18n]" warning, no raw key path, no unfilled placeholder), and contain no Traditional-only
 * characters. The shipment record renders its Simplified labels, and the commercial invoice prints in Chinese with
 * lang="zh".
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { PrintDocument } from "@/components/print/print-document";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { mockShipmentsApi } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { ALL_SAMPLES, findSample } from "@/lib/print/samples";
import type { CommercialInvoiceData } from "@/lib/print/types";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import enAi from "@/messages/en/ai.json";
import enDocuments from "@/messages/en/documents.json";
import enPortals from "@/messages/en/portals.json";
import enPrint from "@/messages/en/print.json";
import enPurser from "@/messages/en/purser.json";
import enReports from "@/messages/en/reports.json";
import enShipmentOps from "@/messages/en/shipment-ops.json";
import enShipments from "@/messages/en/shipments.json";
import zhAi from "@/messages/zh-Hans/ai.json";
import zhDocuments from "@/messages/zh-Hans/documents.json";
import zhPortals from "@/messages/zh-Hans/portals.json";
import zhPrint from "@/messages/zh-Hans/print.json";
import zhPurser from "@/messages/zh-Hans/purser.json";
import zhReports from "@/messages/zh-Hans/reports.json";
import zhShipmentOps from "@/messages/zh-Hans/shipment-ops.json";
import zhShipments from "@/messages/zh-Hans/shipments.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/shipments",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type PartCNs = "shipments" | "shipment-ops" | "documents" | "reports" | "ai" | "purser" | "portals" | "print";

const english: Record<PartCNs, Tree> = {
  shipments: enShipments,
  "shipment-ops": enShipmentOps,
  documents: enDocuments,
  reports: enReports,
  ai: enAi,
  purser: enPurser,
  portals: enPortals,
  print: enPrint,
};

const simplified: Record<PartCNs, Tree> = {
  shipments: zhShipments,
  "shipment-ops": zhShipmentOps,
  documents: zhDocuments,
  reports: zhReports,
  ai: zhAi,
  purser: zhPurser,
  portals: zhPortals,
  print: zhPrint,
};

const NAMESPACES = Object.keys(english) as PartCNs[];

/**
 * A value without CJK text is allowed only when, once its ICU placeholders are removed, what is left is punctuation or
 * a code, brand or format token that has the same form in Chinese (VGM, SI, ETD, FOB, kg, DHL Express, Purser, ...).
 * Anything else without CJK fails the test, so a copied English sentence cannot slip through.
 */
const CODE_TOKENS = new Set([
  "A4", "ABCU", "v", "Blue", "Dart", "SHA", "KB", "MB", "GB", "xlsx", "Google", "Excel", "FedEx", "UPS", "TNT", "AI", "AWB", "BIC", "BL", "B", "L", "CBM", "CIF", "CSV", "CY", "DHL", "Express", "EmS", "EximFlow", "ETA",
  "ETD", "EPL", "FCL", "FOB", "HS", "IBAN", "IMO", "Incoterm", "Incoterms", "LCL", "Letter", "PDF", "Purser", "SI",
  "SWIFT", "TEU", "Tally", "VGM", "WhatsApp", "kg", "m³", "Aramex", "MT", "USD", "ID", "UN", "LOCODE", "IS", "RoDTEP",
  "IGST", "GST", "PAN", "IEC", "LUT", "ARN", "CoA", "OK", "ok", "Esc", "Ctrl", "Enter", "Shift", "Google", "Microsoft",
]);
function allowedWithoutCjk(value: string): boolean {
  const bare = value.replace(/\{[^}]*\}/g, " ");
  const tokens = bare.match(/[A-Za-z³][A-Za-z0-9³]*/g) ?? [];
  return tokens.every((t) => CODE_TOKENS.has(t));
}

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const zhMessages = Object.fromEntries(
  (Object.keys(simplified) as PartCNs[]).map((ns) => [ns, simplified[ns]]),
) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "zh-Hans"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Simplified message formats the way the screen
 * formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant, and every
 * other argument gets a short placeholder.
 */
function sampleValues(source: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const m of source.matchAll(/\{\s*([A-Za-z_][\w]*)\s*(?:,\s*(plural|selectordinal|select|number|date|time)\b)?/g)) {
    const [, name, type] = m;
    if (name in values) continue;
    if (type === "select") values[name] = "other";
    else if (type === "plural" || type === "selectordinal" || type === "number") values[name] = 1;
    else if (type === "date" || type === "time") values[name] = new Date("2026-01-01T00:00:00Z");
    else values[name] = "X";
  }
  for (const m of source.matchAll(/<([A-Za-z_][\w-]*)>/g)) {
    values[m[1]] = (chunks: unknown) => chunks;
  }
  return values;
}

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: PartCNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: PartCNs, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "zh-Hans", messages: zhMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 the eight zh-Hans part C files mirror the English keys and order", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en/${ns}.json`, () => {
      const enKeys = leaves(english[ns]).map(([k]) => k);
      const zhKeys = leaves(simplified[ns]).map(([k]) => k);
      expect(zhKeys).toEqual(enKeys);
    });
  }
});

describe("AC1 every part C key resolves to Simplified Chinese through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: CJK unless allow-listed, no [i18n] warnings, no raw keys, no unfilled placeholder`, () => {
      const pairs = leaves(simplified[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const englishSource = leaves(english[ns]).find(([k]) => k === key)?.[1] ?? "";
        if (englishSource === "") {
          expect(value, key).toBe("");
          continue;
        }
        expect(value, key).not.toBe("");
        if (!/[一-鿿]/.test(value)) expect(allowedWithoutCjk(value), `${key}: "${value}" has no CJK`).toBe(true);
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

describe("AC2 no Traditional-only characters in the zh-Hans part C files", () => {
  // Traditional-only forms that a copied or machine-converted string would carry. Checked per character.
  const TRADITIONAL_ONLY = [..."們這個與為對於會從來時後說還檔設資訊裡麼價單據號碼帳戶"];
  for (const ns of NAMESPACES) {
    it(`${ns}: no Traditional-only character`, () => {
      for (const [key, value] of leaves(simplified[ns])) {
        const hit = TRADITIONAL_ONLY.find((ch) => value.includes(ch));
        expect(hit, `${key}: "${value}" contains Traditional "${hit}"`).toBeUndefined();
      }
    });
  }
});

describe("AC3 the shipment record renders Simplified Chinese labels", () => {
  it("shows Simplified shipment labels with no English label text and no [i18n] warnings", async () => {
    const detail = await mockShipmentsApi.get(shipmentId(2));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = render(
        <Providers>
          <Provide locale="zh-Hans" messages={zhMessages}>
            <ShipmentRecord routeKey={detail.ref}>
              <div />
            </ShipmentRecord>
          </Provide>
        </Providers>,
      );
      await waitFor(() => expect(container.textContent).toContain("货运"));
      for (const label of ["Shipment record", "Commercial invoice", "Packing list", "Bill of lading", "Parties", "Documents"]) {
        expect(screen.queryByText(label), label).toBeNull();
      }
      const i18nWarnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
      expect(i18nWarnings).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("AC3 the commercial invoice and shipping instructions print in Chinese", () => {
  it("renders the 商业发票 heading with the buyer, consignee and B/L number labels in lang=zh", () => {
    const sample = findSample("commercial-invoice", "ci-in-sa-0047")!;
    const data = sample.data as CommercialInvoiceData;
    const { container } = render(
      <Provide locale="zh-Hans" messages={zhMessages}>
        <PrintDocument data={data} lang="zh" paper="A4" id={sample.id} />
      </Provide>,
    );
    expect(container.querySelector("h1")).toHaveTextContent("商业发票");
    const sheet = container.querySelector("article.pr-sheet");
    expect(sheet?.getAttribute("lang")).toBe("zh");
    const text = container.textContent ?? "";
    // The commercial invoice lays out its exporter block without a label, so 发货人 is checked on the shipping
    // instructions below; here the consignee, buyer and bill of lading labels must be present.
    expect(text).toContain("买方");
    expect(text).toContain("收货人");
    expect(text).toContain("提单号");
  });

  it("renders the shipper label 发货人 on the shipping instructions in lang=zh", () => {
    const sample = ALL_SAMPLES.find((s) => s.data.kind === "shipping-instructions")!;
    const { container } = render(
      <Provide locale="zh-Hans" messages={zhMessages}>
        <PrintDocument data={sample.data} lang="zh" paper="A4" id={sample.id} />
      </Provide>,
    );
    expect(container.querySelector("h1")).toHaveTextContent("托运单");
    expect(container.textContent).toContain("发货人");
    expect(container.textContent).toContain("收货人");
  });
});
