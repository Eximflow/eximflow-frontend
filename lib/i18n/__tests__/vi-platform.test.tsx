/**
 * #108 AC1/AC2/AC3: the eleven Vietnamese platform namespaces have the same keys as English, in the same order, with the
 * same ICU arguments, plural and select keys, exact `=N` selectors, `#` counts and rich-text tags. Every non-empty value
 * has a Vietnamese diacritic or uses only words that appear in other Vietnamese values (or is allow-listed or format-only),
 * no value is copied from English, no visible text uses an English function word, no value carries a TODO/FIXME/TBD
 * marker, every key resolves through the real provider and useT with no "[i18n]" warning, and the shell navigation and
 * the settings home render Vietnamese.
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
import viAuth from "@/messages/vi/auth.json";
import viCommon from "@/messages/vi/common.json";
import viData from "@/messages/vi/data.json";
import viHome from "@/messages/vi/home.json";
import viInbox from "@/messages/vi/inbox.json";
import viOnboarding from "@/messages/vi/onboarding.json";
import viPatterns from "@/messages/vi/patterns.json";
import viSettings from "@/messages/vi/settings.json";
import viShell from "@/messages/vi/shell.json";
import viTasks from "@/messages/vi/tasks.json";
import viUi from "@/messages/vi/ui.json";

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

const vietnamese: Record<Ns, Tree> = {
  auth: viAuth,
  common: viCommon,
  data: viData,
  home: viHome,
  onboarding: viOnboarding,
  tasks: viTasks,
  ui: viUi,
  inbox: viInbox,
  shell: viShell,
  patterns: viPatterns,
  settings: viSettings,
};

const NAMESPACES = Object.keys(english) as Ns[];

/**
 * Values that stay Latin on purpose: a code, a product or a component name, a brand, or a keyboard key. Only whole values
 * are matched. A value that is identical to English must be listed here, and a value with no Vietnamese diacritic must
 * use only words that appear in other Vietnamese values (see the AC2 checks).
 */
const LATIN_ALLOWED = new Set([
  // Codes and identifiers
  "D/P",
  "D/A",
  "ETD {date}",
  "HS (WCO)",
  "{teu} TEU",
  "IBAN",
  "SWIFT / BIC",
  "UN/LOCODE",
  "BG25",
  "EPL",
  "INZAK",
  "DGFT, IRS, FTA…",
  "Mundra (INMUN1)",
  "Esc",
  "CSV",
  "Excel",
  "ETD",
  "ETA",
  "SI",
  "VGM",
  "CY",
  "AI",
  // Product, brand and organisation names
  "EximFlow",
  "Purser",
  "Tally",
  "WhatsApp",
  "PackForm",
  "IndiaMART",
  "Citibank N.A.",
  "Deutsche Handelsbank, Hamburg",
  "Google",
  "Microsoft",
  // Example addresses and placeholders
  "Thu USD – Citi",
  "ban@congty.com",
  "lena@rhein-chemie.example, rafael@saopaulo-trading.example",
  // Loanwords used as-is in Vietnamese UI labels (listed in PR.md glossary proposals)
  "Email",
  "email",
  "Cc {list}",
  "Email {email}",
  "Email: {what}",
  "Được tạo từ khách hàng: legal_name, display_name, country hoặc currency, mỗi mục nằm trong dấu ngoặc nhọn.",
  "Incoterm",
  "Incoterms",
  "Flat rack",
  "Webhook",
  "Logo",
]);

/** English function words and UI verbs that must not survive into a Vietnamese value (case-sensitive, whole word). */
const ENGLISH_WORDS = [
  "the", "and", "or", "of", "for", "with", "your", "you", "is", "are", "was", "were", "be", "from", "this",
  "that", "will", "not", "all", "any", "new", "edit", "delete", "save", "cancel", "close", "open", "add", "remove",
  "search", "view", "more", "back", "next", "previous", "done", "none", "when", "then", "its",
  "we", "our", "they", "their", "have", "has", "please", "try", "again", "reload", "copy", "copied", "select",
  "selected", "filter", "export", "import", "draft", "approve", "approved", "reject", "rejected", "submit", "click",
  "press", "workspace", "approval", "shipment", "party", "task", "record", "invoice", "customer", "supplier", "bank",
  "account", "company", "country", "address", "status", "settings", "profile", "dashboard", "archive", "archived",
  "restore", "restored", "loading", "error", "warning", "success", "unsaved", "optional", "required", "default",
  "active", "pending", "failed", "owner", "admin", "sales", "operations", "purchasing", "finance", "viewer", "minutes",
  "hours", "days", "today", "tomorrow", "yesterday", "agent",
];

const HANGUL = /[가-힣]/;
/** A marker left in a value by mistake: users must never see one. */
const PLACEHOLDER_MARK = /TODO|FIXME|TBD/;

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

/** The value with ICU arguments, selector blocks and rich-text tags removed: only the words a reader sees. */
function visibleText(value: string): string {
  let text = value.replace(/<\/?[A-Za-z][\w-]*>/g, " ");
  let next = text.replace(/\{[^{}]*\}/g, " ");
  while (next !== text) {
    text = next;
    next = text.replace(/\{[^{}]*\}/g, " ");
  }
  return text;
}

type IcuInfo = { args: string[]; selectors: string[]; exact: string[] };

/**
 * Reads an ICU message the way the formatter does: `{name}` and `{name, type, …}` are arguments, while the text inside a
 * plural or select branch (`one {box}`) is literal text. Returns the argument names, the category keys and the exact
 * selectors of every block.
 */
function parseIcu(value: string): IcuInfo {
  const info: IcuInfo = { args: [], selectors: [], exact: [] };
  let pos = 0;
  const skipWs = () => {
    while (pos < value.length && /\s/.test(value[pos])) pos++;
  };
  const message = (): void => {
    while (pos < value.length && value[pos] !== "}") {
      if (value[pos] === "{") {
        pos++;
        argument();
      } else pos++;
    }
  };
  const argument = (): void => {
    skipWs();
    const name = /^[A-Za-z_]\w*/.exec(value.slice(pos))?.[0];
    if (name) {
      info.args.push(name);
      pos += name.length;
    }
    skipWs();
    if (value[pos] === ",") {
      pos++;
      skipWs();
      const type = /^[a-z]+/.exec(value.slice(pos))?.[0] ?? "";
      pos += type.length;
      skipWs();
      if (value[pos] === ",") {
        pos++;
        if (type === "plural" || type === "select" || type === "selectordinal") {
          while (pos < value.length && value[pos] !== "}") {
            skipWs();
            const key = /^(=\d+|[A-Za-z_]\w*)/.exec(value.slice(pos))?.[0];
            if (!key) break;
            if (key.startsWith("=")) info.exact.push(key);
            else info.selectors.push(key);
            pos += key.length;
            skipWs();
            if (value[pos] === "{") {
              pos++;
              message();
              pos++;
            }
          }
        }
      }
      while (pos < value.length && value[pos] !== "}") pos++;
    }
    if (value[pos] === "}") pos++;
  };
  message();
  return info;
}

/** Argument names an ICU message uses, including those inside plural and select branches. */
function argNames(value: string): string[] {
  return [...new Set(parseIcu(value).args)].sort();
}

/** Exact selectors (`=0`, `=1`…) a plural uses. */
function exactSelectors(value: string): string[] {
  return parseIcu(value).exact.sort();
}

/** Plural and select category keys (`one`, `other`, `before`…). */
function categoryKeys(value: string): string[] {
  return parseIcu(value).selectors.sort();
}

/** Rich-text tag names (`<seconds>…</seconds>`). */
function tagNames(value: string): string[] {
  return [...new Set([...value.matchAll(/<\/?([A-Za-z][\w-]*)>/g)].map((m) => m[1]))].sort();
}

/** The number of `#` count markers in a message. */
function hashCount(value: string): number {
  return (value.match(/#/g) ?? []).length;
}

/** Latin words a rendered Vietnamese screen may show: product, brand and code names only. */
const RENDER_LATIN_ALLOWED = new Set(["EximFlow", "AI", "WhatsApp", "Google", "Microsoft", "CSV", "Excel", "PDF", "Purser", "Tally", "Esc", "Enter", "Tab", "Ctrl", "Mac"]);

const ASCII_WORD = /(?<![\p{L}\p{M}])[A-Za-z][A-Za-z.-]*(?![\p{L}\p{M}])/gu;
/** Vietnamese letters with a tone or a letter mark (Latin-1 accents, Ă Đ Ơ Ư and the tone block). */
const VI_DIACRITIC = /[\u00C0-\u00FF\u0102\u0103\u0110\u0111\u01A0\u01A1\u01AF\u01B0\u1EA0-\u1EF9]/;
/** ASCII words that occur in the English catalogue, and those that occur in the Vietnamese catalogue. */
const ENGLISH_CATALOGUE_WORDS = new Set(NAMESPACES.flatMap((ns) => leaves(english[ns]).flatMap(([, v]) => v.match(ASCII_WORD) ?? [])));
const VIETNAMESE_CATALOGUE_WORDS = new Set(NAMESPACES.flatMap((ns) => leaves(vietnamese[ns]).flatMap(([, v]) => v.match(ASCII_WORD) ?? [])));

/**
 * A rendered Vietnamese screen must not show English catalogue text: any ASCII word that came from the English catalogue
 * and is not part of the Vietnamese catalogue, and is not a brand or code, fails. Vietnamese words with no diacritics
 * (Trang, không gian) are part of the Vietnamese catalogue, so they pass.
 */
function expectNoStrayLatin(text: string) {
  const words = text.match(ASCII_WORD) ?? [];
  expect(
    words.filter((w) => !RENDER_LATIN_ALLOWED.has(w) && !VIETNAMESE_CATALOGUE_WORDS.has(w) && ENGLISH_CATALOGUE_WORDS.has(w)),
  ).toEqual([]);
}

const viMessages = { ...vietnamese } as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "vi"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Vietnamese message is formatted the way the screen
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
    render(createElement(Provide, { locale: "vi", messages: viMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 the Vietnamese platform namespaces match English key by key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en/${ns}.json`, () => {
      const enKeys = leaves(english[ns]).map(([k]) => k);
      const viKeys = leaves(vietnamese[ns]).map(([k]) => k);
      expect(viKeys).toEqual(enKeys);
    });
  }
});

describe("AC1 ICU structure matches English in every value", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same arguments, select and plural keys, =N selectors, # counts and rich-text tags`, () => {
      const enPairs = new Map(leaves(english[ns]));
      const offenders = leaves(vietnamese[ns]).flatMap(([key, value]) => {
        const source = enPairs.get(key) ?? "";
        const problems: string[] = [];
        if (source === "") return problems;
        if (value === "") problems.push("empty value");
        if (argNames(value).join() !== argNames(source).join()) problems.push(`arguments ${argNames(value)} != ${argNames(source)}`);
        if (exactSelectors(value).join() !== exactSelectors(source).join()) {
          problems.push(`selectors ${exactSelectors(value)} != ${exactSelectors(source)}`);
        }
        if (categoryKeys(value).join() !== categoryKeys(source).join()) {
          problems.push(`select keys ${categoryKeys(value)} != ${categoryKeys(source)}`);
        }
        if (tagNames(value).join() !== tagNames(source).join()) problems.push(`tags ${tagNames(value)} != ${tagNames(source)}`);
        if (hashCount(value) !== hashCount(source)) problems.push(`# count ${hashCount(value)} != ${hashCount(source)}`);
        return problems.length ? [`${key}: ${problems.join("; ")}`] : [];
      });
      expect(offenders).toEqual([]);
    });
  }
});

describe("AC2 Vietnamese values are Vietnamese, or allow-listed brands, codes and loanwords", () => {
  it("every value has a Vietnamese diacritic, or uses only words that appear in other Vietnamese values", () => {
    const valueCount = new Map<string, number>();
    for (const ns of NAMESPACES) {
      for (const [, value] of leaves(vietnamese[ns])) {
        for (const word of new Set((visibleText(value).match(ASCII_WORD) ?? []).map((w) => w.toLowerCase()))) {
          valueCount.set(word, (valueCount.get(word) ?? 0) + 1);
        }
      }
    }
    const offenders: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(vietnamese[ns])) {
        if (value === "" || isFormatOnly(value) || LATIN_ALLOWED.has(value) || VI_DIACRITIC.test(value)) continue;
        const words = (visibleText(value).match(ASCII_WORD) ?? []).map((w) => w.toLowerCase());
        const onlyHere = words.filter((w) => (valueCount.get(w) ?? 0) < 2);
        if (onlyHere.length) offenders.push(`${ns}.${key}: ${value} (${[...new Set(onlyHere)].join(", ")})`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no value is copied from English unless it is allow-listed", () => {
    const offenders: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(vietnamese[ns])) {
        if (value === "" || isFormatOnly(value) || LATIN_ALLOWED.has(value)) continue;
        if (value === enMap.get(key)) offenders.push(`${ns}.${key}: ${value}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no visible text uses an English function word or UI verb", () => {
    const pattern = new RegExp(`(?<![\\p{L}\\p{M}])(${ENGLISH_WORDS.join("|")})(?![\\p{L}\\p{M}])`, "iu");
    const offenders: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(vietnamese[ns])) {
        const hit = visibleText(value).match(pattern);
        if (hit && !LATIN_ALLOWED.has(value)) offenders.push(`${ns}.${key}: "${hit[1]}" in ${value}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no value contains a TODO, FIXME or TBD marker", () => {
    const offenders: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(vietnamese[ns])) {
        if (PLACEHOLDER_MARK.test(value)) offenders.push(`${ns}.${key}: ${value}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no value uses the word for the AI as an agent or a broker", () => {
    const offenders: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(vietnamese[ns])) {
        if (/tác nhân|agent/i.test(value)) offenders.push(`${ns}.${key}: ${value}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no Korean or other non-Latin script leaks into Vietnamese values", () => {
    const offenders = NAMESPACES.flatMap((ns) =>
      leaves(vietnamese[ns]).filter(([, value]) => HANGUL.test(value)).map(([key]) => `${ns}.${key}`),
    );
    expect(offenders).toEqual([]);
  });
});

describe("AC3 every Vietnamese platform key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Vietnamese text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(vietnamese[ns]);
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

describe("AC3 the shell navigation and the settings home render Vietnamese", () => {
  it("shows the Vietnamese mobile tabs with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="vi" messages={viMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    expect(screen.getByText(viShell.nav.tabMore)).toBeInTheDocument();
    expect(screen.getByText(viShell.nav.tabHome)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
    expectNoStrayLatin(container.textContent ?? "");
  });

  it("renders the settings home in Vietnamese: Cài đặt title, Vietnamese intro and search, no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="vi" messages={viMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "Cài đặt" })).toBeInTheDocument();
    // The section list waits for the permission check, so assert the rendered intro and search copy instead.
    expect(container.textContent).toContain("Mọi thứ định hình cách không gian làm việc của bạn vận hành");
    expect(screen.getByRole("textbox", { name: viSettings.home.search })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bhome\.[a-zA-Z]+/);
    expectNoStrayLatin(container.textContent ?? "");
  });
});
