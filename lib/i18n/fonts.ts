// Server-only: next/font declarations. Non-Latin fallback faces (plan §3.3). Each defines --font-locale,
// which globals.css slots into --font-sans after Geist. Only the active locale's class is put on <html>,
// and none is preloaded, so other locales never download these files.
//
// Vietnamese needs no face of its own: Geist ships a `vietnamese` subset, and next/font/google keeps every
// subset's @font-face in the CSS (`subsets` only picks what is preloaded), so the browser fetches those glyphs
// by unicode-range when a Vietnamese page uses them.
import {
  Noto_Sans_Arabic,
  Noto_Sans_Devanagari,
  Noto_Sans_Hebrew,
  Noto_Sans_JP,
  Noto_Sans_KR,
  Noto_Sans_SC,
  Noto_Sans_TC,
  Noto_Sans_Thai,
} from "next/font/google";
import type { ScriptFont } from "./config";

const arabic = Noto_Sans_Arabic({ variable: "--font-locale", subsets: ["arabic"], weight: ["400", "500", "600"], display: "swap", preload: false });
const hebrew = Noto_Sans_Hebrew({ variable: "--font-locale", subsets: ["hebrew"], weight: ["400", "500", "600"], display: "swap", preload: false });
const devanagari = Noto_Sans_Devanagari({ variable: "--font-locale", subsets: ["devanagari"], weight: ["400", "500", "600"], display: "swap", preload: false });
const sc = Noto_Sans_SC({ variable: "--font-locale", weight: ["400", "500", "600"], display: "swap", preload: false });
const tc = Noto_Sans_TC({ variable: "--font-locale", weight: ["400", "500", "600"], display: "swap", preload: false });
const jp = Noto_Sans_JP({ variable: "--font-locale", weight: ["400", "500", "600"], display: "swap", preload: false });
const kr = Noto_Sans_KR({ variable: "--font-locale", weight: ["400", "500", "600"], display: "swap", preload: false });
const thai = Noto_Sans_Thai({ variable: "--font-locale", subsets: ["thai"], weight: ["400", "500", "600"], display: "swap", preload: false });

const FONTS: Record<ScriptFont, { variable: string }> = { arabic, hebrew, devanagari, sc, tc, jp, kr, thai };

/** Class that defines --font-locale for a script, or "" for Latin locales. */
export function scriptFontClass(script: ScriptFont | null): string {
  return script ? FONTS[script].variable : "";
}
