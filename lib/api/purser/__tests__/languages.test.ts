import { describe, expect, it } from "vitest";
import { ANSWER_LANGUAGES, ANSWER_LANGUAGE_CODES, displayName, fallbackSpeechTag, speechTag, toAnswerLanguage } from "../languages";

/** The backend's supported list (#700 `answer_language_unsupported` 422), sorted. */
const BACKEND = ["ar", "as", "bn", "de", "en", "es", "fr", "gu", "hi", "id", "it", "ja", "kn", "ko", "ml", "mr", "nl", "or", "pa", "pl", "pt", "ru", "sv", "ta", "te", "th", "tr", "ur", "vi", "zh"];

describe("answer languages", () => {
  it("mirrors_backend_codes", () => {
    expect([...ANSWER_LANGUAGE_CODES].sort()).toEqual(BACKEND);
    expect(ANSWER_LANGUAGES.gu).toBe("Gujarati");
    expect(ANSWER_LANGUAGES.or).toBe("Odia");
  });

  it("names a language in the UI language, falling back to English", () => {
    expect(displayName("hi", "en")).toBe("Hindi");
    expect(displayName("de", "de")).toBe("Deutsch");
    expect(displayName("gu", "not a locale!!")).toBe("Gujarati");
  });

  it("speech tags: Indian languages carry -IN, others are plain; UI-language fallback", () => {
    expect(speechTag("hi")).toBe("hi-IN");
    expect(speechTag("gu")).toBe("gu-IN");
    expect(speechTag("de")).toBe("de");
    expect(speechTag("zh")).toBe("zh-CN");
    // profile language first, then the UI language, then the browser's
    expect(fallbackSpeechTag("hi", "en", "en-GB")).toBe("hi-IN");
    expect(fallbackSpeechTag(null, "hi", "en-GB")).toBe("hi-IN");
    expect(fallbackSpeechTag(null, "pt-BR", "en-GB")).toBe("pt-BR");
    expect(fallbackSpeechTag(null, "zh-Hans")).toBe("zh-CN");
    expect(fallbackSpeechTag(null, null, "en-GB")).toBe("en-GB");
    expect(fallbackSpeechTag(null, null, null)).toBe("en");
    expect(toAnswerLanguage("hi-IN")).toBe("hi");
    expect(toAnswerLanguage("xx")).toBeNull();
  });
});
