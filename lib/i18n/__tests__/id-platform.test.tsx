/**
 * #111 AC1/AC2/AC3: the eleven Indonesian platform namespaces (part A) have the same keys as English in the same order,
 * every ICU message keeps English's arguments, select cases and exact (=N) plural selectors, no value is English by
 * accident or carries a TODO marker or a common English word, every key resolves through the real provider and useT with
 * no "[i18n]" warning, and the shell navigation and the settings home render Indonesian.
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
import idAuth from "@/messages/id/auth.json";
import idCommon from "@/messages/id/common.json";
import idData from "@/messages/id/data.json";
import idHome from "@/messages/id/home.json";
import idInbox from "@/messages/id/inbox.json";
import idOnboarding from "@/messages/id/onboarding.json";
import idPatterns from "@/messages/id/patterns.json";
import idSettings from "@/messages/id/settings.json";
import idShell from "@/messages/id/shell.json";
import idTasks from "@/messages/id/tasks.json";
import idUi from "@/messages/id/ui.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/operations",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

vi.mock("@/lib/permissions", async (orig) => {
  const actual = await orig<typeof import("@/lib/permissions")>();
  return { ...actual, usePermissions: () => ({ permissions: actual.permissionsForRole("owner"), role: "owner", ready: true }) };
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

const indonesian: Record<Ns, Tree> = {
  auth: idAuth,
  common: idCommon,
  data: idData,
  home: idHome,
  onboarding: idOnboarding,
  tasks: idTasks,
  ui: idUi,
  inbox: idInbox,
  shell: idShell,
  patterns: idPatterns,
  settings: idSettings,
};

const NAMESPACES = Object.keys(english) as Ns[];

/**
 * Values that are the same in Indonesian as in English on purpose: a brand, a code, a format sample, or a loanword that
 * Indonesian business usage shares with English (docs/i18n/TRANSLATION_GUIDE.md §3). Anything else identical to English
 * fails the check below, so a copied English sentence cannot slip through.
 */
const SAME_AS_ENGLISH_ALLOWED = new Set([
  // Codes, identifiers and formats
  "AI",
  "BG25",
  "CSV",
  "CY",
  "D/A",
  "D/P",
  "DGFT, IRS, FTA…",
  "EEFC (India)",
  "EPL",
  "ETA",
  "ETD",
  "ETD {date}",
  "Esc",
  "Excel",
  "HS (WCO)",
  "IBAN",
  "INZAK",
  "Incoterm",
  "Incoterms",
  "Mundra (INMUN1)",
  "SI",
  "SWIFT / BIC",
  "UN/LOCODE",
  "VGM",
  "{teu} TEU",
  "{code}",
  "{time} {zone}",
  "{type} {number}",
  "{name} · {count}",
  "{from} – {to}",
  "{done}/{total}",
  "{column}: {reason}",
  "{name} ({code})",
  "{name}",
  "{country} · {schedule}",
  "{device} · {browser}",
  "1 {base} = ? {quote}",
  "1 {quote} = {rate} {base}",
  "{greeting}, {name}",
  "%",
  "Minimum {label}",
  "Folder: {folder}",
  "Email: {what}",
  "Push: {what}",
  "Label",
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
  "Drive",
  "Forwarder",
  "Freight forwarder",
  "lena@rhein-chemie.example, rafael@saopaulo-trading.example",
  // Loanwords and short labels Indonesian business usage shares with English
  "Admin",
  "Agenda",
  "April",
  "Bank",
  "Data",
  "Default",
  "Email",
  "email",
  "Filter",
  "Final",
  "Format",
  "Internal",
  "Item",
  "Logo",
  "Margin",
  "Model",
  "Normal",
  "November",
  "Push",
  "September",
  "Status",
  "Subtotal",
  "Total",
  "Volume",
  "Zoom",
]);

/** English function words that must not survive inside an Indonesian value (lowercase, checked on visible text). */
const ENGLISH_FUNCTION_WORDS = new Set([
  "the", "and", "your", "you", "with", "for", "from", "to", "is", "are", "of", "has", "have", "not", "this", "that",
  "will", "can", "be", "by", "on", "or", "was", "were", "into", "when", "which", "their", "they", "our", "we", "it", "if",
  "than", "only", "an", "some", "each", "any", "nothing",
]);

/**
 * Loanwords Indonesian business usage shares with English. They are the allow-list for the English-word check below: a
 * value may use them, and every other English word is reported against the key it appears in.
 */
const SHARED_LOANWORDS = new Set([
  "bank", "email", "data", "filter", "default", "final", "log", "audit", "margin", "codes", "status", "total", "item",
  "model", "format", "normal", "admin", "logo", "agenda", "volume", "zoom", "internal", "label", "push",
]);

/** English content words a reader would see as English inside an Indonesian sentence (lowercase). */
const ENGLISH_CONTENT_WORDS = new Set([
  ...SHARED_LOANWORDS,
  "invoice", "invoices", "shipment", "shipments", "customer", "customers", "payment", "payments", "order", "orders",
  "document", "documents", "approval", "approve", "approved", "reject", "rejected", "review", "comment", "comments",
  "save", "cancel", "delete", "select", "search", "create", "update", "export", "import", "report", "reports", "team",
  "user", "users", "message", "messages", "template", "templates", "price", "quantity", "due", "owner", "note", "notes",
  "account", "accounts", "party", "parties", "view", "close", "open", "show", "hide", "more", "new", "upload", "download",
  "sign", "signed", "sent", "send", "receive", "received", "shared", "share",
]);

/** Trade terms that keep their English name on purpose, in parentheses after the Indonesian term (TRANSLATION_GUIDE). */
const ENGLISH_TERMS_ALLOWED = new Set(["Pihak yang diberi tahu (notify party)"]);

/** English words in a value's visible text, minus the shared loanwords Indonesian usage also uses. */
function englishWordsIn(value: string): string[] {
  if (ENGLISH_TERMS_ALLOWED.has(value)) return [];
  return (visibleText(value).match(/[a-z]+/g) ?? []).filter(
    (w) => (ENGLISH_FUNCTION_WORDS.has(w) || ENGLISH_CONTENT_WORDS.has(w)) && !SHARED_LOANWORDS.has(w),
  );
}

/** Sentence text of a value: ICU arguments and tags removed, so only words a reader sees remain. */
function visibleText(value: string): string {
  return value.replace(/\{[^}]*\}|<[^>]*>/g, "");
}

/** True when a value has no letters once ICU arguments, rich-text tags, digits and punctuation are removed. */
function isFormatOnly(value: string): boolean {
  return visibleText(value).replace(/[\d\s\p{P}\p{S}]/gu, "") === "";
}

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** True when a branch shows the count itself (a # placeholder), not counting a nested plural's own #. */
function hasPound(elements: MessageFormatElement[]): boolean {
  return elements.some((el) => {
    if (el.type === TYPE.pound) return true;
    if (el.type === TYPE.tag) return hasPound(el.children);
    if (el.type === TYPE.select) return Object.values(el.options).some((o) => hasPound(o.value));
    return false;
  });
}

/**
 * The ICU structure a translation must keep: every argument with its name and type (argument, number, date, time),
 * select nodes with their case keys, exact plural selectors, whether a plural's other branch shows the # count, and tags.
 */
function structure(elements: MessageFormatElement[], out: string[] = []): string[] {
  for (const el of elements) {
    if (el.type === TYPE.argument) {
      out.push(`argument ${el.value}`);
    } else if (el.type === TYPE.number) {
      out.push(`number ${el.value}`);
    } else if (el.type === TYPE.date) {
      out.push(`date ${el.value}`);
    } else if (el.type === TYPE.time) {
      out.push(`time ${el.value}`);
    } else if (el.type === TYPE.select) {
      out.push(`select ${el.value}: ${Object.keys(el.options).sort().join(",")}`);
      for (const option of Object.values(el.options)) structure(option.value, out);
    } else if (el.type === TYPE.plural) {
      const exact = Object.keys(el.options).filter((k) => k.startsWith("=")).sort();
      const other = el.options.other?.value ?? [];
      out.push(`plural ${el.value}: exact ${exact.join(",")}; # in other ${hasPound(other)}`);
      for (const option of Object.values(el.options)) structure(option.value, out);
    } else if (el.type === TYPE.tag) {
      out.push(`tag ${el.value}`);
      structure(el.children, out);
    }
  }
  // A set: Indonesian has no one-category, so a plural's one branch (which English may repeat a name in) is not required.
  return [...new Set(out)].sort();
}

const idMessages = { ...indonesian } as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "id"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Indonesian message is formatted the way the screen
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
    render(createElement(Provide, { locale: "id", messages: idMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 the Indonesian platform namespaces match English key by key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en/${ns}.json`, () => {
      const enKeys = leaves(english[ns]).map(([k]) => k);
      const idKeys = leaves(indonesian[ns]).map(([k]) => k);
      expect(idKeys).toEqual(enKeys);
    });
  }
});

describe("AC1 every ICU message keeps English's structure", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same arguments, select cases, exact =N plural selectors and tags`, () => {
      const enMap = new Map(leaves(english[ns]));
      const offenders: string[] = [];
      for (const [key, value] of leaves(indonesian[ns])) {
        const source = enMap.get(key) ?? "";
        if (value === "" || source === "") {
          if (value !== source) offenders.push(`${key}: empty mismatch`);
          continue;
        }
        const enStructure = structure(parse(source));
        const idStructure = structure(parse(value));
        if (JSON.stringify(enStructure) !== JSON.stringify(idStructure)) offenders.push(`${key}: ${value}`);
      }
      expect(offenders).toEqual([]);
    });
  }
});

describe("AC1 count plurals keep the # count in their other branch", () => {
  const cases: [Ns, string][] = [
    ["tasks", "bulk.assignApply"],
    ["tasks", "bulk.rescheduleApply"],
    ["tasks", "bulk.priorityApply"],
    ["shell", "session.bodyKept"],
  ];
  for (const [ns, key] of cases) {
    it(`${ns}.${key} shows # in other, as English does`, () => {
      const value = leaves(indonesian[ns]).find(([k]) => k === key)?.[1] ?? "";
      expect(value).toMatch(/other \{[^}]*#/);
    });
  }
  it("the structure check catches a count plural whose other branch drops the #", () => {
    expect(structure(parse("{count, plural, other {Tugaskan ulang tugas}}"))).not.toEqual(
      structure(parse("{count, plural, other {Tugaskan ulang # tugas}}")),
    );
  });
});

describe("AC2 every Indonesian value is Indonesian text, not a copied English value", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: values differ from English unless allow-listed`, () => {
      const enMap = new Map(leaves(english[ns]));
      const offenders = leaves(indonesian[ns])
        .filter(([, value]) => value !== "")
        .filter(([key, value]) => value === enMap.get(key))
        .filter(([, value]) => !isFormatOnly(value) && !SAME_AS_ENGLISH_ALLOWED.has(value))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });

    it(`${ns}: no English function or content words left inside a value (shared loanwords allow-listed)`, () => {
      const offenders = leaves(indonesian[ns])
        .filter(([, value]) => value !== "")
        .flatMap(([key, value]) => englishWordsIn(value).map((w) => `${key}: "${w}" in ${value}`));
      expect(offenders).toEqual([]);
    });

    it(`${ns}: no TODO, FIXME or TBD marker in any value`, () => {
      const offenders = leaves(indonesian[ns])
        .filter(([, value]) => /TODO|FIXME|TBD/.test(value))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }

  it("every same-as-English allow-list entry is used by an Indonesian value (no dead entries)", () => {
    const idValues = new Set(NAMESPACES.flatMap((ns) => leaves(indonesian[ns]).map(([, v]) => v)));
    const dead = [...SAME_AS_ENGLISH_ALLOWED].filter((v) => !idValues.has(v));
    expect(dead).toEqual([]);
  });

  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      const enEmpty = leaves(english[ns]).filter(([, v]) => v === "").map(([k]) => k);
      const idValues = new Map(leaves(indonesian[ns]));
      for (const key of enEmpty) expect(idValues.get(key), `${ns}.${key}`).toBe("");
    }
  });
});

describe("AC3 every Indonesian platform key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Indonesian text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(indonesian[ns]);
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

/** Every text node under a rendered element, one string per node (so words are not joined across elements). */
function textNodes(root: Element): string[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) out.push(node.textContent ?? "");
  return out.map((t) => t.trim()).filter(Boolean);
}

/** The English text of the namespaces these screens draw from: a rendered node must not be an untranslated English label. */
const ENGLISH_RENDER_TEXT = new Set(
  [enCommon, enShell, enSettings, enHome, enUi].flatMap((tree) => leaves(tree).map(([, v]) => v)).filter((v) => v !== "" && !SAME_AS_ENGLISH_ALLOWED.has(v)),
);

/** No rendered text node is untranslated English, and no node carries a common English word. */
function expectNoEnglishText(root: Element) {
  const nodes = textNodes(root);
  expect(nodes.filter((n) => ENGLISH_RENDER_TEXT.has(n))).toEqual([]);
  const words = nodes.flatMap(englishWordsIn);
  expect(words).toEqual([]);
}

describe("AC3 the shell navigation and the settings home render Indonesian", () => {
  it("shows the Indonesian mobile tabs with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="id" messages={idMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    for (const label of ["Beranda", "Tugas", "Pengiriman", "Kotak masuk", "Lainnya"]) {
      expect(screen.getAllByText(label).length, label).toBeGreaterThan(0);
    }
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
    expectNoEnglishText(container);
  });

  it("renders the settings home in Indonesian: Pengaturan title, Indonesian intro and search, no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="id" messages={idMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "Pengaturan" })).toBeInTheDocument();
    expect(container.textContent).toContain("cara ruang kerja Anda bekerja");
    // The owner role sees every section; two section tiles by their Indonesian labels.
    expect(screen.getByRole("link", { name: /^Perusahaan/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Pengguna/ })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Cari pengaturan" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bhome\.[a-zA-Z]+/);
    expectNoEnglishText(container);
  });
});
