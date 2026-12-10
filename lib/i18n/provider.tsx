"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { CORE_NAMESPACES, loadFailure, loadNamespace, namespaceSync, preloadNamespaces, type MessageTree } from "./catalogue";
import { DEFAULT_LOCALE, LOCALE_COOKIE, PSEUDO_LOCALES, htmlLang, localeDir, type Direction, type Locale, type Namespace } from "./config";
import { activeMessages, enMessages, setActiveMessages, type Messages } from "./messages";
import { makeTranslator, type T } from "./translator";
import { DEFAULT_LOCALE_CONTEXT, setLocaleContext } from "@/lib/locale-context";

/** Namespaces the server rendered with, so I18nSeedScripts can hand them to the browser before hydration. */
export type ServerScope = { used: Set<Namespace>; sent: Set<Namespace> };

type I18nValue = { locale: Locale; messages: Messages; dir: Direction; timeZone?: string; scope?: ServerScope };

/** No namespaces given: a translated locale then loads even its core namespaces. */
const NONE = {} as Messages;

const I18nContext = createContext<I18nValue>({ locale: DEFAULT_LOCALE, messages: enMessages, dir: "ltr" });

/**
 * Provides the UI locale and its catalogue to client components. Rendered by app/providers.tsx with the
 * locale the server resolved (cookie → user preference → Accept-Language → English). Without a provider
 * (unit tests) everything reads English, left-to-right.
 *
 * `messages` holds namespaces already merged for the locale (the layout passes the core ones; English needs none).
 * Any other namespace loads on first use (see useT). While the server renders, the provider writes each namespace a
 * screen used into the page as an inline script ahead of its markup (I18nSeedScripts, rendered by app/providers.tsx),
 * so the browser hydrates without loading or suspending; client navigations load what the next screen needs first.
 */
export function I18nProvider({
  locale,
  messages,
  timeZone,
  formatLocale,
  children,
}: {
  locale: Locale;
  messages?: Messages;
  timeZone?: string;
  /** BCP 47 tag for numbers and dates; defaults to the UI locale. */
  formatLocale?: string;
  children: ReactNode;
}) {
  // Keep the module-level locale context (read by lib/format.ts and the request layer) in step.
  // Done during render so the very first formatted value uses it.
  const catalogue = messages ?? (locale === DEFAULT_LOCALE || locale === "ar-XB" ? enMessages : NONE);
  setActiveMessages(catalogue);
  // English (and its pseudo-locales) keep the workspace's format locale; a translated UI formats dates and
  // numbers in its own language ("2 de diciembre", "1.234,56") unless a format locale is given.
  const format = formatLocale ?? (locale === DEFAULT_LOCALE || PSEUDO_LOCALES.includes(locale) ? DEFAULT_LOCALE_CONTEXT.formatLocale : htmlLang(locale));
  setLocaleContext({ uiLocale: locale, formatLocale: format, ...(timeZone ? { timeZone } : {}) });
  const [scope] = useState<ServerScope>(() => ({ used: new Set(), sent: new Set() }));
  const value = useMemo(() => ({ locale, messages: catalogue, dir: localeDir(locale), timeZone, scope }), [locale, catalogue, timeZone, scope]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * Translator for one namespace. Keys are type-checked against `messages/en/<namespace>.json`.
 *
 *   const t = useT("shipments");
 *   t("list.title");                       // "Shipments"
 *   t("list.count", { count: 3 });          // ICU plurals
 *   t.rich("help", { b: (c) => <b>{c}</b> });
 */
export function useT<N extends Namespace>(namespace: N): T<N> {
  const { locale, messages, timeZone, scope } = useContext(I18nContext);
  // The provider's catalogue, else the shared cache (the core, server seeds, earlier loads), else load and suspend.
  // Suspends by throwing the import's promise rather than `use()`: React then re-renders the component from scratch
  // once it settles, where `use()` would replay it with a different hook sequence ("Update hook called on initial
  // render"), and calling `use()` on every render changes how already-loaded screens commit.
  const tree = (messages[namespace] as MessageTree | undefined) ?? namespaceSync(locale, namespace) ?? suspendOn(locale, namespace);
  if (scope && typeof window === "undefined" && !(CORE_NAMESPACES as readonly string[]).includes(namespace)) scope.used.add(namespace);
  // Non-React code (lib/api/setup/copy.ts…) reads the active catalogue: keep namespaces loaded since in it. Browser
  // only: on the server that catalogue is shared by every request, and non-React code reads the cache there anyway.
  if (scope && typeof window !== "undefined" && activeMessages()[namespace] !== tree) setActiveMessages({ ...activeMessages(), [namespace]: tree } as Messages);
  const own = useMemo(() => ({ [namespace]: tree }) as unknown as Messages, [namespace, tree]);
  return useMemo(() => makeTranslator(namespace, locale, own, timeZone), [namespace, locale, own, timeZone]);
}

/**
 * Starts loading `namespaces` together, without suspending, so the components below that use them don't load them
 * one suspension after another on a client navigation. Call it at the top of a screen (before its own useT) with
 * the namespaces it and its children use. Does nothing on the server, which reads catalogues synchronously.
 */
export function usePreloadNamespaces(namespaces: readonly Namespace[]): void {
  const { locale } = useContext(I18nContext);
  if (typeof window !== "undefined") void preloadNamespaces(locale, namespaces);
}

/** usePreloadNamespaces for server layouts and pages: render it ahead of the components that use the namespaces. */
export function PreloadNamespaces({ namespaces }: { namespaces: readonly Namespace[] }) {
  usePreloadNamespaces(namespaces);
  return null;
}

/** Suspends the calling component until the namespace loads (the nearest Suspense boundary shows meanwhile). */
function suspendOn(locale: Locale, namespace: Namespace): never {
  const failure = loadFailure(locale, namespace);
  if (failure) throw failure;
  // The promise is thrown as is: React retries when it settles (a rejection is recorded above, not unhandled).
  const promise = loadNamespace(locale, namespace);
  promise.catch(() => {});
  throw promise;
}

/** The provider's locale and server-render scope (for I18nSeedScripts). */
export function useI18nScope(): { locale: Locale; scope?: ServerScope } {
  const { locale, scope } = useContext(I18nContext);
  return { locale, scope };
}

/** The current UI locale ("en", "ar", "en-XA"…). */
export function useLocale(): Locale {
  return useContext(I18nContext).locale;
}

/** "ltr" or "rtl" for the current locale (use for direction-aware icons and drag directions). */
export function useDir(): Direction {
  return useContext(I18nContext).dir;
}

/**
 * Switches the UI language: writes the locale cookie and re-renders server components so <html lang dir>
 * and catalogues follow. Callers that persist preferences (Settings › Profile) also PATCH /me.
 */
export function useSetLocale(): (locale: Locale) => void {
  const router = useRouter();
  return useCallback(
    (locale: Locale) => {
      document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(locale)}; path=/; max-age=31536000; SameSite=Lax`;
      document.documentElement.lang = htmlLang(locale);
      document.documentElement.dir = localeDir(locale);
      router.refresh();
    },
    [router],
  );
}
