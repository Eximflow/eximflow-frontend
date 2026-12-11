/**
 * Purser's answer languages (backend #700 `ANSWER_LANGUAGES`) and the browser's speech tag for each. The pick is
 * remembered on this device only (nothing is stored per member): "Automatic" is `null` and sends no `answer_language`.
 */

/** Backend code → English name (the fallback label when `Intl.DisplayNames` can't name it). */
export const ANSWER_LANGUAGES = {
  en: "English",
  hi: "Hindi",
  gu: "Gujarati",
  mr: "Marathi",
  ta: "Tamil",
  te: "Telugu",
  kn: "Kannada",
  ml: "Malayalam",
  bn: "Bengali",
  pa: "Punjabi",
  ur: "Urdu",
  or: "Odia",
  as: "Assamese",
  ar: "Arabic",
  de: "German",
  fr: "French",
  es: "Spanish",
  it: "Italian",
  pt: "Portuguese",
  nl: "Dutch",
  tr: "Turkish",
  pl: "Polish",
  sv: "Swedish",
  ru: "Russian",
  zh: "Chinese",
  ja: "Japanese",
  ko: "Korean",
  vi: "Vietnamese",
  id: "Indonesian",
  th: "Thai",
} as const;

export type AnswerLanguage = keyof typeof ANSWER_LANGUAGES;

export const ANSWER_LANGUAGE_CODES = Object.keys(ANSWER_LANGUAGES) as AnswerLanguage[];

export const ANSWER_LANGUAGE_STORAGE_KEY = "eximflow.purser.answerLanguage";

/** The speech-recognition tags for Indian languages (`hi-IN`…); every other code is its own tag. */
const INDIAN: ReadonlySet<string> = new Set(["hi", "gu", "mr", "ta", "te", "kn", "ml", "bn", "pa", "ur", "or", "as"]);

export function isAnswerLanguage(value: unknown): value is AnswerLanguage {
  return typeof value === "string" && Object.hasOwn(ANSWER_LANGUAGES, value);
}

/** A BCP-47 tag (`hi-IN`, `pt-BR`, `zh-Hans`) reduced to a supported answer-language code, else null. */
export function toAnswerLanguage(tag: string | null | undefined): AnswerLanguage | null {
  const base = tag?.trim().toLowerCase().split(/[-_]/)[0];
  return isAnswerLanguage(base) ? base : null;
}

/** The tag for `SpeechRecognition.lang`: `hi-IN`, `gu-IN`… for Indian languages, the plain code otherwise. */
export function speechTag(code: AnswerLanguage): string {
  if (code === "zh") return "zh-CN";
  return INDIAN.has(code) ? `${code}-IN` : code;
}

/** The language's name in the UI language (`Intl.DisplayNames`), falling back to the English name. */
export function displayName(code: AnswerLanguage, uiLocale: string): string {
  try {
    const name = new Intl.DisplayNames([uiLocale], { type: "language" }).of(code);
    if (name && name !== code) return name;
  } catch {
    // an unknown locale or no DisplayNames: use the English name
  }
  return ANSWER_LANGUAGES[code];
}

/** The remembered pick; anything unknown (an older build's value) or unreadable storage is "Automatic" (null). */
export function readAnswerLanguage(): AnswerLanguage | null {
  try {
    const raw = window.localStorage.getItem(ANSWER_LANGUAGE_STORAGE_KEY);
    return isAnswerLanguage(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function writeAnswerLanguage(code: AnswerLanguage | null): void {
  try {
    if (code) window.localStorage.setItem(ANSWER_LANGUAGE_STORAGE_KEY, code);
    else window.localStorage.removeItem(ANSWER_LANGUAGE_STORAGE_KEY);
  } catch {
    // no storage: the pick lasts for this page only (the store below still holds it)
  }
}

/* A tiny shared store so the composer's control and the chat hook agree without threading a prop. */
let current: AnswerLanguage | null | undefined;
const listeners = new Set<() => void>();

export function getAnswerLanguage(): AnswerLanguage | null {
  if (typeof window === "undefined") return null;
  if (current === undefined) current = readAnswerLanguage();
  return current;
}

export function setAnswerLanguage(code: AnswerLanguage | null): void {
  current = code;
  writeAnswerLanguage(code);
  listeners.forEach((l) => l());
}

export function subscribeAnswerLanguage(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Test helper: forget the cached pick so the next read goes to storage again. */
export function resetAnswerLanguageCache(): void {
  current = undefined;
  listeners.forEach((l) => l());
}

/** Languages written without spaces between words: transcripts are joined as they are. */
export function isSpacelessLanguage(tag: string): boolean {
  return /^(zh|ja|th)(-|$)/i.test(tag);
}

/** The speech tag when no answer language is picked: the profile language, else the UI language, else the browser's. */
export function fallbackSpeechTag(profile: string | null | undefined, locale: string | null | undefined, browser?: string | null): string {
  const tag = profile?.trim() || locale?.trim();
  if (tag === "zh-Hans") return "zh-CN";
  if (tag === "zh-Hant") return "zh-TW";
  if (tag) {
    const code = toAnswerLanguage(tag);
    return code && !tag.includes("-") ? speechTag(code) : tag;
  }
  return browser?.trim() || "en";
}
