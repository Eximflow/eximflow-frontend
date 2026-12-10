/**
 * #125 AC3: every key of the German shell and settings catalogues resolves through the real provider and useT
 * with German text: no "[i18n]" warning, no raw key path, no empty string.
 */
import { cleanup, render } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import deSettings from "@/messages/de/settings.json";
import deShell from "@/messages/de/shell.json";
import enSettings from "@/messages/en/settings.json";
import enShell from "@/messages/en/shell.json";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/settings",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const deMessages = { shell: deShell, settings: deSettings } as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "de"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each German message can be formatted the way the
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
  return values;
}

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: "shell" | "settings"; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  const english = ns === "shell" ? enShell : enSettings;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: "shell" | "settings", keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "de", messages: deMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC3 every de shell and settings key renders German through useT", () => {
  for (const [ns, en, de] of [
    ["shell", enShell, deShell],
    ["settings", enSettings, deSettings],
  ] as const) {
    it(`${ns}: every leaf key resolves to its German text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(de as Tree);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
      // Every English key exists in the German file, so no key falls back to English.
      const enKeys = leaves(en as Tree).map(([k]) => k);
      const deKeys = new Set(keys);
      expect(enKeys.filter((k) => !deKeys.has(k))).toEqual([]);
    });
  }
});
