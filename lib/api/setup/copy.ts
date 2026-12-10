/**
 * Copy for the setup domains' logic layer (validation messages, refusals, summaries) from the `settings`
 * catalogue (`messages/en/settings.json` → `logic.*`), outside React. Same approach as `tUi` in components/ui:
 * it reads the active catalogue and locale, so the screens and the mock server speak the person's language.
 *
 *   e.name = tSetup("logic.locations.name");
 *   return tSetup("logic.numbering.unknown", { tokens: unknown.join(", ") });
 *
 * `settings` is not a core namespace (#133): screens that call this logic render `useT("settings")` first
 * (useSettingsT, useOnbT), which loads it. Called before that, the translator loads it in the background and
 * answers in English meanwhile; the setup mocks await `setupCopyReady()` so their messages are never placeholders.
 */
import { activeMessages } from "@/lib/i18n/messages";
import { makeTranslator } from "@/lib/i18n/translator";
import { isLocale } from "@/lib/i18n/config";
import { loadNamespace, namespaceSync } from "@/lib/i18n/catalogue";
import { getLocaleContext } from "@/lib/locale-context";

export type SetupValues = Record<string, string | number | Date | null | undefined>;
type Fn = (key: string, values?: SetupValues) => string;

let cache: { locale: string; messages: unknown; t: Fn } | null = null;

export function tSetup(key: `logic.${string}`, values?: SetupValues): string {
  const { uiLocale } = getLocaleContext();
  const messages = activeMessages();
  if (!cache || cache.locale !== uiLocale || cache.messages !== messages) {
    cache = { locale: uiLocale, messages, t: makeTranslator("settings", isLocale(uiLocale) ? uiLocale : "en", messages) as unknown as Fn };
  }
  return cache.t(key, values);
}

/** Resolves once the `settings` catalogue for the current UI locale is loaded (at once when it already is). */
export function setupCopyReady(): Promise<void> | null {
  const { uiLocale } = getLocaleContext();
  const locale = isLocale(uiLocale) ? uiLocale : "en";
  if (namespaceSync(locale, "settings")) return null;
  return loadNamespace(locale, "settings").then(
    () => undefined,
    () => undefined,
  );
}
