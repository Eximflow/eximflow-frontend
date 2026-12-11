/**
 * #100 (Korean part C): the eight Korean namespaces (shipments, shipment-ops, documents, reports, ai, purser, portals,
 * print) have the same keys in the same order as English, their ICU arguments and selectors match English, every
 * non-empty value is Korean unless it is a code, unit, brand or scheme name, no value carries a TODO/FIXME/TBD
 * placeholder, every key resolves through the real provider with no "[i18n]" warning, the shipment record renders its
 * tabs in Korean, and the commercial invoice's print labels resolve in Korean once the ko print catalogue is merged
 * over English (a DocLang slot for ko is a follow-up: lib/print/i18n.ts DOC_LANGS does not list ko yet).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { createElement, Suspense, type ComponentType, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockShipmentsApi, resetShipmentsMock } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { setCurrentDemo } from "@/lib/auth/demo";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import { mergeMessages, PRINT_CATALOGUES } from "@/lib/print/i18n";
import { findSample } from "@/lib/print/samples";
import enAi from "@/messages/en/ai.json";
import enDocuments from "@/messages/en/documents.json";
import enPortals from "@/messages/en/portals.json";
import enPrint from "@/messages/en/print.json";
import enPurser from "@/messages/en/purser.json";
import enReports from "@/messages/en/reports.json";
import enShipmentOps from "@/messages/en/shipment-ops.json";
import enShipments from "@/messages/en/shipments.json";
import koAi from "@/messages/ko/ai.json";
import koDocuments from "@/messages/ko/documents.json";
import koPortals from "@/messages/ko/portals.json";
import koPrint from "@/messages/ko/print.json";
import koPurser from "@/messages/ko/purser.json";
import koReports from "@/messages/ko/reports.json";
import koShipmentOps from "@/messages/ko/shipment-ops.json";
import koShipments from "@/messages/ko/shipments.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/shipments/EXP-0418/plan",
  useParams: () => ({ id: shipmentId(2) }),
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

const korean: Record<PartCNs, Tree> = {
  shipments: koShipments,
  "shipment-ops": koShipmentOps,
  documents: koDocuments,
  reports: koReports,
  ai: koAi,
  purser: koPurser,
  portals: koPortals,
  print: koPrint,
};

const NAMESPACES = Object.keys(english) as PartCNs[];

const HANGUL = /[가-힣]/;

/**
 * Latin tokens (two letters or more) that may stand in a Korean value: codes, units, brands, scheme names and format
 * examples. docs/i18n/TRANSLATION_GUIDE.md keeps these in Latin. Anything else without Hangul fails the check below.
 */
const LATIN_TOKENS = new Set([
  "ETD", "ETA", "FCL", "LCL", "VGM", "HS", "IMO", "BL", "AWB", "EmS", "CBM", "TEU", "FOB", "ABCU",
  "kg", "ms", "KB", "MB", "GB", "A4", "Letter", "PDF", "CSV", "Excel", "PDF", "XLSX",
  "AI", "WhatsApp", "Purser", "EPCG", "RoDTEP", "RoSCTL", "SWIFT", "BIC", "DHL", "Express", "FedEx", "UPS", "Aramex", "TNT", "Blue", "Dart", "SHA", "IN",
]);

/** A value made only of placeholders, digits, spaces and punctuation has no words to translate. */
function isFormatOnly(value: string): boolean {
  return value.replace(/\{[^}]*\}|<[^>]*>|[\d\s\p{P}\p{S}]/gu, "") === "";
}

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

function valueOf(tree: Tree, key: string): string | undefined {
  return leaves(tree).find(([k]) => k === key)?.[1];
}

const koMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, korean[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ko"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Korean message can be formatted the way the
 * screen formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant,
 * and every other argument gets a short placeholder.
 */
function sampleValues(source: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const m of source.matchAll(/\{\s*([A-Za-z_]\w*)\s*(?:,\s*(plural|selectordinal|select|number|date|time)\b)?/g)) {
    const [, name, type] = m;
    if (name in values) continue;
    if (type === "select") values[name] = "other";
    else if (type === "plural" || type === "selectordinal" || type === "number") values[name] = 1;
    else if (type === "date" || type === "time") values[name] = new Date("2026-01-01T00:00:00Z");
    else values[name] = "X";
  }
  return values;
}

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: PartCNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = valueOf(english[ns], key) ?? "";
    out.set(key, t(key, sampleValues(source)));
  }
  return null;
}

function resolveAll(ns: PartCNs, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "ko", messages: koMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("the Korean part C catalogues have the same keys in the same order as English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order`, () => {
      expect(leaves(korean[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("ICU arguments and selectors match English", () => {
  const TYPED = /\{\s*([A-Za-z_]\w*)\s*,\s*(?:plural|select|selectordinal|number|date|time)\b/g;
  const EXACT = /=\d+\s*\{/g;
  for (const ns of NAMESPACES) {
    it(`${ns}: the same typed arguments, the same =N selectors, and the same select arguments`, () => {
      const problems: string[] = [];
      for (const [key, en] of leaves(english[ns])) {
        const ko = valueOf(korean[ns], key) ?? "";
        const enArgs = [...new Set([...en.matchAll(TYPED)].map((m) => m[1]))].sort();
        const koArgs = [...new Set([...ko.matchAll(TYPED)].map((m) => m[1]))].sort();
        if (enArgs.join() !== koArgs.join()) problems.push(`${key}: arguments ${enArgs.join()} vs ${koArgs.join()}`);
        for (const sel of en.match(EXACT) ?? []) {
          const selector = sel.replace(/\s*\{$/, "");
          if (!ko.includes(selector)) problems.push(`${key}: ${selector}`);
        }
        if (/,\s*select\s*,/.test(en) && !/,\s*select\s*,/.test(ko)) problems.push(`${key}: select`);
      }
      expect(problems).toEqual([]);
    });
  }

  it("every Korean message formats with the English argument set, with no ICU error", () => {
    for (const ns of NAMESPACES) {
      const errors: string[] = [];
      const t = createTranslator({
        locale: "ko",
        messages: korean[ns] as unknown as Messages,
        onError: (e) => errors.push(e.message),
        getMessageFallback: ({ key }) => key,
      }) as unknown as (key: string, values?: Record<string, unknown>) => string;
      for (const [key] of leaves(korean[ns])) {
        const source = valueOf(english[ns], key) ?? "";
        if (source === "") continue;
        t(key, sampleValues(source));
      }
      expect(errors, ns).toEqual([]);
    }
  });
});

describe("every non-empty Korean value is Korean unless it is a code, unit, brand or format", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: each value contains Hangul, or is format-only, or uses only allow-listed Latin tokens`, () => {
      const offenders = leaves(korean[ns])
        .filter(([, value]) => value !== "")
        .filter(([, value]) => !HANGUL.test(value) && !isFormatOnly(value))
        .filter(([, value]) => {
          const tokens = value.replace(/\{[^}]*\}|<[^>]*>/g, "").match(/[A-Za-z]{2,}/g) ?? [];
          return !tokens.every((t) => LATIN_TOKENS.has(t));
        })
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }

  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value === "") expect(valueOf(korean[ns], key), `${ns}.${key}`).toBe("");
      }
    }
  });
});

describe("no placeholder text left in any Korean value", () => {
  it("contains no TODO, FIXME or TBD in any value", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(korean[ns])) if (/TODO|FIXME|TBD/.test(value)) hits.push(`${ns}.${key}`);
    }
    expect(hits).toEqual([]);
  });
});

describe("every Korean part C key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Korean text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(korean[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        const source = valueOf(english[ns], key) ?? "";
        expect(rendered, key).toBeTypeOf("string");
        if (source !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));

describe("the shipment record renders its tabs in Korean", () => {
  afterEach(() => {
    setApiMode(null);
    setCurrentDemo(null);
    resetShipmentsMock();
  });

  it("tab labels are Korean, no English tab label is left, and no [i18n] warning", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    const detail = await mockShipmentsApi.get(shipmentId(2));
    const { ShipmentRecord } = await import("@/components/shipments/record/shipment-record");
    const Record = ShipmentRecord as unknown as ComponentType<{ routeKey: string; children?: ReactNode }>;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = renderWithProviders(
        createElement(
          Provide,
          { locale: "ko", messages: koMessages },
          createElement(Suspense, { fallback: null }, createElement(Record, { routeKey: detail.ref }, createElement("div", null, "child"))),
        ),
      );
      expect(await screen.findByRole("navigation", { name: "선적 섹션" })).toBeTruthy();
      for (const label of [valueOf(korean.shipments, "record.tabs.cargo"), valueOf(korean.shipments, "record.tabs.documents"), valueOf(korean.shipments, "record.tabs.customs")]) {
        expect(screen.getAllByText(label as string).length).toBeGreaterThan(0);
      }
      const text = container.textContent ?? "";
      for (const key of ["record.tabs.plan", "record.tabs.cargo", "record.tabs.documents", "record.tabs.customs", "record.tabs.tasks"]) {
        expect(text).not.toContain(valueOf(english.shipments, key) as string);
      }
      const i18nWarnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]") && /shipments|shipment-ops/.test(m));
      expect(i18nWarnings).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("the commercial invoice print labels resolve in Korean", () => {
  it("merges the ko print catalogue over English and resolves the invoice labels", () => {
    const merged = mergeMessages(PRINT_CATALOGUES.en, koPrint as unknown as Messages);
    const t = createTranslator({ locale: "ko", messages: merged, onError: () => {}, getMessageFallback: ({ key }) => key }) as unknown as (key: string) => string;
    expect(t("doc.label.shipper")).toBe("송하인");
    expect(t("doc.label.consignee")).toBe("수하인");
    expect(t("kinds.commercial-invoice")).toBe("상업송장");
    // The sample the print gallery opens for a commercial invoice exists, so the layout has data to lay out.
    expect(findSample("commercial-invoice", "ci-in-sa-0047")).toBeDefined();
  });
});
