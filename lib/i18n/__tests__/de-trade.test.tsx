/**
 * #127 AC3: every key of the German trade catalogues (parties, products, purchasing, sales, money, proceeds, customs,
 * lc, risk) resolves through the real provider and useT with German text: no "[i18n]" warning, no raw key path, no
 * empty string. The parties list title and the LC record heading render in German.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import deCustoms from "@/messages/de/customs.json";
import deLc from "@/messages/de/lc.json";
import deMoney from "@/messages/de/money.json";
import dePartiesJson from "@/messages/de/parties.json";
import deProceeds from "@/messages/de/proceeds.json";
import deProducts from "@/messages/de/products.json";
import dePurchasing from "@/messages/de/purchasing.json";
import deRisk from "@/messages/de/risk.json";
import deSales from "@/messages/de/sales.json";
import enCustoms from "@/messages/en/customs.json";
import enLc from "@/messages/en/lc.json";
import enMoney from "@/messages/en/money.json";
import enParties from "@/messages/en/parties.json";
import enProceeds from "@/messages/en/proceeds.json";
import enProducts from "@/messages/en/products.json";
import enPurchasing from "@/messages/en/purchasing.json";
import enRisk from "@/messages/en/risk.json";
import enSales from "@/messages/en/sales.json";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/parties",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type TradeNs = "parties" | "products" | "purchasing" | "sales" | "money" | "proceeds" | "customs" | "lc" | "risk";

const english: Record<TradeNs, Tree> = {
  parties: enParties,
  products: enProducts,
  purchasing: enPurchasing,
  sales: enSales,
  money: enMoney,
  proceeds: enProceeds,
  customs: enCustoms,
  lc: enLc,
  risk: enRisk,
};

const german: Record<TradeNs, Tree> = {
  parties: dePartiesJson,
  products: deProducts,
  purchasing: dePurchasing,
  sales: deSales,
  money: deMoney,
  proceeds: deProceeds,
  customs: deCustoms,
  lc: deLc,
  risk: deRisk,
};

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const deMessages = Object.fromEntries(
  (Object.keys(german) as TradeNs[]).map((ns) => [ns, german[ns]]),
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
function Probe({ ns, keys, out }: { ns: TradeNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: TradeNs, keys: string[]) {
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

describe("AC3 every de trade key renders German through useT", () => {
  for (const ns of Object.keys(german) as TradeNs[]) {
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

function Heading({ ns, k }: { ns: TradeNs; k: string }) {
  const t = useT(ns) as unknown as (key: string) => string;
  return createElement("h1", null, t(k));
}

describe("AC3 the parties list and the LC record heading render in German", () => {
  it("parties list title and LC record noun", () => {
    render(
      createElement(
        Provide,
        { locale: "de", messages: deMessages },
        createElement("div", null, createElement(Heading, { ns: "parties", k: "list.title" }), createElement(Heading, { ns: "lc", k: "record.noun" })),
      ),
    );
    expect(screen.getByRole("heading", { level: 1, name: "Geschäftspartner" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Akkreditiv" })).toBeTruthy();
  });
});
