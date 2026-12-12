import type en from "@/messages/en";
import { english, loadNamespace, mergeMessages, type MessageTree } from "./catalogue";
import { NAMESPACES, type Locale, type Namespace } from "./config";

/** The shape of every catalogue: English is the source of truth for keys. */
export type Messages = typeof en;
export type { MessageTree };
export { mergeMessages };

/**
 * English, by namespace. Complete on the server and in unit tests; in the browser it holds the core namespaces
 * (lib/i18n/catalogue.ts) plus those loaded so far — client code reads strings through useT, which loads on demand.
 */
export const enMessages: Messages = english as Messages;

/**
 * Namespaces for a locale (all of them by default), each merged over English key by key. The root layout loads
 * the core namespaces; server code and tests load everything.
 */
export async function loadMessages(locale: Locale, namespaces: readonly Namespace[] = NAMESPACES): Promise<Messages> {
  const trees = await Promise.all(namespaces.map((ns) => loadNamespace(locale, ns)));
  return Object.fromEntries(namespaces.map((ns, i) => [ns, trees[i]])) as unknown as Messages;
}

let active: Messages = enMessages;

/** The catalogue the UI is showing now (set by I18nProvider) — for non-React code such as lib/format.ts. */
export function activeMessages(): Messages {
  return active;
}
export function setActiveMessages(m: Messages): void {
  active = m;
}
