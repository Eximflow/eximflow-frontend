// Server-only (uses next/headers). Client components use useT from "@/lib/i18n".
import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, cookieLocale, matchAcceptLanguage, type Locale, type Namespace } from "./config";
import { loadNamespace } from "./catalogue";
import { loadMessages, type Messages } from "./messages";
import { makeTranslator, type T } from "./translator";

/**
 * The request's UI locale: the `ef_locale` cookie (written when the user picks a language, and synced
 * from their /me preference), else the browser's Accept-Language, else English.
 */
export async function getLocale(): Promise<Locale> {
  const jar = await cookies();
  // Retired values (`zh`, `pt`) migrate to their successors (`zh-Hans`, `pt-BR`).
  const fromCookie = cookieLocale(jar.get(LOCALE_COOKIE)?.value);
  if (fromCookie) return fromCookie;
  const h = await headers();
  return matchAcceptLanguage(h.get("accept-language"));
}

/** Server-side translator for metadata, server components and route handlers. */
export async function getT<N extends Namespace>(namespace: N, locale?: Locale): Promise<T<N>> {
  const l = locale ?? (await getLocale());
  return makeTranslator(namespace, l, { [namespace]: await loadNamespace(l, namespace) } as unknown as Messages);
}

export { loadMessages };
