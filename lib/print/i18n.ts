/**
 * Documents print in the buyer's language, independent of the viewer's UI language. This module gives a document
 * everything it needs in that language: the `print` catalogue (ICU through next-intl's `createTranslator`, English
 * filling any gap), direction, number/date locale, country names, exact amounts and amounts in words.
 */
import { createTranslator } from "next-intl";
import ar from "@/messages/ar/print.json";
import de from "@/messages/de/print.json";
import en from "@/messages/en/print.json";
import es from "@/messages/es/print.json";
import fr from "@/messages/fr/print.json";
import pt from "@/messages/pt-BR/print.json";
import zh from "@/messages/zh-Hans/print.json";
import { formatDecimal, minorUnits } from "./decimal";
import type { Quantity } from "./types";
import { amountInWords, type DocLang } from "./words";

export type { DocLang };

export const DOC_LANGS: DocLang[] = ["en", "es", "fr", "de", "ar", "pt", "zh"];

export function isDocLang(v: unknown): v is DocLang {
  return typeof v === "string" && (DOC_LANGS as string[]).includes(v);
}

/** Each language's own name, for the language picker (shown in that language). */
export const LANG_NATIVE: Record<DocLang, string> = {
  en: "English",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  ar: "العربية",
  pt: "Português",
  zh: "中文",
};

/** Locale for numbers and dates on the document. Arabic documents keep Western digits (Gulf trade practice). */
export const DOC_LOCALE: Record<DocLang, string> = {
  en: "en-GB",
  es: "es-ES",
  fr: "fr-FR",
  de: "de-DE",
  ar: "ar-AE-u-nu-latn",
  pt: "pt-BR",
  zh: "zh-CN",
};

type Messages = Record<string, unknown>;
const CATALOGUES: Record<DocLang, Messages> = { en, es, fr, de, ar, pt, zh };

function isObject(v: unknown): v is Messages {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** English underneath, the language on top: a missing translation prints in English rather than as a key. */
export function mergeMessages(base: Messages, over: Messages): Messages {
  const out: Messages = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObject(v) && isObject(base[k]) ? mergeMessages(base[k] as Messages, v) : v;
  return out;
}

const merged = new Map<DocLang, Messages>();
function messagesFor(lang: DocLang): Messages {
  let m = merged.get(lang);
  if (!m) {
    m = lang === "en" ? CATALOGUES.en : mergeMessages(CATALOGUES.en, CATALOGUES[lang]);
    merged.set(lang, m);
  }
  return m;
}

export type Values = Record<string, string | number>;
type LooseTranslator = ((key: string, values?: Values) => string) & { has: (key: string) => boolean };

export interface DocContext {
  lang: DocLang;
  dir: "ltr" | "rtl";
  locale: string;
  /** Translate a key of the `print` catalogue (e.g. "doc.label.buyer"). Unknown keys print the last segment. */
  t: (key: string, values?: Values) => string;
  /** True when the catalogue has the key (to print free text otherwise). */
  has: (key: string) => boolean;
  country: (code: string) => string;
  date: (iso: string, style?: "short" | "long") => string;
  /** Exact amount with the currency's minor units, no symbol (the code prints beside it). */
  amount: (value: string, currency: string, opts?: { parens?: boolean }) => string;
  /** A plain decimal with fixed places (weights, volumes, rates). */
  num: (value: string, digits: number) => string;
  /** A weight in kg: two decimals, three only when the gram digit is set ("760.00", "612.125"). */
  kg: (value: string) => string;
  /** Quantity with unit: "18.400 MT". Digits follow the value string. */
  qty: (q: Quantity, digits?: number) => string;
  words: (value: string, currency: string, system?: "international" | "indian") => string;
}

const regionNames = new Map<string, Intl.DisplayNames>();

export function docContext(lang: DocLang): DocContext {
  const locale = DOC_LOCALE[lang];
  const translator = createTranslator({
    locale: lang,
    messages: messagesFor(lang),
    onError: () => {},
    getMessageFallback: ({ key }) => key.split(".").pop() ?? key,
  }) as unknown as LooseTranslator;
  const t = (key: string, values?: Values) => translator(key, values);
  const has = (key: string) => translator.has(key);
  const country = (code: string) => {
    let dn = regionNames.get(lang);
    if (!dn) {
      dn = new Intl.DisplayNames([lang], { type: "region" });
      regionNames.set(lang, dn);
    }
    try {
      return dn.of(code.toUpperCase()) ?? code;
    } catch {
      return code;
    }
  };
  const date = (iso: string, style: "short" | "long" = "short") => {
    if (!iso) return "";
    const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat(locale, style === "long" ? { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" } : { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(d);
  };
  const amount = (value: string, currency: string, opts?: { parens?: boolean }) => formatDecimal(value, minorUnits(currency), locale, opts);
  const num = (value: string, digits: number) => formatDecimal(value, digits, locale);
  const kg = (value: string) => {
    const frac = value.split(".")[1] ?? "";
    return formatDecimal(value, frac.length >= 3 && frac.slice(2).replace(/0+$/, "") !== "" ? Math.min(frac.replace(/0+$/, "").length, 3) : 2, locale);
  };
  const qty = (q: Quantity, digits?: number) => {
    const places = digits ?? (q.value.split(".")[1]?.length ?? 0);
    return `${formatDecimal(q.value, places, locale)} ${q.unit}`;
  };
  const words = (value: string, currency: string, system?: "international" | "indian") => amountInWords(value, currency, lang, { system });
  return { lang, dir: lang === "ar" ? "rtl" : "ltr", locale, t, has, country, date, amount, num, kg, qty, words };
}

/** Every key path in a catalogue ("doc.label.buyer"), for completeness tests. */
export function keyPaths(m: Messages, prefix = ""): string[] {
  return Object.entries(m).flatMap(([k, v]) => (isObject(v) ? keyPaths(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
}

export const PRINT_CATALOGUES = CATALOGUES;
