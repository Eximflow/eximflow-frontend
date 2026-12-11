/**
 * #120 AC1-AC3: the eleven Turkish platform namespaces (auth, common, data, home, onboarding, tasks, ui, inbox,
 * shell, patterns, settings) are checked against English as follows.
 *
 * (a) same leaf keys in the same order as English, with no missing or extra keys;
 * (b) the same ICU structure per key: arguments, select keys, plural selectors (=0, one, other), `#`, and tags;
 * (c) a value identical to English must be on ALLOWED_IDENTICAL with a reason;
 * (d) a word of four or more letters shared with the English source must be on LOANWORD_ALLOW with a reason;
 * (e) no TODO, FIXME or TBD text in any value;
 * (f) every key resolves through the real I18nProvider and useT, with no [i18n] warnings and no raw keys;
 * (g) the mobile tabs and the settings home render Turkish, asserted against literal Turkish text.
 */
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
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
import trAuth from "@/messages/tr/auth.json";
import trCommon from "@/messages/tr/common.json";
import trData from "@/messages/tr/data.json";
import trHome from "@/messages/tr/home.json";
import trInbox from "@/messages/tr/inbox.json";
import trOnboarding from "@/messages/tr/onboarding.json";
import trPatterns from "@/messages/tr/patterns.json";
import trSettings from "@/messages/tr/settings.json";
import trShell from "@/messages/tr/shell.json";
import trTasks from "@/messages/tr/tasks.json";
import trUi from "@/messages/tr/ui.json";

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

const turkish: Record<Ns, Tree> = {
  auth: trAuth,
  common: trCommon,
  data: trData,
  home: trHome,
  onboarding: trOnboarding,
  tasks: trTasks,
  ui: trUi,
  inbox: trInbox,
  shell: trShell,
  patterns: trPatterns,
  settings: trSettings,
};

const NAMESPACES = Object.keys(english) as Ns[];

/**
 * Values that stay identical to English on purpose, each with its reason. Covers product and brand names, trade and
 * accounting abbreviations used unchanged in Turkish trade practice, codes and port identifiers, keyboard and file
 * names, placeholders that hold only ICU arguments, and Turkish words that happen to be spelled the same way.
 */
const ALLOWED_IDENTICAL = new Map<string, string>([
  ["%", "percent sign, a unit symbol"],
  ["1 {base} = ? {quote}", "FX rate template, currency codes are arguments"],
  ["1 {quote} = {rate} {base}", "FX rate template, currency codes and rate are arguments"],
  ["AI", "AI is the product's term; Turkish uses the same abbreviation"],
  ["BG25", "Indian bill-of-entry or form code, used as written"],
  ["CSV", "file format name"],
  ["CY", "container yard, a trade abbreviation used as written"],
  ["Citibank N.A.", "bank name in a demo bank account"],
  ["D/A", "documents against acceptance, a payment term abbreviation"],
  ["D/P", "documents against payment, a payment term abbreviation"],
  ["DGFT, IRS, FTA…", "Indian and trade authority abbreviations"],
  ["Deutsche Handelsbank, Hamburg", "demo bank name and city"],
  ["EPL", "export promotion licence code, used as written"],
  ["ETA", "estimated time of arrival, a shipping abbreviation"],
  ["ETD", "estimated time of departure, a shipping abbreviation"],
  ["ETD {date}", "shipping abbreviation with a date argument"],
  ["Esc", "keyboard key name"],
  ["Excel", "Microsoft Excel product name"],
  ["EximFlow", "product name"],
  ["Google", "Google product name"],
  ["HS (WCO)", "Harmonized System code reference, the WCO is the issuing body"],
  ["IBAN", "bank account number standard name"],
  ["INZAK", "Indian export code, used as written"],
  ["IndiaMART", "marketplace product name"],
  ["Incoterm", "trade term, the Turkish trade vocabulary uses the English word"],
  ["Incoterms", "trade term, the Turkish trade vocabulary uses the English word"],
  ["Limit", "Turkish word spelled the same way (limit)"],
  ["Logo", "Turkish word spelled the same way (logo)"],
  ["Microsoft", "Microsoft product name"],
  ["Model", "Turkish word spelled the same way (model)"],
  ["Mundra (INMUN1)", "port name and UN/LOCODE-style code"],
  ["Normal", "Turkish word spelled the same way (normal), a priority label"],
  ["PackForm", "product name"],
  ["Purser", "named assistant"],
  ["Risk", "Turkish word spelled the same way (risk)"],
  ["SI", "shipping instructions, a trade abbreviation used as written"],
  ["SWIFT / BIC", "bank identifier standard name"],
  ["Tally", "Tally accounting product name"],
  ["Tank", "Turkish word spelled the same way, the tank container type"],
  ["UN/LOCODE", "UN location code standard name"],
  ["VGM", "verified gross mass, a shipping abbreviation used as written"],
  ["WhatsApp", "WhatsApp product name"],
  ["lena@rhein-chemie.example, rafael@saopaulo-trading.example", "synthetic demo email addresses"],
  ["you@company.com", "example email address"],
  ["{code}", "argument only"],
  ["{column}: {reason}", "argument only"],
  ["{country} · {schedule}", "arguments only"],
  ["{device} · {browser}", "arguments only"],
  ["{done}/{total}", "arguments only"],
  ["{from} – {to}", "arguments only"],
  ["{greeting}, {name}", "arguments only, the greeting is formatted by the caller"],
  ["{name}", "argument only"],
  ["{name} ({code})", "arguments only"],
  ["{name} · {count}", "arguments only"],
  ["{teu} TEU", "unit abbreviation with an argument"],
  ["{time} {zone}", "arguments only"],
  ["{type} {number}", "arguments only"],
]);

/**
 * Words of four or more letters that appear in both the English source and the Turkish value. Keys are lowercase in
 * the Turkish locale (so IFSC is "ıfsc"). Each word is justified; a new shared word fails until it is added here.
 */
const LOANWORD_ALLOW = new Map<string, string>([
  // Product, service, file-format and marketplace names, used as written.
  ["eximflow", "product name"],
  ["purser", "named assistant"],
  ["tally", "Tally product name"],
  ["excel", "Microsoft Excel product name and file type"],
  ["word", "Microsoft Word file type"],
  ["office", "Microsoft Office file type"],
  ["google", "Google product name"],
  ["drive", "Google Drive product name"],
  ["sheets", "Google Sheets product name"],
  ["gmail", "Gmail product name"],
  ["outlook", "Outlook product name"],
  ["whatsapp", "WhatsApp product name"],
  ["indiamart", "IndiaMART marketplace name"],
  ["alibaba", "Alibaba marketplace name"],
  ["quickbooks", "QuickBooks product name"],
  ["online", "QuickBooks Online product name"],
  ["xero", "Xero product name"],
  ["zoho", "Zoho product name"],
  ["books", "Zoho Books product name"],
  ["packform", "PackForm product name"],
  ["xlsx", "spreadsheet file extension"],
  ["json", "data file format name"],
  ["https", "URL scheme"],
  ["pkcs", "PKCS#12, the standard name of the certificate file"],
  ["saml", "SAML, the standard name of single sign-on"],
  ["hmac", "HMAC-SHA256, the standard name of the signature algorithm"],
  ["signature", "X-EximFlow-Signature is a header name"],
  ["ıdempotency", "Idempotency-Key is a header name"],
  ["locode", "UN/LOCODE, the UN location code standard name"],
  ["jpeg", "image file format name"],
  ["gstin", "GSTIN, as the example search term"],
  ["yyyy", "date format code, YYYY-AA-GG in Turkish"],
  // Demo parties, places, codes and identifiers from the synthetic data and the trade calendar.
  ["meridian", "synthetic demo company name"],
  ["exports", "synthetic demo company name, Meridian Exports"],
  ["arjun", "synthetic demo person name"],
  ["rhein", "synthetic demo customer name, Rhein Chemie"],
  ["chemie", "synthetic demo customer name, Rhein Chemie"],
  ["citi", "Citibank N.A. bank name"],
  ["nhava", "Nhava Sheva port name"],
  ["sheva", "Nhava Sheva port name"],
  ["ankleshwar", "plant location name"],
  ["hamburg", "city name"],
  ["vietnam", "country name"],
  ["asean", "regional jurisdiction code"],
  ["usmca", "regional jurisdiction code"],
  ["global", "the jurisdiction Global, as written"],
  ["asia", "IANA time zone name, Asia/Kolkata"],
  ["kolkata", "IANA time zone name, Asia/Kolkata"],
  ["ıana", "IANA, the time zone database name"],
  ["ıban", "IBAN, the bank account number standard"],
  ["ıfsc", "IFSC, the Indian bank code standard"],
  ["swıft", "SWIFT, the bank identifier standard"],
  ["ınnsa", "UN/LOCODE port code INNSA"],
  ["bnnptnt", "decree code in a regulation reference"],
  ["agri", "example pack code vn_agri"],
  ["gstın", "GSTIN, the Indian tax registration number"],
  ["eefc", "EEFC, the Indian export earnings account name"],
  ["ıncoterms", "trade term, see the Incoterm entries"],
  ["ındiamart", "IndiaMART marketplace name, in the intro sentence"],
  // Trade, accounting and product terms that are used unchanged in Turkish.
  ["proforma", "proforma invoice, a Turkish trade term"],
  ["plan", "Turkish word spelled the same way, a billing plan"],
  ["limit", "Turkish word spelled the same way"],
  ["model", "Turkish word spelled the same way"],
  ["risk", "Turkish word spelled the same way"],
  ["test", "Turkish word spelled the same way"],
  ["logo", "Turkish word spelled the same way"],
  ["program", "Turkish word spelled the same way"],
  ["site", "Turkish word spelled the same way"],
  ["sort", "sort code, the UK bank code term, used as written"],
  ["code", "field and code labels, such as sort code and the code field"],
  ["terminal", "Turkish word spelled the same way, a shipping terminal"],
  ["metal", "Turkish word spelled the same way, in metal scrap"],
  ["form", "Turkish word spelled the same way, the forms"],
  ["company", "example email address name@company.com"],
  ["name", "field key names, such as name and display_name"],
  ["country", "field key name in the Tally import template"],
  ["currency", "field key name in the Tally import template"],
  ["display", "field key name in the Tally import template"],
  ["legal", "field key name legal_name in the Tally import template"],
  ["role", "dative of rol (role), spelled the same way"],
  ["demo", "Turkish loanword for a demo"],
  ["spam", "Turkish loanword for spam"],
  ["mock", "mock mode, the term for synthetic data"],
  ["docs", "documentation file path"],
  ["patterns", "documentation file path docs/patterns"],
  ["drafts", "API path /ai/drafts"],
  ["post", "HTTP method POST"],
  ["fail", "example token *fail* in the catalogue note"],
  ["enter", "keyboard key name"],
  ["escape", "keyboard key name"],
  ["ctrl", "keyboard key name"],
]);

const TURKISH_SCRIPT_LOWER = (s: string) => s.toLocaleLowerCase("tr-TR");

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** Removes ICU blocks (innermost first, until none remain) and tag names, leaving the words a reader sees. */
function visibleText(source: string): string {
  let text = source;
  let previous: string;
  do {
    previous = text;
    text = text.replace(/\{[^{}]*\}/g, " ");
  } while (text !== previous);
  return text.replace(/<\/?[\w-]+>/g, " ");
}

/** Words of four or more letters in a value, lowercased in the Turkish locale. */
function sharedWordCandidates(value: string): Set<string> {
  const words = visibleText(value).match(/\p{L}+/gu) ?? [];
  return new Set(words.filter((w) => w.length >= 4).map(TURKISH_SCRIPT_LOWER));
}

/**
 * ICU structure of a message as a sorted-by-position list: each argument, number, date and time with its name, each
 * select and plural with its selectors, each `#`, and each tag. Literal text is not part of the structure.
 */
function structure(nodes: MessageFormatElement[]): string[] {
  return nodes.flatMap((el): string[] => {
    switch (el.type) {
      case TYPE.literal:
        return [];
      case TYPE.argument:
        return [`argument:${el.value}`];
      case TYPE.number:
        return [`number:${el.value}`];
      case TYPE.date:
        return [`date:${el.value}`];
      case TYPE.time:
        return [`time:${el.value}`];
      case TYPE.pound:
        return ["#"];
      case TYPE.select: {
        const keys = Object.keys(el.options).sort();
        return [`select:${el.value}:${keys.join(",")}`, ...keys.flatMap((k) => structure(el.options[k].value))];
      }
      case TYPE.plural: {
        const keys = Object.keys(el.options).sort();
        const offset = el.offset ? `:offset=${el.offset}` : "";
        return [`plural:${el.value}:${keys.join(",")}${offset}`, ...keys.flatMap((k) => structure(el.options[k].value))];
      }
      case TYPE.tag:
        return [`tag:${el.value}`, ...structure(el.children)];
      default:
        return [];
    }
  });
}

const trMessages = turkish as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "tr"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Turkish message can be formatted the way the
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
    render(createElement(Provide, { locale: "tr", messages: trMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("(a) the eleven Turkish namespaces match English's keys and order", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as English`, () => {
      expect(leaves(turkish[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("(b) every Turkish key keeps the ICU structure of its English source", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same arguments, select keys, plural selectors, # and tags`, () => {
      const englishValues = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(turkish[ns])) {
        const source = englishValues.get(key) ?? "";
        if (source === "") {
          expect(value, key).toBe("");
          continue;
        }
        // Sorted, so a translator may reorder placeholders; the multiset of structural elements must still match.
        expect(structure(parse(value)).sort(), key).toEqual(structure(parse(source)).sort());
      }
    });
  }
});

describe("(c) a value identical to English is on the allow-list", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no identical value outside ALLOWED_IDENTICAL, and no empty value`, () => {
      const englishValues = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(turkish[ns])) {
        const source = englishValues.get(key) ?? "";
        // English keeps a few keys intentionally empty (docs/i18n/TRANSLATION_GUIDE.md §4); those stay empty.
        if (source === "") {
          expect(value, key).toBe("");
          continue;
        }
        expect(value, key).not.toBe("");
        if (value === source) {
          expect(ALLOWED_IDENTICAL.has(value), `${key} is identical to English and not allow-listed: ${value}`).toBe(true);
        }
      }
    });
  }
});

describe("(d) a shared word of four or more letters is an allowed loanword", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every word shared with the English source is on LOANWORD_ALLOW`, () => {
      const englishValues = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(turkish[ns])) {
        const source = englishValues.get(key) ?? "";
        if (source === "" || value === source) continue;
        const englishWords = sharedWordCandidates(source);
        for (const word of sharedWordCandidates(value)) {
          if (!englishWords.has(word)) continue;
          expect(LOANWORD_ALLOW.has(word), `${key} shares "${word}" with English and it is not allow-listed: ${value}`).toBe(true);
        }
      }
    });
  }
});

describe("(e) no placeholder text in any value", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no TODO, FIXME or TBD`, () => {
      for (const [key, value] of leaves(turkish[ns])) {
        expect(/\b(todo|fixme|tbd)\b/i.test(value), `${key}: ${value}`).toBe(false);
      }
    });
  }
});

describe("(f) every Turkish key resolves through the provider with no warnings or raw keys", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Turkish text`, () => {
      const pairs = leaves(turkish[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        if (value !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

describe("(g) the mobile tabs and the settings home render Turkish", () => {
  it("shows the Turkish mobile tabs, with no English labels and no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="tr" messages={trMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    expect(screen.getByText("Diğer")).toBeInTheDocument();
    expect(screen.getByText("Ana sayfa")).toBeInTheDocument();
    expect(screen.queryByText("More")).toBeNull();
    expect(screen.queryByText("Home")).toBeNull();
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
  });

  it("renders the settings home in Turkish: Ayarlar title, Turkish intro and search, no English copy", () => {
    const { container } = render(
      <Providers>
        <Provide locale="tr" messages={trMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "Ayarlar" })).toBeInTheDocument();
    // The section list waits for the permission check, so assert the rendered intro and search copy instead.
    expect(container.textContent).toContain("Çalışma alanınızın nasıl işlediğini belirleyen her şey");
    expect(screen.getByRole("textbox", { name: "Ayarlarda ara" })).toBeInTheDocument();
    expect(container.textContent).not.toContain("Search settings");
    expect(container.textContent).not.toContain("Everything that shapes");
    expect(container.textContent).not.toMatch(/\b(home|sections|settings|common)\.[a-zA-Z]+\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\{[A-Za-z_]\w*\}/);
  });
});
