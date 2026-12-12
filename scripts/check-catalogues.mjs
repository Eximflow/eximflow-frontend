// Checks every translated catalogue against English (the source of truth for keys), for each locale folder in
// messages/ (docs/i18n/TRANSLATION_GUIDE.md):
//   fails  a key or namespace English doesn't have (stray), an ICU argument set that differs from English
//          ({name}, {n, number}, plural/select arguments, select cases, rich-text tags), a plural without `other`,
//          a message that doesn't parse, an empty string where English has text, a missing or invalid _meta.json,
//          and any missing key in a locale the picker offers (lib/i18n/available.gen.ts: a file per namespace)
//   fails  a missing key in a namespace a coverage test covers (COVERED below), with one block per namespace
//   reports other missing keys in a locale still being translated (English fills them at run time)
// Exits 1 on any failure.
//
//   pnpm check:catalogues                          # messages/ (after `gen-locales --check`)
//   node scripts/check-catalogues.mjs --dir <messages folder>
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SOURCE_LOCALE, completeLocales, localeFolders, namespacesIn, readMeta } from "./gen-locales.mjs";

/**
 * Namespaces each locale's coverage tests (lib/i18n/__tests__/) require to be complete, per test file. The test
 * `check-catalogues.test.ts` fails when this list and the `@/messages/<locale>/<ns>.json` imports of those tests differ.
 */
export const COVERED = {
  de: {
    "de-ship.test.tsx": ["ai", "documents", "entities", "portals", "print", "purser", "reports", "shipment-ops", "shipments"],
    "de-trade.test.tsx": ["customs", "lc", "money", "parties", "proceeds", "products", "purchasing", "risk", "sales"],
    "de-platform.test.tsx": ["shell", "settings"],
  },
  it: {
    "it-platform.test.tsx": ["auth", "common", "data", "entities", "home", "inbox", "onboarding", "patterns", "settings", "shell", "tasks", "ui"],
  },
};

/** The coverage test file that covers `locale`/`ns`, or undefined. */
export function coveringTest(locale, ns) {
  return Object.entries(COVERED[locale] ?? {}).find(([, list]) => list.includes(ns))?.[0];
}

function missingBlock(locale, ns, test, keys) {
  const what = keys ? `${keys.length} key(s) missing` : "namespace file missing";
  const list = keys ? keys.map((k) => `\n    ${k}`).join("") : "";
  return (
    `${locale}/${ns}.json: ${what} (covered by lib/i18n/__tests__/${test})${list}\n` +
    `  Fix: add the ${keys ? "keys to" : "file"} messages/${locale}/${ns}.json (same names as messages/en/${ns}.json),\n` +
    `  keep ICU placeholders ({count}, plural/select cases) identical, see docs/i18n/TRANSLATION_GUIDE.md.`
  );
}

const PLURALISH = new Set(["plural", "selectordinal"]);

/** Flattens a catalogue to { "a.b.c": leaf }. */
export function flatten(tree, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, path, out);
    else out[path] = v;
  }
  return out;
}

/**
 * The placeholders of an ICU message as a sorted list: `name` (simple argument), `name, number[, style]`
 * (formatted), `name, plural` / `name, selectordinal` (plural categories vary by language, so only the argument
 * counts, plus the `other` case), `name, select: a|b|other` (select cases come from code, so they must match),
 * and `<tag>` for rich-text tags. Arguments inside plural/select cases are included. Throws on a syntax error.
 */
export function icuSignature(message) {
  const found = new Set();
  parseMessage(message, 0, false, found);
  return [...found].sort();
}

const countName = (entry) => /^(.+), (?:plural|selectordinal)$/.exec(entry)?.[1];

/**
 * True when a translation uses the same placeholders as English. One allowance: a count may be a plural in one
 * language and a plain `{count}` / `{count, number}` in the other (Chinese, Japanese, Korean, Thai, Vietnamese,
 * Indonesian and Malay have a single plural form, so their translators often drop the plural).
 */
export function samePlaceholders(english, translation) {
  const fold = (list, otherCounts) =>
    list
      .map((entry) => {
        const count = countName(entry);
        if (count) return `${count}, #`;
        const plain = /^(.+?)(?:, number)?$/.exec(entry)?.[1];
        return plain && otherCounts.has(plain) && (entry === plain || entry === `${plain}, number`) ? `${plain}, #` : entry;
      })
      .sort()
      .join("\n");
  const counts = (list) => new Set(list.map(countName).filter(Boolean));
  return fold(english, counts(translation)) === fold(translation, counts(english));
}

function parseMessage(src, start, nested, found) {
  let i = start;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "'") {
      // ICU quoting: '' is a quote; '{…}' (or a quoted }, #, |, <, >) is literal text; any other ' is itself.
      if (src[i + 1] === "'") i += 2;
      else if (/[{}#|<>]/.test(src[i + 1] ?? "")) {
        const close = src.indexOf("'", i + 1);
        i = close === -1 ? src.length : close + 1;
      } else i++;
      continue;
    }
    if (ch === "}" && nested) return i; // a top-level "}" is literal text (as in next-intl's parser)
    if (ch === "{") {
      i = parseArgument(src, i, found);
      continue;
    }
    if (ch === "<") {
      const tag = /^<\/?([A-Za-z][\w-]*)\s*\/?>/.exec(src.slice(i));
      if (tag) {
        found.add(`<${tag[1]}>`);
        i += tag[0].length;
        continue;
      }
    }
    i++;
  }
  if (nested) throw new Error("unclosed {");
  return i;
}

function readUntil(src, i, stops) {
  let text = "";
  while (i < src.length && !stops.includes(src[i])) text += src[i++];
  if (i >= src.length) throw new Error("unclosed {");
  return { text: text.trim(), i };
}

function parseArgument(src, open, found) {
  const name = readUntil(src, open + 1, [",", "}", "{"]);
  if (!name.text || src[name.i] === "{") throw new Error(`bad argument near "${src.slice(open, open + 20)}"`);
  if (src[name.i] === "}") {
    found.add(name.text);
    return name.i + 1;
  }
  const type = readUntil(src, name.i + 1, [",", "}", "{"]);
  if (src[type.i] === "{") throw new Error(`bad argument "${name.text}"`);
  if (src[type.i] === "}") {
    found.add(`${name.text}, ${type.text}`);
    return type.i + 1;
  }
  if (!PLURALISH.has(type.text) && type.text !== "select") {
    // A formatted argument with a style: `{at, date, short}`, `{n, number, ::percent}`.
    const style = readUntil(src, type.i + 1, ["}", "{"]);
    if (src[style.i] === "{") throw new Error(`bad argument "${name.text}"`);
    found.add(`${name.text}, ${type.text}, ${style.text}`);
    return style.i + 1;
  }
  // plural / selectordinal / select: `key {message} key {message} … }`
  const cases = [];
  let i = type.i + 1;
  for (;;) {
    while (/\s/.test(src[i] ?? "")) i++;
    if (i >= src.length) throw new Error("unclosed {");
    if (src[i] === "}") break;
    const key = readUntil(src, i, ["{", "}", " ", "\n", "\t"]);
    i = key.i;
    if (key.text.startsWith("offset:")) continue;
    while (/\s/.test(src[i] ?? "")) i++;
    if (src[i] !== "{") throw new Error(`case "${key.text}" of "${name.text}" has no message`);
    cases.push(key.text);
    i = parseMessage(src, i + 1, true, found) + 1;
  }
  if (!cases.includes("other")) throw new Error(`"${name.text}" has no "other" case`);
  found.add(type.text === "select" ? `${name.text}, select: ${[...cases].sort().join("|")}` : `${name.text}, ${type.text}`);
  return i + 1;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * Checks every locale folder under `dir` against `dir/en`. `available` defaults to the locales with a file for every
 * English namespace (what gen-locales writes to available.gen.ts). Returns `{ failures, reports }` (strings).
 */
export function checkCatalogues({ dir, available } = {}) {
  const messagesDir = resolve(dir ?? "messages");
  const offered = new Set(available ?? completeLocales(messagesDir));
  const failures = [];
  const reports = [];

  const english = {};
  for (const ns of namespacesIn(join(messagesDir, SOURCE_LOCALE))) {
    english[ns] = flatten(readJson(join(messagesDir, SOURCE_LOCALE, `${ns}.json`)));
    for (const [key, value] of Object.entries(english[ns])) {
      if (typeof value !== "string") failures.push(`en/${ns}.json ${key}: not a string`);
      else
        try {
          icuSignature(value);
        } catch (e) {
          failures.push(`en/${ns}.json ${key}: ${e.message}`);
        }
    }
  }

  for (const locale of localeFolders(messagesDir)) {
    const meta = readMeta(messagesDir, locale);
    if (meta.error) failures.push(meta.error);
    let missing = 0;
    const have = new Set(namespacesIn(join(messagesDir, locale)));
    for (const ns of have) {
      if (!english[ns]) {
        failures.push(`${locale}/${ns}.json: stray namespace (no messages/en/${ns}.json)`);
        continue;
      }
      let tree;
      try {
        tree = flatten(readJson(join(messagesDir, locale, `${ns}.json`)));
      } catch (e) {
        failures.push(`${locale}/${ns}.json: not valid JSON (${e.message})`);
        continue;
      }
      for (const [key, value] of Object.entries(tree)) {
        const where = `${locale}/${ns}.json ${key}`;
        const source = english[ns][key];
        if (source === undefined) {
          failures.push(`${where}: stray key (not in English)`);
          continue;
        }
        if (typeof value !== "string") {
          failures.push(`${where}: not a string`);
          continue;
        }
        if (value.trim() === "" && source.trim() !== "") {
          failures.push(`${where}: empty string`);
          continue;
        }
        let mine;
        try {
          mine = icuSignature(value);
        } catch (e) {
          failures.push(`${where}: ${e.message}`);
          continue;
        }
        let theirs;
        try {
          theirs = icuSignature(source);
        } catch {
          continue; // reported once against English above
        }
        if (!samePlaceholders(theirs, mine)) {
          failures.push(`${where}: placeholders differ from English\n      en: ${theirs.join("; ") || "(none)"}\n      ${locale}: ${mine.join("; ") || "(none)"}`);
        }
      }
      const gone = [];
      for (const key of Object.keys(english[ns])) {
        if (!(key in tree)) {
          missing++;
          gone.push(key);
          if (offered.has(locale)) failures.push(`${locale}/${ns}.json ${key}: missing (${locale} is offered in the language picker)`);
        }
      }
      const test = coveringTest(locale, ns);
      if (gone.length && test && !offered.has(locale)) failures.push(missingBlock(locale, ns, test, gone));
    }
    for (const ns of Object.keys(english)) {
      if (have.has(ns)) continue;
      missing += Object.keys(english[ns]).length;
      if (offered.has(locale)) failures.push(`${locale}/${ns}.json: missing namespace`);
      else if (coveringTest(locale, ns)) failures.push(missingBlock(locale, ns, coveringTest(locale, ns)));
    }
    if (missing && !offered.has(locale)) reports.push(`${locale}: ${missing} key(s) still in English (${have.size}/${Object.keys(english).length} namespaces)`);
  }
  return { failures, reports };
}

function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf("--dir");
  const dir = at >= 0 ? args[at + 1] : "messages";
  if (!existsSync(dir)) {
    console.error(`check-catalogues: no folder ${dir}`);
    process.exit(1);
  }
  const { failures, reports } = checkCatalogues({ dir });
  for (const r of reports) console.log(`report  ${r}`);
  if (failures.length) {
    console.error(`\n${failures.length} catalogue problem(s):\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  console.log("catalogues ok");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
