export * from "./config";
export { I18nProvider, useT, useLocale, useDir, useSetLocale } from "./provider";
export { makeTranslator, type T } from "./translator";
export { enMessages, loadMessages, mergeMessages, type Messages } from "./messages";
export { CORE_NAMESPACES, loadNamespace } from "./catalogue";
export { pseudoMessage, pseudoMessages } from "./pseudo";
