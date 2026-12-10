export * from "./config";
export { I18nProvider, PreloadNamespaces, usePreloadNamespaces, useT, useLocale, useDir, useSetLocale } from "./provider";
export { makeTranslator, type T } from "./translator";
export { enMessages, loadMessages, mergeMessages, type Messages } from "./messages";
export { CORE_NAMESPACES, loadNamespace, preloadNamespaces } from "./catalogue";
export { pseudoMessage, pseudoMessages } from "./pseudo";
