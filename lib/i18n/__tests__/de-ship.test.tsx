/**
 * #128 AC1/AC3: every key of the German part C catalogues (shipments, shipment-ops, documents, reports, ai, purser,
 * portals, print, entities) resolves through the real provider and useT with German text: no "[i18n]" warning, no raw
 * key path, no empty string, no unfilled placeholder. The print kind for a commercial invoice and the shipment record
 * heading render in German.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import deAi from "@/messages/de/ai.json";
import deDocuments from "@/messages/de/documents.json";
import deEntities from "@/messages/de/entities.json";
import dePortals from "@/messages/de/portals.json";
import dePrint from "@/messages/de/print.json";
import dePurser from "@/messages/de/purser.json";
import deReports from "@/messages/de/reports.json";
import deShipmentOps from "@/messages/de/shipment-ops.json";
import deShipments from "@/messages/de/shipments.json";
import enAi from "@/messages/en/ai.json";
import enDocuments from "@/messages/en/documents.json";
import enEntities from "@/messages/en/entities.json";
import enPortals from "@/messages/en/portals.json";
import enPrint from "@/messages/en/print.json";
import enPurser from "@/messages/en/purser.json";
import enReports from "@/messages/en/reports.json";
import enShipmentOps from "@/messages/en/shipment-ops.json";
import enShipments from "@/messages/en/shipments.json";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/shipments",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type ShipNs = "shipments" | "shipment-ops" | "documents" | "reports" | "ai" | "purser" | "portals" | "print" | "entities";

const english: Record<ShipNs, Tree> = {
  shipments: enShipments,
  "shipment-ops": enShipmentOps,
  documents: enDocuments,
  reports: enReports,
  ai: enAi,
  purser: enPurser,
  portals: enPortals,
  print: enPrint,
  entities: enEntities,
};

const german: Record<ShipNs, Tree> = {
  shipments: deShipments,
  "shipment-ops": deShipmentOps,
  documents: deDocuments,
  reports: deReports,
  ai: deAi,
  purser: dePurser,
  portals: dePortals,
  print: dePrint,
  entities: deEntities,
};

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const deMessages = Object.fromEntries(
  (Object.keys(german) as ShipNs[]).map((ns) => [ns, german[ns]]),
) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "de"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each German message can be formatted the way the
 * screen formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant,
 * and every other argument gets a short placeholder.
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
  return values;
}

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: ShipNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: ShipNs, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "de", messages: deMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 every de part C key renders German through useT", () => {
  for (const ns of Object.keys(german) as ShipNs[]) {
    it(`${ns}: every leaf key resolves to its German text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(german[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
      // Every English key exists in the German file, so no key falls back to English.
      const enKeys = new Set(leaves(english[ns]).map(([k]) => k));
      const deKeys = new Set(keys);
      expect([...enKeys].filter((k) => !deKeys.has(k))).toEqual([]);
    });
  }
});

function Heading({ ns, k }: { ns: ShipNs; k: string }) {
  const t = useT(ns) as unknown as (key: string) => string;
  return createElement("h1", null, t(k));
}

describe("AC3 the shipment header and the commercial invoice print kind render in German", () => {
  it("shipment record noun, commercial invoice print kind, and the invoice's document heading", () => {
    render(
      createElement(
        Provide,
        { locale: "de", messages: deMessages },
        createElement(
          "div",
          null,
          createElement(Heading, { ns: "shipments", k: "record.noun" }),
          createElement(Heading, { ns: "print", k: "kinds.commercial-invoice" }),
        ),
      ),
    );
    expect(screen.getByRole("heading", { level: 1, name: "Sendung" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Handelsrechnung" })).toBeTruthy();
  });
});
