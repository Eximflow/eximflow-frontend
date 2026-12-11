/**
 * Locales and namespaces (plan §2 i18n, §7 global). English is the source catalogue; every other locale
 * falls back to English key by key. `en-XA` is a generated pseudo-locale (accented + 30% longer) to catch
 * hard-coded strings and truncation; `ar-XB` renders English right-to-left to test mirroring.
 */
import { AVAILABLE_LOCALES, TRANSLATION_META } from "./available.gen";

export const NAMESPACES = [
  "common",
  "shell",
  "auth",
  "ui",
  "patterns",
  "onboarding",
  "settings",
  "data",
  "home",
  "tasks",
  "inbox",
  "parties",
  "products",
  "purchasing",
  "sales",
  "shipments",
  "shipment-ops",
  "documents",
  "print",
  "customs",
  "lc",
  "money",
  "proceeds",
  "reports",
  "risk",
  "portals",
  "ai",
  "purser",
  "api-keys", // SET-19 (#165)
  "webhooks", // SET-20 (#167)
  "purchasing-settings", // SET-01 Purchasing (#168)
  "entities",
  "realised-fx", // FX-01 realised gain/loss (#169)
  "gov-files", // BM-180 government files (#162)
  "ops", // OPS-01/OPS-02 platform console (#263)
] as const;
export type Namespace = (typeof NAMESPACES)[number];

export const LOCALES = [
  "en",
  "es",
  "fr",
  "de",
  "it",
  "pt-BR",
  "tr",
  "ar",
  "he",
  "hi",
  "zh-Hans",
  "zh-Hant",
  "ja",
  "ko",
  "vi",
  "th",
  "id",
  "ms",
  "en-XA",
  "ar-XB",
] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "ef_locale";
export const PSEUDO_LOCALES: readonly Locale[] = ["en-XA", "ar-XB"];

/**
 * What the language picker offers: English, then every complete locale (a file for each English namespace, per
 * the generated `available.gen.ts`), in `LOCALES` order. An incomplete locale isn't offered but still works when the
 * `ef_locale` cookie names it (English fills each missing key).
 */
export const PICKER_LOCALES: readonly Locale[] = LOCALES.filter((l) => l === DEFAULT_LOCALE || AVAILABLE_LOCALES.includes(l));

/** True when the picker offers this locale: English or a complete locale. */
export function isOffered(locale: Locale): boolean {
  return PICKER_LOCALES.includes(locale);
}

/**
 * True for a locale someone can be on (cookie, Accept-Language, /me) that the picker doesn't offer yet: some of its
 * text is still English. The picker shows it as the current value, marked in progress, without listing it.
 */
export function isInProgress(locale: Locale): boolean {
  return !isOffered(locale) && !PSEUDO_LOCALES.includes(locale);
}

/** True when a locale's catalogue was machine-translated (`messages/<locale>/_meta.json`): shown to people as such. */
export function isMachineTranslated(locale: Locale): boolean {
  return TRANSLATION_META[locale]?.source === "machine";
}

const RTL_LANGS = new Set(["ar", "he", "fa", "ur"]);

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/** Chinese regions that write Traditional characters (Hong Kong, Taiwan, Macau). */
const HANT_REGIONS = new Set(["hk", "tw", "mo"]);

/**
 * Locales whose language subtag alone doesn't name our locale: Chinese splits by script (Traditional for Hong Kong,
 * Taiwan and Macau or an explicit `Hant`, Simplified otherwise), every Portuguese reads Brazilian Portuguese, and
 * `in` is the old ISO code for Indonesian. Also migrates the retired values `zh` and `pt` (`ef_locale` cookies and
 * /me language set before this list changed).
 */
function aliasLocale(parts: string[]): Locale | null {
  const [lang, ...rest] = parts;
  switch (lang) {
    case "zh":
      if (rest.includes("hans")) return "zh-Hans"; // the script subtag wins over the region (zh-Hans-HK)
      return rest.includes("hant") || rest.some((p) => HANT_REGIONS.has(p)) ? "zh-Hant" : "zh-Hans";
    case "pt":
      return "pt-BR";
    case "in":
      return "id";
    default:
      return null;
  }
}

/** Best supported locale for a requested tag: exact match, then language ("es-MX" → "es"), else English. */
export function matchLocale(requested: string | null | undefined): Locale {
  if (!requested) return DEFAULT_LOCALE;
  const tag = requested.trim();
  if (isLocale(tag)) return tag;
  const lower = tag.toLowerCase();
  const exact = LOCALES.find((l) => l.toLowerCase() === lower);
  if (exact) return exact;
  const parts = lower.split(/[-_]/);
  return aliasLocale(parts) ?? LOCALES.find((l) => l === parts[0]) ?? DEFAULT_LOCALE;
}

/** Values earlier builds wrote to `ef_locale` and /me, and the locale each now means. */
const RETIRED_LOCALES: Record<string, Locale> = { zh: "zh-Hans", pt: "pt-BR" };

/**
 * The locale an `ef_locale` cookie names: a current locale as-is, a retired one migrated (`zh` → `zh-Hans`,
 * `pt` → `pt-BR`), anything else null (then Accept-Language decides).
 */
export function cookieLocale(value: string | null | undefined): Locale | null {
  if (!value) return null;
  if (isLocale(value)) return value;
  return Object.hasOwn(RETIRED_LOCALES, value) ? RETIRED_LOCALES[value] : null;
}

/** Parses an Accept-Language header and returns the best supported locale. */
export function matchAcceptLanguage(header: string | null | undefined): Locale {
  if (!header) return DEFAULT_LOCALE;
  const ranked = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.find((p) => p.trim().startsWith("q="));
      return { tag: tag.trim(), q: q ? Number(q.trim().slice(2)) || 0 : 1 };
    })
    .filter((x) => x.tag && x.tag !== "*")
    .sort((a, b) => b.q - a.q);
  for (const { tag } of ranked) {
    const m = matchLocale(tag);
    if (m !== DEFAULT_LOCALE || tag.toLowerCase().startsWith("en")) return m;
  }
  return DEFAULT_LOCALE;
}

export type Direction = "ltr" | "rtl";

export function localeDir(locale: string): Direction {
  if (locale === "ar-XB") return "rtl";
  return RTL_LANGS.has(locale.split("-")[0].toLowerCase()) ? "rtl" : "ltr";
}

/** The BCP 47 tag to put in <html lang> (pseudo-locales report their base language). */
export function htmlLang(locale: Locale): string {
  if (locale === "en-XA") return "en";
  if (locale === "ar-XB") return "ar";
  return locale;
}

/** Script family that needs a Noto fallback face (loaded only for these locales). */
export type ScriptFont = "arabic" | "hebrew" | "devanagari" | "sc" | "tc" | "jp" | "kr" | "thai";
export function scriptFont(locale: string): ScriptFont | null {
  const lang = locale.split("-")[0];
  if (locale === "ar-XB") return null; // English glyphs
  switch (lang) {
    case "ar":
    case "fa":
    case "ur":
      return "arabic";
    case "he":
      return "hebrew";
    case "hi":
    case "mr":
    case "ne":
      return "devanagari";
    case "zh":
      return matchLocale(locale) === "zh-Hant" ? "tc" : "sc";
    case "ja":
      return "jp";
    case "ko":
      return "kr";
    case "th":
      return "thai";
    default:
      return null;
  }
}

/** Native names for the language picker. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
  "pt-BR": "Português (Brasil)",
  tr: "Türkçe",
  ar: "العربية",
  he: "עברית",
  hi: "हिन्दी",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
  ja: "日本語",
  ko: "한국어",
  vi: "Tiếng Việt",
  th: "ไทย",
  id: "Bahasa Indonesia",
  ms: "Bahasa Melayu",
  "en-XA": "Pseudo (accented)",
  "ar-XB": "Pseudo (right-to-left)",
};
