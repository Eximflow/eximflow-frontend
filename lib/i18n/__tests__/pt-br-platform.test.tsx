/**
 * #117 AC1/AC2/AC3: the eleven Brazilian Portuguese platform namespaces have the same keys as English, every value
 * that differs from English is Portuguese, every value identical to English is a brand, code or term on the allow-list
 * below, ICU structure (arguments, select keys, exact `=N` selectors) matches English, every key resolves through the
 * real provider and useT with no "[i18n]" warning, and the shell navigation and the settings home render Portuguese.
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
import ptAuth from "@/messages/pt-BR/auth.json";
import ptCommon from "@/messages/pt-BR/common.json";
import ptData from "@/messages/pt-BR/data.json";
import ptHome from "@/messages/pt-BR/home.json";
import ptInbox from "@/messages/pt-BR/inbox.json";
import ptOnboarding from "@/messages/pt-BR/onboarding.json";
import ptPatterns from "@/messages/pt-BR/patterns.json";
import ptSettings from "@/messages/pt-BR/settings.json";
import ptShell from "@/messages/pt-BR/shell.json";
import ptTasks from "@/messages/pt-BR/tasks.json";
import ptUi from "@/messages/pt-BR/ui.json";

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

const portuguese: Record<Ns, Tree> = {
  auth: ptAuth,
  common: ptCommon,
  data: ptData,
  home: ptHome,
  onboarding: ptOnboarding,
  tasks: ptTasks,
  ui: ptUi,
  inbox: ptInbox,
  shell: ptShell,
  patterns: ptPatterns,
  settings: ptSettings,
};

const NAMESPACES = Object.keys(english) as Ns[];

/**
 * Values that stay identical to English on purpose: product and brand names, codes and identifiers, trade terms the
 * glossary keeps in English (docs/i18n/TRANSLATION_GUIDE.md §3), and words that are the same in Portuguese.
 */
const IDENTICAL_ALLOWED = new Set([
  // Product, brand and organisation names
  "EximFlow",
  "Purser",
  "Tally",
  "WhatsApp",
  "Google",
  "Microsoft",
  "Webhooks",
  "IndiaMART",
  "PackForm",
  "Citibank N.A.",
  "Drive",
  "Marketplace",
  "Marketplace · {name}",
  // Unit and count abbreviations, shared by both languages
  "{d}d {h}h",
  "{d}d",
  "{d} d {h} h",
  "{h} h {m} min",
  "{m} min",
  "{teu} TEU",
  "p. {page}",
  "{anchor} {direction, select, before {−} other {+}}{count}d",
  "Zoom",
  // Codes and identifiers
  "ETD",
  "ETA",
  "ETD {date}",
  "SI",
  "VGM",
  "CY",
  "IBAN",
  "SWIFT / BIC",
  "UN/LOCODE",
  "D/P",
  "D/A",
  "Circular 15/2018/TT-BNNPTNT",
  "CSV",
  "Excel",
  "Esc",
  "%",
  "lena@rhein-chemie.example, rafael@saopaulo-trading.example",
  // Trade terms kept in English by the glossary (Incoterm stays English; codes stay Latin)
  "Incoterm",
  "Incoterms",
  "Flat rack",
  "Multimodal",
  // Words that are the same in Portuguese
  "Agenda",
  "Normal",
  "Volume",
  "Total",
  "Final",
  "Item",
  "Subtotal",
  "Prompt",
  "Push",
  "Push: {what}",
  "Cc {list}",
  "min",
]);

/** English labels that must not appear on a rendered Portuguese screen (the navigation and the settings home). */
const NAV_ENGLISH_LABELS = ["Home", "Tasks", "Shipments", "Inbox", "More", "Operations", "Settings", "Search settings", "Company", "Users", "Roles", "Security", "Billing and plan", "Audit log"];

/**
 * English function words that must not appear in a Portuguese value. Portuguese has no homographs for these; "for" is
 * left out because it is also the Portuguese subjunctive of "ser", so it is not checked.
 */
const ENGLISH_WORDS = /(?<!\p{L})(the|and|your|you|with|from|this|that|is|are|not|will|can|have|has|be|was|were|it|its|or|an|if|at|by|to|in|on|all|any|each|none|more|less|when|where|which|how|what)(?!\p{L})/iu;

/**
 * The words of a value a translator wrote in English: ICU keywords, arguments, tags and case selectors are removed
 * first, so only sentence text is checked.
 */
function sentenceText(value: string): string {
  return value
    .replace(/\{\s*\w+\s*,\s*(plural|select|selectordinal)\s*,/g, " ")
    .replace(/(=\d+|\p{L}+)\s*\{/gu, " {")
    .replace(/\{[^{}]*\}/g, " ")
    .replace(/<\/?[^>]*>/g, " ");
}

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** True when a value has no letters once ICU arguments, rich-text tags, digits and punctuation are removed. */
function isFormatOnly(value: string): boolean {
  return value.replace(/\{[^}]*\}|<[^>]*>|[\d\s\p{P}\p{S}]/gu, "") === "";
}

/**
 * The ICU structure a translation must keep: the exact `=N` selectors and the select case keys (both come from code).
 * Argument names and tags are checked by check-catalogues (samePlaceholders); plural categories may differ by language.
 */
function icuStructure(value: string): string {
  const exact = [...value.matchAll(/=(\d+)\s*\{/g)].map((m) => `=${m[1]}`).sort();
  const selects = [...value.matchAll(/,\s*select\s*,\s*([^}]*?)\{/g)].map((m) => m[1].trim()).sort();
  return JSON.stringify({ exact, selects });
}

const ptMessages = { ...portuguese } as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "pt-BR"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Portuguese message is formatted the way the screen
 * formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant, and every
 * other argument gets a short placeholder.
 */
function sampleValues(english: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const m of english.matchAll(/\{\s*([A-Za-z_][\w]*)\s*(?:,\s*(plural|selectordinal|select|number|date|time)\b)?/g)) {
    const [, name, type] = m;
    if (name in values) continue;
    if (type === "select") values[name] = "other";
    else if (type === "plural" || type === "selectordinal" || type === "number") values[name] = 1;
    else if (type === "date" || type === "time") values[name] = new Date("2026-01-01T00:00:00Z");
    else values[name] = "X";
  }
  // Rich-text tags such as <seconds></seconds> take a formatter, not a value: pass each one through unchanged.
  for (const m of english.matchAll(/<([A-Za-z_][\w-]*)>/g)) {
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
    render(createElement(Provide, { locale: "pt-BR", messages: ptMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

/** The text of every text node in a rendered tree, one node per segment, so adjacent labels never fuse into one word. */
function renderedText(root: Element): string {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) parts.push(node.nodeValue ?? "");
  return parts.join(" ");
}

/** No English label or English function word is rendered on the screen. */
function expectNoEnglishText(root: Element) {
  const text = renderedText(root);
  for (const label of NAV_ENGLISH_LABELS) {
    expect(new RegExp(`(?<!\\p{L})${label}(?!\\p{L})`, "u").test(text), label).toBe(false);
  }
  expect(ENGLISH_WORDS.test(text)).toBe(false);
}

afterEach(() => cleanup());

describe("AC1 the Portuguese platform namespaces match English key by key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en/${ns}.json`, () => {
      const enKeys = leaves(english[ns]).map(([k]) => k);
      const ptKeys = leaves(portuguese[ns]).map(([k]) => k);
      expect(ptKeys).toEqual(enKeys);
    });
  }

  for (const ns of NAMESPACES) {
    it(`${ns}: ICU structure (arguments, select cases, exact =N selectors) matches English`, () => {
      const en = new Map(leaves(english[ns]));
      const offenders = leaves(portuguese[ns])
        .filter(([, value]) => value !== "")
        .filter(([key, value]) => icuStructure(value) !== icuStructure(String(en.get(key) ?? "")))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }
});

describe("AC2 every Portuguese value is Portuguese, or an allowed identical value", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: values that equal English are on the allow-list`, () => {
      const en = new Map(leaves(english[ns]));
      const offenders = leaves(portuguese[ns])
        .filter(([key, value]) => value !== "" && value === en.get(key))
        .filter(([, value]) => !isFormatOnly(value) && !IDENTICAL_ALLOWED.has(value))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }

  for (const ns of NAMESPACES) {
    it(`${ns}: no common English function word is left in a value`, () => {
      const offenders = leaves(portuguese[ns])
        .filter(([, value]) => value !== "")
        .map(([key, value]) => [key, sentenceText(value)] as const)
        .filter(([, value]) => ENGLISH_WORDS.test(value))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }

  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      const enEmpty = leaves(english[ns]).filter(([, v]) => v === "").map(([k]) => k);
      const ptValues = new Map(leaves(portuguese[ns]));
      for (const key of enEmpty) expect(ptValues.get(key), `${ns}.${key}`).toBe("");
    }
  });

  it("has no TODO, FIXME or TBD text in any value", () => {
    for (const ns of NAMESPACES) {
      const offenders = leaves(portuguese[ns])
        .filter(([, value]) => /TODO|FIXME|TBD/.test(value))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders, ns).toEqual([]);
    }
  });
});

describe("AC3 every Portuguese platform key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Portuguese text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(portuguese[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        const source = leaves(english[ns]).find(([k]) => k === key)?.[1];
        expect(rendered, key).toBeTypeOf("string");
        if (String(source) !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

describe("AC3 the shell navigation and the settings home render Portuguese", () => {
  it("shows the Portuguese mobile tab for more, with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="pt-BR" messages={ptMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    expect(screen.getByText("Mais")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
    expectNoEnglishText(container);
  });

  it("renders the settings home in Portuguese: Configurações title, Portuguese intro and search, no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="pt-BR" messages={ptMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "Configurações" })).toBeInTheDocument();
    // The section list waits for the permission check, so assert the rendered intro and search copy instead.
    expect(container.textContent).toContain("Tudo o que define como o seu espaço de trabalho funciona");
    expect(screen.getByRole("textbox", { name: "Pesquisar configurações" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bhome\.[a-zA-Z]+/);
    expectNoEnglishText(container);
  });
});
