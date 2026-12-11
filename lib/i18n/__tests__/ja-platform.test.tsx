/**
 * #83 AC1-AC3: the eleven Japanese platform namespaces (auth, common, data, home, onboarding, tasks, ui, inbox,
 * shell, patterns, settings) carry the same keys as English, every value that differs from English is written in
 * Japanese script, every value identical to English is a brand, code or format on the allow-list below, and the
 * shell navigation and the settings home render Japanese through the real provider and useT.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { MobileNav } from "@/components/shell/mobile-nav";
import { SettingsHome } from "@/components/settings/home/settings-home";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import enAuth from "@/messages/en/auth.json";
import enCommon from "@/messages/en/common.json";
import enData from "@/messages/en/data.json";
import enHome from "@/messages/en/home.json";
import enInbox from "@/messages/en/inbox.json";
import enOnboarding from "@/messages/en/onboarding.json";
import enPatterns from "@/messages/en/patterns.json";
import enSettings from "@/messages/en/settings.json";
import enShell from "@/messages/en/shell.json";
import enTasks from "@/messages/en/tasks.json";
import enUi from "@/messages/en/ui.json";
import jaAuth from "@/messages/ja/auth.json";
import jaCommon from "@/messages/ja/common.json";
import jaData from "@/messages/ja/data.json";
import jaHome from "@/messages/ja/home.json";
import jaInbox from "@/messages/ja/inbox.json";
import jaOnboarding from "@/messages/ja/onboarding.json";
import jaPatterns from "@/messages/ja/patterns.json";
import jaSettings from "@/messages/ja/settings.json";
import jaShell from "@/messages/ja/shell.json";
import jaTasks from "@/messages/ja/tasks.json";
import jaUi from "@/messages/ja/ui.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/operations",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type Ns = "auth" | "common" | "data" | "home" | "onboarding" | "tasks" | "ui" | "inbox" | "shell" | "patterns" | "settings";

const english: Record<Ns, Tree> = {
  auth: enAuth,
  common: enCommon,
  data: enData,
  home: enHome,
  onboarding: enOnboarding,
  tasks: enTasks,
  ui: enUi,
  inbox: enInbox,
  shell: enShell,
  patterns: enPatterns,
  settings: enSettings,
};

const japanese: Record<Ns, Tree> = {
  auth: jaAuth,
  common: jaCommon,
  data: jaData,
  home: jaHome,
  onboarding: jaOnboarding,
  tasks: jaTasks,
  ui: jaUi,
  inbox: jaInbox,
  shell: jaShell,
  patterns: jaPatterns,
  settings: jaSettings,
};

const NAMESPACES = Object.keys(english) as Ns[];

/**
 * Values that stay identical to English on purpose: product names, accounting and trade codes, number formats,
 * placeholders and example identifiers (docs/i18n/TRANSLATION_GUIDE.md §3). Any other identical value fails.
 */
const ALLOWED_IDENTICAL = new Set([
  "%",
  "1 {base} = ? {quote}",
  "1 {quote} = {rate} {base}",
  "AI",
  "BG25",
  "CSV",
  "CY",
  "Citibank N.A.",
  "Deutsche Handelsbank, Hamburg",
  "EPL",
  "ETA",
  "ETD",
  "ETD {date}",
  "Esc",
  "Excel",
  "EximFlow",
  "Google",
  "IBAN",
  "INZAK",
  "IndiaMART",
  "Microsoft",
  "PackForm",
  "Purser",
  "SI",
  "SWIFT / BIC",
  "Tally",
  "UN/LOCODE",
  "VGM",
  "WhatsApp",
  "lena@rhein-chemie.example, rafael@saopaulo-trading.example",
  "you@company.com",
  "{code}",
  "{country} · {schedule}",
  "{device} · {browser}",
  "{done}/{total}",
  "{name}",
  "{name} · {count}",
  "{teu} TEU",
  "{time} {zone}",
  "{type} {number}",
]);

const JAPANESE_SCRIPT = /[぀-ヿ㐀-䶿一-鿿]/;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const jaMessages = japanese as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ja"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Japanese message can be formatted the way the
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
  // Rich-text tags such as <seconds></seconds> take a formatter, not a value: pass each one through unchanged.
  for (const m of source.matchAll(/<([A-Za-z_][\w-]*)>/g)) {
    values[m[1]] = (chunks: unknown) => chunks;
  }
  return values;
}

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: Ns; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: Ns, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "ja", messages: jaMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 the eleven Japanese namespaces match English's keys and order", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as English`, () => {
      expect(leaves(japanese[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("AC2 every Japanese value is Japanese or an allowed identical value", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no non-empty value is left in English`, () => {
      const englishValues = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(japanese[ns])) {
        const source = englishValues.get(key) ?? "";
        // English keeps a few keys intentionally empty (docs/i18n/TRANSLATION_GUIDE.md §4); those stay empty.
        if (source === "") {
          expect(value, key).toBe("");
          continue;
        }
        expect(value, key).not.toBe("");
        if (value === source) {
          expect(ALLOWED_IDENTICAL.has(value), `${key} is identical to English: ${value}`).toBe(true);
        } else {
          expect(JAPANESE_SCRIPT.test(value), `${key} has no Japanese: ${value}`).toBe(true);
        }
      }
    });
  }
});

describe("AC3 every Japanese key renders through useT with no warnings or raw keys", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Japanese text`, () => {
      const pairs = leaves(japanese[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        if (value !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        if (value !== "") expect(JAPANESE_SCRIPT.test(rendered as string) || ALLOWED_IDENTICAL.has(value), key).toBe(true);
      }
    });
  }
});

describe("AC3 the shell navigation and the settings home render Japanese", () => {
  it("shows the Japanese mobile tab for more, with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="ja" messages={jaMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    expect(screen.getByText("その他")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
  });

  it("renders the settings home in Japanese: 設定 title, Japanese intro and search, no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="ja" messages={jaMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "設定" })).toBeInTheDocument();
    // The section list waits for the permission check, so assert the rendered intro and search copy instead.
    expect(container.textContent).toContain("ワークスペースの動きを決めるすべての設定です");
    expect(screen.getByRole("textbox", { name: "設定を検索" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b(home|sections|settings|common)\.[a-zA-Z]+\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\{[A-Za-z_]\w*\}/);
  });
});
