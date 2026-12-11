/**
 * #76 AC3: the parties list and the LC record header render with the zh-Hant catalogue (Traditional labels, no raw
 * keys, no "[i18n]" fallback warning). Part B namespaces only: parties and lc.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { PartiesScreen } from "@/components/parties/parties-screen";
import { LcRecord } from "@/components/lc/lc-record";
import { setApiMode } from "@/lib/api/core";
import { resetPartiesMock } from "@/lib/api/parties";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { resetTradeFinanceDb } from "@/lib/api/lc/mock-db";
import { setCurrentDemo } from "@/lib/auth/demo";
import { I18nProvider } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import zhParties from "@/messages/zh-Hant/parties.json";
import zhLc from "@/messages/zh-Hant/lc.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/parties",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

const zhMessages = { parties: zhParties, lc: zhLc } as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "zh-Hant"; messages: Messages; children?: ReactNode }>;

function renderZh(node: ReactNode) {
  return render(createElement(Provide, { locale: "zh-Hant", messages: zhMessages }, createElement(Providers, null, node)));
}

beforeEach(() => {
  setApiMode("mock");
  resetPartiesMock();
  resetTradeFinanceDb();
});
afterEach(() => {
  cleanup();
  setCurrentDemo("demo_owner");
  setApiMode(null);
  vi.restoreAllMocks();
});

// The "[i18n]" fallback warning is de-duplicated by the module-level `warned` Set in lib/i18n/translator.ts (line 27):
// each message is logged once per module load, so a regression shows up as a warning on first use. The warn spy
// below only proves that no fallback was logged during these renders; it cannot see warnings skipped by that Set.

/** Raw catalogue keys look like `list.title` or `tabs.terms`; none may reach the page. */
function expectNoRawKeys() {
  const text = document.body.textContent ?? "";
  expect(text).not.toMatch(/\b(?:parties|lc)\.[a-z][A-Za-z]*\.[a-z][A-Za-z]*/);
}

describe("AC3 zh-Hant trade namespaces (#76)", () => {
  it("renders the parties list with Traditional Chinese labels and no raw keys", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    renderZh(createElement(PartiesScreen));
    await waitFor(() => expect(screen.getAllByText("客戶及夥伴").length).toBeGreaterThan(0));
    expect(screen.getAllByText(/所有你與之交易或透過其辦事的人士與機構/).length).toBeGreaterThan(0);
    expectNoRawKeys();
    expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("[i18n]"))).toEqual([]);
  });

  it("renders the LC record header and tabs with Traditional Chinese labels", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    renderZh(createElement(LcRecord, { id: LC_IDS.alNoor }));
    // Header and tabs in Traditional Chinese: the back link (信用證), the status (已接受), the amount (金額), and the
    // tab labels. The issuing bank label (開證行) is not in the header; it appears only once the Terms tab shows fields.
    await waitFor(() => expect(screen.getAllByText("條款").length).toBeGreaterThan(0));
    expect(screen.getAllByText("信用證").length).toBeGreaterThan(0);
    expect(screen.getAllByText("金額").length).toBeGreaterThan(0);
    expect(screen.getAllByText("所需單據").length).toBeGreaterThan(0);
    expect(screen.getAllByText("歷史記錄").length).toBeGreaterThan(0);
    // English labels from the header and Terms tab must not reach the page.
    for (const english of ["Issuing bank", "Terms", "Parties", "Letters of credit", "Amount", "Required documents"]) {
      expect(screen.queryAllByText(english, { exact: true })).toEqual([]);
    }
    expectNoRawKeys();
    expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("[i18n]"))).toEqual([]);
  });
});

/** Trade namespaces of part B (#76). Each must mirror messages/en/<ns>.json exactly. */
const PART_B = ["parties", "products", "purchasing", "sales", "money", "proceeds", "customs", "lc", "risk"] as const;

type Tree = { [key: string]: unknown };

/** Every leaf key of a catalogue tree as a dotted path. */
function leafKeys(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leafKeys(v as Tree, path) : [path];
  });
}

/** Leaf value by dotted key. */
function leafValue(tree: Tree, key: string): string {
  return String(key.split(".").reduce<unknown>((o, k) => (o as Tree)[k], tree));
}

function readCatalogue(path: string): Tree {
  return JSON.parse(readFileSync(join(process.cwd(), path), "utf8")) as Tree;
}

/** Sample values for an English message's arguments, so each zh-Hant message can be formatted like the screen does. */
function sampleValues(english: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const m of english.matchAll(/\{\s*([A-Za-z_]\w*)\s*(?:,\s*(plural|selectordinal|select|number|date|time)\b)?/g)) {
    const [, name, type] = m;
    if (name in values) continue;
    if (type === "select") values[name] = "other";
    else if (type === "plural" || type === "selectordinal" || type === "number") values[name] = 1;
    else if (type === "date" || type === "time") values[name] = new Date("2026-01-01T00:00:00Z");
    else values[name] = "X";
  }
  for (const m of english.matchAll(/<([A-Za-z_][\w-]*)>/g)) values[m[1]] = (chunks: unknown) => chunks;
  return values;
}

describe("zh-Hant part B catalogue parity and ICU (#76)", () => {
  for (const ns of PART_B) {
    it(`${ns}: exact leaf-key parity with messages/en (no missing and no extra keys)`, () => {
      const en = leafKeys(readCatalogue(`messages/en/${ns}.json`));
      const zh = leafKeys(readCatalogue(`messages/zh-Hant/${ns}.json`));
      const zhSet = new Set(zh);
      const enSet = new Set(en);
      expect(en.filter((k) => !zhSet.has(k))).toEqual([]); // missing in zh-Hant
      expect(zh.filter((k) => !enSet.has(k))).toEqual([]); // extra in zh-Hant
      expect(zh.length).toBe(en.length);
    });

    it(`${ns}: typed ICU arguments match English and every value formats`, () => {
      const enTree = readCatalogue(`messages/en/${ns}.json`);
      const zhTree = readCatalogue(`messages/zh-Hant/${ns}.json`);
      const typed = /\{\s*([A-Za-z_]\w*)\s*,\s*(plural|selectordinal|select|number|date|time)\b/g;
      const errors: string[] = [];
      const t = createTranslator({
        locale: "zh-Hant",
        namespace: ns,
        messages: { [ns]: zhTree },
        onError: (e: { message: string }) => errors.push(e.message),
      } as never) as unknown as (key: string, values?: Record<string, unknown>) => string;
      for (const key of leafKeys(enTree)) {
        const en = leafValue(enTree, key);
        const zh = leafValue(zhTree, key);
        const argsOf = (text: string) => [...text.matchAll(typed)].map((m) => `${m[1]}:${m[2]}`).sort();
        expect(argsOf(zh), key).toEqual(argsOf(en));
        t(key, sampleValues(en));
      }
      expect(errors).toEqual([]);
    });
  }
});
