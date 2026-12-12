/**
 * #75 AC1/AC3: every key of the eleven zh-Hant platform namespaces resolves through the real provider and useT with
 * Traditional Chinese text (no "[i18n]" warning, no raw key path, no empty string, no ICU placeholder left), and the
 * shell chrome (sidebar, top bar, mobile tabs) and the settings home render Traditional Chinese.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { MobileNav } from "@/components/shell/mobile-nav";
import { Sidebar } from "@/components/shell/sidebar";
import { TopBar } from "@/components/shell/top-bar";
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
import zhAuth from "@/messages/zh-Hant/auth.json";
import zhCommon from "@/messages/zh-Hant/common.json";
import zhData from "@/messages/zh-Hant/data.json";
import zhHome from "@/messages/zh-Hant/home.json";
import zhInbox from "@/messages/zh-Hant/inbox.json";
import zhOnboarding from "@/messages/zh-Hant/onboarding.json";
import zhPatterns from "@/messages/zh-Hant/patterns.json";
import zhSettings from "@/messages/zh-Hant/settings.json";
import zhShell from "@/messages/zh-Hant/shell.json";
import zhTasks from "@/messages/zh-Hant/tasks.json";
import zhUi from "@/messages/zh-Hant/ui.json";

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

const traditional: Record<Ns, Tree> = {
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

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const zhMessages = traditional as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "zh-Hant"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Traditional Chinese message can be formatted the
 * way the screen formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed
 * instant, and every other argument gets a short placeholder.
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
    render(createElement(Provide, { locale: "zh-Hant", messages: zhMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

/**
 * Keys whose Traditional Chinese value is intentionally Latin-only: product and brand names, document codes and
 * format examples (docs/i18n/TRANSLATION_GUIDE.md §3). Every other rendered value must contain CJK text.
 */
const ALLOWED_NON_CJK = new Set<string>([
  "common.format.inZone",
  "data.tally.title",
  "data.tally.log.voucher",
  "data.exports.formats.csv",
  "data.exports.formats.xlsx",
  "home.greeting",
  "home.overnight.by",
  "home.activity.system",
  "onboarding.lanes.incoterm",
  "tasks.anchors.etd",
  "tasks.anchors.eta",
  "tasks.anchorsShort.si_cutoff",
  "tasks.anchorsShort.vgm_cutoff",
  "tasks.anchorsShort.cy_cutoff",
  "tasks.anchorsShort.etd",
  "tasks.anchorsShort.eta",
  "ui.pickers.incoterm.placeholder",
  "ui.pickers.hs.national",
  "ui.map.port",
  "inbox.channels.whatsapp",
  "home.moneyAtRisk.ai.channelWhatsapp", // brand name of the messaging service (TRANSLATION_GUIDE §3)
  "inbox.composer.size",
  "shell.nav.purser",
  "shell.palette.esc",
  "shell.palette.section.ask",
  "shell.assist.tab.purser",
  "shell.assist.purserTitle",
  "shell.access.fields.emailPlaceholder",
  "patterns.common.currency",
  "patterns.filter.range",
  "patterns.demo.incoterm",
  "patterns.catalogue.items.forms",
  "patterns.history.system",
  "patterns.tasks.checklist",
  "patterns.docDemo.incoterm",
  "patterns.createDemo.incoterm",
  "patterns.formsDemo.title",
  "patterns.viewsUi.board.overRefused",
  "settings.sections.webhooks.label",
  "settings.registrations.placeholders.issuer",
  "settings.registrations.placeholders.scope",
  "settings.bank.fields.iban",
  "settings.bank.fields.swift",
  "settings.bank.placeholders.bankName",
  "settings.leadSources.form.presets.indiamart",
  "settings.users.emailsPlaceholder",
  "settings.lists.fields.percent",
  "settings.lists.master.units.codePlaceholder",
  "settings.lists.master.package_types.codePlaceholder",
  "settings.lists.master.ports.codePlaceholder",
  "settings.lists.master.ports.standardTitle",
  "settings.fx.fields.rate",
  "settings.fx.inverseHint",
  "settings.locations.detail.title",
  "settings.audit.system",
  "settings.security.methodNames.google",
  "settings.security.methodNames.microsoft",
  "settings.security.sessions.device",
  "settings.billing.ofIncluded",
  "settings.rulePacks.payments.dp",
  "settings.rulePacks.payments.da",
  "settings.rulePacks.test.incoterm",
  "settings.rulePacks.rule.fields.incoterms",
  "settings.rulePacks.rule.placeholders.source",
]);

afterEach(() => cleanup());

describe("AC1 every zh-Hant platform key renders Traditional Chinese through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Traditional Chinese text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(traditional[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      const enPairs = new Map(leaves(english[ns]));
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        // English keeps a few keys intentionally empty (docs/i18n/TRANSLATION_GUIDE.md §4); those stay empty.
        if (enPairs.get(key) !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        if (enPairs.get(key) !== "" && !ALLOWED_NON_CJK.has(`${ns}.${key}`)) expect(rendered, key).toMatch(/[一-鿿]/);
      }
      // Every English key exists in the Traditional Chinese file, so no key falls back to English.
      const enKeys = new Set(enPairs.keys());
      const zhKeys = new Set(keys);
      expect([...enKeys].filter((k) => !zhKeys.has(k))).toEqual([]);
    });
  }
});

describe("AC3 the shell chrome and the settings home render Traditional Chinese", () => {
  it("shows the Traditional Chinese mobile tabs with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="zh-Hant" messages={zhMessages}>
          <MobileNav />
        </Provide>
      </Providers>,
    );
    expect(screen.getByText("更多")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\btabMore\b/);
  });

  it("shows the Traditional Chinese sidebar navigation with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="zh-Hant" messages={zhMessages}>
          <Sidebar />
        </Provide>
      </Providers>,
    );
    expect(container.textContent).toContain("營運");
    expect(container.textContent).toContain("收件箱");
    expect(container.textContent).not.toMatch(/\bnav\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\bgroup\.[a-zA-Z]+/);
  });

  it("shows the Traditional Chinese top bar with no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="zh-Hant" messages={zhMessages}>
          <TopBar />
        </Provide>
      </Providers>,
    );
    expect(container.textContent).not.toMatch(/\btopbar\.[a-zA-Z]+/);
    // The search and notifications controls are icon-led: their Traditional Chinese labels live in aria-labels.
    expect(screen.getAllByRole("button", { name: /搜尋或提問|通知/ }).length).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/\{[A-Za-z_]\w*\}/);
  });

  it("renders the settings home in Traditional Chinese: 設定 title, Traditional intro and search, no raw keys", () => {
    const { container } = render(
      <Providers>
        <Provide locale="zh-Hant" messages={zhMessages}>
          <SettingsHome />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { name: "設定" })).toBeInTheDocument();
    // The section list waits for the permission check, so assert the rendered intro and search copy instead.
    expect(container.textContent).toContain("決定工作區運作方式的一切");
    expect(screen.getByRole("textbox", { name: "搜尋設定" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b(home|sections|settings|common)\.[a-zA-Z]+\.[a-zA-Z]+/);
    expect(container.textContent).not.toMatch(/\{[A-Za-z_]\w*\}/);
  });
});
