import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The request the resolver reads (lib/i18n/server.ts getLocale).
const request = vi.hoisted(() => ({ cookie: undefined as string | undefined, acceptLanguage: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "ef_locale" && request.cookie !== undefined ? { value: request.cookie } : undefined) }),
  headers: async () => ({ get: (name: string) => (name === "accept-language" ? request.acceptLanguage : null) }),
}));

// Every next/font/google face fonts.ts declares, with the options it passed.
const faces = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock("next/font/google", () => {
  const face = (name: string) => (options: Record<string, unknown>) => {
    faces.set(name, options);
    return { variable: `font-${name}`, className: `cls-${name}` };
  };
  const names = ["Noto_Sans_Arabic", "Noto_Sans_Devanagari", "Noto_Sans_Hebrew", "Noto_Sans_JP", "Noto_Sans_KR", "Noto_Sans_SC", "Noto_Sans_TC", "Noto_Sans_Thai"];
  return Object.fromEntries(names.map((n) => [n, face(n)]));
});

import { LOCALES, LOCALE_NAMES, cookieLocale, htmlLang, matchAcceptLanguage, matchLocale, scriptFont } from "@/lib/i18n/config";
import { scriptFontClass } from "@/lib/i18n/fonts";
import { getLocale } from "@/lib/i18n/server";

beforeEach(() => {
  request.cookie = undefined;
  request.acceptLanguage = null;
});

describe("AC1 locale set", () => {
  it("has the Deep-pack locales; zh and pt are gone", () => {
    expect([...LOCALES].sort()).toEqual(
      ["en", "es", "fr", "ar", "de", "tr", "ja", "ko", "vi", "he", "hi", "en-XA", "ar-XB", "zh-Hans", "pt-BR", "zh-Hant", "th", "id", "ms", "it"].sort(),
    );
    expect(LOCALES).not.toContain("zh");
    expect(LOCALES).not.toContain("pt");
    for (const l of LOCALES) expect(LOCALE_NAMES[l]).toBeTruthy();
    expect(Object.keys(LOCALE_NAMES).sort()).toEqual([...LOCALES].sort());
  });

  it("migrates the retired cookie values zh and pt", async () => {
    expect(cookieLocale("zh")).toBe("zh-Hans");
    expect(cookieLocale("pt")).toBe("pt-BR");
    expect(cookieLocale("es")).toBe("es");
    expect(cookieLocale("zh-Hant")).toBe("zh-Hant");
    expect(cookieLocale("klingon")).toBeNull();
    expect(cookieLocale("constructor")).toBeNull();

    request.cookie = "zh";
    await expect(getLocale()).resolves.toBe("zh-Hans");
    request.cookie = "pt";
    await expect(getLocale()).resolves.toBe("pt-BR");
    // An unknown cookie falls through to Accept-Language.
    request.cookie = "xx";
    request.acceptLanguage = "ms-MY,ms;q=0.9";
    await expect(getLocale()).resolves.toBe("ms");
  });

  it("resolves Accept-Language to the Chinese script, Brazilian Portuguese, Malay and Indonesian", async () => {
    request.acceptLanguage = "zh-HK,zh;q=0.9";
    await expect(getLocale()).resolves.toBe("zh-Hant");
    request.acceptLanguage = "zh-CN,zh;q=0.9,en;q=0.5";
    await expect(getLocale()).resolves.toBe("zh-Hans");

    expect(matchAcceptLanguage("zh-HK,zh;q=0.9")).toBe("zh-Hant");
    expect(matchAcceptLanguage("zh-TW")).toBe("zh-Hant");
    expect(matchAcceptLanguage("zh-MO")).toBe("zh-Hant");
    expect(matchAcceptLanguage("zh-Hant-HK")).toBe("zh-Hant");
    expect(matchAcceptLanguage("zh-Hant")).toBe("zh-Hant");
    expect(matchAcceptLanguage("zh-CN")).toBe("zh-Hans");
    expect(matchAcceptLanguage("zh-SG")).toBe("zh-Hans");
    expect(matchAcceptLanguage("zh")).toBe("zh-Hans");
    expect(matchAcceptLanguage("zh-Hans-HK")).toBe("zh-Hans");
    expect(matchAcceptLanguage("pt-PT,pt;q=0.8")).toBe("pt-BR");
    expect(matchAcceptLanguage("pt")).toBe("pt-BR");
    expect(matchAcceptLanguage("ms-MY")).toBe("ms");
    expect(matchAcceptLanguage("in")).toBe("id");
    expect(matchAcceptLanguage("id-ID")).toBe("id");
    expect(matchAcceptLanguage("th-TH")).toBe("th");
    expect(matchAcceptLanguage("sw-KE, en;q=0.5")).toBe("en");
  });

  it("maps a /me language saved as zh or pt to the new locales", () => {
    expect(matchLocale("zh")).toBe("zh-Hans");
    expect(matchLocale("pt")).toBe("pt-BR");
    expect(matchLocale("zh_TW")).toBe("zh-Hant");
  });

  it("puts the locale itself in <html lang>", () => {
    expect(htmlLang("zh-Hant")).toBe("zh-Hant");
    expect(htmlLang("pt-BR")).toBe("pt-BR");
  });
});

describe("AC2 script fonts", () => {
  it("picks Noto Sans TC for zh-Hant, SC for zh-Hans and Thai for th", () => {
    expect(scriptFont("zh-Hant")).toBe("tc");
    expect(scriptFont("zh-Hans")).toBe("sc");
    expect(scriptFont("th")).toBe("thai");
    expect(scriptFont("vi")).toBeNull(); // Geist's own vietnamese subset
    expect(scriptFont("id")).toBeNull();
    expect(scriptFont("ms")).toBeNull();
    expect(scriptFont("pt-BR")).toBeNull();
    expect(scriptFont("ja")).toBe("jp");
    expect(scriptFont("ko")).toBe("kr");
  });

  it("applies only the active locale's face class", () => {
    expect(scriptFontClass(scriptFont("zh-Hant"))).toBe("font-Noto_Sans_TC");
    expect(scriptFontClass(scriptFont("zh-Hans"))).toBe("font-Noto_Sans_SC");
    expect(scriptFontClass(scriptFont("th"))).toBe("font-Noto_Sans_Thai");
    expect(scriptFontClass(scriptFont("en"))).toBe("");
    // One class, never the whole set.
    expect(scriptFontClass("tc").split(/\s+/)).toHaveLength(1);
  });

  it("preloads no script face", () => {
    expect([...faces.keys()]).toEqual(expect.arrayContaining(["Noto_Sans_TC", "Noto_Sans_Thai", "Noto_Sans_SC"]));
    for (const [name, options] of faces) expect({ name, preload: options.preload }).toEqual({ name, preload: false });
    expect(faces.get("Noto_Sans_Thai")?.subsets).toEqual(["thai"]);
  });

  it("Geist offers a vietnamese subset, so vi needs no fallback face", () => {
    const data = JSON.parse(readFileSync("node_modules/next/dist/compiled/@next/font/dist/google/font-data.json", "utf8")) as Record<string, { subsets: string[] }>;
    expect(data.Geist.subsets).toContain("vietnamese");
  });
});
