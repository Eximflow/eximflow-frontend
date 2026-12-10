import { createTranslator, type _Translator as Translator } from "next-intl";
import { DEFAULT_LOCALE, type Locale, type Namespace } from "./config";
import { englishSync, loadNamespace, namespaceSync, type MessageTree } from "./catalogue";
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
 *
 * The namespace comes from `messages`, else from the catalogue cache (always complete on the server). Outside React
 * in the browser (lib/api/setup/copy.ts, stream toasts…) it may not be loaded yet: the translator then starts loading
 * it in the background, warns once in development, and answers in English (or humanised keys) until it arrives —
 * every later call uses the loaded catalogue, so callers that cache the translator need do nothing.
 */
export function makeTranslator<N extends Namespace>(namespace: N, locale: Locale = DEFAULT_LOCALE, messages?: Messages, timeZone?: string): T<N> {
  const tree = (messages?.[namespace] as MessageTree | undefined) ?? namespaceSync(locale, namespace);
  if (tree) return build(namespace, locale, tree, timeZone);
  startLoading(locale, namespace);
  let loaded: T<N> | null = null;
  let interim: T<N> | null = null;
  const current = (): T<N> => {
    if (loaded) return loaded;
    const now = namespaceSync(locale, namespace);
    if (now) return (loaded = build(namespace, locale, now, timeZone));
    return (interim ??= build(namespace, locale, englishSync(namespace) ?? {}, timeZone));
  };
  type Any = (...args: unknown[]) => unknown;
  const deferred = ((...args: unknown[]) => (current() as unknown as Any)(...args)) as unknown as Record<string, Any>;
  for (const method of ["rich", "markup", "raw", "has"]) deferred[method] = (...args: unknown[]) => (current() as unknown as Record<string, Any>)[method](...args);
  return deferred as unknown as T<N>;
}

const requested = new Set<string>();

/** Loads a namespace a non-React caller asked for before any screen did (once per locale and namespace). */
function startLoading(locale: Locale, namespace: Namespace): void {
  const key = `${locale}/${namespace}`;
  if (requested.has(key)) return;
  requested.add(key);
  if (process.env.NODE_ENV !== "production") {
    console.warn(`[i18n] "${namespace}" was read outside React before it loaded; loading it now (render useT("${namespace}") or preloadNamespaces first)`);
  }
  loadNamespace(locale, namespace).catch(() => requested.delete(key));
}

function build<N extends Namespace>(namespace: N, locale: Locale, tree: MessageTree, timeZone?: string): T<N> {
  // English for this namespace: the fallback for keys a locale lacks (or can't format).
  const englishTree = englishSync(namespace);
  const english =
    locale === DEFAULT_LOCALE || !englishTree || englishTree === tree
      ? null
      : createTranslator({ locale: "en", messages: { [namespace]: englishTree } as unknown as Messages, namespace });
  return createTranslator({
    locale: icuLocale(locale),
    messages: { [namespace]: tree } as unknown as Messages,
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

const placeholders = new Map<string, unknown>();

/**
 * What a component shows for a namespace still loading after the screen is up (a dialog that just opened, rows that
 * just arrived): empty strings, no warnings. It re-renders with the catalogue a moment later. Meanwhile `has` is false
 * (callers with an English fallback use it), and text taken from it outside render — a toast fired in that window —
 * stays empty, since nothing re-renders it.
 */
export function loadingTranslator<N extends Namespace>(namespace: N, locale: Locale): T<N> {
  const key = `${locale}/${namespace}`;
  let t = placeholders.get(key) as T<N> | undefined;
  if (!t) {
    t = createTranslator({
      locale: icuLocale(locale),
      messages: { [namespace]: {} } as unknown as Messages,
      namespace,
      onError() {},
      getMessageFallback: () => "",
    }) as T<N>;
    placeholders.set(key, t);
  }
  return t;
}
