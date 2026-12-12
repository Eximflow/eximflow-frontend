/**
 * #120 AC1-AC3: the eleven Turkish platform namespaces (auth, common, data, home, onboarding, tasks, ui, inbox,
 * shell, patterns, settings) are checked against English as follows.
 *
 * (a) same leaf keys in the same order as English, with no missing or extra keys, and the tr loader is registered
 *     for every namespace in LOADERS.tr;
 * (b) the same ICU structure per key: arguments, number/date/time, select keys, plural selectors (=0, one, other),
 *     `#` (tagged with the branch it sits in, so a misplaced # is not lost in the sort), and tags;
 * (c) a value identical to English must be in ALLOWED_IDENTICAL with a reason;
 * (d) a word of four or more letters shared with English must be in LOANWORD_GLOBAL (brands, codes and true
 *     homographs) or in LOANWORD_SCOPED for that exact key;
 * (e) no TODO, FIXME or TBD in any value;
 * (f) every key resolves through the real I18nProvider and useT, with no [i18n] warnings and no raw keys;
 * (g) the mobile tabs and the settings home render Turkish, asserted against literal Turkish text, with English
 *     negatives. The settings home runs with the permission check mocked to an owner, so the section list renders.
 */
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { MobileNav } from "@/components/shell/mobile-nav";
import { SettingsHome } from "@/components/settings/home/settings-home";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import { LOADERS } from "@/lib/i18n/loaders.gen";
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

vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return {
    ...real,
    usePermission: () => true,
    usePermissions: () => ({
      permissions: ["settings:manage", "tenant:read", "trade:write", "finance:read", "finance:write"],
      role: "owner",
      ready: true,
    }),
  };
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
 * Values that stay identical to English on purpose, each with its reason. Only values that are actually identical in
 * the Turkish catalogues are listed: product and brand names, trade and bank abbreviations used unchanged, codes and
 * port identifiers used as placeholder examples, keyboard keys, demo parties, argument-only values, and Turkish words
 * that are spelled the same way.
 */
const ALLOWED_IDENTICAL = new Map<string, string>([
  ["%", "unit symbol, the same in Turkish"],
  ["1 {base} = ? {quote}", "FX rate template, currency codes are arguments"],
  ["1 {quote} = {rate} {base}", "FX rate template, currency codes and rate are arguments"],
  ["BG25", "unit code example, a bag of 25 kg"],
  ["CSV", "file format name"],
  ["CY", "container yard, a trade abbreviation used as written"],
  ["Citibank N.A.", "bank name in a demo bank account"],
  ["D/A", "documents against acceptance, a payment term abbreviation"],
  ["D/P", "documents against payment, a payment term abbreviation"],
  ["DGFT, IRS, FTA…", "Indian and trade authority abbreviations"],
  ["Deutsche Handelsbank, Hamburg", "demo bank name and city"],
  ["EPL", "package type code example, Euro pallet"],
  ["ETA", "estimated time of arrival, a shipping abbreviation"],
  ["ETD", "estimated time of departure, a shipping abbreviation"],
  ["ETD {date}", "shipping abbreviation with a date argument"],
  ["Esc", "keyboard key name"],
  ["Excel", "Microsoft Excel product name"],
  ["EximFlow", "product name"],
  ["Google", "Google product name"],
  ["HS (WCO)", "Harmonized System code reference, the WCO is the issuing body"],
  ["IBAN", "bank account number standard name"],
  ["INZAK", "port code example, the Ankleshwar port"],
  ["Incoterm", "trade term, the Turkish trade vocabulary uses the English word"],
  ["Incoterms", "trade term, the Turkish trade vocabulary uses the English word"],
  ["IndiaMART", "marketplace product name"],
  ["Limit", "Turkish word spelled the same way"],
  ["Logo", "Turkish word spelled the same way"],
  ["Microsoft", "Microsoft product name"],
  ["Model", "Turkish word spelled the same way"],
  ["Mundra (INMUN1)", "port name and port code"],
  ["Normal", "Turkish word spelled the same way, a priority label"],
  ["PackForm", "product name"],
  ["Purser", "named assistant"],
  ["Risk", "Turkish word spelled the same way"],
  ["SWIFT / BIC", "bank identifier standard name"],
  ["Tally", "Tally accounting product name"],
  ["Tank", "Turkish word spelled the same way, the tank container type"],
  ["UN/LOCODE", "UN location code standard name"],
  ["VGM", "verified gross mass, a shipping abbreviation used as written"],
  ["WhatsApp", "WhatsApp product name"],
  ["lena@rhein-chemie.example, rafael@saopaulo-trading.example", "synthetic demo email addresses"],
  ["{code}", "argument only"],
  ["{column}: {reason}", "arguments only"],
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
 * the Turkish locale (so IFSC is "ıfsc"). Global entries are brands, product and format names, standard and code
 * names, place names, and true Turkish homographs (such as limit, model, risk). Each entry has a reason.
 */
const LOANWORD_GLOBAL = new Map<string, string>([
  ["eximflow", "product name"],
  ["purser", "named assistant"],
  ["tally", "Tally accounting product name"],
  ["igst", "Indian GST tax-code acronym, as named in Tally ledgers"],
  ["ıgst", "Indian GST tax-code acronym, in the Turkish casing"],
  ["cgst", "Indian GST tax-code acronym, as named in Tally ledgers"],
  ["sgst", "Indian GST tax-code acronym, as named in Tally ledgers"],
  ["excel", "Microsoft Excel product and file type"],
  ["google", "Google product name"],
  ["gmail", "Gmail product name"],
  ["outlook", "Outlook product name"],
  ["whatsapp", "WhatsApp product name"],
  ["indiamart", "IndiaMART marketplace name"],
  ["ındiamart", "IndiaMART marketplace name, in the Turkish casing"],
  ["alibaba", "Alibaba marketplace name"],
  ["quickbooks", "QuickBooks product name"],
  ["xero", "Xero product name"],
  ["zoho", "Zoho product name"],
  ["packform", "PackForm product name"],
  ["meridian", "synthetic demo company name, Meridian"],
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
  ["asia", "IANA time zone name, Asia/Kolkata"],
  ["kolkata", "IANA time zone name, Asia/Kolkata"],
  ["ıana", "IANA, the time zone database name"],
  ["ıban", "IBAN, the bank account number standard"],
  ["ıfsc", "IFSC, the Indian bank code standard"],
  ["swıft", "SWIFT, the bank identifier standard"],
  ["ınnsa", "UN/LOCODE port code INNSA"],
  ["bnnptnt", "decree code in a regulation reference"],
  ["gstın", "GSTIN, the Indian tax registration number"],
  ["gstin", "GSTIN, the Indian tax registration number, as an example search term"],
  ["eefc", "EEFC, the Indian export earnings account name"],
  ["ıncoterms", "trade term Incoterms"],
  ["ıncoterm", "trade term Incoterm (singular, the review field label)"],
  ["proforma", "proforma invoice, a Turkish trade term"],
  ["pkcs", "PKCS#12, the standard name of the certificate file"],
  ["saml", "SAML, the standard name of single sign-on"],
  ["hmac", "HMAC, the standard name of the signature algorithm"],
  ["jpeg", "image file format name"],
  ["json", "data file format name"],
  ["https", "URL scheme"],
  ["xlsx", "spreadsheet file extension"],
  ["yyyy", "date format code, YYYY-AA-GG in Turkish"],
  ["locode", "UN/LOCODE, the UN location code standard name"],
  ["agri", "example pack code vn_agri"],
  ["ıdempotency", "Idempotency-Key, a header name"],
  ["ctrl", "keyboard key name"],
  ["plan", "Turkish word spelled the same way, a billing plan"],
  ["limit", "Turkish word spelled the same way"],
  ["model", "Turkish word spelled the same way"],
  ["risk", "Turkish word spelled the same way"],
  ["test", "Turkish word spelled the same way"],
  ["logo", "Turkish word spelled the same way"],
  ["program", "Turkish word spelled the same way"],
  ["site", "Turkish word spelled the same way"],
  ["form", "Turkish word spelled the same way"],
  ["terminal", "Turkish word spelled the same way, a shipping terminal"],
  ["metal", "Turkish word spelled the same way, in metal scrap"],
  ["demo", "Turkish loanword for a demo"],
  ["spam", "Turkish loanword for spam"],
  ["notify", "Notify party, a shipping term used as written"],
]);

/**
 * Common English content words that a Turkish value may keep in a particular spot only (a field key, an example, a
 * header, a documentation path, a keyboard key). Each word is allowed only for the exact keys listed, so a new use of
 * the same word fails until it is added with its key.
 */
const LOANWORD_SCOPED = new Map<string, { reason: string; keys: Set<string> }>([
  ["portal", { reason: "portal is also the Turkish word, and the settled term in portals.json (portal erişimi)", keys: new Set([
    "settings.sections.outside-people.description",
  ]) }],
  ["books", { reason: "Zoho Books product name", keys: new Set([
    "settings.integrations.planned.zoho_books",
  ]) }],
  ["code", { reason: "code, as a field or example label (sort code, the code field)", keys: new Set([
    "settings.bank.help.routing",
  ]) }],
  ["company", { reason: "example email address name@company.com", keys: new Set([
    "patterns.form.email",
    "shell.access.signIn.emailInvalid",
    "ui.input.emailInvalid",
  ]) }],
  ["country", { reason: "field key name in the Tally import template", keys: new Set([
    "data.tally.map.templateHelp",
  ]) }],
  ["currency", { reason: "field key name in the Tally import template", keys: new Set([
    "data.tally.map.templateHelp",
  ]) }],
  ["display", { reason: "field key name display_name in the Tally import template", keys: new Set([
    "data.tally.map.templateHelp",
  ]) }],
  ["docs", { reason: "documentation path docs/patterns", keys: new Set([
    "patterns.catalogue.indexBody",
  ]) }],
  ["drafts", { reason: "API path /ai/drafts", keys: new Set([
    "ui.catalogue.notes.draft",
  ]) }],
  ["drive", { reason: "Google Drive product name", keys: new Set([
    "settings.integrations.planned.google_drive",
  ]) }],
  ["enter", { reason: "keyboard key name", keys: new Set([
    "inbox.pick.body",
    "patterns.comments.hint",
    "patterns.create.keysAnother",
    "patterns.record.saveHint",
    "patterns.review.keys",
    "tasks.checklist.addPlaceholder",
  ]) }],
  ["escape", { reason: "keyboard key name", keys: new Set([
    "patterns.viewsUi.board.pickedUpKeys",
  ]) }],
  ["exports", { reason: "synthetic demo company name, Meridian Exports", keys: new Set([
    "auth.signIn.demoHint",
  ]) }],
  ["fail", { reason: "example token *fail* in the catalogue note", keys: new Set([
    "ui.catalogue.notes.uploader",
  ]) }],
  ["global", { reason: "the jurisdiction Global, as written", keys: new Set([
    "settings.logic.rules.jurisdiction",
    "settings.rulePacks.help.jurisdiction",
  ]) }],
  ["legal", { reason: "field key name legal_name in the Tally import template", keys: new Set([
    "data.tally.map.templateHelp",
  ]) }],
  ["mock", { reason: "mock mode, the term for synthetic data", keys: new Set([
    "patterns.catalogue.indexBody",
  ]) }],
  ["name", { reason: "field key name, such as name and display_name in the import template", keys: new Set([
    "data.tally.map.templateHelp",
    "patterns.form.email",
    "shell.access.signIn.emailInvalid",
    "ui.input.emailInvalid",
  ]) }],
  ["office", { reason: "Microsoft Office file type", keys: new Set([
    "ui.upload.hint",
  ]) }],
  ["online", { reason: "QuickBooks Online product name", keys: new Set([
    "settings.integrations.planned.quickbooks",
  ]) }],
  ["patterns", { reason: "documentation path docs/patterns", keys: new Set([
    "patterns.catalogue.indexBody",
  ]) }],
  ["post", { reason: "HTTP method POST", keys: new Set([
    "ui.catalogue.notes.draft",
  ]) }],
  ["role", { reason: "dative of rol (role), spelled the same way", keys: new Set([
    "settings.limits.byRole",
    "settings.roles.archiveInUse",
    "settings.roles.customMeta",
    "settings.roles.errors.name",
    "settings.sections.approval-limits.description",
  ]) }],
  ["sheets", { reason: "Google Sheets product name", keys: new Set([
    "patterns.grid.keys.clipboard",
  ]) }],
  ["signature", { reason: "X-EximFlow-Signature, a header name", keys: new Set([
    "settings.leadSources.secret.howTo",
  ]) }],
  ["scrip", { reason: "the Indian duty-credit certificate's own name, kept as the authority writes it (TRANSLATION_GUIDE section 7)", keys: new Set([
    "home.alerts.kinds.scrip_expiring",
  ]) }],
  ["sort", { reason: "sort code, the UK bank code term, used as written", keys: new Set([
    "settings.bank.help.routing",
  ]) }],
  ["word", { reason: "Microsoft Word file type", keys: new Set([
    "patterns.files.limits",
    "patterns.files.wrongType",
  ]) }],
]);

const TURKISH_LOWER = (s: string) => s.toLocaleLowerCase("tr-TR");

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
  return new Set(words.filter((w) => w.length >= 4).map(TURKISH_LOWER));
}

/**
 * ICU structure of a message as a list of structural elements: each argument, number, date and time with its name,
 * each select and plural with its selectors, each `#` tagged with the branch it sits in (so the same `#` in another
 * branch is still counted), and each tag with its children. Literal text is not part of the structure.
 */
function structure(nodes: MessageFormatElement[], branch = "root"): string[] {
  return nodes.flatMap((el): string[] => {
    switch (el.type) {
      case TYPE.literal:
        return [];
      case TYPE.argument:
        return [`argument:${el.value}@${branch}`];
      case TYPE.number:
        return [`number:${el.value}@${branch}`];
      case TYPE.date:
        return [`date:${el.value}@${branch}`];
      case TYPE.time:
        return [`time:${el.value}@${branch}`];
      case TYPE.pound:
        return [`#@${branch}`];
      case TYPE.select: {
        const keys = Object.keys(el.options).sort();
        return [
          `select:${el.value}:${keys.join(",")}@${branch}`,
          ...keys.flatMap((k) => structure(el.options[k].value, `${branch}/${el.value}=${k}`)),
        ];
      }
      case TYPE.plural: {
        const keys = Object.keys(el.options).sort();
        const offset = el.offset ? `:offset=${el.offset}` : "";
        return [
          `plural:${el.value}:${keys.join(",")}${offset}@${branch}`,
          ...keys.flatMap((k) => structure(el.options[k].value, `${branch}/${el.value}=${k}`)),
        ];
      }
      case TYPE.tag:
        return [`tag:${el.value}@${branch}`, ...structure(el.children, `${branch}/<${el.value}>`)];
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

  it("LOADERS.tr registers a loader for each of the eleven namespaces", () => {
    expect(Object.keys(LOADERS.tr ?? {})).toEqual(expect.arrayContaining(NAMESPACES));
  });
});

describe("(b) every Turkish key keeps the ICU structure of its English source", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same arguments, select keys, plural selectors, # (per branch) and tags`, () => {
      const englishValues = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(turkish[ns])) {
        const source = englishValues.get(key) ?? "";
        if (source === "") {
          expect(value, key).toBe("");
          continue;
        }
        // Sorted, so a translator may reorder placeholders; each element carries its branch, so a # in one branch
        // cannot be matched by a # in another.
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
    it(`${ns}: every word shared with the English source is global or scoped to its key`, () => {
      const englishValues = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(turkish[ns])) {
        const source = englishValues.get(key) ?? "";
        if (source === "" || value === source) continue;
        const englishWords = sharedWordCandidates(source);
        for (const word of sharedWordCandidates(value)) {
          if (!englishWords.has(word)) continue;
          const scoped = LOANWORD_SCOPED.get(word);
          const allowed = LOANWORD_GLOBAL.has(word) || (scoped?.keys.has(`${ns}.${key}`) ?? false);
          expect(allowed, `${ns}.${key} shares "${word}" with English and it is not allowed here: ${value}`).toBe(true);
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
    expect(screen.queryByText("Settings")).toBeNull();
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
  });

  it("renders the settings home in Turkish: Ayarlar title, Turkish intro, search and section list", () => {
    const { container } = render(
      <Providers>
        <Provide locale="tr" messages={trMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "Ayarlar" })).toBeInTheDocument();
    expect(container.textContent).toContain("Çalışma alanınızın nasıl işlediğini belirleyen her şey");
    expect(screen.getByRole("textbox", { name: "Ayarlarda ara" })).toBeInTheDocument();
    // The permission check is mocked to an owner, so the section list renders with its Turkish labels.
    expect(container.textContent).toContain("Şirket");
    expect(container.textContent).toContain("Banka hesapları");
    // English negatives: none of the English settings copy or section labels appears.
    expect(container.textContent).not.toContain("Settings");
    expect(container.textContent).not.toContain("Company");
    expect(container.textContent).not.toContain("Bank accounts");
    expect(container.textContent).not.toContain("Search settings");
    expect(container.textContent).not.toContain("Everything that shapes");
    expect(container.textContent).not.toMatch(/\b(home|sections|settings|common)\.[a-zA-Z]+\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\{[A-Za-z_]\w*\}/);
  });
});
