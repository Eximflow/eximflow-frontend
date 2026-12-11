/**
 * #97 AC1/AC2/AC3: the eleven Korean platform namespaces have the same keys as English, every non-empty value is
 * Korean (Hangul) unless it is an allow-listed brand, code or format, every key resolves through the real provider and
 * useT with no "[i18n]" warning, and the shell navigation and the settings home render Korean.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { MobileNav } from "@/components/shell/mobile-nav";
import { SettingsHome } from "@/components/settings/home/settings-home";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import enAuth from "@/messages/en/auth.json";
import enCommon from "@/messages/en/common.json";
import enData from "@/messages/en/data.json";
import enHome from "@/messages/en/home.json";
import enInbox from "@/messages/en/inbox.json";
import enOnboarding from "@/messages/en/onboarding.json";
import enPatterns from "@/messages/en/patterns.json";
import enSettings from "@/messages/en/settings.json";
import enShell from "@/messages/en/shell.json";
import enTasks from "@/messages/en/tasks.json";
import enUi from "@/messages/en/ui.json";
import koAuth from "@/messages/ko/auth.json";
import koCommon from "@/messages/ko/common.json";
import koData from "@/messages/ko/data.json";
import koHome from "@/messages/ko/home.json";
import koInbox from "@/messages/ko/inbox.json";
import koOnboarding from "@/messages/ko/onboarding.json";
import koPatterns from "@/messages/ko/patterns.json";
import koSettings from "@/messages/ko/settings.json";
import koShell from "@/messages/ko/shell.json";
import koTasks from "@/messages/ko/tasks.json";
import koUi from "@/messages/ko/ui.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/operations",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type Ns = "auth" | "common" | "data" | "home" | "onboarding" | "tasks" | "ui" | "inbox" | "shell" | "patterns" | "settings";

const english: Record<Ns, Tree> = {
  auth: enAuth,
  common: enCommon,
  data: enData,
  home: enHome,
  onboarding: enOnboarding,
  tasks: enTasks,
  ui: enUi,
  inbox: enInbox,
  shell: enShell,
  patterns: enPatterns,
  settings: enSettings,
};

const korean: Record<Ns, Tree> = {
  auth: koAuth,
  common: koCommon,
  data: koData,
  home: koHome,
  onboarding: koOnboarding,
  tasks: koTasks,
  ui: koUi,
  inbox: koInbox,
  shell: koShell,
  patterns: koPatterns,
  settings: koSettings,
};

const NAMESPACES = Object.keys(english) as Ns[];

/**
 * Values that stay Latin on purpose: a code, a product or a component name, or a brand (docs/i18n/TRANSLATION_GUIDE.md §3).
 * Anything else without Hangul fails the check below.
 */
const LATIN_ALLOWED = new Set([
  // Codes and identifiers
  "ETD {date}",
  "HS (WCO)",
  "{teu} TEU",
  "IBAN",
  "SWIFT / BIC",
  "UN/LOCODE",
  "D/P",
  "D/A",
  "BG25",
  "EPL",
  "INZAK",
  "DGFT, IRS, FTA…",
  "Mundra (INMUN1)",
  "Circular 15/2018/TT-BNNPTNT",
  "Esc",
  "CSV",
  "Excel",
  "ETD",
  "ETA",
  "SI",
  "VGM",
  "CY",
  "BL",
  "L/C",
  "LC",
  // Product, brand and organisation names
  "EximFlow",
  "Purser",
  "Tally",
  "WhatsApp",
  "AI",
  "PackForm",
  "IndiaMART",
  "Citibank N.A.",
  "Deutsche Handelsbank, Hamburg",
  "Google",
  "Microsoft",
  // Example addresses in placeholders
  "lena@rhein-chemie.example, rafael@saopaulo-trading.example",
  "you@company.com",
]);

const HANGUL = /[가-힣]/;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** True when a value has no letters once ICU arguments, rich-text tags, digits and punctuation are removed. */
function isFormatOnly(value: string): boolean {
  return value.replace(/\{[^}]*\}|<[^>]*>|[\d\s\p{P}\p{S}]/gu, "") === "";
}

/** Latin words a rendered Korean screen may show: product, brand and code names only. */
const RENDER_LATIN_ALLOWED = new Set(["EximFlow", "AI", "WhatsApp", "Google", "Microsoft", "CSV", "Excel", "PDF"]);

/** Every Latin word in the rendered text must be on the allow-list above. */
function expectNoStrayLatin(text: string) {
  const words = text.match(/[A-Za-z][A-Za-z.-]*/g) ?? [];
  expect(words.filter((w) => !RENDER_LATIN_ALLOWED.has(w))).toEqual([]);
}

const koMessages = { ...korean } as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ko"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Korean message is formatted the way the screen
 * formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant, and every
 * other argument gets a short placeholder.
 */
function sampleValues(english: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const m of english.matchAll(/\{\s*([A-Za-z_][\w]*)\s*(?:,\s*(plural|selectordinal|select|number|date|time)\b)?/g)) {
    const [, name, type] = m;
    if (name in values) continue;
    if (type === "select") values[name] = "other";
    else if (type === "plural" || type === "selectordinal" || type === "number") values[name] = 1;
    else if (type === "date" || type === "time") values[name] = new Date("2026-01-01T00:00:00Z");
    else values[name] = "X";
  }
  // Rich-text tags such as <seconds></seconds> take a formatter, not a value: pass each one through unchanged.
  for (const m of english.matchAll(/<([A-Za-z_][\w-]*)>/g)) {
    values[m[1]] = (chunks: unknown) => chunks;
  }
  return values;
}

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: Ns; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: Ns, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "ko", messages: koMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 the Korean platform namespaces match English key by key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en/${ns}.json`, () => {
      const enKeys = leaves(english[ns]).map(([k]) => k);
      const koKeys = leaves(korean[ns]).map(([k]) => k);
      expect(koKeys).toEqual(enKeys);
    });
  }
});

describe("AC2 every non-empty Korean value is Korean unless it is a brand, code or format", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: each value contains Hangul, or is allow-listed, or has no letters`, () => {
      const offenders = leaves(korean[ns])
        .filter(([, value]) => value !== "")
        .filter(([, value]) => !HANGUL.test(value) && !LATIN_ALLOWED.has(value) && !isFormatOnly(value))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }

  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      const enEmpty = leaves(english[ns]).filter(([, v]) => v === "").map(([k]) => k);
      const koValues = new Map(leaves(korean[ns]));
      for (const key of enEmpty) expect(koValues.get(key), `${ns}.${key}`).toBe("");
    }
  });
});

describe("AC3 every Korean platform key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Korean text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(korean[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        const source = leaves(english[ns]).find(([k]) => k === key)?.[1];
        expect(rendered, key).toBeTypeOf("string");
        if (String(source) !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

describe("AC3 the shell navigation and the settings home render Korean", () => {
  it("shows the Korean mobile tabs with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="ko" messages={koMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    expect(screen.getByText("더 보기")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
    expectNoStrayLatin(container.textContent ?? "");
  });

  it("renders the settings home in Korean: 설정 title, Korean intro and search, no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="ko" messages={koMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "설정" })).toBeInTheDocument();
    // The section list waits for the permission check, so assert the rendered intro and search copy instead.
    expect(container.textContent).toContain("워크스페이스의 작동 방식을 정하는");
    expect(screen.getByRole("textbox", { name: "설정 검색" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bhome\.[a-zA-Z]+/);
    expectNoStrayLatin(container.textContent ?? "");
  });
});
