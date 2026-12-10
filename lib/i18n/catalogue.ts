/**
 * Message catalogues, one namespace at a time (#133). The browser ships the core namespaces (below) with the app and
 * imports every other `messages/<locale>/<namespace>.json` on demand (lib/i18n/loaders.gen.ts), so a page carries
 * only the strings it uses. The server and unit tests read every file synchronously instead.
 *
 * A locale's namespace is its file merged over English, key by key; a missing file is English. `en-XA` is English
 * pseudo-localised per namespace; `ar-XB` (and locales with no catalogue folder) render English.
 */
import auth from "@/messages/en/auth.json";
import common from "@/messages/en/common.json";
import patterns from "@/messages/en/patterns.json";
import shell from "@/messages/en/shell.json";
import ui from "@/messages/en/ui.json";
import { DEFAULT_LOCALE, NAMESPACES, type Locale, type Namespace } from "./config";
import { LOADERS } from "./loaders.gen";
import { pseudoMessages } from "./pseudo";

export type MessageTree = { [key: string]: string | MessageTree };

/** Always loaded with the layout: the shell, primitives, patterns, sign-in and shared wording. */
export const CORE_NAMESPACES = ["common", "shell", "ui", "patterns", "auth"] as const satisfies readonly Namespace[];

/** Deep-merges `over` onto `base` (strings in `over` win; missing keys keep English). */
export function mergeMessages<T extends MessageTree>(base: T, over: MessageTree | undefined): T {
  if (!over) return base;
  const out: MessageTree = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = base[k];
    if (typeof v === "string") out[k] = v;
    else if (b && typeof b === "object") out[k] = mergeMessages(b, v);
    else out[k] = v;
  }
  return out as T;
}

/**
 * The file for `locale`/`ns`, read synchronously: on the Node server and in unit tests only. `undefined` when this
 * runtime can't read synchronously (the browser: the branch is compiled out of client bundles) or the read fails
 * (callers then import it), `null` when the locale has no such file.
 */
function readSync(locale: string, ns: string): MessageTree | null | undefined {
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NODE_ENV === "test") {
    if (!LOADERS[locale]?.[ns]) return null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(`../../messages/${locale}/${ns}.json`) as MessageTree & { default?: MessageTree };
      return (mod.default && typeof mod.default === "object" ? mod.default : mod) as MessageTree;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * English, by namespace: the core namespaces from the bundle plus every namespace loaded so far. Complete on the
 * server and in unit tests (filled below).
 */
export const english: Partial<Record<Namespace, MessageTree>> = { common, shell, ui, patterns, auth };

if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NODE_ENV === "test") {
  for (const ns of NAMESPACES) english[ns] ??= readSync(DEFAULT_LOCALE, ns) ?? undefined;
}

/** English for one namespace, if it is available without loading. */
export function englishSync(ns: Namespace): MessageTree | undefined {
  return english[ns];
}

/** The catalogue folder that overlays English for a UI locale, or null when the locale renders English. */
function overlayLocale(locale: Locale): string | null {
  if (locale === DEFAULT_LOCALE || locale === "en-XA" || locale === "ar-XB") return null;
  return LOADERS[locale] ? locale : null;
}

/** Locale files read so far, by `locale/ns`; null = no such file. */
const overlays = new Map<string, MessageTree | null>();
/** Merged namespaces, by `locale/ns`. */
const merged = new Map<string, MessageTree>();
const pending = new Map<string, Promise<MessageTree>>();
/** Imports that failed (a chunk that didn't download), by `locale/ns`: useT throws them to the error boundary. */
const failures = new Map<string, unknown>();

/** Why loading `locale`/`ns` failed, if it did. */
export function loadFailure(locale: Locale, ns: Namespace): unknown {
  return failures.get(`${locale}/${ns}`);
}

type Seed = { locale: string; namespaces: Record<string, MessageTree> };
declare global {
  // Pushed by inline scripts the server writes into the page (I18nProvider) before the markup that uses them.
  var __efI18n: Seed[] | undefined;
}

/** Takes namespaces the server rendered with (inline seed scripts) into the cache. */
function drainSeeds(): void {
  const queue = typeof globalThis.__efI18n === "undefined" ? undefined : globalThis.__efI18n;
  if (!queue?.length) return;
  for (const seed of queue.splice(0)) {
    for (const [ns, tree] of Object.entries(seed.namespaces)) seedNamespace(seed.locale as Locale, ns as Namespace, tree);
  }
}

/** Registers a namespace already merged for `locale` (from the server). */
export function seedNamespace(locale: Locale, ns: Namespace, tree: MessageTree): void {
  merged.set(`${locale}/${ns}`, tree);
  if (locale === DEFAULT_LOCALE || locale === "ar-XB") english[ns] ??= tree;
}

/** One namespace in one locale, merged over English, if it is available without loading. */
export function namespaceSync(locale: Locale, ns: Namespace): MessageTree | undefined {
  const key = `${locale}/${ns}`;
  let hit = merged.get(key);
  if (hit) return hit;
  drainSeeds();
  hit = merged.get(key);
  if (hit) return hit;
  const en = english[ns];
  if (!en) return undefined;
  const folder = overlayLocale(locale);
  let tree: MessageTree;
  if (locale === "en-XA") tree = pseudoMessages(en);
  else if (!folder) tree = en;
  else {
    const fileKey = `${folder}/${ns}`;
    if (!overlays.has(fileKey)) {
      const read = LOADERS[folder]?.[ns] ? readSync(folder, ns) : null;
      if (read === undefined) return undefined;
      overlays.set(fileKey, read);
    }
    tree = mergeMessages(en, overlays.get(fileKey) ?? undefined);
  }
  merged.set(key, tree);
  return tree;
}

async function importFile(locale: string, ns: string): Promise<MessageTree | null> {
  const load = LOADERS[locale]?.[ns];
  if (!load) return null;
  const mod = (await load()) as { default: MessageTree };
  return mod.default;
}

const listeners = new Set<() => void>();
/** Called after any namespace finishes loading (or fails): useT re-renders the components still waiting for it. */
export function subscribeCatalogue(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function notify(): void {
  for (const listener of [...listeners]) listener();
}

/**
 * One namespace in one locale, merged over English: from the cache, or imported (English and the locale's file in
 * parallel). The same promise is returned until it settles, so `use()` can suspend on it. A missing locale file
 * renders English.
 */
export function loadNamespace(locale: Locale, ns: Namespace): Promise<MessageTree> {
  const now = namespaceSync(locale, ns);
  if (now) return Promise.resolve(now);
  const key = `${locale}/${ns}`;
  let promise = pending.get(key);
  if (!promise) {
    const folder = overlayLocale(locale);
    promise = Promise.all([
      english[ns] ?? importFile(DEFAULT_LOCALE, ns),
      folder && !overlays.has(`${folder}/${ns}`) ? importFile(folder, ns).catch(() => null) : undefined,
    ])
      .then(([en, over]) => {
        english[ns] ??= en ?? {};
        if (folder && over !== undefined) overlays.set(`${folder}/${ns}`, over);
        const tree = namespaceSync(locale, ns) ?? english[ns] ?? {};
        notify();
        return tree;
      })
      .catch((error: unknown) => {
        failures.set(key, error);
        notify();
        throw error;
      })
      .finally(() => pending.delete(key));
    pending.set(key, promise);
  }
  return promise;
}

/**
 * Starts loading every namespace in `namespaces` that isn't available yet, all at once, without suspending; resolves
 * when they have all settled (a failed download is recorded for useT to report, not thrown here). Screens with a
 * known namespace set call it (through <PreloadNamespaces>) ahead of the components that use them, so a client
 * navigation loads sibling namespaces in parallel rather than one suspension after another.
 */
export function preloadNamespaces(locale: Locale, namespaces: readonly Namespace[]): Promise<void> {
  const loads = namespaces.filter((ns) => !namespaceSync(locale, ns)).map((ns) => loadNamespace(locale, ns).catch(() => undefined));
  return Promise.all(loads).then(() => undefined);
}

/** Test hook: forget every namespace loaded so far (English core stays). */
export function resetCatalogues(): void {
  overlays.clear();
  merged.clear();
  failures.clear();
  pending.clear();
  for (const ns of NAMESPACES) if (!(CORE_NAMESPACES as readonly string[]).includes(ns)) delete english[ns];
}
