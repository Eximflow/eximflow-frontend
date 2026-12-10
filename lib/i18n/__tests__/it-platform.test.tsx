/**
 * #232 AC1/AC3: every key of the twelve Italian platform namespaces resolves through the real provider and useT
 * with Italian text (no "[i18n]" warning, no raw key path, no empty string, no ICU placeholder left), and the shell
 * navigation renders Italian.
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
import enEntities from "@/messages/en/entities.json";
import enHome from "@/messages/en/home.json";
import enInbox from "@/messages/en/inbox.json";
import enOnboarding from "@/messages/en/onboarding.json";
import enPatterns from "@/messages/en/patterns.json";
import enSettings from "@/messages/en/settings.json";
import enShell from "@/messages/en/shell.json";
import enTasks from "@/messages/en/tasks.json";
import enUi from "@/messages/en/ui.json";
import itAuth from "@/messages/it/auth.json";
import itCommon from "@/messages/it/common.json";
import itData from "@/messages/it/data.json";
import itEntities from "@/messages/it/entities.json";
import itHome from "@/messages/it/home.json";
import itInbox from "@/messages/it/inbox.json";
import itOnboarding from "@/messages/it/onboarding.json";
import itPatterns from "@/messages/it/patterns.json";
import itSettings from "@/messages/it/settings.json";
import itShell from "@/messages/it/shell.json";
import itTasks from "@/messages/it/tasks.json";
import itUi from "@/messages/it/ui.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/operations",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type Ns =
  | "auth"
  | "common"
  | "data"
  | "home"
  | "onboarding"
  | "tasks"
  | "ui"
  | "inbox"
  | "shell"
  | "patterns"
  | "settings"
  | "entities";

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
  entities: enEntities,
};

const italian: Record<Ns, Tree> = {
  auth: itAuth,
  common: itCommon,
  data: itData,
  home: itHome,
  onboarding: itOnboarding,
  tasks: itTasks,
  ui: itUi,
  inbox: itInbox,
  shell: itShell,
  patterns: itPatterns,
  settings: itSettings,
  entities: itEntities,
};

const NAMESPACES = Object.keys(english) as Ns[];

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const itMessages = italian as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "it"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Italian message can be formatted the way the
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
    render(createElement(Provide, { locale: "it", messages: itMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1/AC3 every it platform key renders Italian through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Italian text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(italian[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        const source = () => leaves(english[ns]).find(([k]) => k === key)?.[1];
        expect(rendered, key).toBeTypeOf("string");
        // English keeps a few keys intentionally empty (docs/i18n/TRANSLATION_GUIDE.md §4); those stay empty.
        if (String(source()) !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
      // Every English key exists in the Italian file, so no key falls back to English.
      const enKeys = new Set(leaves(english[ns]).map(([k]) => k));
      const itKeys = new Set(keys);
      expect([...enKeys].filter((k) => !itKeys.has(k))).toEqual([]);
    });
  }
});

describe("AC3 the shell navigation and a settings screen render Italian", () => {
  it("shows the Italian mobile tabs with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="it" messages={itMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    expect(screen.getByText("Altro")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
  });

  it("renders the settings home in Italian: Impostazioni title, Italian intro and search, no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="it" messages={itMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "Impostazioni" })).toBeInTheDocument();
    // The section list waits for the permission check, so assert the rendered intro and search copy instead.
    expect(container.textContent).toContain("Tutto ciò che definisce il funzionamento");
    expect(screen.getByRole("textbox", { name: "Cerca nelle impostazioni" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b(home|sections|settings|common)\.[a-zA-Z]+\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\{[A-Za-z_]\w*\}/);
  });
});
