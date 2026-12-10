"use client";

import { useServerInsertedHTML } from "next/navigation";
import { namespaceSync, type MessageTree } from "./catalogue";
import { useI18nScope } from "./provider";

/**
 * While the server renders, writes each namespace the screen used (beyond the core) into the page as an inline
 * script ahead of the markup that uses it; lib/i18n/catalogue.ts takes them in before hydration, so the browser
 * neither loads nor suspends for them. Does nothing in the browser. Render it once inside I18nProvider.
 */
export function I18nSeedScripts() {
  const { locale, scope } = useI18nScope();
  useServerInsertedHTML(() => {
    if (!scope) return null;
    const fresh = [...scope.used].filter((ns) => !scope.sent.has(ns));
    if (!fresh.length) return null;
    const namespaces: Record<string, MessageTree> = {};
    for (const ns of fresh) {
      scope.sent.add(ns);
      const tree = namespaceSync(locale, ns);
      if (tree) namespaces[ns] = tree;
    }
    // `<` escaped so catalogue text can't end the script.
    const json = JSON.stringify({ locale, namespaces }).replace(/</g, "\\u003c");
    return <script dangerouslySetInnerHTML={{ __html: `(self.__efI18n=self.__efI18n||[]).push(${json})` }} />;
  });
  return null;
}
