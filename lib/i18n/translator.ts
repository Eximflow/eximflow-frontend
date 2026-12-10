import { createTranslator, type _Translator as Translator } from "next-intl";
import { DEFAULT_LOCALE, type Locale, type Namespace } from "./config";
import { englishSync } from "./catalogue";
import type { Messages } from "./messages";
import { getLocaleContext } from "@/lib/locale-context";

/** A translator bound to one namespace: `t("actions.save")`, `t("count.items", { count })`, `t.rich(…)`. */
export type T<N extends Namespace> = Translator<Messages, N>;

/** Last segment of the key, humanised — what users see if a key is missing in every catalogue. */
function humanise(key: string): string {
  const last = key.split(".").pop() ?? key;
  const spaced = last.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

/**
 * Locale ICU formats `#` and `{n, number}` with. Arabic keeps Western digits, like lib/format.ts (the workspace's
 * format locale) and Arabic documents (Gulf trade practice), so counts and amounts read the same on one screen.
 */
function icuLocale(locale: Locale): string {
  if (locale === "en-XA") return "en";
  if (locale === "ar" || locale === "ar-XB") return "ar-u-nu-latn";
  return locale;
}

const warned = new Set<string>();

/**
 * Builds a translator. A missing key falls back to English, then to a humanised key, and warns once in
 * development (it never throws, so a missing string can't take a screen down).
 */
export function makeTranslator<N extends Namespace>(namespace: N, locale: Locale = DEFAULT_LOCALE, messages?: Messages, timeZone?: string): T<N> {
  // English for this namespace: the fallback for keys a locale lacks (or can't format), and the default catalogue.
  const englishTree = englishSync(namespace);
  const own = messages ?? ({ [namespace]: englishTree ?? {} } as unknown as Messages);
  const english =
    locale === DEFAULT_LOCALE || !messages || !englishTree
      ? null
      : createTranslator({ locale: "en", messages: { [namespace]: englishTree } as unknown as Messages, namespace });
  return createTranslator({
    locale: icuLocale(locale),
    messages: own,
    namespace,
    timeZone: timeZone ?? getLocaleContext().timeZone,
    onError(error) {
      if (process.env.NODE_ENV !== "production" && !warned.has(error.message)) {
        warned.add(error.message);
        console.warn(`[i18n] ${error.message}`);
      }
    },
    getMessageFallback({ key, namespace: ns }) {
      if (english) {
        try {
          const plain = english as unknown as { has: (k: string) => boolean; (k: string): string };
          if (plain.has(key)) return plain(key);
        } catch {
          /* fall through */
        }
      }
      return humanise(ns ? `${ns}.${key}` : key);
    },
  }) as T<N>;
}
