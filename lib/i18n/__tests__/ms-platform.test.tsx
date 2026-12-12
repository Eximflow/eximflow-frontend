/**
 * #114 AC1/AC2/AC3: the eleven Malay platform namespaces have the same keys as English, every ICU message parses and
 * keeps English's placeholders, plural and select cases, exact `=N` selectors and `#` counts, every non-empty Malay
 * value differs from English unless it is an allow-listed brand, code or format, no value carries a common English word
 * or a TODO marker, every key resolves through the real provider and useT with no "[i18n]" warning, and the shell
 * navigation and the settings home render Malay.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { MobileNav } from "@/components/shell/mobile-nav";
import { SettingsHome } from "@/components/settings/home/settings-home";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import { icuSignature } from "@/scripts/check-catalogues.mjs";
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
import msAuth from "@/messages/ms/auth.json";
import msCommon from "@/messages/ms/common.json";
import msData from "@/messages/ms/data.json";
import msHome from "@/messages/ms/home.json";
import msInbox from "@/messages/ms/inbox.json";
import msOnboarding from "@/messages/ms/onboarding.json";
import msPatterns from "@/messages/ms/patterns.json";
import msSettings from "@/messages/ms/settings.json";
import msShell from "@/messages/ms/shell.json";
import msTasks from "@/messages/ms/tasks.json";
import msUi from "@/messages/ms/ui.json";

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

const malay: Record<Ns, Tree> = {
  auth: msAuth,
  common: msCommon,
  data: msData,
  home: msHome,
  onboarding: msOnboarding,
  tasks: msTasks,
  ui: msUi,
  inbox: msInbox,
  shell: msShell,
  patterns: msPatterns,
  settings: msSettings,
};

const NAMESPACES = Object.keys(english) as Ns[];

/**
 * Values that stay the same as English on purpose: a code, a product or a component name, a brand, or a term the
 * glossary keeps in English (docs/i18n/TRANSLATION_GUIDE.md §3). Any other value identical to English fails the check.
 */
const SAME_ALLOWED = new Set([
  // Codes and identifiers
  "ETD {date}",
  "HS (WCO)",
  "{teu} TEU",
  "IBAN",
  "SWIFT / BIC",
  "UN/LOCODE",
  "D/P",
  "D/A",
  "BG25",
  "EPL",
  "INZAK",
  "DGFT, IRS, FTA…",
  "Mundra (INMUN1)",
  "Circular 15/2018/TT-BNNPTNT",
  "Esc",
  "CSV",
  "Excel",
  "PDF",
  "ETD",
  "ETA",
  "SI",
  "VGM",
  "CY",
  "BL",
  "L/C",
  "LC",
  "PKCS#12 (.p12 or .pfx)",
  "PKCS#12",
  "SHA-256 fingerprint",
  "EEFC (India)",
  "Incoterm",
  "Incoterms",
  "TDEC",
  "AD code",
  "IFSC",
  "ABA",
  // Product, brand and organisation names
  "EximFlow",
  "Purser",
  "Tally",
  "WhatsApp",
  "AI",
  "PackForm",
  "IndiaMART",
  "Citibank N.A.",
  "Deutsche Handelsbank, Hamburg",
  "Google",
  "Microsoft",
  "Excel",
  "QuickBooks Online",
  "Xero",
  "Zoho Books",
  "Nhava Sheva",
  "Rhein Chemie",
  "Arjun",
  // Example addresses in placeholders
  "lena@rhein-chemie.example, rafael@saopaulo-trading.example",
  "you@company.com",
  "PNG",
  "JPEG",
  // Malay loanwords that standard Malay UI uses unchanged (Dewan Bahasa dan Pustaka spelling)
  "Status",
  "Model",
  "Unit",
  "Bank",
  "Logo",
  "Margin",
  "Format",
  "Data",
  "Item",
  "Label",
  "Import",
  "Agenda",
  "min",
  "April",
  "September",
  "November",
  "Folder: {folder}",
  "Unit {unit}",
  "Log {kind}",
  "Import {noun}",
  "{m}m",
  "{m} min",
]);

/** Words a Malay value must not carry in English: a sentence left untranslated shows up as one of these. */
const ENGLISH_WORDS =
  /\b(the|and|for|from|you|your|yours|with|this|that|these|those|will|have|has|not|can|cannot|to|is|are|was|were|be|been|of|please|click|when|where|which|who|what|doesn't|isn't|aren't|can't|won't|don't|it's|you're|we're|there|their|they|our|about)\b/i;

/** Latin words a rendered Malay screen may show: product, brand, code and standard loanword names only. */
const RENDER_LATIN_ALLOWED = new Set([
  "EximFlow", "AI", "WhatsApp", "Google", "Microsoft", "CSV", "Excel", "PDF", "Purser", "Tally", "IBAN", "SWIFT", "BIC",
  "UN", "LOCODE", "HS", "WCO", "TEU", "SI", "VGM", "CY", "ETD", "MT", "L/C", "D/P", "D/A", "B/L", "Incoterm", "Incoterms",
  "Model", "Status", "Unit", "Bank", "Import", "Folder", "Data", "Item", "Label", "Format", "Logo", "Margin", "Agenda",
]);

/**
 * 4+ letter words that a Malay value may share with its English source. Each is a standard Malay loanword or term,
 * a brand or product name, a proper noun, a code identifier or path, or a keyboard key label. Any other shared word
 * is an untranslated English word and fails the test.
 */
const SHARED_WORD_ALLOWED = new Set([
  // GST tax-code acronyms, as the Indian tax law and Tally name them
  "igst", "cgst", "sgst",
  // Standard Malay loanwords and terms
  "agenda", "audit", "bank", "book", "data", "debit", "demo", "digit", "dialog", "domain", "excel", "fail", "folder",
  "format", "global", "grid", "import", "incoterm", "incoterms", "item", "label", "logo", "manual", "margin", "menu",
  "minimum", "model", "panel", "port", "proforma", "program", "standard", "status", "terminal", "unit", "april",
  "september", "november", "word", "office", "circular", "name", "country", "currency", "legal", "display", "example",
  "trading", "tooltip", "post", "online", "sort", "code", "space", "jpeg",
  // portal is also the Malay word, and the settled term in portals.json (akses portal)
  "portal",
  // Brands, products and proper nouns
  "eximflow", "whatsapp", "tally", "purser", "google", "microsoft", "gmail", "outlook", "xero", "zoho", "quickbooks",
  "books", "drive", "sheets", "iban", "swift", "locode", "saml", "pkcs", "iana", "hmac", "signature", "token", "json",
  "xlsx", "yyyy", "https", "ifsc", "eefc", "india", "asia", "asean", "usmca", "vietnam", "kolkata", "mundra", "inmun",
  "innsa", "inzak", "ankleshwar", "hamburg", "handelsbank", "deutsche", "rhein", "chemie", "resin", "nhava", "sheva",
  "saopaulo", "meridian", "exports", "arjun", "rafael", "lena", "citi", "citibank", "dgft", "gstin", "indiamart",
  "alibaba", "bnnptnt", "agri", "euro", "packform", "idempotency", "patterns", "docs", "drafts", "ctrl", "escape",
  "enter", "spam",
]);

/** English words that must never appear in a Malay value or a rendered Malay screen. */
const ENGLISH_NEGATIVE = /\b(Settings|More|Home)\b/;

const HANGUL = /[가-힣]/;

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

/** The value with its ICU arguments and rich-text tags removed, so only the words a reader sees remain. */
function visibleText(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/\{[^{}]*\}/g, " ");
}

/** The visible text of a rendered container, one text node per space-separated run (no words run together). */
function visibleTextOf(container: HTMLElement): string {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) parts.push(node.textContent ?? "");
  return parts.join(" ");
}

/** A rendered Malay screen shows no common English word, and no Latin word outside the product and code allow-list. */
function expectNoEnglishInRender(container: HTMLElement) {
  const text = visibleTextOf(container);
  expect(ENGLISH_WORDS.exec(text)?.[0] ?? null).toBeNull();
  expect(ENGLISH_NEGATIVE.exec(text)?.[0] ?? null).toBeNull();
  // Malay is Latin script, so a Latin word is judged against the catalogues: every rendered word must come from the
  // Malay catalogue, and a word that is also English must be on the allow-list.
  const words = text.match(/[A-Za-z]+(?:[/-][A-Za-z]+)*/g) ?? [];
  const outside = words.filter((w) => {
    const lower = w.toLowerCase();
    if (ALLOWED_LOWER.has(lower)) return false;
    return !MALAY_VOCAB.has(lower) || ENGLISH_VOCAB.has(lower);
  });
  expect(outside).toEqual([]);
}

/** The words a reader sees: ICU arguments (nested ones too), plural cases and rich-text tags removed. */
function readerWords(value: string): string[] {
  let text = value.replace(/<[^>]*>/g, " ");
  for (let prev = ""; prev !== text; ) {
    prev = text;
    text = text.replace(/\{[^{}]*\}/g, " ");
  }
  return text.match(/[A-Za-z]{2,}/g)?.map((w) => w.toLowerCase()) ?? [];
}

/** Every reader-visible word in one catalogue set, lower-cased. */
function vocabularyOf(trees: Record<Ns, Tree>): Set<string> {
  return new Set(NAMESPACES.flatMap((ns) => leaves(trees[ns]).flatMap(([, v]) => readerWords(v))));
}

const ENGLISH_VOCAB = vocabularyOf(english);
const MALAY_VOCAB = vocabularyOf(malay);
const ALLOWED_LOWER = new Set([...RENDER_LATIN_ALLOWED].map((w) => w.toLowerCase()));

/** The `=N` exact selectors of a message, in order. English's must be kept exactly. */
function exactSelectors(message: string): string[] {
  return message.match(/=\d+(?=\s*\{)/g) ?? [];
}

/** The number of `#` count placeholders in a message. */
function poundCount(message: string): number {
  return (message.match(/#/g) ?? []).length;
}

const msMessages = { ...malay } as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ms"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Malay message is formatted the way the screen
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
    render(createElement(Provide, { locale: "ms", messages: msMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 the Malay platform namespaces match English key by key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en/${ns}.json`, () => {
      const enKeys = leaves(english[ns]).map(([k]) => k);
      const msKeys = leaves(malay[ns]).map(([k]) => k);
      expect(msKeys).toEqual(enKeys);
    });
  }
});

describe("AC1 ICU messages keep English's structure: parse, placeholders, plural and select cases, exact selectors, # counts", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every value parses and matches its English placeholders, selectors and counts`, () => {
      const en = new Map(leaves(english[ns]));
      const problems: string[] = [];
      for (const [key, value] of leaves(malay[ns])) {
        const source = en.get(key) ?? "";
        if (value === "" && source === "") continue;
        try {
          const msSig = icuSignature(value);
          const enSig = icuSignature(source);
          if (JSON.stringify(msSig) !== JSON.stringify(enSig)) problems.push(`${key}: placeholders differ`);
        } catch (error) {
          problems.push(`${key}: does not parse (${(error as Error).message})`);
          continue;
        }
        if (JSON.stringify(exactSelectors(value)) !== JSON.stringify(exactSelectors(source)))
          problems.push(`${key}: exact selectors ${exactSelectors(source).join(",")} became ${exactSelectors(value).join(",")}`);
        if (poundCount(value) !== poundCount(source)) problems.push(`${key}: # count changed`);
      }
      expect(problems).toEqual([]);
    });
  }
});

describe("AC2 every non-empty Malay value is Malay: not English, no English words, no TODO markers", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: each value differs from English unless it is allow-listed or has no letters`, () => {
      const enValues = new Map(leaves(english[ns]));
      const offenders = leaves(malay[ns])
        .filter(([, value]) => value !== "")
        .filter(([key, value]) => value === enValues.get(key) && !SAME_ALLOWED.has(value) && !isFormatOnly(value))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }

  for (const ns of NAMESPACES) {
    it(`${ns}: no common English word is left in a value`, () => {
      const offenders = leaves(malay[ns])
        .filter(([, value]) => ENGLISH_WORDS.test(visibleText(value)))
        .filter(([, value]) => !SAME_ALLOWED.has(value))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }

  for (const ns of NAMESPACES) {
    it(`${ns}: no 4+ letter word shared with the English source unless it is a standard loanword or brand`, () => {
      const enValues = new Map(leaves(english[ns]));
      const offenders = leaves(malay[ns])
        .filter(([, value]) => value !== "")
        .flatMap(([key, value]) => {
          const en = new Set(readerWords(enValues.get(key) ?? ""));
          const shared = readerWords(value).filter((w) => w.length >= 4 && en.has(w) && !SHARED_WORD_ALLOWED.has(w));
          return shared.map((w) => `${key}: "${w}" is English in ${value}`);
        });
      expect(offenders).toEqual([]);
    });
  }

  it("no ms value uses the English words Settings, More or Home", () => {
    const offenders = NAMESPACES.flatMap((ns) =>
      leaves(malay[ns]).filter(([, value]) => ENGLISH_NEGATIVE.test(value)).map(([key, value]) => `${ns}.${key}: ${value}`),
    );
    expect(offenders).toEqual([]);
  });

  it("no value carries a TODO, FIXME or TBD marker", () => {
    for (const ns of NAMESPACES) {
      const flagged = leaves(malay[ns])
        .filter(([, value]) => /TODO|FIXME|TBD/.test(value))
        .map(([key]) => `${ns}.${key}`);
      expect(flagged).toEqual([]);
    }
  });

  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      const enEmpty = leaves(english[ns]).filter(([, v]) => v === "").map(([k]) => k);
      const msValues = new Map(leaves(malay[ns]));
      for (const key of enEmpty) expect(msValues.get(key), `${ns}.${key}`).toBe("");
    }
  });

  it("writes no Hangul or other non-Malay script into a value", () => {
    for (const ns of NAMESPACES) {
      const offenders = leaves(malay[ns]).filter(([, value]) => HANGUL.test(value)).map(([key]) => `${ns}.${key}`);
      expect(offenders).toEqual([]);
    }
  });
});

describe("AC3 every Malay platform key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Malay text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(malay[ns]);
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

describe("AC3 the shell navigation and the settings home render Malay", () => {
  it("shows the Malay mobile tabs with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="ms" messages={msMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    const tabs = within(container);
    expect(tabs.getAllByText("Lagi").length).toBeGreaterThan(0);
    expect(tabs.getAllByText("Laman utama").length).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
    expectNoEnglishInRender(container);
  });

  it("renders the settings home in Malay: Tetapan title, Malay intro and search, no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="ms" messages={msMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "Tetapan" })).toBeInTheDocument();
    expect(container.textContent).toContain("Semua yang membentuk cara ruang kerja anda berfungsi");
    expect(screen.getByRole("textbox", { name: "Cari tetapan" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bhome\.[a-zA-Z]+/);
    expectNoEnglishInRender(container);
  });
});
