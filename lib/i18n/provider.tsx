"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { CORE_NAMESPACES, loadFailure, loadNamespace, namespaceSync, preloadNamespaces, subscribeCatalogue, type MessageTree } from "./catalogue";
import { DEFAULT_LOCALE, LOCALE_COOKIE, PSEUDO_LOCALES, htmlLang, localeDir, type Direction, type Locale, type Namespace } from "./config";
import { activeMessages, enMessages, setActiveMessages, type Messages } from "./messages";
import { loadingTranslator, makeTranslator, type T } from "./translator";
import { DEFAULT_LOCALE_CONTEXT, setLocaleContext } from "@/lib/locale-context";

/** Namespaces the server rendered with, so I18nSeedScripts can hand them to the browser before hydration. */
export type ServerScope = { used: Set<Namespace>; sent: Set<Namespace> };

/**
 * The route the provider is rendering and the one it last committed. They differ while a client navigation renders
 * (a transition, which keeps the old screen up while the new one suspends); nothing is committed until the first
 * screen is up (hydrated, or a test's first render with every namespace it suspended for).
 */
class NavState {
  private rendering: string | null = null;
  private committed: string | null | undefined = undefined;
  /** The provider is rendering this route. */
  render(path: string | null): void {
    this.rendering = path;
  }
  /** A commit happened: once nothing waits for a namespace, the screen being rendered is up. */
  commit(): void {
    if (!suspending.size) this.committed = this.rendering;
  }
  /** The first screen or the next route is still coming up (suspending is right: nothing on screen to hide). */
  arriving(): boolean {
    return this.committed === undefined || this.rendering !== this.committed;
  }
}

type I18nValue = { locale: Locale; messages: Messages; dir: Direction; timeZone?: string; scope?: ServerScope; nav?: NavState };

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
  const [nav] = useState(() => new NavState());
  const pathname = usePathname();
  nav.render(pathname);
  useEffect(() => nav.commit(), [nav, pathname]);
  const value = useMemo(() => ({ locale, messages: catalogue, dir: localeDir(locale), timeZone, scope, nav }), [locale, catalogue, timeZone, scope, nav]);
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
  const { locale, messages, timeZone, scope, nav } = useContext(I18nContext);
  // The provider's catalogue, else the shared cache (the core, server seeds, earlier loads).
  const read = () => (messages[namespace] as MessageTree | undefined) ?? namespaceSync(locale, namespace);
  const tree = useSyncExternalStore(subscribeCatalogue, read, read);
  // The first screen (or the next one) is up once every component that suspended for a namespace has rendered.
  useEffect(() => nav?.commit());
  if (tree) suspending.delete(namespace);
  else {
    // Not loaded. While the first screen renders, or a client navigation renders the next one (a transition: the
    // old screen stays up), suspend until it loads. Throwing the import's promise rather than `use()` makes React
    // re-render the component from scratch once it settles (`use()` would replay it with a different hook sequence).
    // Once a screen is up, a component that mounts later (a dialog, rows that just arrived) must not suspend: that
    // would hide the nearest Suspense boundary — the trigger, the focused field, the open palette — mid-interaction.
    // It renders empty strings instead and re-renders when the catalogue arrives (useSyncExternalStore above).
    if (!nav || nav.arriving()) suspendOn(locale, namespace);
    const failure = loadFailure(locale, namespace);
    if (failure) throw failure;
    loadNamespace(locale, namespace).catch(() => {});
  }
  if (tree && scope && typeof window === "undefined" && !(CORE_NAMESPACES as readonly string[]).includes(namespace)) scope.used.add(namespace);
  // Non-React code (lib/api/setup/copy.ts…) reads the active catalogue: keep namespaces loaded since in it. Browser
  // only: on the server that catalogue is shared by every request, and non-React code reads the cache there anyway.
  if (tree && scope && typeof window !== "undefined" && activeMessages()[namespace] !== tree) setActiveMessages({ ...activeMessages(), [namespace]: tree } as Messages);
  const own = useMemo(() => (tree ? ({ [namespace]: tree } as unknown as Messages) : null), [namespace, tree]);
  return useMemo(() => (own ? makeTranslator(namespace, locale, own, timeZone) : loadingTranslator(namespace, locale)), [namespace, locale, own, timeZone]);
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

/** Namespaces a component suspended for and hasn't rendered with yet: while any is, the screen is still coming up. */
const suspending = new Set<Namespace>();

/** Suspends the calling component until the namespace loads (the nearest Suspense boundary shows meanwhile). */
function suspendOn(locale: Locale, namespace: Namespace): never {
  const failure = loadFailure(locale, namespace);
  if (failure) {
    suspending.delete(namespace);
    throw failure;
  }
  suspending.add(namespace);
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
