/**
 * #80 AC1/AC3/AC4: the eleven Simplified Chinese platform namespaces (part A) have exactly the English keys in the
 * English order, every non-empty value contains CJK text unless it is an allow-listed brand, code or format, and the
 * shell navigation and the settings home render Simplified Chinese through the real provider with no raw keys.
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
import zhAuth from "@/messages/zh-Hans/auth.json";
import zhCommon from "@/messages/zh-Hans/common.json";
import zhData from "@/messages/zh-Hans/data.json";
import zhHome from "@/messages/zh-Hans/home.json";
import zhInbox from "@/messages/zh-Hans/inbox.json";
import zhOnboarding from "@/messages/zh-Hans/onboarding.json";
import zhPatterns from "@/messages/zh-Hans/patterns.json";
import zhSettings from "@/messages/zh-Hans/settings.json";
import zhShell from "@/messages/zh-Hans/shell.json";
import zhTasks from "@/messages/zh-Hans/tasks.json";
import zhUi from "@/messages/zh-Hans/ui.json";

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

const simplified: Record<Ns, Tree> = {
  auth: zhAuth,
  common: zhCommon,
  data: zhData,
  home: zhHome,
  onboarding: zhOnboarding,
  tasks: zhTasks,
  ui: zhUi,
  inbox: zhInbox,
  shell: zhShell,
  patterns: zhPatterns,
  settings: zhSettings,
};

const NAMESPACES = Object.keys(english) as Ns[];

/**
 * Values with no CJK text by design: a brand, a code, a format or a sample that has no Chinese form. Anything else
 * without CJK fails the test, so a copied English sentence cannot slip through.
 */
const ALLOW_WITHOUT_CJK = new Set([
  "%",
  "1 {base} = ? {quote}",
  "1 {quote} = {rate} {base}",
  "AI",
  "BG25",
  "CSV",
  "CY",
  "Citibank N.A.",
  "D/A",
  "D/P",
  "DGFT、IRS、FTA……",
  "Deutsche Handelsbank, Hamburg",
  "EPL",
  "ETA",
  "ETD",
  "Esc",
  "EximFlow",
  "Google",
  "HS（WCO）",
  "IBAN",
  "Incoterm",
  "Incoterms",
  "INZAK",
  "IndiaMART",
  "Microsoft",
  "Mundra (INMUN1)",
  "PackForm",
  "Purser",
  "SI",
  "SWIFT / BIC",
  "Tally",
  "UN/LOCODE",
  "VGM",
  "WhatsApp",
  "lena@rhein-chemie.example, rafael@saopaulo-trading.example",
  "you@company.com",
  "{code}",
  "{column}：{reason}",
  "{country} · {schedule}",
  "{device} · {browser}",
  "{done}/{total}",
  "{from} – {to}",
  "{greeting}，{name}",
  "{name}",
  "{name} · {count}",
  "{name}（{code}）",
  "{teu} TEU",
  "{time} {zone}",
  "{type} {number}",
  "{used}/{included}",
  "{used}/{max}",
]);
/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const zhMessages = simplified as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "zh-Hans"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Simplified Chinese message formats the way the
 * screen formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant,
 * and every other argument gets a short placeholder.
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
    render(createElement(Provide, { locale: "zh-Hans", messages: zhMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 the eleven zh-Hans platform files mirror the English keys and order", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en/${ns}.json`, () => {
      const enKeys = leaves(english[ns]).map(([k]) => k);
      const zhKeys = leaves(simplified[ns]).map(([k]) => k);
      expect(zhKeys).toEqual(enKeys);
    });
  }
});

describe("AC3 every zh-Hans platform value is Simplified Chinese, with no ICU or key leaks", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: non-empty values contain CJK (unless allow-listed), resolve through useT, no [i18n] warnings`, () => {
      const pairs = leaves(simplified[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const englishSource = leaves(english[ns]).find(([k]) => k === key)?.[1] ?? "";
        // English keeps a few keys intentionally empty (docs/i18n/TRANSLATION_GUIDE.md §4); those stay empty.
        if (englishSource === "") {
          expect(value, key).toBe("");
          continue;
        }
        expect(value, key).not.toBe("");
        if (!/[一-鿿]/.test(value)) expect(ALLOW_WITHOUT_CJK.has(value), `${key}: "${value}" has no CJK`).toBe(true);
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

describe("AC2 no Traditional-only characters in the zh-Hans platform files", () => {
  // Traditional-only forms that a copied or machine-converted string would carry. Checked per character.
  const TRADITIONAL_ONLY = [..."們這個與為對於會從來時後說還檔設資訊裡麼價單據號碼帳戶"];
  for (const ns of NAMESPACES) {
    it(`${ns}: no Traditional-only character`, () => {
      for (const [key, value] of leaves(simplified[ns])) {
        const hit = TRADITIONAL_ONLY.find((ch) => value.includes(ch));
        expect(hit, `${key}: "${value}" contains Traditional "${hit}"`).toBeUndefined();
      }
    });
  }
});

describe("AC3 the shell navigation and the settings home render Simplified Chinese", () => {
  it("shows the Simplified Chinese mobile tabs with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="zh-Hans" messages={zhMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    expect(screen.getByText("更多")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
  });

  it("renders the settings home in Simplified Chinese: 设置 title, Chinese intro and search, no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="zh-Hans" messages={zhMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "设置" })).toBeInTheDocument();
    expect(container.textContent).toContain("影响工作区运行方式的所有内容");
    expect(screen.getByRole("textbox", { name: "搜索设置" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b(home|sections|settings|common)\.[a-zA-Z]+\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\{[A-Za-z_]\w*\}/);
  });
});
