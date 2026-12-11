/**
 * #101 AC1/AC2/AC3: the eleven Thai platform namespaces have the same keys as English, every non-empty value is
 * Thai (Thai script) unless it is an allow-listed brand, code or format, every key resolves through the real provider and
 * useT with no "[i18n]" warning, and the shell navigation and the settings home render Thai.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { MobileNav } from "@/components/shell/mobile-nav";
import { SettingsHome } from "@/components/settings/home/settings-home";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import { scriptFont } from "@/lib/i18n/config";
import { scriptFontClass } from "@/lib/i18n/fonts";
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";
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
import thAuth from "@/messages/th/auth.json";
import thCommon from "@/messages/th/common.json";
import thData from "@/messages/th/data.json";
import thHome from "@/messages/th/home.json";
import thInbox from "@/messages/th/inbox.json";
import thOnboarding from "@/messages/th/onboarding.json";
import thPatterns from "@/messages/th/patterns.json";
import thSettings from "@/messages/th/settings.json";
import thShell from "@/messages/th/shell.json";
import thTasks from "@/messages/th/tasks.json";
import thUi from "@/messages/th/ui.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/operations",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

// next/font/google only runs inside Next; give each face the class name the real build would produce.
vi.mock("next/font/google", () => {
  const face = (name: string) => () => ({ variable: `font-${name}`, className: `cls-${name}` });
  const names = ["Noto_Sans_Arabic", "Noto_Sans_Devanagari", "Noto_Sans_Hebrew", "Noto_Sans_JP", "Noto_Sans_KR", "Noto_Sans_SC", "Noto_Sans_TC", "Noto_Sans_Thai"];
  return Object.fromEntries(names.map((n) => [n, face(n)]));
});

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

const thai: Record<Ns, Tree> = {
  auth: thAuth,
  common: thCommon,
  data: thData,
  home: thHome,
  onboarding: thOnboarding,
  tasks: thTasks,
  ui: thUi,
  inbox: thInbox,
  shell: thShell,
  patterns: thPatterns,
  settings: thSettings,
};

const NAMESPACES = Object.keys(english) as Ns[];

/**
 * Values that stay Latin on purpose: a code, a product or a component name, or a brand (docs/i18n/TRANSLATION_GUIDE.md §3).
 * Anything else without Thai script fails the check below.
 */
const LATIN_ALLOWED = new Set([
  // Codes and identifiers
  "IGST", "CGST", "SGST",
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
  "ETD",
  "ETA",
  "SI",
  "VGM",
  "CY",
  "BL",
  "L/C",
  "LC",
  "Incoterm",
  "Incoterms",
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
  // Example addresses in placeholders
  "lena@rhein-chemie.example, rafael@saopaulo-trading.example",
  "you@company.com",
  "name@company.com",
  "lena@rhein-chemie.example",
  // Codes, identifiers and standard names that Thai readers see as-is
  "usance",
  "at sight",
  "Open account",
  "e-Tax Invoice",
  "sort code",
  "UN/ECE Recommendation",
  "Incoterms 2020",
  "ISO 6346",
  "UN/LOCODE",
  "PKCS#12",
  "SHA-256",
  "HMAC-SHA256",
  "X-EximFlow-Signature",
  "Idempotency-Key",
  "POST /ai/drafts",
  "*fail*",
  "float",
  "(chapter)",
  "(heading)",
  "SKU",
  "JSON",
  "XML",
  "XML server",
  "FCL",
  "FCA",
  "CPT",
  "UTC",
  "TEU",
  "TT-BNNPTNT",
  "Gmail",
  "Outlook",
  "Google Drive",
  "Drive",
  "QuickBooks Online",
  "Xero",
  "Zoho Books",
  "Microsoft",
  "Google",
  "SAML",
  "SSO",
  "IANA",
  "Asia/Kolkata",
  "Citibank N.A.",
  "Citi",
  "USD",
  "EEFC",
  "CFS",
  "ICD",
  "IFSC",
  "ABA",
  "GSTIN",
  "Deutsche Handelsbank, Hamburg",
  "Rhein Chemie",
  "Nhava Sheva",
  "Meridian Exports",
  "Mundra (INMUN1)",
  "IndiaMART",
  "Excel (.xlsx)",
  "Office",
  "Word",
  "Sheets",
  "PNG",
  "JPEG",
  "PDF",
  "CSV",
  "zip",
  "Enter",
  "Escape",
  "Space",
  "Tab",
  "Ctrl",
  "Mac",
  "if / else",
  "⌘",
  "API",
  "ISO",
  "WCO",
  "POST",
  "URL",
  "https",
  "de-DE",
  "pt-BR",
  "EXP-",
  "INNSA",
  "GCC",
  "ASEAN",
  "USMCA",
  "EU",
  "pfx",
  "es-MX",
  "KYC",
  "YYYY-MM-DD",
  "SWIFT",
  "gstin",
  "invite",
  "indiamart",
  "alibaba",
  "country",
  "currency",
  "ETD {date}",
]);

const THAI_SCRIPT = /[\u0E00-\u0E7F]/;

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

/** Latin words a rendered Thai screen may show: product, brand and code names only. */
const RENDER_LATIN_ALLOWED = new Set(["EximFlow", "AI", "WhatsApp", "Google", "Microsoft", "CSV", "Excel", "PDF"]);

/** Every Latin word in the rendered text must be on the allow-list above. */
function expectNoStrayLatin(text: string) {
  const words = text.match(/[A-Za-z][A-Za-z.-]*/g) ?? [];
  expect(words.filter((w) => !RENDER_LATIN_ALLOWED.has(w))).toEqual([]);
}

const thMessages = { ...thai } as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "th"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Thai message is formatted the way the screen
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
    render(createElement(Provide, { locale: "th", messages: thMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 the Thai platform namespaces match English key by key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en/${ns}.json`, () => {
      const enKeys = leaves(english[ns]).map(([k]) => k);
      const thKeys = leaves(thai[ns]).map(([k]) => k);
      expect(thKeys).toEqual(enKeys);
    });
  }
});

describe("AC2 every non-empty Thai value is Thai unless it is a brand, code or format", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: each value contains Thai script, or is allow-listed, or has no letters`, () => {
      const offenders = leaves(thai[ns])
        .filter(([, value]) => value !== "")
        .filter(([, value]) => !THAI_SCRIPT.test(value) && !LATIN_ALLOWED.has(value) && !isFormatOnly(value))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }

  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      const enEmpty = leaves(english[ns]).filter(([, v]) => v === "").map(([k]) => k);
      const thValues = new Map(leaves(thai[ns]));
      for (const key of enEmpty) expect(thValues.get(key), `${ns}.${key}`).toBe("");
    }
  });
});

describe("AC3 every Thai platform key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Thai text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(thai[ns]);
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

describe("AC3 the shell navigation and the settings home render Thai", () => {
  it("shows the Thai mobile tabs with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="th" messages={thMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    expect(screen.getByText("เพิ่มเติม")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
    expectNoStrayLatin(container.textContent ?? "");
  });

  it("renders the settings home in Thai: การตั้งค่า title, Thai intro and search, no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="th" messages={thMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "การตั้งค่า" })).toBeInTheDocument();
    // The section list waits for the permission check, so assert the rendered intro and search copy instead.
    expect(container.textContent).toContain("ทุกอย่างที่กำหนดวิธีทำงานของพื้นที่ทำงาน");
    expect(screen.getByRole("textbox", { name: "ค้นหาการตั้งค่า" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bhome\.[a-zA-Z]+/);
    expectNoStrayLatin(container.textContent ?? "");
  });
});

/**
 * Thai catalogue text with ICU syntax and tags removed: what is left is the words a reader sees. Select and plural
 * branch keys (before {..}, one {..}, =0 {..}) go; `v{version}` keeps its letters around the removed argument.
 */
function visibleText(value: string): string {
  let s = value.replace(/<[^>]*>/g, " ");
  s = s.replace(/\{\s*\w+\s*,\s*(plural|select|selectordinal|number|date|time)\s*,/g, " ");
  s = s.replace(/=\d+\s*\{|(^|[\s}])(one|other|zero|two|few|many)\s*\{/g, "$1 ");
  s = s.replace(/(^|[\s}])[A-Za-z_]\w*\s+\{(?![\w\s]*\})/g, "$1 ");
  s = s.replace(/\{[^{}]*\}/g, " ");
  return s.replace(/[{}]/g, " ");
}

/** Words of three letters or more that stay Latin after the allow-lists above are removed. Small by design. */
const TOKEN_ALLOW = new Set(["AI", "EximFlow", "Purser", "Tally", "WhatsApp", "Excel", "Esc", "else", "REX"]);

describe("AC2 no stray Latin words in the visible Thai text", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: after ICU, tags and allow-listed terms are removed, no word of 3+ letters remains`, () => {
      const offenders: string[] = [];
      for (const [key, value] of leaves(thai[ns])) {
        if (value === "") continue;
        let text = visibleText(value);
        for (const term of [...LATIN_ALLOWED].sort((a, b) => b.length - a.length)) text = text.split(term).join(" ");
        // Identifiers and codes: a word joined to _ / @ or a dot, or to digits (merge fields, paths, addresses, sha256).
        text = text.replace(/\S*[_/@]\S*/g, " ").replace(/[A-Za-z]+\.[A-Za-z]+\S*/g, " ").replace(/[A-Za-z]+\d\S*/g, " ");
        const words = text.match(/[A-Za-z][A-Za-z'.-]*/g) ?? [];
        const stray = words.filter((w) => w.replace(/[^A-Za-z]/g, "").length >= 3 && !TOKEN_ALLOW.has(w));
        if (stray.length) offenders.push(`${key}: ${stray.join(", ")}`);
      }
      expect(offenders).toEqual([]);
    });
  }
});

describe("AC2 no unfinished markers in the Thai catalogues", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no TODO, FIXME or TBD`, () => {
      const hits = leaves(thai[ns]).filter(([, v]) => /TODO|FIXME|TBD/.test(v)).map(([k]) => k);
      expect(hits).toEqual([]);
    });
  }
});

/** Every plural argument's "=N" selectors, as "argument=N" strings, found by parsing the ICU message. */
function exactSelectors(message: string): string[] {
  const out: string[] = [];
  const walk = (nodes: ReturnType<typeof parse>) => {
    for (const node of nodes) {
      if (node.type === TYPE.plural) {
        for (const [sel, branch] of Object.entries(node.options)) {
          if (sel.startsWith("=")) out.push(`${node.value}${sel}`);
          walk(branch.value);
        }
      } else if (node.type === TYPE.select) {
        for (const branch of Object.values(node.options)) walk(branch.value);
      }
    }
  };
  walk(parse(message));
  return out.sort();
}

describe("AC2 ICU structure: each plural's =N branches match English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same exact-value selectors per plural argument, and the Thai message parses`, () => {
      const en = new Map(leaves(english[ns]));
      const problems: string[] = [];
      for (const [key, value] of leaves(thai[ns])) {
        const source = en.get(key) ?? "";
        if (!source.includes("{") && !value.includes("{")) continue;
        try {
          const want = exactSelectors(source);
          const got = exactSelectors(value);
          if (JSON.stringify(want) !== JSON.stringify(got)) problems.push(`${key}: want ${want.join(" ")} got ${got.join(" ")}`);
        } catch (e) {
          problems.push(`${key}: does not parse (${(e as Error).message})`);
        }
      }
      expect(problems).toEqual([]);
    });
  }
});

describe("AC3 the Thai font class is loaded for the th locale", () => {
  it("scriptFont(th) resolves to the Noto Sans Thai font class", () => {
    expect(scriptFontClass(scriptFont("th"))).toBe("font-Noto_Sans_Thai");
  });
});
